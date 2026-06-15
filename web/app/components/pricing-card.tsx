"use client";

import { useState } from "react";
import { SignUpButton } from "@clerk/nextjs";

export default function PricingCard() {
  const [annual, setAnnual] = useState(false);

  const price = annual ? 8 : 10;
  const period = annual ? "/ month" : "/ month";
  const billing = annual ? "Billed $96 / year" : "Billed monthly";

  return (
    <div
      className="signal-card-wrap"
    >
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

        {/* Billing toggle */}
        <div className="flex items-center justify-center gap-3 mb-5">
          <span
            className="font-data text-xs"
            style={{
              color: !annual ? "var(--text-primary)" : "var(--text-dim)",
              fontWeight: !annual ? 600 : 400,
              cursor: "pointer",
            }}
            onClick={() => setAnnual(false)}
          >
            Monthly
          </span>
          <button
            onClick={() => setAnnual(!annual)}
            style={{
              width: "44px",
              height: "24px",
              borderRadius: "12px",
              border: "none",
              background: annual
                ? "var(--accent-orange)"
                : "var(--border-hover)",
              position: "relative",
              cursor: "pointer",
              transition: "background 0.2s ease",
            }}
          >
            <div
              style={{
                width: "18px",
                height: "18px",
                borderRadius: "50%",
                background: "white",
                position: "absolute",
                top: "3px",
                left: annual ? "23px" : "3px",
                transition: "left 0.2s ease",
              }}
            />
          </button>
          <div className="flex items-center gap-2">
            <span
              className="font-data text-xs"
              style={{
                color: annual ? "var(--text-primary)" : "var(--text-dim)",
                fontWeight: annual ? 600 : 400,
                cursor: "pointer",
              }}
              onClick={() => setAnnual(true)}
            >
              Annual
            </span>
            {!annual && (
              <span
                className="pill pill-green"
                style={{ padding: "1px 6px", fontSize: "9px" }}
              >
                Save 20%
              </span>
            )}
          </div>
        </div>

        {/* Price */}
        <div className="flex items-baseline justify-center gap-1 mb-1">
          <span
            className="font-display gradient-text"
            style={{ fontSize: "48px" }}
          >
            ${price}
          </span>
          <span
            className="font-data text-sm"
            style={{ color: "var(--text-dim)" }}
          >
            {period}
          </span>
        </div>
        <p
          className="font-data text-xs mb-6"
          style={{ color: "var(--text-dim)" }}
        >
          {billing}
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
            "Live stock prices and purchase price tracking",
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
        <SignUpButton>
          <button
            className="btn-gradient"
            style={{ width: "100%", padding: "12px 24px" }}
          >
            Subscribe
          </button>
        </SignUpButton>
      </div>
    </div>
  );
}
