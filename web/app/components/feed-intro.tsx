const LEVELS = [
  { label: "L1", pill: "pill-dim", desc: "A single signal on a ticker" },
  { label: "L2", pill: "pill-orange", desc: "Signals starting to stack up" },
  { label: "L3", pill: "pill-purple", desc: "Multiple signals converging" },
  { label: "L4", pill: "pill-green", desc: "Full convergence — trade + endorsement + catalyst aligned" },
];

const EVENT_TYPES = [
  { icon: "▲", label: "Stock purchase" },
  { icon: "▼", label: "Stock sale" },
  { icon: "★", label: "Endorsement" },
  { icon: "⌂", label: "Visit" },
  { icon: "↗", label: "Macro event" },
  { icon: "⚡", label: "Catalyst" },
];

export default function FeedIntro() {
  return (
    <details
      open
      className="fade-up"
      style={{
        marginBottom: "24px",
        background: "var(--bg-surface)",
        border: "1px solid var(--border-subtle)",
        borderRadius: "10px",
      }}
    >
      <summary
        className="text-sm"
        style={{
          cursor: "pointer",
          listStyle: "none",
          padding: "14px 18px",
          color: "var(--text-secondary)",
          fontWeight: 500,
          userSelect: "none",
        }}
      >
        How to read this feed
      </summary>

      <div style={{ padding: "0 18px 18px", borderTop: "1px solid var(--border-subtle)" }}>
        <p
          className="text-sm"
          style={{ color: "var(--text-secondary)", lineHeight: 1.7, margin: "14px 0 18px" }}
        >
          Pump Watch tracks every stock Trump touches — his public endorsements,
          disclosed trades, visits, and the policy catalysts that follow —
          grouped by ticker and scored by how strongly those signals converge.
          Each card shows the ticker&apos;s event history, Trump&apos;s net
          position, and how the price has moved since the first signal fired.
        </p>

        {/* Signal levels */}
        <div className="mb-4">
          <div
            className="font-data uppercase tracking-wider mb-3"
            style={{ color: "var(--text-dim)", fontSize: "10px" }}
          >
            Signal levels
          </div>
          <div className="flex flex-col gap-2">
            {LEVELS.map((lvl) => (
              <div key={lvl.label} className="flex items-center gap-3">
                <span
                  className={`pill ${lvl.pill}`}
                  style={{ padding: "3px 12px", fontSize: "11px", fontWeight: 700, minWidth: "44px", justifyContent: "center" }}
                >
                  {lvl.label}
                </span>
                <span className="text-sm" style={{ color: "var(--text-secondary)" }}>
                  {lvl.desc}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Event types */}
        <div className="mb-4">
          <div
            className="font-data uppercase tracking-wider mb-3"
            style={{ color: "var(--text-dim)", fontSize: "10px" }}
          >
            Event types
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {EVENT_TYPES.map((ev) => (
              <div key={ev.label} className="flex items-center gap-2">
                <span style={{ color: "var(--accent-orange)", fontSize: "12px", width: "14px", textAlign: "center" }}>
                  {ev.icon}
                </span>
                <span className="text-sm" style={{ color: "var(--text-secondary)" }}>
                  {ev.label}
                </span>
              </div>
            ))}
          </div>
        </div>

        <p
          className="text-sm"
          style={{ color: "var(--text-secondary)", lineHeight: 1.7, marginBottom: "12px" }}
        >
          Use the controls below to search or filter by ticker, level, or event
          type, and sort by most recent event, ticker, or Trump&apos;s net
          position. Filters sync to the URL, so any view you land on is
          shareable.
        </p>

        <p className="text-sm" style={{ color: "var(--text-dim)", lineHeight: 1.7, margin: 0 }}>
          The feed is free to browse.{" "}
          <a href="/pricing" className="nav-link" style={{ color: "var(--accent-orange)" }}>
            Subscribe
          </a>{" "}
          to get real-time push and email alerts the moment a new signal fires.
        </p>
      </div>
    </details>
  );
}
