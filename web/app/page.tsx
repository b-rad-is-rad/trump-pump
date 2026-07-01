import { Show } from "@clerk/nextjs";
import PricingCard from "./components/pricing-card";
import { RedirectToFeed } from "./components/redirect-to-feed";

const DELL_SIGNAL = {
  ticker: "DELL",
  companyName: "Dell Technologies Inc",
  level: 4,
  trigger: "convergence",
  title: "DELL — Stock Purchase + Endorsement Convergence [L4]",
  details:
    'Net stock purchases: $3.0M+\n2 endorsement(s): "Trump at White House Mothers Day event praised Dell devices and told Americans to buy a Dell"\n1 catalyst(s): "Dell wins 9.7 billion dollar five-year Pentagon contract to provide software to the military"',
  sourceEvents: [
    {
      type: "endorsement",
      date: "2026-05-08",
      summary:
        "Trump at White House Mothers Day event praised Dell devices and told Americans to buy a Dell",
      source: "white-house",
      url: "https://finance.yahoo.com/markets/stocks/articles/trump-urged-buy-dell-while-101500656.html",
      price: 260.46,
      fileDate: null,
    },
    {
      type: "endorsement",
      date: "2026-02-19",
      summary:
        "Trump at Rome, GA rally told crowd to go out and buy a Dell computer",
      source: "truth-social",
      url: "https://finance.yahoo.com/markets/stocks/articles/trump-urged-buy-dell-while-101500656.html",
      price: 119.06,
      fileDate: null,
    },
    {
      type: "stock_purchase",
      date: "2026-02-10",
      summary: "Stock purchase: $3.0M+ — DELL TECHNOLOGIES INC CL C",
      source: "unknown",
      url: null,
      price: 126.01,
      fileDate: "2026-05-08",
    },
    {
      type: "catalyst",
      date: "2026-05-27",
      summary:
        "Dell wins 9.7 billion dollar five-year Pentagon contract to provide software to the military",
      source: "news",
      url: "https://www.cnbc.com/2026/05/27/dell-dod-pentagon-software-deal-digital-infrastructure-trump.html",
      price: 305.32,
      fileDate: null,
    },
  ],
};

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
  stock_purchase: "\u25B2",
  stock_sell: "\u25BC",
  endorsement: "\u2605",
  visit: "\u2302",
  macro_bullish: "\u2197",
  catalyst: "\u26A1",
};

