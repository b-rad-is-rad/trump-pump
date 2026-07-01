import type { Metadata } from "next";
import { ClerkProvider, SignInButton, Show } from "@clerk/nextjs";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import UserButtonWithNotifications from "./components/user-button-with-notifications";
import "./globals.css";

export const metadata: Metadata = {
  title: "Trump Pump — Donald Trump Stock Trade Tracker",
  description:
    "The Donald Trump stock trade tracker. Follow Trump's stock trades, endorsements, financial disclosures, and policy signals in real time — scored, ranked, and alerted the moment they happen.",
  openGraph: {
    title: "Trump Pump — Donald Trump Stock Trade Tracker",
    description:
      "The Donald Trump stock trade tracker. Follow Trump's stock trades, endorsements, financial disclosures, and policy signals in real time — scored, ranked, and alerted the moment they happen.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full scroll-smooth dark">
      <body className="min-h-full flex flex-col">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "WebSite",
              name: "Trump Pump",
              alternateName: "Donald Trump Stock Trade Tracker",
              url: "https://trump-pump.lol",
            }),
          }}
        />
        <ClerkProvider>
          {/* Top gradient line */}
          <div
            style={{
              height: "2px",
              background: "var(--gradient-horizontal)",
            }}
          />

          <header
            className="sticky top-0"
            style={{
              background: "rgba(8, 8, 12, 0.8)",
              backdropFilter: "blur(20px) saturate(180%)",
              borderBottom: "1px solid var(--border-subtle)",
              zIndex: 10,
            }}
          >
            <div
              style={{ maxWidth: "960px" }}
              className="mx-auto px-6 py-4 flex items-center justify-between"
            >
              <div className="flex items-center gap-6">
                <a
                  href="/"
                  className="font-display text-xl gradient-text tracking-tight"
                  style={{ textDecoration: "none" }}
                >
                  TRUMP PUMP
                </a>
                <a href="/feed" className="nav-link text-sm">
                  Feed
                </a>
              </div>

              <div className="flex items-center gap-3">
                <Show when="signed-out">
                  <div className="flex gap-2">
                    <SignInButton>
                      <button className="btn-ghost" style={{ padding: "6px 14px", fontSize: "12px" }}>
                        Sign In
                      </button>
                    </SignInButton>
                    <a href="/pricing" className="btn-gradient" style={{ padding: "6px 16px", fontSize: "12px", textDecoration: "none", color: "white" }}>
                      Sign Up
                    </a>
                  </div>
                </Show>
                <Show when="signed-in">
                  <UserButtonWithNotifications />
                </Show>
              </div>
            </div>
          </header>

          <main className="flex-1">
            {children}
          </main>

          <footer style={{ borderTop: "1px solid var(--border-subtle)" }}>
            <div
              style={{ maxWidth: "960px" }}
              className="mx-auto px-6 py-5 flex items-center justify-between"
            >
              <a
                href="/disclaimer"
                className="text-xs uppercase tracking-wider font-medium nav-link"
                style={{ color: "var(--text-muted)", textDecoration: "none" }}
              >
                Not financial advice
              </a>
              <span
                className="text-xs"
                style={{ color: "var(--text-muted)" }}
              >
                &copy; 2026 Trump Pump
              </span>
            </div>
          </footer>
        </ClerkProvider>
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
