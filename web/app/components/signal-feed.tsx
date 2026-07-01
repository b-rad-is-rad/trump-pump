"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import FeedIntro from "./feed-intro";

interface SourceEvent {
  type: string;
  date: string;
  summary: string;
  source: string;
  url: string | null;
  price: number | null;
  fileDate?: string | null;
}

interface PriceData {
  price: number;
  change: number;
  changePercent: number;
}

interface Signal {
  id: number;
  ticker: string;
  trigger: string;
  lastEventDate: string;
  title: string;
  details: string;
  level: number;
  sourceEventKeys: string | null;
  sourceEvents: SourceEvent[] | null;
  companyName: string | null;
  hasStock: boolean;
  netPosition: number | null;
  createdAt: string;
}

interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

const SORT_OPTIONS = [
  { value: "last_event_date", label: "Last Event" },
  { value: "ticker", label: "Ticker" },
  { value: "net_position", label: "Net Position" },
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
  stock_sell: "Stock Sale",
  endorsement: "Endorsement",
  visit: "Visit",
  macro_bullish: "Macro Event",
  catalyst: "Catalyst",
};

const EVENT_TYPE_ICONS: Record<string, string> = {
  stock_purchase: "\u25B2", // ▲
  stock_sell: "\u25BC",     // ▼
  endorsement: "\u2605",    // ★
  visit: "\u2302",          // ⌂
  macro_bullish: "\u2197",  // ↗
  catalyst: "\u26A1",       // ⚡
};

