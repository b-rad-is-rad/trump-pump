import type { Metadata } from "next";
import { ClerkProvider, SignInButton, SignUpButton, Show, UserButton } from "@clerk/nextjs";
import "./globals.css";

export const metadata: Metadata = {
  title: "Trump Pump",
  description: "Trump stock signal feed",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full">
      <body className="min-h-full flex flex-col">
        <ClerkProvider>
          {/* Top gradient line */}
          <div
            style={{
              height: "2px",
              background: "var(--gradient-horizontal)",
            }}
          />

          <header
            className="sticky top-0 z-50"
            style={{
              background: "rgba(8, 8, 12, 0.8)",
              backdropFilter: "blur(20px) saturate(180%)",
              borderBottom: "1px solid var(--border-subtle)",
            }}
          >
            <div
              style={{ maxWidth: "960px" }}
              className="mx-auto px-6 py-4 flex items-center justify-between"
            >
              <div className="flex items-center gap-4">
                <span className="font-display text-xl gradient-text tracking-tight">
                  TRUMP PUMP
                </span>
                <div className="hidden sm:flex items-center gap-2">
                  <div className="live-dot" />
                  <span
                    className="font-data text-xs uppercase tracking-wider"
                    style={{ color: "var(--text-dim)" }}
                  >
                    Live
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <Show when="signed-out">
                  <div className="flex gap-2">
                    <div className="btn-ghost" style={{ padding: "6px 14px", fontSize: "12px" }}>
                      <SignInButton />
                    </div>
                    <div className="btn-gradient" style={{ padding: "6px 16px", fontSize: "12px" }}>
                      <SignUpButton />
                    </div>
                  </div>
                </Show>
                <Show when="signed-in">
                  <UserButton />
                </Show>
              </div>
            </div>
          </header>

          <main className="flex-1 relative" style={{ zIndex: 1 }}>
            {children}
          </main>

          <footer style={{ borderTop: "1px solid var(--border-subtle)" }}>
            <div
              style={{ maxWidth: "960px" }}
              className="mx-auto px-6 py-5 flex items-center justify-between"
            >
              <span
                className="text-xs uppercase tracking-wider font-medium"
                style={{ color: "var(--text-muted)" }}
              >
                Not financial advice
              </span>
              <span
                className="text-xs"
                style={{ color: "var(--text-muted)" }}
              >
                &copy; 2025 Trump Pump
              </span>
            </div>
          </footer>
        </ClerkProvider>
      </body>
    </html>
  );
}
