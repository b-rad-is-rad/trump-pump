import { handler } from "./handler";

handler()
  .then(() => {
    console.log("\nLocal test complete.");
    process.exit(0);
  })
  .catch((err) => {
    console.error("\nLocal test failed:", err);
    process.exit(1);
  });
