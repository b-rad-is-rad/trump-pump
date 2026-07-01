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
        <NotificationBanner />
        <FeedIntro />
        <Suspense fallback={null}>
          <SignalFeed />
        </Suspense>
      </div>
    </div>
  );
}
