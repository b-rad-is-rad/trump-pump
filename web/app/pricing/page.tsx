import { PricingTable } from "@clerk/nextjs";

export default function PricingPage() {
  return (
    <div className="flex flex-col flex-1">
      <div
        style={{ maxWidth: "640px" }}
        className="mx-auto w-full px-6 py-8 md:py-12"
      >
        <div className="text-center mb-10 fade-up">
          <h1 className="font-display text-3xl gradient-text mb-3">
            Subscribe to Trump Pump
          </h1>
          <p
            className="text-sm"
            style={{ color: "var(--text-secondary)", lineHeight: "1.7" }}
          >
            The feed is free to browse. Subscribe for real-time push and email
            alerts the moment Trump moves a stock. Cancel anytime.
          </p>
        </div>

        <PricingTable
          appearance={{
            options: {
              elevation: "raised",
            },
          }}
        />
      </div>
    </div>
  );
}
