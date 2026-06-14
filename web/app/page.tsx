import { Show } from "@clerk/nextjs";
import PricingCard from "./components/pricing-card";
import SignalFeed from "./components/signal-feed";

function SignalExample() {
  return (
    <div className="signal-card-wrap signal-l4" style={{ maxWidth: "640px", margin: "0 auto" }}>
      <div className="signal-card" style={{ padding: "16px 16px 16px 20px" }}>
        {/* Header row */}
        <div className="flex items-center gap-3 mb-2 flex-wrap">
          <span
            className="font-display text-2xl tracking-tight"
            style={{ color: "var(--accent-orange)" }}
          >
            DELL
          </span>
          <span className="text-sm" style={{ color: "var(--text-dim)", fontWeight: 400 }}>
            Dell Technologies
          </span>
          <span className="pill pill-green" style={{ padding: "3px 12px", fontSize: "12px", fontWeight: 700 }}>
            L4
          </span>
          <span className="pill pill-dim" style={{ padding: "3px 12px", fontSize: "11px" }}>
            Convergence
          </span>
          <span className="font-data" style={{ fontSize: "10px", color: "var(--text-dim)" }}>
            4 events
          </span>
        </div>

        {/* Event timeline */}
        <div
          className="flex flex-col gap-0 mt-3 pt-3"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          <div
            className="font-data text-xs uppercase tracking-wider mb-2"
            style={{ color: "var(--text-dim)", fontSize: "10px" }}
          >
            Event History
          </div>

          {/* Catalyst */}
          <div className="flex items-start gap-3" style={{ padding: "6px 0", position: "relative" }}>
            <div style={{ position: "absolute", left: "9px", top: "22px", bottom: "-6px", width: "1px", background: "var(--border)" }} />
            <div className="flex items-center justify-center flex-shrink-0" style={{
              width: "20px", height: "20px", borderRadius: "50%",
              background: "rgba(255, 165, 2, 0.12)", fontSize: "10px", color: "var(--amber)", lineHeight: 1,
            }}>&#x26A1;</div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-data" style={{ fontSize: "11px", color: "var(--text-secondary)", fontWeight: 600 }}>May 26, 2026</span>
                <span className="pill pill-amber" style={{ padding: "2px 8px", fontSize: "9px" }}>Catalyst</span>
              </div>
              <p className="text-sm mt-1" style={{ color: "var(--text-secondary)", lineHeight: "1.5" }}>
                Dell secured a $9.7 billion five-year Pentagon software deal
              </p>
            </div>
          </div>

          {/* Endorsement */}
          <div className="flex items-start gap-3" style={{ padding: "6px 0", position: "relative" }}>
            <div style={{ position: "absolute", left: "9px", top: "22px", bottom: "-6px", width: "1px", background: "var(--border)" }} />
            <div className="flex items-center justify-center flex-shrink-0" style={{
              width: "20px", height: "20px", borderRadius: "50%",
              background: "rgba(255, 107, 44, 0.12)", fontSize: "10px", color: "var(--accent-orange-light)", lineHeight: 1,
            }}>&#x2605;</div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-data" style={{ fontSize: "11px", color: "var(--text-secondary)", fontWeight: 600 }}>May 7, 2026</span>
                <span className="pill pill-orange" style={{ padding: "2px 8px", fontSize: "9px" }}>Endorsement</span>
              </div>
              <p className="text-sm mt-1" style={{ color: "var(--text-secondary)", lineHeight: "1.5" }}>
                Trump again endorsed Dell at White House Mothers Day event
              </p>
            </div>
          </div>

          {/* Endorsement 2 */}
          <div className="flex items-start gap-3" style={{ padding: "6px 0", position: "relative" }}>
            <div style={{ position: "absolute", left: "9px", top: "22px", bottom: "-6px", width: "1px", background: "var(--border)" }} />
            <div className="flex items-center justify-center flex-shrink-0" style={{
              width: "20px", height: "20px", borderRadius: "50%",
              background: "rgba(255, 107, 44, 0.12)", fontSize: "10px", color: "var(--accent-orange-light)", lineHeight: 1,
            }}>&#x2605;</div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-data" style={{ fontSize: "11px", color: "var(--text-secondary)", fontWeight: 600 }}>Feb 18, 2026</span>
                <span className="pill pill-orange" style={{ padding: "2px 8px", fontSize: "9px" }}>Endorsement</span>
              </div>
              <p className="text-sm mt-1" style={{ color: "var(--text-secondary)", lineHeight: "1.5" }}>
                Trump told rally crowd to go out and buy a Dell computer
              </p>
            </div>
          </div>

          {/* Stock Purchase */}
          <div className="flex items-start gap-3" style={{ padding: "6px 0" }}>
            <div className="flex items-center justify-center flex-shrink-0" style={{
              width: "20px", height: "20px", borderRadius: "50%",
              background: "rgba(46, 213, 115, 0.12)", fontSize: "10px", color: "var(--green)", lineHeight: 1,
            }}>&#x25B2;</div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-data" style={{ fontSize: "11px", color: "var(--text-secondary)", fontWeight: 600 }}>Feb 9, 2026</span>
                <span className="pill pill-green" style={{ padding: "2px 8px", fontSize: "9px" }}>Stock Purchase</span>
              </div>
              <p className="text-sm mt-1" style={{ color: "var(--text-secondary)", lineHeight: "1.5" }}>
                Stock purchase: $3.0M+ — Congress member bought DELL
              </p>
              <span className="font-data" style={{ fontSize: "11px", color: "var(--green)", marginTop: "2px", display: "inline-block" }}>
                Price at purchase: $126.01
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <div className="flex flex-col flex-1">
      <div
        style={{ maxWidth: "960px" }}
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
                style={{ color: "var(--text-secondary)", maxWidth: "400px", margin: "0 auto 32px", lineHeight: "1.7" }}
              >
                We scan multiple data sources and score each ticker
                from L1 (single signal) to L4 (full convergence).
              </p>

              <div className="flex flex-col sm:flex-row gap-4 justify-center mb-12">
                {[
                  { icon: "📡", title: "Scan", desc: "Truth Social, RSS news feeds, and SEC filings monitored continuously" },
                  { icon: "🧠", title: "Analyze", desc: "AI identifies endorsements, visits, stock purchases, and catalysts" },
                  { icon: "📊", title: "Score", desc: "Signals converge into L1–L4 levels based on strength and overlap" },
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

            {/* Signal example */}
            <div className="w-full fade-up" style={{ animationDelay: "250ms" }}>
              <h2
                className="font-display text-xl mb-2"
                style={{ color: "var(--text-primary)" }}
              >
                Real Signal Example
              </h2>
              <p
                className="text-sm mb-6"
                style={{ color: "var(--text-secondary)" }}
              >
                This L4 signal combined a $3M stock purchase, two endorsements, and a $9.7B Pentagon contract.
              </p>
              <div className="text-left">
                <SignalExample />
              </div>
            </div>

            {/* Pricing */}
            <div
              className="w-full mt-16 fade-up"
              style={{ animationDelay: "300ms" }}
              id="pricing"
            >
              <h2
                className="font-display text-xl mb-2"
                style={{ color: "var(--text-primary)" }}
              >
                Get Started
              </h2>
              <p
                className="text-sm mb-8"
                style={{ color: "var(--text-secondary)" }}
              >
                Sign up to access the full signal feed with real-time alerts.
              </p>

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
          {/* Feed header */}
          <div className="flex items-end justify-between mb-6 fade-up">
            <div>
              <h1
                className="font-display text-3xl md:text-4xl gradient-text"
              >
                Pump Watch
              </h1>
              <p
                className="text-sm mt-2"
                style={{ color: "var(--text-secondary)", fontStyle: "italic" }}
              >
                The Art of the Pump
              </p>
            </div>
          </div>

          <SignalFeed />
        </Show>
      </div>
    </div>
  );
}