function formatDate(iso: string) {
  // Dates are calendar/date-only (UTC midnight); render in UTC so viewers
  // behind UTC don't see the previous day. See signal-feed.tsx formatDate.
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function DellSignalCard() {
  const signal = DELL_SIGNAL;
  const sorted = [...signal.sourceEvents].sort((a, b) =>
    b.date.localeCompare(a.date)
  );
  const eventsWithPrices = [...signal.sourceEvents]
    .filter((e) => e.price != null)
    .sort((a, b) => a.date.localeCompare(b.date));
  const earliestPrice = eventsWithPrices[0]?.price ?? null;
  // DELL current price as of signal generation
  const latestPrice = 305.32;
  const priceDelta =
    earliestPrice != null
      ? ((latestPrice - earliestPrice) / earliestPrice) * 100
      : null;

  return (
    <div className="signal-card-wrap signal-l4 fade-up text-left">
      <div className="signal-card" style={{ padding: "16px 16px 16px 20px" }}>
        {/* Header row */}
        <div className="flex items-center gap-3 mb-2 flex-wrap">
          <span
            className="font-display text-2xl tracking-tight"
            style={{ color: "var(--accent-orange)" }}
          >
            {signal.ticker}
          </span>
          <span
            className="text-sm"
            style={{ color: "var(--text-dim)", fontWeight: 400 }}
          >
            {signal.companyName}
          </span>
          <span
            className={`pill ${LEVEL_PILL[signal.level] ?? "pill-dim"}`}
            style={{ padding: "3px 12px", fontSize: "12px", fontWeight: 700 }}
          >
            L{signal.level}
          </span>
          <span
            className="font-data"
            style={{ fontSize: "10px", color: "var(--text-dim)" }}
          >
            {signal.sourceEvents.length} events
          </span>
        </div>

        {/* Event timeline */}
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
                {priceDelta >= 0 ? "+" : ""}
                {priceDelta.toFixed(1)}% since first event
              </span>
            )}
          </div>
          {sorted.map((event, i) => (
            <div
              key={i}
              className="flex items-start gap-3"
              style={{ padding: "6px 0", position: "relative" }}
            >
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
              <div
                className="flex items-center justify-center flex-shrink-0"
                style={{
                  width: "20px",
                  height: "20px",
                  borderRadius: "50%",
                  background:
                    event.type === "stock_purchase" ||
                    event.type === "stock_sell"
                      ? "rgba(46, 213, 115, 0.12)"
                      : event.type === "endorsement"
                      ? "rgba(255, 107, 44, 0.12)"
                      : event.type === "catalyst"
                      ? "rgba(255, 165, 2, 0.12)"
                      : "rgba(90, 90, 120, 0.12)",
                  fontSize: "10px",
                  color:
                    event.type === "stock_purchase" ||
                    event.type === "stock_sell"
                      ? "var(--green)"
                      : event.type === "endorsement"
                      ? "var(--accent-orange-light)"
                      : event.type === "catalyst"
                      ? "var(--amber)"
                      : "var(--text-secondary)",
                  lineHeight: 1,
                }}
              >
                {EVENT_TYPE_ICONS[event.type] ?? "\u2022"}
              </div>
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
                      event.type === "stock_purchase" ||
                      event.type === "stock_sell"
                        ? "pill-green"
                        : event.type === "endorsement"
                        ? "pill-orange"
                        : event.type === "catalyst"
                        ? "pill-amber"
                        : "pill-dim"
                    }`}
                    style={{ padding: "2px 8px", fontSize: "9px" }}
                  >
                    {TRIGGER_LABELS[event.type] ??
                      event.type.replace(/_/g, " ")}
                  </span>
                  {event.price != null && (
                    <span
                      className="font-data"
                      style={{ fontSize: "11px", color: "var(--text-dim)" }}
                    >
                      <span
                        style={{
                          color: "var(--text-primary)",
                          fontWeight: 600,
                        }}
                      >
                        ${event.price.toFixed(2)}
                      </span>{" "}
                      @ event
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
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <div className="flex flex-col flex-1">
      <div
        style={{ maxWidth: "720px" }}
        className="mx-auto w-full px-6 py-8 md:py-12"
      >
        <Show when="signed-out">
          <div className="flex flex-col items-center justify-center py-6 md:py-10 text-center">
            {/* Hero title */}
            <h1
              className="font-display gradient-text fade-up"
              style={{ fontSize: "clamp(56px, 10vw, 96px)" }}
            >
              TRUMP
              <br />
              PUMP
            </h1>

            {/* Tagline */}
            <p
              className="fade-up font-display"
              style={{
                color: "var(--text-primary)",
                fontSize: "clamp(16px, 3vw, 20px)",
                margin: "32px 0 16px",
                animationDelay: "50ms",
              }}
            >
              Trump moves the market. Get notified in real time so you can move with it.
            </p>

            {/* Divider */}
            <div
              className="fade-up"
              style={{
                width: "80px",
                height: "2px",
                background: "var(--gradient-horizontal)",
                margin: "24px 0",
                borderRadius: "1px",
                animationDelay: "75ms",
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
              You&apos;re not paying attention to everything Trump does or says.
              You&apos;re not refreshing his Truth Social posts at 2am.
              You&apos;re not reading and parsing his 113 page financial filings.
              <strong>We are — and we&apos;ll alert you the moment his trades, endorsements, and policy moves
              line up on a stock.</strong>
            </p>

            {/* Feature pills */}
            <div
              className="flex flex-wrap justify-center gap-3 mt-8 fade-up"
              style={{ animationDelay: "150ms" }}
            >
              <span className="pill pill-orange">Endorsements</span>
              <span className="pill pill-green">Stock Trades</span>
              <span className="pill pill-purple">Visits</span>
              <span className="pill pill-amber">Catalysts</span>
              <span className="pill pill-dim">Convergence Alerts</span>
            </div>

            {/* Primary CTAs */}
            <div
              className="flex flex-wrap justify-center gap-3 mt-10 fade-up"
              style={{ animationDelay: "158ms" }}
            >
              <a
                href="/feed"
                className="btn-gradient"
                style={{ padding: "12px 28px", textDecoration: "none", color: "white" }}
              >
                Browse the Live Feed
              </a>
              <a
                href="/pricing"
                className="btn-gradient"
                style={{ padding: "12px 28px", textDecoration: "none", color: "white" }}
              >
                Get Real-Time Alerts
              </a>
            </div>

            {/* Live stats */}
            <div
              className="flex justify-center gap-8 sm:gap-12 mt-10 fade-up"
              style={{ animationDelay: "162ms" }}
            >
              {[
                { value: "287", label: "Tickers Tracked" },
                { value: "597", label: "Events Logged" },
                { value: "24/7", label: "Monitoring" },
              ].map((stat, i) => (
                <div key={i} className="text-center">
                  <div
                    className="font-display"
                    style={{
                      fontSize: "28px",
                      color: "var(--accent-orange)",
                      lineHeight: 1.2,
                    }}
                  >
                    {stat.value}
                  </div>
                  <div
                    className="font-data text-xs uppercase tracking-wider mt-1"
                    style={{ color: "var(--text-dim)", fontSize: "10px" }}
                  >
                    {stat.label}
                  </div>
                </div>
              ))}
            </div>

            {/* Why notifications matter */}
            <div
              className="w-full mt-16 fade-up"
              style={{ animationDelay: "175ms" }}
            >
              <div className="flex flex-col sm:flex-row gap-4 justify-center">
                {[
                  {
                    icon: "\u{1F4E1}",
                    title: "Always On",
                    desc: "Truth Social, news feeds, and SEC filings scanned every minute.",
                  },
                  {
                    icon: "\u26A1",
                    title: "Real Time Alerts",
                    desc: "Push notifications and emails fire in real time when Trump pumps a stock or company.",
                  },
                  {
                    icon: "\u{1F4CA}",
                    title: "Events Feed & History",
                    desc: "Search and view every Trump action related to a stock ticker.",
                  },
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
                    <div style={{ fontSize: "24px", marginBottom: "8px" }}>
                      {step.icon}
                    </div>
                    <div
                      className="font-display text-sm mb-1"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {step.title}
                    </div>
                    <p
                      className="text-xs"
                      style={{
                        color: "var(--text-secondary)",
                        lineHeight: "1.6",
                      }}
                    >
                      {step.desc}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* The Pattern */}
            <div
              className="mt-16 fade-up"
              style={{ animationDelay: "200ms", width: "80%", margin: "64px auto 0" }}
            >
              <h2
                className="font-display text-xl mb-3"
                style={{ color: "var(--text-primary)" }}
              >
                The Pattern
              </h2>
              <p
                className="text-sm mb-6"
                style={{
                  color: "var(--text-secondary)",
                  maxWidth: "480px",
                  margin: "0 auto 24px",
                  lineHeight: "1.7",
                }}
              >
                A repeating cycle has emerged around Trump-linked stocks. The
                sequence typically looks like this:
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
                    {
                      step: "1",
                      color: "var(--green)",
                      text: "The Commander in Pump quietly buys shares, disclosed weeks later in financial filings.",
                    },
                    {
                      step: "2",
                      color: "var(--accent-orange)",
                      text: "He then publicly endorses the company \u2014 on Truth Social, at rallies, or at White House events.",
                    },
                    {
                      step: "3",
                      color: "var(--amber)",
                      text: "A government contract, policy decision, or regulatory move benefits the company.",
                    },
                    {
                      step: "4",
                      color: "var(--accent-purple-light)",
                      text: "The stock moves. The early signals gave days or weeks of lead time before the price fully reacted.",
                    },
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
                      <p
                        className="text-sm"
                        style={{
                          color: "var(--text-secondary)",
                          lineHeight: "1.6",
                        }}
                      >
                        {item.text}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <p
                className="text-sm"
                style={{
                  color: "var(--text-secondary)",
                  maxWidth: "480px",
                  margin: "0 auto",
                  lineHeight: "1.7",
                }}
              >
                Trump Pump tracks every step of this cycle in real time, alerting
                you along the way so you can see the pattern forming before it
                completes.
              </p>
            </div>

            {/* Real-time notifications */}
            <div
              className="mt-16 fade-up"
              style={{ animationDelay: "225ms", width: "80%", margin: "64px auto 0" }}
            >
              <h2
                className="font-display text-xl mb-3"
                style={{ color: "var(--text-primary)" }}
              >
                Get Notified in Real Time
              </h2>
              <p
                className="text-sm mb-6"
                style={{
                  color: "var(--text-secondary)",
                  maxWidth: "480px",
                  margin: "0 auto 24px",
                  lineHeight: "1.7",
                }}
              >
                When Trump pumps a stock, you&apos;ll
                know about it within minutes — on your phone, in your inbox, or both.
              </p>

              <div className="flex flex-col gap-3 text-left">
                {[
                  {
                    icon: "\u{1F514}",
                    title: "Push Notifications",
                    desc: "Instant push alerts straight to your phone \u2014 know within minutes of a Truth Social post, public endorsement, trades filing, or catalyst event.",
                  },
                  {
                    icon: "\u{1F4E7}",
                    title: "Email Alerts",
                    desc: "Get a summary delivered to your inbox when a new signal fires or an existing ticker levels up.",
                  },
                  {
                    icon: "\u{1F4C8}",
                    title: "Level-Up Alerts",
                    desc: "Get notified when a ticker progresses from L1 to L2, L3, or hits full L4 convergence of Trump pumpage.",
                  },
                  {
                    icon: "\u{1F4AC}",
                    title: "SMS Alerts",
                    desc: "Text message alerts straight to your phone. No app needed.",
                    comingSoon: true,
                  },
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
                    <span
                      style={{
                        fontSize: "20px",
                        flexShrink: 0,
                        lineHeight: "1.4",
                      }}
                    >
                      {item.icon}
                    </span>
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
                          style={{
                            padding: "1px 8px",
                            fontSize: "9px",
                            marginLeft: "8px",
                            fontWeight: 600,
                            letterSpacing: "0.5px",
                          }}
                        >
                          COMING SOON
                        </span>
                      )}
                      <p
                        className="text-xs mt-1"
                        style={{
                          color: "var(--text-secondary)",
                          lineHeight: "1.6",
                        }}
                      >
                        {item.desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* How We're Different */}
            <div
              className="w-full mt-16 fade-up"
              style={{ animationDelay: "237ms" }}
            >
              <h2
                className="font-display text-xl mb-3"
                style={{ color: "var(--text-primary)" }}
              >
                Not Another Newsletter
              </h2>
              <p
                className="text-sm mb-6"
                style={{
                  color: "var(--text-secondary)",
                  maxWidth: "480px",
                  margin: "0 auto 24px",
                  lineHeight: "1.7",
                }}
              >
                Other tools show you one piece of the Trump puzzle.
                Newsletters give you general information and events.
                Trump Pump alerts and shows you the whole picture for each stock ticker:
              </p>

              {(() => {
                const items = [
                  {
                    them: "Newsletters and Discord servers send you a recap hours or days later.",
                    us: "We alert you in real time — within minutes of a Truth Social post, rally endorsement, White House announcement, or filing drop.",
                  },
                  {
                    them: "Most tools track one data source. You're left to cross-reference yourself.",
                    us: "We scan Truth Social, news feeds, and OGE financial disclosures simultaneously and build a unified event timeline per ticker.",
                  },
                  {
                    them: "Other tools simply show you Trumps stock filings. That's it.",
                    us: "We connect the dots across Trump's endorsements, stock trades, executive visits, and government catalysts to surface convergence — the moment multiple signals line up on the same ticker.",
                  },
                ];
                const card = (item: (typeof items)[0], i: number) => (
                  <div
                    key={i}
                    className="flex-1"
                    style={{
                      background: "var(--bg-surface)",
                      borderRadius: "10px",
                      padding: "16px",
                      border: "1px solid var(--border-subtle)",
                      minWidth: 0,
                    }}
                  >
                    <p
                      className="text-xs"
                      style={{
                        color: "var(--text-secondary)",
                        lineHeight: "1.6",
                        opacity: 0.7,
                      }}
                    >
                      <span style={{ marginRight: "6px", opacity: 0.5 }}>&#x2717;</span>
                      {item.them}
                    </p>
                    <p
                      className="text-sm mt-2"
                      style={{
                        color: "var(--text-primary)",
                        lineHeight: "1.6",
                      }}
                    >
                      {item.us}
                    </p>
                  </div>
                );
                return (
                  <div className="flex flex-col gap-3 text-left">
                    <div className="flex flex-col sm:flex-row gap-3">
                      {card(items[0], 0)}
                      {card(items[1], 1)}
                    </div>
                    <div className="flex justify-center">
                      <div style={{ width: "100%", maxWidth: "calc(50% - 6px)" }}>
                        {card(items[2], 2)}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Real signal card — DELL */}
            <div
              className="w-full mt-16 fade-up"
              style={{ animationDelay: "250ms" }}
            >
              <h2
                className="font-display text-xl mb-2"
                style={{ color: "var(--text-primary)" }}
              >
                Case Study: $DELL
              </h2>
              <p
                className="text-sm mb-6"
                style={{
                  color: "var(--text-secondary)",
                  maxWidth: "480px",
                  margin: "0 auto 24px",
                  lineHeight: "1.7",
                }}
              >
                This is an actual signal card from the Trump Pump feed. Every company Trump
                has traded stock in or endorsed gets one — with a full event
                timeline showing exactly what he did and when. <strong>As each event happened, Trump Pump users were notified immediately.</strong>
              </p>

              {/* Return callout */}
              <div
                className="flex items-center justify-center gap-4 mb-6"
                style={{
                  background: "rgba(46, 213, 115, 0.08)",
                  border: "1px solid rgba(46, 213, 115, 0.2)",
                  borderRadius: "10px",
                  padding: "16px 24px",
                }}
              >
                <span
                  className="font-display"
                  style={{ fontSize: "36px", color: "var(--green)", lineHeight: 1 }}
                >
                  +142%
                </span>
                <span
                  className="text-sm text-left"
                  style={{ color: "var(--text-secondary)", lineHeight: "1.5" }}
                >
                  DELL return from first Trump event<br />
                  <span style={{ color: "var(--text-primary)", fontSize: "12px", opacity: 0.7 }}>
                    $119.06 → $305.32 over 4 months
                  </span>
                </span>
              </div>

              <DellSignalCard />
            </div>

            {/* Separator */}
            <div
              className="fade-up"
              style={{
                width: "80px",
                height: "2px",
                background: "var(--gradient-horizontal)",
                margin: "48px auto 0",
                borderRadius: "1px",
                animationDelay: "275ms",
              }}
            />

            {/* Pricing */}
            <div
              className="mt-12 fade-up"
              style={{ animationDelay: "300ms", width: "80%", margin: "48px auto 0" }}
            >
              <h2
                className="font-display text-xl mb-2"
                style={{ color: "var(--text-primary)", textAlign: "center" }}
              >
                Get In On The Pump
              </h2>
              <p
                className="text-sm"
                style={{
                  color: "var(--text-secondary)",
                  lineHeight: "1.6",
                  textAlign: "center",
                  maxWidth: "480px",
                  margin: "0 auto 24px",
                }}
              >
                The feed is free to browse. Subscribe to get real-time push and
                email alerts the moment Trump moves a stock — so you don&apos;t
                have to keep refreshing it yourself.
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
          <RedirectToFeed />
        </Show>
      </div>
    </div>
  );
}
