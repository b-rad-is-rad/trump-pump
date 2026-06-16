"use client";

import { useUser } from "@clerk/nextjs";
import { useState } from "react";

const PUSHOVER_URL = process.env.NEXT_PUBLIC_PUSHOVER_GROUP_URL!;

export default function NotificationsPage() {
  const { user } = useUser();
  const emailEnabled = user?.unsafeMetadata?.emailNotifications !== false;
  const [saving, setSaving] = useState(false);

  async function toggleEmail() {
    if (!user || saving) return;
    setSaving(true);
    try {
      await user.update({
        unsafeMetadata: {
          ...user.unsafeMetadata,
          emailNotifications: !emailEnabled,
        },
      });
    } catch (err) {
      console.error("Failed to update notification preference:", err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ padding: "0 4px" }}>
      <h1
        className="font-display text-xl"
        style={{ color: "#EEEEF4", marginBottom: "6px" }}
      >
        Notification Settings
      </h1>
      <p
        className="text-sm"
        style={{ color: "#C8C8DC", lineHeight: "1.6", marginBottom: "24px" }}
      >
        Configure how you receive signal alerts.
      </p>

      {/* Email Notifications */}
      <div
        className="font-data text-xs uppercase tracking-wider"
        style={{ color: "#EEEEF4", marginBottom: "12px", fontWeight: 700 }}
      >
        Email Notifications
      </div>

      <div
        style={{
          background: "rgba(255, 255, 255, 0.04)",
          border: "1px solid rgba(255, 255, 255, 0.08)",
          borderRadius: "10px",
          padding: "16px 20px",
          marginBottom: "24px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "16px",
        }}
      >
        <div>
          <p
            className="text-sm"
            style={{ color: "#C8C8DC", lineHeight: "1.5", margin: 0 }}
          >
            Receive email alerts when new or upgraded signals are detected.
          </p>
          <p
            className="text-xs"
            style={{ color: "#9090A8", marginTop: "4px", marginBottom: 0 }}
          >
            Sent to your account email address.
          </p>
        </div>
        <button
          onClick={toggleEmail}
          disabled={saving}
          style={{
            cursor: saving ? "wait" : "pointer",
            fontSize: "11px",
            padding: "0",
            background: "none",
            border: "none",
            display: "flex",
            alignItems: "center",
            gap: "6px",
            color: emailEnabled ? "#FF6B2C" : "#9090A8",
            flexShrink: 0,
            fontFamily: "inherit",
          }}
        >
          <span style={{
            width: "32px",
            height: "18px",
            borderRadius: "9px",
            background: emailEnabled ? "#FF6B2C" : "transparent",
            border: emailEnabled ? "1px solid #FF6B2C" : "1px solid #9090A8",
            position: "relative",
            display: "inline-block",
            transition: "all 0.2s",
            opacity: saving ? 0.5 : 1,
          }}>
            <span style={{
              width: "12px",
              height: "12px",
              borderRadius: "50%",
              background: emailEnabled ? "white" : "#9090A8",
              position: "absolute",
              top: "2px",
              left: emailEnabled ? "17px" : "2px",
              transition: "left 0.2s",
            }} />
          </span>
          {emailEnabled ? "On" : "Off"}
        </button>
      </div>

      {/* Push Notifications */}
      <div
        className="font-data text-xs uppercase tracking-wider"
        style={{ color: "#EEEEF4", marginBottom: "8px", fontWeight: 700 }}
      >
        Push Notifications
      </div>

      <p
        className="text-sm"
        style={{ color: "#C8C8DC", lineHeight: "1.6", marginBottom: "16px" }}
      >
        We use an iOS and Android app called{" "}
        <a
          href="https://pushover.net"
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: "#FF8A52", textDecoration: "none" }}
        >
          Pushover
        </a>{" "}
        for real-time notifications.
      </p>

      {/* Benefits */}
      <div
        style={{
          background: "rgba(255, 255, 255, 0.04)",
          border: "1px solid rgba(255, 255, 255, 0.08)",
          borderRadius: "10px",
          padding: "16px 20px",
          marginBottom: "16px",
        }}
      >
        <ul style={{ margin: 0, paddingLeft: "18px" }}>
          {[
            "Instant push notifications to iOS, Android, and desktop",
            "Configurable notification sounds per priority level",
            "Quiet hours — no alerts while you sleep",
            "No ads, no tracking — just notifications",
          ].map((item) => (
            <li
              key={item}
              className="text-sm"
              style={{
                color: "#C8C8DC",
                lineHeight: "1.6",
                marginBottom: "6px",
              }}
            >
              {item}
            </li>
          ))}
        </ul>
      </div>

      {/* Action buttons */}
      <div className="flex gap-3" style={{ marginBottom: "12px" }}>
        <a
          href={PUSHOVER_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-ghost"
          style={{
            display: "inline-block",
            padding: "8px 16px",
            fontSize: "12px",
            textDecoration: "none",
            color: "#C8C8DC",
          }}
        >
          Enable Pushover Notifications &rarr;
        </a>
        <a
          href="https://apps.apple.com/us/app/pushover-notifications/id506088175"
          target="_blank"
          rel="noopener noreferrer"
          className="btn-ghost"
          style={{
            display: "inline-block",
            padding: "8px 16px",
            fontSize: "12px",
            textDecoration: "none",
            color: "#C8C8DC",
          }}
        >
          iOS App
        </a>
        <a
          href="https://play.google.com/store/apps/details?id=net.superblock.pushover"
          target="_blank"
          rel="noopener noreferrer"
          className="btn-ghost"
          style={{
            display: "inline-block",
            padding: "8px 16px",
            fontSize: "12px",
            textDecoration: "none",
            color: "#C8C8DC",
          }}
        >
          Android App
        </a>
      </div>

      {/* Pricing note */}
      <p
        className="text-xs"
        style={{
          color: "#9090A8",
          lineHeight: "1.6",
          marginBottom: "20px",
        }}
      >
        Pushover has a 30-day free trial, then a one-time $5 purchase per
        platform. Trump Pump does not charge extra for push notifications.
      </p>

      {/* Unsubscribe section */}
      <div
        style={{
          borderTop: "1px solid rgba(255, 255, 255, 0.06)",
          paddingTop: "16px",
        }}
      >
        <div
          className="font-data text-xs uppercase tracking-wider"
          style={{ color: "#8888A8", marginBottom: "8px" }}
        >
          Already subscribed?
        </div>
        <p
          className="text-sm"
          style={{
            color: "#C8C8DC",
            lineHeight: "1.6",
            marginBottom: "12px",
          }}
        >
          To stop receiving push notifications, visit the same subscription
          page and click &ldquo;Unsubscribe&rdquo;, or remove Trump Pump from
          your subscriptions in the Pushover app.
        </p>
        <a
          href={PUSHOVER_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-ghost"
          style={{
            padding: "6px 14px",
            fontSize: "12px",
            textDecoration: "none",
            color: "#C8C8DC",
          }}
        >
          Manage Subscription
        </a>
      </div>

      {/* Future notification channels */}
      <div
        style={{
          borderTop: "1px solid rgba(255, 255, 255, 0.06)",
          paddingTop: "16px",
          marginTop: "20px",
        }}
      >
        <div
          className="font-data text-xs uppercase tracking-wider"
          style={{ color: "#8888A8", marginBottom: "8px" }}
        >
          Coming Soon
        </div>
        <p
          className="text-sm"
          style={{
            color: "#9090A8",
            lineHeight: "1.6",
          }}
        >
          SMS notification preferences will be available here soon.
        </p>
      </div>
    </div>
  );
}
