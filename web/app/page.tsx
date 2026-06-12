import { Show } from "@clerk/nextjs";
import SignalFeed from "./components/signal-feed";

export default function Home() {
  return (
    <div className="flex flex-col flex-1 p-4 md:p-8">
      <div className="max-w-4xl mx-auto w-full">
        <Show when="signed-out">
          <div className="bevel p-8 text-center mt-12">
            <h1 className="text-4xl glow-green mb-4 tracking-widest">
              TRUMP PUMP
            </h1>
            <div className="hr-retro my-4" />
            <p className="text-xl mb-2" style={{ color: "var(--gold)" }}>
              // SIGNAL TERMINAL //
            </p>
            <p className="mb-6" style={{ color: "var(--text-muted)" }}>
              Real-time Trump stock signals.
              <br />
              Endorsements. Filings. Convergence alerts.
            </p>
            <p className="glow-green blink text-lg">
              {">>>"} SIGN IN TO ACCESS THE FEED {"<<<"}
            </p>
            <div className="hr-retro my-4" />
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              Monitoring Truth Social, news feeds, and financial filings.
            </p>
          </div>
        </Show>
        <Show when="signed-in">
          <div className="flex items-center gap-3 mb-4">
            <h1 className="text-2xl glow-green tracking-wider">
              {">"} SIGNAL_FEED.log
            </h1>
            <span className="blink glow-green text-xl">_</span>
          </div>
          <SignalFeed />
        </Show>
      </div>
    </div>
  );
}
