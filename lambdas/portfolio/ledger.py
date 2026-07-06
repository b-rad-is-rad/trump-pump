"""Neon ledger access (pg8000, pure-Python — Lambda-friendly, no binary deps).

Replaces phase-1's live/fills.csv + settings.json. Positions and cash derive
from the live_fills table; audit rows go to live_runs/live_targets/live_orders.

Connection string comes from SSM /trump-pump/neon-database-url (same param the
TS lambdas use). A DATABASE_URL env var overrides it (for local/dry runs).
"""

import os
import ssl
from datetime import datetime, timezone
from urllib.parse import unquote, urlparse

import pg8000.native

_SSL = ssl.create_default_context()


def _connect(database_url: str) -> pg8000.native.Connection:
    u = urlparse(database_url)
    return pg8000.native.Connection(
        user=unquote(u.username or ""),
        password=unquote(u.password or ""),
        host=u.hostname,
        port=u.port or 5432,
        database=(u.path or "/").lstrip("/").split("?")[0],
        ssl_context=_SSL,
    )


class Ledger:
    def __init__(self, database_url: str, portfolio: str = "live"):
        self.con = _connect(database_url)
        self.portfolio = portfolio

    def close(self) -> None:
        self.con.close()

    # --- settings ---

    def settings(self) -> dict:
        rows = self.con.run(
            "SELECT starting_cash, cash_buffer, config_version "
            "FROM live_settings WHERE portfolio = :p",
            p=self.portfolio,
        )
        if not rows:
            raise RuntimeError(
                f"No live_settings row for portfolio '{self.portfolio}' — run migrate.py first"
            )
        return {"starting_cash": rows[0][0], "cash_buffer": rows[0][1], "config_version": rows[0][2]}

    # --- positions / cash from fills ---

    def positions_and_cash(self) -> tuple[dict[str, float], float]:
        starting = self.settings()["starting_cash"]
        rows = self.con.run(
            "SELECT ticker, side, shares, dollars FROM live_fills "
            "WHERE portfolio = :p ORDER BY logged_at, id",
            p=self.portfolio,
        )
        positions: dict[str, float] = {}
        cash = float(starting)
        for ticker, side, shares, dollars in rows:
            if side == "buy":
                positions[ticker] = positions.get(ticker, 0.0) + shares
                cash -= dollars
            else:
                positions[ticker] = positions.get(ticker, 0.0) - shares
                cash += dollars
        return {t: s for t, s in positions.items() if s > 1e-9}, cash

    def cost_basis(self) -> dict[str, float]:
        """Open-position cost basis, average-cost (sells reduce proportionally)."""
        rows = self.con.run(
            "SELECT ticker, side, shares, dollars FROM live_fills "
            "WHERE portfolio = :p ORDER BY logged_at, id",
            p=self.portfolio,
        )
        shares: dict[str, float] = {}
        basis: dict[str, float] = {}
        for ticker, side, qty, dollars in rows:
            if side == "buy":
                shares[ticker] = shares.get(ticker, 0.0) + qty
                basis[ticker] = basis.get(ticker, 0.0) + dollars
            elif shares.get(ticker, 0.0) > 1e-9:
                frac = min(qty / shares[ticker], 1.0)
                basis[ticker] = basis.get(ticker, 0.0) * (1 - frac)
                shares[ticker] -= qty
        return basis

    def append_fill(
        self, ticker: str, side: str, shares: float, price: float, source: str
    ) -> None:
        self.con.run(
            "INSERT INTO live_fills (portfolio, ticker, side, shares, price, dollars, source) "
            "VALUES (:p, :t, :s, :sh, :pr, :d, :src)",
            p=self.portfolio, t=ticker, s=side, sh=shares, pr=price,
            d=shares * price, src=source,
        )

    # --- audit trail ---

    def record_run(
        self,
        run_type: str,
        as_of: str,
        equity: float,
        cash: float,
        config_version: str,
        targets: list[dict],
        orders: list[dict],
        note: str | None = None,
    ) -> int:
        """Persist one generation of a ticket: the run header, the full intended
        target vector, and the emitted orders. Server-side generated_at."""
        run_id = self.con.run(
            "INSERT INTO live_runs "
            "(portfolio, run_type, as_of_date, equity, cash, config_version, note) "
            "VALUES (:p, :rt, :d, :eq, :cash, :cv, :note) RETURNING id",
            p=self.portfolio, rt=run_type, d=as_of, eq=equity, cash=cash,
            cv=config_version, note=note,
        )[0][0]
        for t in targets:
            self.con.run(
                "INSERT INTO live_targets "
                "(run_id, ticker, weight, target_dollars, base_score, boost) "
                "VALUES (:r, :t, :w, :td, :bs, :b)",
                r=run_id, t=t["ticker"], w=t["weight"], td=t["target_dollars"],
                bs=t.get("base_score"), b=t.get("boost"),
            )
        for o in orders:
            self.con.run(
                "INSERT INTO live_orders "
                "(run_id, ticker, side, shares, est_dollars, trigger, ref_price) "
                "VALUES (:r, :t, :s, :sh, :ed, :tr, :rp)",
                r=run_id, t=o["ticker"], s=o["side"], sh=o["shares"],
                ed=o["est_dollars"], tr=o["trigger"], rp=o["ref_price"],
            )
        return run_id
