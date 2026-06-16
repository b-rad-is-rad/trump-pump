import { Show } from "@clerk/nextjs";
import PricingCard from "./components/pricing-card";
import { RedirectToFeed } from "./components/redirect-to-feed";

const EXAMPLE_SIGNALS = [
  {
    ticker: "DELL",
    company: "Dell Technologies",
    level: 1,
    trigger: "Stock Purchase",
    date: "Feb 9, 2026",
    details: "Trump purchased $3.0M+ of DELL stock at $126.01 per share.",
    price: "$126.01",
    levelClass: "",
  },
  {
    ticker: "DELL",
    company: "Dell Technologies",
    level: 2,
    trigger: "Endorsement",
    date: "Feb 18, 2026",
    details: "Second signal \u2014 Trump told rally crowd to go out and buy a Dell computer. Upgraded from L1.",
    price: "$131.42",
    levelClass: "",
  },
  {
    ticker: "DELL",
    company: "Dell Technologies",
    level: 3,
    trigger: "Endorsement",
    date: "May 7, 2026",
    details: "Third signal added \u2014 Trump again endorsed Dell at White House Mothers Day event. Stock purchase + 2 endorsements.",
    price: "$235.26",
    levelClass: "signal-l3",
  },
  {
    ticker: "DELL",
    company: "Dell Technologies",
    level: 4,
    trigger: "Convergence",
    date: "May 26, 2026",
    details: "4 signals converged: $3M stock purchase, two endorsements, and a $9.7B Pentagon contract.",
    price: "$305.08",
    priceChange: "+142.1%",
    levelClass: "signal-l4",
  },
];

const LEVEL_PILL: Record<number, string> = {
  1: "pill-dim",
  2: "pill-orange",
  3: "pill-purple",
  4: "pill-green",
};

const TRIGGER_PILL: Record<string, string> = {
  Convergence: "pill-dim",
  Endorsement: "pill-orange",
  "Stock Purchase": "pill-green",
  Catalyst: "pill-amber",
};

