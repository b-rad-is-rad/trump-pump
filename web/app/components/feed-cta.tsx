export default function FeedCta() {
  return (
    <div className="gradient-border fade-up" style={{ marginBottom: "24px" }}>
      <div
        className="flex items-center justify-between gap-4 flex-wrap"
        style={{ padding: "16px 18px" }}
      >
        <div>
          <p
            className="text-sm"
            style={{ color: "var(--text-primary)", fontWeight: 500, margin: 0 }}
          >
            Get alerted the moment Trump moves a stock
          </p>
          <p
            className="text-xs"
            style={{ color: "var(--text-secondary)", margin: "4px 0 0", lineHeight: 1.5 }}
          >
            The feed is free to browse — subscribe for real-time push and email
            alerts on every new signal.
          </p>
        </div>
        <a
          href="/pricing"
          className="btn-gradient"
          style={{ padding: "10px 22px", textDecoration: "none", color: "white", whiteSpace: "nowrap" }}
        >
          Subscribe
        </a>
      </div>
    </div>
  );
}
