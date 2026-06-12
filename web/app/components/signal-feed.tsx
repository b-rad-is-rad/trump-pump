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

const LEVEL_LABELS: Record<number, string> = {
  0: "Feed",
  1: "Filing",
  2: "Endorsement",
  3: "Convergence",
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

  // Reset to page 1 when filters change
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
    <div className="flex items-center justify-between text-sm">
      <button
        onClick={() => setPage((p) => Math.max(1, p - 1))}
        disabled={page <= 1}
        className="px-3 py-1.5 rounded border border-gray-300 dark:border-gray-600 disabled:opacity-30 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
      >
        Previous
      </button>
      <span className="text-gray-500 dark:text-gray-400">
        Page {pagination.page} of {pagination.totalPages} ({pagination.total} signals)
      </span>
      <button
        onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
        disabled={page >= pagination.totalPages}
        className="px-3 py-1.5 rounded border border-gray-300 dark:border-gray-600 disabled:opacity-30 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
      >
        Next
      </button>
    </div>
  );

  return (
    <div className="w-full max-w-3xl mx-auto flex flex-col gap-4">
      {/* Controls */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex flex-1 gap-2">
          <input
            type="text"
            value={tickerInput}
            onChange={(e) => setTickerInput(e.target.value.toUpperCase())}
            placeholder="Ticker"
            className="w-20 px-3 py-1.5 rounded border border-gray-300 dark:border-gray-600 bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search signals..."
            className="flex-1 px-3 py-1.5 rounded border border-gray-300 dark:border-gray-600 bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <div className="flex gap-2 items-center">
          <select
            value={sort}
            onChange={(e) => handleSortChange(e.target.value)}
            className="px-3 py-1.5 rounded border border-gray-300 dark:border-gray-600 bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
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
            className="px-2 py-1.5 rounded border border-gray-300 dark:border-gray-600 text-sm hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
          >
            {order === "desc" ? "\u2193" : "\u2191"}
          </button>
        </div>
      </div>

      {/* Top pagination */}
      {paginationControls}

      {/* Content */}
      {loading ? (
        <div className="text-center py-12 text-gray-500 dark:text-gray-400">Loading...</div>
      ) : error ? (
        <div className="text-center py-12 text-red-500">{error}</div>
      ) : signals.length === 0 ? (
        <div className="text-center py-12 text-gray-500 dark:text-gray-400">
          <p className="text-lg font-medium">No signals</p>
          <p className="text-sm mt-1">
            {search || ticker ? "No results for that filter." : "No signals have been recorded yet."}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {signals.map((signal) => (
            <div
              key={signal.id}
              className="border border-gray-200 dark:border-gray-700 rounded-lg p-4"
            >
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-900 text-blue-800 dark:text-blue-200 text-xs font-semibold">
                    {signal.ticker}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 text-xs">
                    {signal.trigger.replace(/_/g, " ")}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 text-xs">
                    L{signal.level} {LEVEL_LABELS[signal.level] ?? ""}
                  </span>
                </div>
                <span className="text-xs text-gray-400 whitespace-nowrap">
                  {formatDate(signal.triggerDate)}
                </span>
              </div>
              <h3 className="font-medium text-sm mb-1">{signal.title}</h3>
              <p className="text-sm text-gray-600 dark:text-gray-400 line-clamp-3">
                {signal.details}
              </p>
              {signal.triggerEventDate && signal.triggerEventDate !== signal.triggerDate && (
                <p className="text-xs text-gray-400 mt-2">
                  Event date: {formatDate(signal.triggerEventDate)}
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
