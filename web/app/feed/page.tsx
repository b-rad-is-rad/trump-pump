import { Suspense } from "react";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import SignalFeed from "../components/signal-feed";
import NotificationBanner from "../components/notification-banner";

export default async function FeedPage() {
  const { userId, has } = await auth();
  if (!userId) {
    redirect("/");
  }
  if (!has({ plan: "subscriber" })) {
    redirect("/pricing");
  }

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
        <Suspense fallback={null}>
          <SignalFeed />
        </Suspense>
      </div>
    </div>
  );
}
