import type { Metadata } from "next";
import { ClerkProvider, SignInButton, Show, UserButton } from "@clerk/nextjs";
import { dark } from "@clerk/themes";
import "./globals.css";

export const metadata: Metadata = {
  title: "Trump Pump",
  description: "Trump stock signal feed",
};

const clerkAppearance = {
  baseTheme: dark,
  variables: {
    colorBackground: "#16162A",
    colorInputBackground: "#0C0C14",
    colorInputText: "#EEEEF4",
    colorText: "#FFFFFF",
    colorTextSecondary: "#C0C0D0",
    colorPrimary: "#FF6B2C",
    colorDanger: "#FF4757",
    colorSuccess: "#2ED573",
    colorWarning: "#FFA502",
    borderRadius: "8px",
    fontFamily: "'Outfit', system-ui, sans-serif",
    fontSize: "14px",
  },
  elements: {



    card: {
      backgroundColor: "#16162A",
      border: "1px solid #3A3A56",
      borderRadius: "12px",
      boxShadow: "0 4px 24px rgba(0, 0, 0, 0.4)",
    },
    rootBox: {
      width: "100%",
    },
    headerTitle: {
      fontFamily: "'Outfit', sans-serif",
      fontWeight: 700,
    },
    formButtonPrimary: {
      background: "linear-gradient(135deg, #FF6B2C, #D946A8, #8B5CF6)",
      border: "none",
      fontWeight: 600,
    },
    "formButtonPrimary:hover": {
      filter: "brightness(1.1)",
    },
    footerActionLink: {
      color: "#FF8A52",
    },
    identityPreview: {
      backgroundColor: "#16162A",
      border: "1px solid #1E1E32",
    },
    formFieldInput: {
      backgroundColor: "#0C0C14",
      border: "1px solid #1E1E32",
      color: "#EEEEF4",
    },
    "formFieldInput:focus": {
      borderColor: "rgba(255, 107, 44, 0.45)",
      boxShadow: "0 0 0 2px rgba(255, 107, 44, 0.06)",
    },
    userButtonPopoverCard: {
      backgroundColor: "#0F0F16",
      border: "1px solid #1E1E32",
    },
    userButtonPopoverActionButton: {
      color: "#9494B0",
    },
    "userButtonPopoverActionButton:hover": {
      backgroundColor: "#16162A",
      color: "#EEEEF4",
    },
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full scroll-smooth">
      <body className="min-h-full flex flex-col">
        <ClerkProvider appearance={clerkAppearance}>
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
              </div>

              <div className="flex items-center gap-3">
                <Show when="signed-out">
                  <div className="flex gap-2">
                    <SignInButton>
                      <button className="btn-ghost" style={{ padding: "6px 14px", fontSize: "12px" }}>
                        Sign In
                      </button>
                    </SignInButton>
                    <a href="#pricing" className="btn-gradient" style={{ padding: "6px 16px", fontSize: "12px", textDecoration: "none", color: "white" }}>
                      Sign Up
                    </a>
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
