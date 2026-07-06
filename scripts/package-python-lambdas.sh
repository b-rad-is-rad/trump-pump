#!/bin/bash
# Package the phase-2 Python lambdas (daily-sweep, trade-emitter) into
# terraform/*.zip. Each zip is flat: the handler + shared portfolio modules +
# vendored strategy-core (from trade-strategy/) + data seeds + pg8000.
#
# boto3 is provided by the Lambda runtime, so it is NOT bundled. pg8000 is
# pure-Python (no binary wheels), so a plain pip install is portable to Lambda.
#
# Usage: scripts/package-python-lambdas.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORTFOLIO="$ROOT/lambdas/portfolio"
CORE="$ROOT/trade-strategy"
BUILD="$ROOT/dist/portfolio"
TF="$ROOT/terraform"

# Prefer an explicit interpreter; fall back to the repo's trade-strategy venv,
# then to system python3. pg8000 install targets the build dir either way.
PY="${PYTHON:-}"
if [ -z "$PY" ]; then
  if [ -x "$CORE/.venv/bin/python" ]; then PY="$CORE/.venv/bin/python"; else PY="python3"; fi
fi

# strategy-core modules shared with the backtest/CLI (single source of truth)
CORE_MODULES=(signals.py universe.py strategy.py build_signals.py)
# shared portfolio modules bundled into every python lambda
SHARED=(ledger.py prices.py events_source.py pushover.py portfolio.py)
# data seeds the universe/boost math needs at runtime
SEEDS=(annual_holdings.csv manual_events.csv)

build_zip() {
  local handler_module="$1" zip_name="$2"
  local dir="$BUILD/$zip_name"
  rm -rf "$dir" && mkdir -p "$dir/data"

  cp "$PORTFOLIO/$handler_module" "$dir/"
  for m in "${SHARED[@]}"; do cp "$PORTFOLIO/$m" "$dir/"; done
  for m in "${CORE_MODULES[@]}"; do cp "$CORE/$m" "$dir/"; done
  for s in "${SEEDS[@]}"; do cp "$CORE/data/$s" "$dir/data/"; done

  "$PY" -m pip install --quiet --target "$dir" pg8000 >/dev/null

  (cd "$dir" && zip -qr "$TF/$zip_name.zip" . -x '*.pyc' '*/__pycache__/*')
  echo "  packaged $zip_name.zip ($(du -h "$TF/$zip_name.zip" | cut -f1))"
}

echo "Packaging phase-2 python lambdas..."
build_zip daily_sweep.py daily-sweep
build_zip trade_emitter.py trade-emitter
echo "done."
