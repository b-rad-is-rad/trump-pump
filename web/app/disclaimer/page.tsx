import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Legal Disclaimer — Trump Pump",
  description:
    "Trump Pump is an informational service, not financial advice. Read the full legal disclaimer covering investment risk, data accuracy, and limitations of liability.",
};

const sections: { heading: string; body: React.ReactNode }[] = [
  {
    heading: "Not Financial or Investment Advice",
    body: (
      <>
        Trump Pump is an informational and educational service. Nothing on this
        website, in the signal feed, or in any alert, email, or notification we
        send constitutes financial, investment, trading, or other advice.
        Signals are observations about publicly available information — they
        are not recommendations, offers, or solicitations to buy, sell, or
        hold any security or other financial instrument.
      </>
    ),
  },
  {
    heading: "Not a Registered Investment Advisor",
    body: (
      <>
        Trump Pump is not a registered investment advisor, broker-dealer, or
        financial planner, and is not registered with the U.S. Securities and
        Exchange Commission or any other regulatory authority. Trump Pump is
        not a fiduciary and has no fiduciary duty to you or any third party.
        We do not provide personalized advice and nothing we publish takes
        your individual financial situation, objectives, or risk tolerance
        into account.
      </>
    ),
  },
  {
    heading: "No Guarantees",
    body: (
      <>
        Trump Pump makes no guarantee of investment outcomes. Signals,
        scores, and rankings are general information — they are not tailored
        to any individual&apos;s financial needs, objectives, or situation. A
        signal reflects an observed event, not a prediction of what a stock
        will do. Past performance — of any stock, signal, or pattern — is not
        indicative of future results.
      </>
    ),
  },
  {
    heading: "Investment Risk",
    body: (
      <>
        Investing in securities involves significant risk, including the
        possible loss of your entire principal. Markets are volatile and
        prices can move sharply and unpredictably. Never invest money you
        cannot afford to lose, and always do your own research before making
        any investment decision.
      </>
    ),
  },
  {
    heading: "Data Accuracy and Timeliness",
    body: (
      <>
        Trump Pump aggregates publicly available information, including Truth
        Social posts, U.S. Office of Government Ethics periodic transaction
        reports (Form 278-T), public news feeds, and market data providers.
        This data is collected and analyzed automatically, including by
        artificial intelligence models, and may be delayed, incomplete,
        misclassified, or otherwise inaccurate. In particular, financial
        disclosure filings are made public days or weeks after the underlying
        trades occur, and disclosed amounts are broad ranges rather than exact
        figures. We work to surface this information quickly and accurately,
        but we cannot warrant that everything we publish is accurate,
        complete, or current. Verify anything important against the primary
        sources before acting on it.
      </>
    ),
  },
  {
    heading: "Third-Party Content",
    body: (
      <>
        Portions of the service are derived from third-party sources that
        Trump Pump does not control. We are not responsible or liable for the
        accuracy or availability of any third-party content, and a link to or
        analysis of third-party material does not imply our endorsement of it.
      </>
    ),
  },
  {
    heading: "No Affiliation",
    body: (
      <>
        Trump Pump is an independent service. It is not affiliated with,
        endorsed by, or connected to Donald J. Trump, the Trump Organization,
        Trump Media &amp; Technology Group, Truth Social, the U.S. government,
        or any government agency. All trademarks and names belong to their
        respective owners and are used for identification purposes only.
      </>
    ),
  },
  {
    heading: "No Legal or Tax Advice",
    body: (
      <>
        Nothing on this website should be construed as legal, tax, or
        accounting advice. Consult a qualified professional — such as a
        licensed financial advisor, attorney, or accountant — before acting
        on anything you read here.
      </>
    ),
  },
  {
    heading: "Limitation of Liability",
    body: (
      <>
        To the maximum extent permitted by law, Trump Pump and its operators
        shall not be liable for any loss or damage — including trading
        losses, lost profits, or incidental or consequential damages — arising
        from your use of, or reliance on, the service or any information it
        provides. The service is provided &quot;as is&quot; and &quot;as
        available,&quot; without warranties of any kind, express or implied.
      </>
    ),
  },
];

export default function DisclaimerPage() {
  return (
    <div className="flex flex-col flex-1">
      <div
        style={{ maxWidth: "640px" }}
        className="mx-auto w-full px-6 py-8 md:py-12"
      >
        <div className="mb-10 fade-up">
          <h1 className="font-display text-3xl gradient-text mb-3">
            Legal Disclaimer
          </h1>
          <p
            className="text-sm"
            style={{ color: "var(--text-secondary)", lineHeight: "1.7" }}
          >
            Trump Pump tracks publicly available information. It is not
            financial advice, and it does not guarantee investment outcomes.
            Please read the following carefully before using the service.
          </p>
        </div>

        <div className="flex flex-col gap-8 fade-up">
          {sections.map(({ heading, body }) => (
            <section key={heading}>
              <h2
                className="text-sm font-semibold mb-2"
                style={{ color: "var(--text-primary)" }}
              >
                {heading}
              </h2>
              <p
                className="text-sm"
                style={{ color: "var(--text-secondary)", lineHeight: "1.7", margin: 0 }}
              >
                {body}
              </p>
            </section>
          ))}
        </div>

        <p
          className="text-xs mt-12"
          style={{ color: "var(--text-muted)" }}
        >
          Last updated: July 1, 2026
        </p>
      </div>
    </div>
  );
}
