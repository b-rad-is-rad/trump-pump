"use client";

import { useUser } from "@clerk/nextjs";
import { useState } from "react";

export default function NotificationBanner() {
  const { user } = useUser();
  const [dismissed, setDismissed] = useState(false);

  if (!user) return null;
  if (user.unsafeMetadata?.notificationBannerDismissed) return null;
  if (dismissed) return null;

  async function handleDismiss() {
    setDismissed(true);
    if (!user) return;
    await user.update({
      unsafeMetadata: {
        ...user.unsafeMetadata,
        notificationBannerDismissed: true,
      },
    });
  }

  return (
    <div
      className="fade-up"
      style={{
        background: "rgba(255, 107, 44, 0.08)",
        border: "1px solid rgba(255, 107, 44, 0.25)",
        borderRadius: "10px",
        padding: "14px 18px",
        marginBottom: "16px",
        display: "flex",
        alignItems: "start",
        gap: "12px",
      }}
    >
      <span style={{ fontSize: "18px", flexShrink: 0, lineHeight: "1.4" }}>
        &#128276;
      </span>
      <div className="flex-1">
        <p
          className="text-sm"
          style={{ color: "var(--text-primary)", margin: 0, lineHeight: "1.6" }}
        >
          Want real-time push notifications when Trump pumps?
        </p>
        <p
          className="text-xs"
          style={{ color: "var(--text-secondary)", margin: "4px 0 0", lineHeight: "1.5" }}
        >
          Click your profile icon &rarr; Manage Account &rarr; Notifications &rarr; Push Notifications to set up Pushover alerts.
        </p>
      </div>
      <button
        onClick={handleDismiss}
        style={{
          background: "none",
          border: "none",
          cursor: "pointer",
          color: "var(--text-dim)",
          fontSize: "16px",
          padding: "0 4px",
          lineHeight: 1,
          flexShrink: 0,
        }}
        title="Dismiss"
      >
        &times;
      </button>
    </div>
  );
}