function ExampleFeed() {
  return (
    <div>
      <div className="flex flex-col gap-3 stagger text-left">
        {EXAMPLE_SIGNALS.map((signal, i) => (
          <div key={i} className={`signal-card-wrap fade-up${signal.levelClass ? ` ${signal.levelClass}` : ""}`}>
            <div className="signal-card" style={{ padding: "14px 14px 14px 18px" }}>
              {/* Header row */}
              <div className="flex items-center gap-3 mb-1 flex-wrap">
                <span
                  className="font-display text-xl tracking-tight"
                  style={{ color: "var(--accent-orange)" }}
                >
                  {signal.ticker}
                </span>
                <span className="text-xs" style={{ color: "var(--text-dim)", fontWeight: 400 }}>
                  {signal.company}
                </span>
                <span
                  className={`pill ${LEVEL_PILL[signal.level] ?? "pill-dim"}`}
                  style={{ padding: "2px 10px", fontSize: "11px", fontWeight: 700 }}
                >
                  L{signal.level}
                </span>
                <span
                  className={`pill ${TRIGGER_PILL[signal.trigger] ?? "pill-dim"}`}
                  style={{ padding: "2px 10px", fontSize: "10px" }}
                >
                  {signal.trigger}
                </span>
                <span className="flex items-center gap-2 ml-auto">
                  {signal.price && (
                    <span
                      className="font-data text-xs"
                      style={{ color: "var(--text-primary)", fontWeight: 600 }}
                    >
                      {signal.price}
                      {signal.priceChange && (
                        <span style={{ color: "var(--green)", marginLeft: "4px", fontSize: "10px" }}>
                          {signal.priceChange}
                        </span>
                      )}
                    </span>
                  )}
                  <span
                    className="font-data text-xs"
                    style={{ color: "var(--text-dim)" }}
                  >
                    {signal.date}
                  </span>
                </span>
              </div>
              {/* Details */}
              <p
                className="text-sm"
                style={{ color: "var(--text-secondary)", lineHeight: "1.6" }}
              >
                {signal.details}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <div className="flex flex-col flex-1">
      <div
        style={{ maxWidth: "640px" }}
        className="mx-auto w-full px-6 py-8 md:py-12"
      >
        <Show when="signed-out">
          <div className="flex flex-col items-center justify-center py-16 md:py-24 text-center">
            {/* Hero title */}
            <h1
              className="font-display gradient-text fade-up"
              style={{ fontSize: "clamp(56px, 10vw, 96px)" }}
            >
              TRUMP
              <br />
              PUMP
            </h1>

            {/* Divider */}
            <div
              className="fade-up"
              style={{
                width: "80px",
                height: "2px",
                background: "var(--gradient-horizontal)",
                margin: "24px 0",
                borderRadius: "1px",
                animationDelay: "50ms",
              }}
            />

            {/* Subtitle */}
            <p
              className="fade-up"
              style={{
                color: "var(--text-primary)",
                maxWidth: "480px",
                lineHeight: "1.7",
                fontSize: "15px",
                opacity: 0.75,
                animationDelay: "100ms",
              }}
            >
              Real-time stock signals from Trump&apos;s Truth Social posts,
              news coverage, and congressional financial filings — all in one feed.
            </p>

            {/* Feature pills */}
            <div className="flex flex-wrap justify-center gap-3 mt-8 fade-up" style={{ animationDelay: "150ms" }}>
              <span className="pill pill-orange">Endorsements</span>
              <span className="pill pill-green">Stock Purchases</span>
              <span className="pill pill-purple">Visits</span>
              <span className="pill pill-amber">Catalysts</span>
              <span className="pill pill-dim">Convergence Signals</span>
            </div>

            {/* How it works */}
            <div
              className="w-full mt-16 fade-up"
              style={{ animationDelay: "200ms" }}
            >
              <h2
                className="font-display text-xl mb-3"
                style={{ color: "var(--text-primary)" }}
              >
                How It Works
              </h2>
              <p
                className="text-sm mb-8"
                style={{ color: "var(--text-secondary)", maxWidth: "480px", margin: "0 auto 32px", lineHeight: "1.7" }}
              >
                We scan multiple data sources and score each ticker
                from Level 1 (single signal) to Level 4 (full convergence).
              </p>

              <div className="flex flex-col sm:flex-row gap-4 justify-center">
                {[
                  { icon: "\u{1F4E1}", title: "Scan", desc: "Truth Social, RSS news feeds, and SEC filings monitored continuously" },
                  { icon: "\u{1F9E0}", title: "Analyze", desc: "We identify endorsements, site and CEO visits, stock purchases, and policy catalysts" },
                  { icon: "\u{1F4CA}", title: "Score", desc: "Signals progress and converge over time, building strength as the MAGA market maker does his thing" },
                ].map((step, i) => (
                  <div
                    key={i}
                    className="flex-1"
                    style={{
                      background: "var(--bg-surface)",
                      borderRadius: "10px",
                      padding: "20px 16px",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <div style={{ fontSize: "24px", marginBottom: "8px" }}>{step.icon}</div>
                    <div
                      className="font-display text-sm mb-1"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {step.title}
                    </div>
                    <p className="text-xs" style={{ color: "var(--text-secondary)", lineHeight: "1.6" }}>
                      {step.desc}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* The Pattern */}
            <div
              className="w-full mt-16 fade-up"
              style={{ animationDelay: "215ms" }}
            >
              <h2
                className="font-display text-xl mb-3"
                style={{ color: "var(--text-primary)" }}
              >
                The Pattern
              </h2>
              <p
                className="text-sm mb-6"
                style={{ color: "var(--text-secondary)", maxWidth: "480px", margin: "0 auto 24px", lineHeight: "1.7" }}
              >
                A repeating cycle has emerged around Trump-linked stocks.
                The sequence typically looks like this:
              </p>

              <div
                className="text-left mb-6"
                style={{
                  background: "var(--bg-surface)",
                  borderRadius: "10px",
                  padding: "20px",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div className="flex flex-col gap-4">
                  {[
                    { step: "1", color: "var(--green)", text: "The Commander in Pump quietly buys shares, disclosed weeks later in financial filings." },
                    { step: "2", color: "var(--accent-orange)", text: "He then publicly endorses the company \u2014 on Truth Social, at rallies, or at White House events." },
                    { step: "3", color: "var(--amber)", text: "A government contract, policy decision, or regulatory move benefits the company." },
                    { step: "4", color: "var(--accent-purple-light)", text: "The stock moves. The early signals gave days or weeks of lead time before the price fully reacted." },
                  ].map((item) => (
                    <div key={item.step} className="flex gap-3 items-start">
                      <span
                        className="font-display flex-shrink-0"
                        style={{
                          color: item.color,
                          fontSize: "18px",
                          width: "24px",
                          textAlign: "center",
                          lineHeight: "1.4",
                        }}
                      >
                        {item.step}
                      </span>
                      <p className="text-sm" style={{ color: "var(--text-secondary)", lineHeight: "1.6" }}>
                        {item.text}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <p
                className="text-sm"
                style={{ color: "var(--text-secondary)", maxWidth: "480px", margin: "0 auto", lineHeight: "1.7" }}
              >
                Trump Pump tracks every step of this cycle in real time,
                alerting you along the way so you can see the pattern forming before it completes.
              </p>
            </div>

            {/* Signal levels explanation */}
            <div className="w-full mt-16 fade-up" style={{ animationDelay: "225ms" }}>
              <h2
                className="font-display text-xl mb-3"
                style={{ color: "var(--text-primary)" }}
              >
                Signal Levels
              </h2>
              <p
                className="text-sm mb-6"
                style={{ color: "var(--text-secondary)", maxWidth: "480px", margin: "0 auto 24px", lineHeight: "1.7" }}
              >
                As more signals accumulate for a ticker, its level increases.
                Higher signal levels show more conviction from Trump around that ticker over time.
              </p>

              <div className="flex flex-col gap-3 text-left">
                {[
                  { level: 1, pill: "pill-dim", label: "Single Signal", desc: "One event detected \u2014 a stock purchase, endorsement, or catalyst." },
                  { level: 2, pill: "pill-orange", label: "Confirmation", desc: "Two different signal types reinforce each other." },
                  { level: 3, pill: "pill-purple", label: "Strong Signal", desc: "Three or more signals overlap \u2014 pattern is forming." },
                  { level: 4, pill: "pill-green", label: "Full Convergence", desc: "Multiple signal types align \u2014 highest conviction." },
                ].map((item) => (
                  <div
                    key={item.level}
                    style={{
                      background: "var(--bg-surface)",
                      borderRadius: "10px",
                      padding: "12px 16px",
                      border: "1px solid var(--border-subtle)",
                      display: "flex",
                      alignItems: "center",
                      gap: "12px",
                    }}
                  >
                    <span
                      className={`pill ${item.pill}`}
                      style={{ padding: "3px 12px", fontSize: "12px", fontWeight: 700, flexShrink: 0 }}
                    >
                      L{item.level}
                    </span>
                    <div>
                      <span
                        className="font-display text-sm"
                        style={{ color: "var(--text-primary)" }}
                      >
                        {item.label}
                      </span>
                      <span className="text-xs" style={{ color: "var(--text-secondary)", marginLeft: "8px" }}>
                        {item.desc}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Example feed */}
            <div className="w-full mt-16 fade-up" style={{ animationDelay: "250ms" }}>
              <h2
                className="font-display text-xl mb-2"
                style={{ color: "var(--text-primary)" }}
              >
                Example Feed
              </h2>
              <p
                className="text-sm mb-6"
                style={{ color: "var(--text-secondary)", maxWidth: "480px", margin: "0 auto 24px", lineHeight: "1.7" }}
              >
                Watch how DELL progressed from a single stock purchase (L1)
                to full convergence (L4) as endorsements and a Pentagon
                contract stacked up over three months.
              </p>
              <ExampleFeed />
            </div>

            {/* Real-time notifications */}
            <div
              className="w-full mt-16 fade-up"
              style={{ animationDelay: "275ms" }}
            >
              <h2
                className="font-display text-xl mb-3"
                style={{ color: "var(--text-primary)" }}
              >
                Get Notified in Real Time
              </h2>
              <p
                className="text-sm mb-6"
                style={{ color: "var(--text-secondary)", maxWidth: "480px", margin: "0 auto 24px", lineHeight: "1.7" }}
              >
                Don&apos;t wait to check the feed. As each event happens, we send you
                an alert so you never miss a signal.
              </p>

              <div className="flex flex-col gap-3 text-left">
                {[
                  { icon: "\u{1F4E7}", title: "Email Alerts", desc: "Get a summary delivered to your inbox when a new signal fires or an existing ticker levels up." },
                  { icon: "\u{1F514}", title: "Push Notifications", desc: "Instant push alerts straight to your phone \u2014 know within minutes of a Truth Social post, filing, or catalyst." },
                  { icon: "\u{1F4AC}", title: "SMS Alerts", desc: "Text message alerts straight to your phone. No app needed.", comingSoon: true },
                  { icon: "\u{1F4C8}", title: "Level-Up Alerts", desc: "Get notified when a ticker progresses from L1 to L2, L3, or hits full L4 convergence." },
                ].map((item, i) => (
                  <div
                    key={i}
                    style={{
                      background: "var(--bg-surface)",
                      borderRadius: "10px",
                      padding: "14px 16px",
                      border: "1px solid var(--border-subtle)",
                      display: "flex",
                      alignItems: "start",
                      gap: "12px",
                    }}
                  >
                    <span style={{ fontSize: "20px", flexShrink: 0, lineHeight: "1.4" }}>{item.icon}</span>
                    <div>
                      <span
                        className="font-display text-sm"
                        style={{ color: "var(--text-primary)" }}
                      >
                        {item.title}
                      </span>
                      {item.comingSoon && (
                        <span
                          className="pill pill-dim"
                          style={{ padding: "1px 8px", fontSize: "9px", marginLeft: "8px", fontWeight: 600, letterSpacing: "0.5px" }}
                        >
                          COMING SOON
                        </span>
                      )}
                      <p className="text-xs mt-1" style={{ color: "var(--text-secondary)", lineHeight: "1.6" }}>
                        {item.desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Pricing */}
            <div
              className="w-full mt-16 fade-up"
              style={{ animationDelay: "300ms" }}
            >
              <PricingCard />
            </div>

            {/* Disclaimer */}
            <p
              className="mt-12 text-xs fade-up"
              style={{
                color: "var(--text-dim)",
                maxWidth: "400px",
                lineHeight: "1.6",
                animationDelay: "350ms",
              }}
            >
              Trump Pump is not financial advice. Signals are informational only.
              Always do your own research before making investment decisions.
            </p>
          </div>
        </Show>

        <Show when="signed-in">
          <RedirectToFeed />
        </Show>
      </div>
    </div>
  );
}
