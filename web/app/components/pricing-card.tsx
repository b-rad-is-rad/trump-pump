export default function PricingCard() {
  return (
    <div className="signal-card-wrap">
      <div
        className="signal-card"
        style={{ padding: "32px 28px", textAlign: "center" }}
      >
        <div
          className="font-display text-xl mb-2"
          style={{ color: "var(--text-primary)" }}
        >
          Get In On The Pump
        </div>
        <p
          className="text-sm mb-5"
          style={{ color: "var(--text-secondary)", lineHeight: "1.6" }}
        >
          Sign up to access the full signal feed with real-time alerts.
        </p>

        {/* Price */}
        <div className="flex items-baseline justify-center gap-1 mb-1">
          <span
            className="font-display gradient-text"
            style={{ fontSize: "48px" }}
          >
            $10
          </span>
          <span
            className="font-data text-sm"
            style={{ color: "var(--text-dim)" }}
          >
            / month
          </span>
        </div>
        <p
          className="font-data text-xs mb-6"
          style={{ color: "var(--text-dim)" }}
        >
          Billed monthly &middot; Cancel anytime
        </p>

        {/* Features */}
        <div
          className="flex flex-col gap-3 mb-8 text-left"
          style={{ padding: "0 8px" }}
        >
          {[
            "Real-time email and push notifications (SMS coming soon!)",
            "Full signal feed with searchable history",
            "Filter by ticker, signal level, or event type",
            "Event timeline showing how signals converge",
            "Live stock prices and Trump purchase price tracking",
          ].map((feature, i) => (
            <div key={i} className="flex items-center gap-3">
              <span style={{ color: "var(--accent-orange)", fontSize: "14px" }}>
                &#x2713;
              </span>
              <span
                className="text-sm"
                style={{ color: "var(--text-primary)", opacity: 0.75 }}
              >
                {feature}
              </span>
            </div>
          ))}
        </div>

        {/* CTA */}
        <a
          href="/pricing"
          className="btn-gradient"
          style={{ width: "100%", padding: "12px 24px", display: "block", textDecoration: "none", color: "white" }}
        >
          Subscribe
        </a>
      </div>
    </div>
  );
}
