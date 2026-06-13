"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface Signal {
  id: number;
  ticker: string;
  trigger: string;
  triggerDate: string;
  triggerEventDate: string;
  title: string;
  details: string;
  level: number;
  sourceEventKeys: string | null;
  createdAt: string;
}

interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

const SORT_OPTIONS = [
  { value: "trigger_date", label: "Signal Date" },
  { value: "event_date", label: "Event Date" },
  { value: "ticker", label: "Ticker" },
] as const;

const LEVEL_PILL: Record<number, string> = {
  1: "pill-dim",
  2: "pill-orange",
  3: "pill-purple",
  4: "pill-green",
};

const TRIGGER_LABELS: Record<string, string> = {
  convergence: "Convergence",
  stock_purchase: "Stock Purchase",
  endorsement: "Endorsement",
  visit: "Visit",
  macro_bullish: "Macro Bullish",
};

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function useDebounce<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    timer.current = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer.current);
  }, [value, delay]);

  return debounced;
}

export default function SignalFeed() {
  const [signals, setSignals] = useState<Signal[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [page, setPage] = useState(1);
  const [sort, setSort] = useState("trigger_date");
  const [order, setOrder] = useState<"desc" | "asc">("desc");
  const [searchInput, setSearchInput] = useState("");
  const [tickerInput, setTickerInput] = useState("");
  const [level, setLevel] = useState("");

  const search = useDebounce(searchInput, 300);
  const ticker = useDebounce(tickerInput, 300);

  const prevSearch = useRef(search);
  const prevTicker = useRef(ticker);
  useEffect(() => {
    if (search !== prevSearch.current || ticker !== prevTicker.current) {
      setPage(1);
      prevSearch.current = search;
      prevTicker.current = ticker;
    }
  }, [search, ticker]);

  const fetchSignals = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      page: String(page),
      limit: "20",
      sort,
      order,
    });
    if (search) params.set("q", search);
    if (ticker) params.set("ticker", ticker);
    if (level) params.set("level", level);

    try {
      const res = await fetch(`/api/signals?${params}`);
      if (!res.ok) throw new Error("Failed to fetch signals");
      const json = await res.json();
      setSignals(json.data);
      setPagination(json.pagination);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }, [page, sort, order, search, ticker, level]);

  useEffect(() => {
    fetchSignals();
  }, [fetchSignals]);

  function toggleOrder() {
    setOrder((o) => (o === "desc" ? "asc" : "desc"));
    setPage(1);
  }

  function handleSortChange(value: string) {
    setSort(value);
    setPage(1);
  }

  const paginationControls = pagination && pagination.totalPages > 1 && (
    <div className="flex items-center justify-between py-2">
      <button
        onClick={() => setPage((p) => Math.max(1, p - 1))}
        disabled={page <= 1}
        className="btn-ghost"
        style={{ padding: "6px 16px", fontSize: "12px" }}
      >
        Previous
      </button>
      <span
        className="font-data text-xs"
        style={{ color: "var(--text-dim)" }}
      >
        {pagination.page} / {pagination.totalPages}
        <span style={{ marginLeft: "8px", color: "var(--text-muted)" }}>
          ({pagination.total})
        </span>
      </span>
      <button
        onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
        disabled={page >= pagination.totalPages}
        className="btn-ghost"
        style={{ padding: "6px 16px", fontSize: "12px" }}
      >
        Next
      </button>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Controls bar */}
      <div
        className="gradient-border fade-up"
        style={{ borderRadius: "12px" }}
      >
        <div style={{ padding: "16px" }}>
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex flex-1 gap-2">
              <input
                type="text"
                value={tickerInput}
                onChange={(e) => setTickerInput(e.target.value.toUpperCase())}
                placeholder="TICKER"
                className="input-field font-data"
                style={{
                  width: "90px",
                  fontSize: "13px",
                  letterSpacing: "0.05em",
                  color: "var(--accent-orange)",
                }}
              />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search signals..."
                className="input-field flex-1"
              />
            </div>
            <div className="flex gap-2 items-center">
              <select
                value={level}
                onChange={(e) => { setLevel(e.target.value); setPage(1); }}
                className="input-field"
                style={{
                  cursor: "pointer",
                  fontSize: "12px",
                  width: "70px",
                  color: level ? "var(--accent-orange)" : "var(--text-secondary)",
                }}
              >
                <option value="">Level</option>
                <option value="1">L1</option>
                <option value="2">L2</option>
                <option value="3">L3</option>
                <option value="4">L4</option>
              </select>
              <select
                value={sort}
                onChange={(e) => handleSortChange(e.target.value)}
                className="input-field"
                style={{
                  cursor: "pointer",
                  fontSize: "12px",
                  color: "var(--text-secondary)",
                }}
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <button
                onClick={toggleOrder}
                title={order === "desc" ? "Descending" : "Ascending"}
                className="btn-ghost font-data"
                style={{
                  padding: "8px 12px",
                  fontSize: "14px",
                  color: order === "desc" ? "var(--accent-orange)" : "var(--accent-purple)",
                }}
              >
                {order === "desc" ? "\u2193" : "\u2191"}
              </button>
              {(searchInput || tickerInput || level || sort !== "trigger_date" || order !== "desc") && (
                <button
                  onClick={() => {
                    setSearchInput("");
                    setTickerInput("");
                    setLevel("");
                    setSort("trigger_date");
                    setOrder("desc");
                    setPage(1);
                  }}
                  title="Reset filters"
                  className="btn-ghost font-data"
                  style={{
                    padding: "8px 12px",
                    fontSize: "12px",
                    color: "var(--text-dim)",
                  }}
                >
                  ✕
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Top pagination */}
      {paginationControls}

      {/* Signal list */}
      {loading ? (
        <div className="fade-up" style={{ padding: "60px 0", textAlign: "center" }}>
          <div
            style={{
              width: "32px",
              height: "32px",
              margin: "0 auto 16px",
              borderRadius: "50%",
              background: "var(--gradient-main)",
              animation: "pulse-glow 1.5s ease-in-out infinite",
            }}
          />
          <p
            className="font-data text-xs uppercase tracking-widest"
            style={{ color: "var(--text-dim)" }}
          >
            Loading signals
          </p>
        </div>
      ) : error ? (
        <div className="fade-up" style={{ padding: "60px 0", textAlign: "center" }}>
          <p className="font-display text-2xl mb-2" style={{ color: "var(--red)" }}>
            Error
          </p>
          <p className="text-sm" style={{ color: "var(--text-dim)" }}>{error}</p>
        </div>
      ) : signals.length === 0 ? (
        <div className="fade-up" style={{ padding: "60px 0", textAlign: "center" }}>
          <p className="font-display text-3xl gradient-text mb-3">
            No Signals
          </p>
          <p className="text-sm" style={{ color: "var(--text-dim)" }}>
            {search || ticker
              ? "No results match your filter."
              : "No signals have been recorded yet."}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3 stagger">
          {signals.map((signal) => (
            <div key={signal.id} className="signal-card-wrap fade-up">
            <div className="signal-card" style={{ padding: "16px 16px 16px 20px" }}>
              {/* Header row */}
              <div className="flex items-center gap-3 mb-3 flex-wrap">
                {/* Ticker */}
                <span
                  className="font-display text-xl tracking-tight"
                  style={{ color: "var(--accent-orange)" }}
                >
                  {signal.ticker}
                </span>

                {/* Level badge */}
                <span className={`pill ${LEVEL_PILL[signal.level] ?? "pill-dim"}`}>
                  L{signal.level}
                </span>

                {/* Trigger type */}
                <span className="pill pill-dim">
                  {TRIGGER_LABELS[signal.trigger] ?? signal.trigger.replace(/_/g, " ")}
                </span>

                {/* Date */}
                <span
                  className="font-data text-xs ml-auto"
                  style={{ color: "var(--text-dim)" }}
                >
                  {formatDate(signal.triggerDate)}
                </span>
              </div>

              {/* Title */}
              <h3
                className="text-sm font-medium mb-2"
                style={{ color: "var(--text-primary)", lineHeight: "1.5" }}
              >
                {signal.title}
              </h3>

              {/* Details */}
              <p
                className="text-sm line-clamp-2"
                style={{ color: "var(--text-secondary)", lineHeight: "1.6" }}
              >
                {signal.details}
              </p>

              {/* Event date if different from trigger */}
              {signal.triggerEventDate && signal.triggerEventDate !== signal.triggerDate && (
                <div
                  className="flex items-center gap-2 mt-3 pt-3"
                  style={{ borderTop: "1px solid var(--border-subtle)" }}
                >
                  <span
                    className="font-data text-xs"
                    style={{ color: "var(--accent-purple-light)" }}
                  >
                    Event {formatDate(signal.triggerEventDate)}
                  </span>
                </div>
              )}
            </div>
            </div>
          ))}
        </div>
      )}

      {/* Bottom pagination */}
      {paginationControls}
    </div>
  );
}
