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
  { value: "trigger_date", label: "SIGNAL DATE" },
  { value: "event_date", label: "EVENT DATE" },
  { value: "ticker", label: "TICKER" },
] as const;

const LEVEL_LABELS: Record<number, string> = {
  0: "FEED",
  1: "FILING",
  2: "ENDORSEMENT",
  3: "CONVERGENCE",
};

const TRIGGER_ICONS: Record<string, string> = {
  endorsement: "\u{1F4E2}",
  stock_purchase: "\u{1F4B0}",
  stock_sell: "\u{1F4C9}",
  executive_order: "\u{1F4DC}",
  tariff_action: "\u{1F6A7}",
  calendar_event: "\u{1F4C5}",
  convergence: "\u{1F680}",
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
  }, [page, sort, order, search, ticker]);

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
    <div className="flex items-center justify-between">
      <button
        onClick={() => setPage((p) => Math.max(1, p - 1))}
        disabled={page <= 1}
        className="btn-retro"
      >
        {"<< PREV"}
      </button>
      <span style={{ color: "var(--text-muted)" }}>
        [ PAGE {pagination.page} OF {pagination.totalPages} ] ({pagination.total} signals)
      </span>
      <button
        onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
        disabled={page >= pagination.totalPages}
        className="btn-retro"
      >
        {"NEXT >>"}
      </button>
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      {/* Controls panel */}
      <div className="bevel p-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="flex flex-1 gap-2">
            <input
              type="text"
              value={tickerInput}
              onChange={(e) => setTickerInput(e.target.value.toUpperCase())}
              placeholder="$TICK"
              className="input-retro w-24"
            />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search signals..."
              className="input-retro flex-1"
            />
          </div>
          <div className="flex gap-2 items-center">
            <span style={{ color: "var(--text-muted)" }}>SORT:</span>
            <select
              value={sort}
              onChange={(e) => handleSortChange(e.target.value)}
              className="select-retro"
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
              className="btn-retro"
            >
              {order === "desc" ? "\u25BC" : "\u25B2"}
            </button>
          </div>
        </div>
      </div>

      {/* Top pagination */}
      {paginationControls}

      {/* Content */}
      {loading ? (
        <div className="bevel p-8 text-center">
          <p className="glow-green text-xl">
            LOADING SIGNALS<span className="blink">...</span>
          </p>
          <p className="text-sm mt-2" style={{ color: "var(--text-muted)" }}>
            Scanning feeds...
          </p>
        </div>
      ) : error ? (
        <div className="bevel p-8 text-center">
          <p className="glow-red text-xl">!!! ERROR !!!</p>
          <p className="mt-2" style={{ color: "var(--red-hot)" }}>{error}</p>
          <p className="text-sm mt-2" style={{ color: "var(--text-muted)" }}>
            Please try again later.
          </p>
        </div>
      ) : signals.length === 0 ? (
        <div className="bevel p-8 text-center">
          <p className="text-xl" style={{ color: "var(--gold)" }}>
            NO SIGNALS DETECTED
          </p>
          <div className="hr-retro my-3" />
          <p style={{ color: "var(--text-muted)" }}>
            {search || ticker
              ? "Your search returned 0 results. Try different keywords."
              : "No signals have been recorded yet."}
          </p>
          <p className="text-sm mt-3" style={{ color: "var(--text-muted)" }}>
            {"\u{1F6A7}"} UNDER CONSTRUCTION {"\u{1F6A7}"}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {signals.map((signal) => (
            <div key={signal.id} className="signal-card p-3">
              {/* Top row: badges and date */}
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="badge-ticker">
                    ${signal.ticker}
                  </span>
                  <span className="badge-trigger">
                    {TRIGGER_ICONS[signal.trigger] ?? "\u{1F4CB}"}{" "}
                    {signal.trigger.replace(/_/g, " ").toUpperCase()}
                  </span>
                  <span className={`badge-level badge-level-${Math.min(signal.level, 3)}`}>
                    L{signal.level} {LEVEL_LABELS[signal.level] ?? ""}
                  </span>
                </div>
                <span className="whitespace-nowrap text-sm" style={{ color: "var(--text-muted)" }}>
                  {formatDate(signal.triggerDate)}
                </span>
              </div>

              {/* Title */}
              <h3 className="mb-1" style={{ color: "var(--text-primary)" }}>
                {signal.title}
              </h3>

              {/* Details */}
              <p
                className="text-sm line-clamp-3"
                style={{ color: "var(--text-muted)" }}
              >
                {signal.details}
              </p>

              {/* Event date if different */}
              {signal.triggerEventDate && signal.triggerEventDate !== signal.triggerDate && (
                <p className="text-sm mt-2" style={{ color: "var(--cyan)" }}>
                  EVENT: {formatDate(signal.triggerEventDate)}
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Bottom pagination */}
      {paginationControls}
    </div>
  );
}
