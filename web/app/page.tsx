import { Show } from "@clerk/nextjs";
import SignalFeed from "./components/signal-feed";

export default function Home() {
  return (
    <div className="flex flex-col flex-1">
      <div
        style={{ maxWidth: "960px" }}
        className="mx-auto w-full px-6 py-8 md:py-12"
      >
        <Show when="signed-out">
          <div className="flex flex-col items-center justify-center py-20 md:py-32 text-center fade-up">
            {/* Hero title */}
            <h1
              className="font-display gradient-text"
              style={{ fontSize: "clamp(56px, 10vw, 96px)" }}
            >
              TRUMP
              <br />
              PUMP
            </h1>

            {/* Divider */}
            <div
              style={{
                width: "80px",
                height: "2px",
                background: "var(--gradient-horizontal)",
                margin: "28px 0",
                borderRadius: "1px",
              }}
            />

            {/* Subtitle */}
            <p
              className="font-data text-sm uppercase tracking-widest mb-2"
              style={{
                color: "var(--text-secondary)",
                maxWidth: "420px",
                lineHeight: "1.8",
              }}
            >
              Real-time stock signals from Truth Social,
              <br />
              news feeds, and financial filings
            </p>

            {/* CTA */}
            <div
              className="mt-8 gradient-border gradient-border-hover"
              style={{
                padding: "1px",
                borderRadius: "10px",
              }}
            >
              <div
                style={{
                  background: "var(--bg-raised)",
                  borderRadius: "9px",
                  padding: "12px 32px",
                  fontSize: "14px",
                  fontWeight: 600,
                  color: "var(--text-primary)",
                  cursor: "pointer",
                }}
              >
                Sign in to access
              </div>
            </div>

            {/* Feature pills */}
            <div className="flex flex-wrap justify-center gap-3 mt-12">
              <span className="pill pill-orange">Endorsements</span>
              <span className="pill pill-purple">Filing Analysis</span>
              <span className="pill pill-dim">Convergence Signals</span>
            </div>
          </div>
        </Show>

        <Show when="signed-in">
          {/* Feed header */}
          <div className="flex items-end justify-between mb-6 fade-up">
            <div>
              <h1
                className="font-display text-3xl md:text-4xl"
                style={{ color: "var(--text-primary)" }}
              >
                Signal Feed
              </h1>
              <p
                className="font-data text-xs uppercase tracking-wider mt-2"
                style={{ color: "var(--text-dim)" }}
              >
                Endorsements &middot; Filings &middot; Convergence
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="live-dot" />
              <span
                className="font-data text-xs"
                style={{ color: "var(--text-dim)" }}
              >
                Live
              </span>
            </div>
          </div>

          <SignalFeed />
        </Show>
      </div>
    </div>
  );
}