function formatDate(iso: string) {
  // Event/filing dates carry date-only (calendar) semantics and are stored as
  // UTC midnight, so render in UTC — otherwise viewers behind UTC see the
  // previous day (e.g. a Jul 1 endorsement showing as Jun 30).
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

// Trump's net position in whole dollars → "+$1.2M" / "-$500K".
function formatNetPosition(value: number): string {
  const sign = value >= 0 ? "+" : "-";
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}$${Math.round(abs / 1_000)}K`;
  return `${sign}$${abs}`;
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

function EventTimeline({ events, currentPrice }: { events: SourceEvent[]; currentPrice?: PriceData }) {
  // Sort events by date descending
  const sorted = [...events].sort((a, b) => b.date.localeCompare(a.date));

  // Calculate price change from earliest event to current price
  const eventsWithPrices = [...events]
    .filter((e) => e.price != null)
    .sort((a, b) => a.date.localeCompare(b.date));
  const earliestPrice = eventsWithPrices.length > 0 ? eventsWithPrices[0].price : null;
  const priceDelta =
    earliestPrice != null && currentPrice
      ? ((currentPrice.price - earliestPrice) / earliestPrice) * 100
      : null;

  return (
    <div
      className="flex flex-col gap-0 mt-3 pt-3"
      style={{ borderTop: "1px solid var(--border-subtle)" }}
    >
      <div className="flex items-center justify-between mb-2">
        <div
          className="font-data text-xs uppercase tracking-wider"
          style={{ color: "var(--text-dim)", fontSize: "10px" }}
        >
          Event History
        </div>
        {priceDelta != null && (
          <span
            className="font-data"
            style={{
              fontSize: "10px",
              color: priceDelta >= 0 ? "var(--green)" : "var(--red)",
            }}
          >
            {priceDelta >= 0 ? "+" : ""}{priceDelta.toFixed(1)}% since first event
          </span>
        )}
      </div>
      {sorted.map((event, i) => (
        <div
          key={i}
          className="flex items-start gap-3"
          style={{ padding: "6px 0", position: "relative" }}
        >
          {/* Timeline connector */}
          {i < sorted.length - 1 && (
            <div
              style={{
                position: "absolute",
                left: "9px",
                top: "22px",
                bottom: "-6px",
                width: "1px",
                background: "var(--border)",
              }}
            />
          )}
          {/* Icon dot */}
          <div
            className="flex items-center justify-center flex-shrink-0"
            style={{
              width: "20px",
              height: "20px",
              borderRadius: "50%",
              background: event.type === "stock_purchase"
                ? "rgba(46, 213, 115, 0.12)"
                : event.type === "stock_sell"
                ? "rgba(255, 71, 87, 0.12)"
                : event.type === "endorsement"
                ? "rgba(255, 107, 44, 0.12)"
                : event.type === "visit"
                ? "rgba(139, 92, 246, 0.12)"
                : event.type === "catalyst"
                ? "rgba(255, 165, 2, 0.12)"
                : "rgba(90, 90, 120, 0.12)",
              fontSize: "10px",
              color: event.type === "stock_purchase"
                ? "var(--green)"
                : event.type === "stock_sell"
                ? "var(--red)"
                : event.type === "endorsement"
                ? "var(--accent-orange-light)"
                : event.type === "visit"
                ? "var(--accent-purple-light)"
                : event.type === "catalyst"
                ? "var(--amber)"
                : "var(--text-secondary)",
              lineHeight: 1,
            }}
          >
            {EVENT_TYPE_ICONS[event.type] ?? "\u2022"}
          </div>
          {/* Content */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className="font-data"
                style={{
                  fontSize: "11px",
                  color: "var(--text-secondary)",
                  fontWeight: 600,
                }}
              >
                {formatDate(event.date)}
              </span>
              {event.fileDate && (
                <span
                  className="font-data"
                  style={{ fontSize: "10px", color: "var(--text-dim)" }}
                >
                  filed {formatDate(event.fileDate)}
                </span>
              )}
              <span
                className={`pill ${
                  event.type === "stock_purchase"
                    ? "pill-green"
                    : event.type === "stock_sell"
                    ? "pill-red"
                    : event.type === "endorsement"
                    ? "pill-orange"
                    : event.type === "visit"
                    ? "pill-purple"
                    : event.type === "catalyst"
                    ? "pill-amber"
                    : "pill-dim"
                }`}
                style={{
                  padding: "2px 8px",
                  fontSize: "9px",
                }}
              >
                {TRIGGER_LABELS[event.type] ?? event.type.replace(/_/g, " ")}
              </span>
              {event.price != null && (
                <span
                  className="font-data"
                  style={{ fontSize: "11px", color: "var(--text-dim)" }}
                >
                  <span style={{ color: "var(--text-primary)", fontWeight: 600 }}>
                    ${event.price.toFixed(2)}
                  </span>
                  {" "}@ event
                </span>
              )}
            </div>
            <p
              className="text-sm mt-1"
              style={{
                color: "var(--text-secondary)",
                lineHeight: "1.5",
              }}
            >
              {event.summary}
            </p>
            {event.url && (
              <a
                href={event.url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-data"
                style={{
                  fontSize: "10px",
                  color: "var(--accent-purple-light)",
                  textDecoration: "none",
                  marginTop: "3px",
                  display: "inline-block",
                  transition: "color 0.15s",
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.color = "var(--accent-orange-light)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.color = "var(--accent-purple-light)";
                }}
              >
                Source ↗
              </a>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function SignalFeed() {
  const [signals, setSignals] = useState<Signal[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [collapsedIds, setCollapsedIds] = useState<Set<number>>(new Set());

  // Seed initial filter/sort state from the URL so links are shareable and
  // deep-linkable (e.g. /feed?sort=net_position&order=asc&ticker=MU). Read once
  // on mount; thereafter state is the source of truth and syncs back to the URL.
  const searchParams = useSearchParams();
  const initialPage = parseInt(searchParams.get("page") ?? "1", 10);

  const [page, setPage] = useState(Number.isFinite(initialPage) && initialPage > 0 ? initialPage : 1);
  const [sort, setSort] = useState(searchParams.get("sort") ?? "last_event_date");
  const [order, setOrder] = useState<"desc" | "asc">(searchParams.get("order") === "asc" ? "asc" : "desc");
  const [searchInput, setSearchInput] = useState(searchParams.get("q") ?? "");
  const [tickerInput, setTickerInput] = useState(searchParams.get("ticker") ?? "");
  const [level, setLevel] = useState(searchParams.get("level") ?? "");
  const [hasStock, setHasStock] = useState(searchParams.get("has_stock") === "true");
  const [hasEndorsement, setHasEndorsement] = useState(searchParams.get("has_endorsement") === "true");
  const [hideSpy, setHideSpy] = useState(searchParams.get("hide_spy") !== "false");

  const search = useDebounce(searchInput, 300);
  const ticker = useDebounce(tickerInput, 300);

  // Reflect committed state in the URL (native History API — no server round
  // trip, integrates with useSearchParams). Defaults are omitted for clean URLs.
  useEffect(() => {
    const params = new URLSearchParams();
    if (search) params.set("q", search);
    if (ticker) params.set("ticker", ticker);
    if (level) params.set("level", level);
    if (sort !== "last_event_date") params.set("sort", sort);
    if (order !== "desc") params.set("order", order);
    if (page > 1) params.set("page", String(page));
    if (hasStock) params.set("has_stock", "true");
    if (hasEndorsement) params.set("has_endorsement", "true");
    if (!hideSpy) params.set("hide_spy", "false");
    const qs = params.toString();
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
  }, [search, ticker, level, sort, order, page, hasStock, hasEndorsement, hideSpy]);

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
    if (hasStock) params.set("has_stock", "true");
    if (hasEndorsement) params.set("has_endorsement", "true");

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
  }, [page, sort, order, search, ticker, level, hasStock, hasEndorsement]);

  useEffect(() => {
    fetchSignals();
  }, [fetchSignals]);

  // Fetch current prices for visible tickers
  const [prices, setPrices] = useState<Record<string, PriceData>>({});

  useEffect(() => {
    if (signals.length === 0) return;

    const tickers = [...new Set(signals.map((s) => s.ticker))];
    fetch(`/api/prices?tickers=${tickers.join(",")}`)
      .then((res) => (res.ok ? res.json() : {}))
      .then((data) => setPrices(data))
      .catch(() => {});
  }, [signals]);

  function toggleOrder() {
    setOrder((o) => (o === "desc" ? "asc" : "desc"));
    setPage(1);
  }

  function handleSortChange(value: string) {
    setSort(value);
    setPage(1);
  }

  function toggleCollapsed(id: number) {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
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
      <span className="flex items-center gap-2">
        {page > 1 && (
          <button
            className="btn-ghost font-data"
            onClick={() => setPage(1)}
            style={{ padding: "4px 8px", fontSize: "11px" }}
          >
            First
          </button>
        )}
        <span
          className="font-data text-xs"
          style={{ color: "var(--text-dim)" }}
        >
          {pagination.page} / {pagination.totalPages}
          <span style={{ marginLeft: "8px", color: "var(--text-muted)" }}>
            ({pagination.total})
          </span>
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
          <div className="flex flex-col gap-3">
            {/* Row 1: Search */}
            <div className="flex gap-2">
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
            {/* Row 2: Filters */}
            <div className="flex flex-wrap gap-2 items-center">
              <select
                value={level}
                onChange={(e) => { setLevel(e.target.value); setPage(1); }}
                className="input-field"
                style={{
                  cursor: "pointer",
                  fontSize: "12px",
                  width: "78px",
                  textAlignLast: "center",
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
                onClick={() => { setHasStock(!hasStock); setPage(1); }}
                className="input-field"
                title="Filter signals where Trump holds stock"
                style={{
                  cursor: "pointer",
                  fontSize: "12px",
                  color: hasStock ? "var(--accent-orange)" : "var(--text-secondary)",
                  borderColor: hasStock ? "var(--accent-orange)" : undefined,
                  background: hasStock ? "rgba(255, 107, 44, 0.08)" : undefined,
                }}
              >
                Has Trades?
              </button>
              <button
                onClick={() => { setHasEndorsement(!hasEndorsement); setPage(1); }}
                className="input-field"
                title="Filter signals with endorsements"
                style={{
                  cursor: "pointer",
                  fontSize: "12px",
                  color: hasEndorsement ? "var(--accent-orange)" : "var(--text-secondary)",
                  borderColor: hasEndorsement ? "var(--accent-orange)" : undefined,
                  background: hasEndorsement ? "rgba(255, 107, 44, 0.08)" : undefined,
                }}
              >
                Endorsed?
              </button>
              <button
                onClick={() => { setHideSpy(!hideSpy); setPage(1); }}
                className="input-field"
                title="Hide SPY macro events"
                style={{
                  cursor: "pointer",
                  fontSize: "12px",
                  color: hideSpy ? "var(--accent-orange)" : "var(--text-secondary)",
                  borderColor: hideSpy ? "var(--accent-orange)" : undefined,
                  background: hideSpy ? "rgba(255, 107, 44, 0.08)" : undefined,
                }}
              >
                Hide SPY
              </button>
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
              <button
                onClick={() => {
                  setSearchInput("");
                  setTickerInput("");
                  setLevel("");
                  setHasStock(false);
                  setHasEndorsement(false);
                  setHideSpy(true);
                  setSort("last_event_date");
                  setOrder("desc");
                  setPage(1);
                }}
                title="Reset filters"
                className="btn-ghost font-data"
                style={{
                  padding: "8px 12px",
                  fontSize: "12px",
                  color: "var(--text-dim)",
                  visibility: (searchInput || tickerInput || level || hasStock || hasEndorsement || !hideSpy || sort !== "last_event_date" || order !== "desc") ? "visible" : "hidden",
                }}
              >
                ✕
              </button>
            </div>
          </div>
        </div>
      </div>

      <FeedIntro />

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
          {signals.filter((s) => !hideSpy || s.ticker !== "SPY").map((signal) => {
            const hasEvents = signal.sourceEvents && signal.sourceEvents.length > 0;
            const isExpanded = !collapsedIds.has(signal.id);

            return (
              <div key={signal.id} className={`signal-card-wrap fade-up${signal.level === 3 ? " signal-l3" : signal.level >= 4 ? " signal-l4" : ""}`}>
                <div className="signal-card" style={{ padding: "16px 16px 16px 20px" }}>
                  {/* Header row */}
                  <div className="flex items-center gap-3 mb-2 flex-wrap">
                    {/* Ticker */}
                    <span
                      className="font-display text-2xl tracking-tight"
                      style={{ color: "var(--accent-orange)" }}
                    >
                      {signal.ticker}
                    </span>

                    {/* Company name */}
                    {signal.companyName && (
                      <span
                        className="text-sm"
                        style={{ color: "var(--text-dim)", fontWeight: 400 }}
                      >
                        {signal.companyName}
                      </span>
                    )}

                    {/* Level badge */}
                    <span
                      className={`pill ${LEVEL_PILL[signal.level] ?? "pill-dim"}`}
                      style={{ padding: "3px 12px", fontSize: "12px", fontWeight: 700 }}
                    >
                      L{signal.level}
                    </span>

                    {/* Event count badge */}
                    {hasEvents && (
                      <span
                        className="font-data"
                        style={{
                          fontSize: "10px",
                          color: "var(--text-dim)",
                        }}
                      >
                        {signal.sourceEvents!.length} event{signal.sourceEvents!.length !== 1 ? "s" : ""}
                      </span>
                    )}

                    {/* Net position */}
                    {signal.netPosition != null && signal.netPosition !== 0 && (
                      <span
                        className="font-data"
                        title="Trump's net disclosed position (purchases − sales)"
                        style={{ fontSize: "11px", display: "flex", alignItems: "center", gap: "4px" }}
                      >
                        <span style={{ fontSize: "10px", color: "var(--text-dim)" }}>Net</span>
                        <span
                          style={{
                            fontWeight: 600,
                            color: signal.netPosition >= 0 ? "var(--green)" : "var(--red)",
                          }}
                        >
                          {formatNetPosition(signal.netPosition)}
                        </span>
                      </span>
                    )}

                    {/* Price + Date */}
                    <div className="flex items-center gap-3 ml-auto">
                      {prices[signal.ticker] && (
                        <span className="font-data text-xs" style={{ display: "flex", alignItems: "center", gap: "10px", cursor: "default" }}>
                          <span style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                            <span style={{ fontSize: "10px", color: "var(--text-dim)" }}>Current Price</span>
                            <span style={{ color: "var(--text-primary)", fontWeight: 600 }}>
                              ${prices[signal.ticker].price.toFixed(2)}
                            </span>
                          </span>
                          <span style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                            <span style={{ fontSize: "10px", color: "var(--text-dim)" }}>Day &#916;</span>
                            <span
                              style={{
                                color: prices[signal.ticker].change >= 0
                                  ? "var(--green)"
                                  : "var(--red)",
                                fontSize: "11px",
                              }}
                            >
                              {prices[signal.ticker].change >= 0 ? "+" : ""}
                              {prices[signal.ticker].changePercent.toFixed(2)}%
                            </span>
                          </span>
                        </span>
                      )}
                      <span
                        className="font-data text-xs"
                        style={{ color: "var(--text-dim)" }}
                      >
                        {formatDate(signal.lastEventDate)}
                      </span>
                    </div>
                  </div>

                  {/* Details summary */}
                  {!isExpanded && (
                    <p
                      className="text-sm line-clamp-2"
                      style={{ color: "var(--text-secondary)", lineHeight: "1.6" }}
                    >
                      {signal.details}
                    </p>
                  )}

                  {/* Expanded event timeline */}
                  {isExpanded && hasEvents && (
                    <EventTimeline events={signal.sourceEvents!} currentPrice={prices[signal.ticker]} />
                  )}

                  {/* Expand/collapse toggle */}
                  {hasEvents && (
                    <button
                      onClick={() => toggleCollapsed(signal.id)}
                      className="font-data"
                      style={{
                        background: "none",
                        border: "none",
                        cursor: "pointer",
                        fontSize: "11px",
                        color: "var(--accent-purple-light)",
                        padding: "6px 0 0",
                        transition: "color 0.15s",
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.color = "var(--accent-orange-light)";
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.color = "var(--accent-purple-light)";
                      }}
                    >
                      {isExpanded ? "\u25B4 Hide events" : "\u25BE View events"}
                    </button>
                  )}

                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Bottom pagination */}
      {paginationControls}
    </div>
  );
}
