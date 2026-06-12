import { Show } from "@clerk/nextjs";
import SignalFeed from "./components/signal-feed";

export default function Home() {
  return (
    <div className="flex flex-col items-center justify-center flex-1 p-8">
      <Show when="signed-out">
        <h1 className="text-2xl font-bold mb-4">Trump Pump</h1>
        <p className="text-gray-600">Sign in to view the signal feed.</p>
      </Show>
      <Show when="signed-in">
        <h1 className="text-2xl font-bold mb-4">Signal Feed</h1>
        <SignalFeed />
      </Show>
    </div>
  );
}
