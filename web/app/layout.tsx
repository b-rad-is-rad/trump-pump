import type { Metadata } from "next";
import { ClerkProvider, SignInButton, SignUpButton, Show, UserButton } from "@clerk/nextjs";
import "./globals.css";

export const metadata: Metadata = {
  title: "TRUMP PUMP // Signal Terminal",
  description: "Trump stock signal feed - tendies or bust",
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
          {/* Header */}
          <header className="bevel px-4 py-3">
            <div className="max-w-4xl mx-auto flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="text-2xl glow-green tracking-wider">
                  {">"} TRUMP_PUMP.exe
                </span>
                <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                  [v0.1.0]
                </span>
              </div>
              <div className="flex items-center gap-4">
                <Show when="signed-out">
                  <div className="flex gap-2">
                    <div className="btn-retro">
                      <SignInButton />
                    </div>
                    <div className="btn-retro">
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

          {/* Marquee ticker */}
          <div
            className="marquee-track py-1"
            style={{ background: "var(--bg-panel-alt)", borderBottom: "1px solid var(--border-bevel-dark)" }}
          >
            <div className="marquee-content text-sm" style={{ color: "var(--gold)" }}>
              {"*** "}TRUMP PUMP SIGNAL TERMINAL {"***"} NOT FINANCIAL ADVICE {"***"} MONITORING TRUTH SOCIAL // NEWS FEEDS // FINANCIAL FILINGS {"***"} DO YOUR OWN DUE DILIGENCE {"***"}
            </div>
          </div>

          <main className="flex-1">{children}</main>

          {/* Footer */}
          <footer className="bevel px-4 py-3">
            <div className="max-w-4xl mx-auto flex flex-col items-center gap-2 text-center">
              <div className="hr-retro w-full mb-2" />
              <div className="flex items-center gap-4 flex-wrap justify-center text-sm" style={{ color: "var(--text-muted)" }}>
                <span>Best viewed in Netscape Navigator 4.0</span>
                <span style={{ color: "var(--border-bevel-light)" }}>|</span>
                <span>800x600 resolution</span>
                <span style={{ color: "var(--border-bevel-light)" }}>|</span>
                <span className="hit-counter">VISITORS: 000420069</span>
              </div>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                &copy; 2025 TRUMP_PUMP.exe // Not financial advice.
              </p>
            </div>
          </footer>

        </ClerkProvider>
      </body>
    </html>
  );
}
