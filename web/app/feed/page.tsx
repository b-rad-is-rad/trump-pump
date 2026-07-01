import { Suspense } from "react";
import type { Metadata } from "next";
import SignalFeed from "../components/signal-feed";
import NotificationBanner from "../components/notification-banner";
import FeedIntro from "../components/feed-intro";

export const metadata: Metadata = {
  title: "Pump Watch — Trump's Market-Moving Signals",
  description:
    "The live feed of Trump's stock endorsements, financial disclosures, and policy catalysts — scored and ranked by signal strength.",
  openGraph: {
    title: "Pump Watch — Trump's Market-Moving Signals",
    description:
      "The live feed of Trump's stock endorsements, financial disclosures, and policy catalysts — scored and ranked by signal strength.",
  },
};

export default async function FeedPage() {
  return (
    <div className="flex flex-col flex-1">
      <div
        style={{ maxWidth: "960px" }}
        className="mx-auto w-full px-6 py-8 md:py-12"
      >
        <div className="flex items-end justify-between mb-6 fade-up">
          <div>
            <h1 className="font-display text-3xl md:text-4xl gradient-text">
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

        <NotificationBanner />
        <FeedIntro />
        <Suspense fallback={null}>
          <SignalFeed />
        </Suspense>
      </div>
    </div>
  );
}
