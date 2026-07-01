import { SQSClient, SendMessageCommand } from "@aws-sdk/client-sqs";

const sqs = new SQSClient({});

interface SignalGenOptions {
  test?: boolean;
  // When true, signal-emitter upserts the signal but skips the per-ticker
  // email. Used by the filing-processor, which sends one consolidated
  // disclosure email itself instead of one email per ticker.
  suppressEmail?: boolean;
}

export async function sendSignalGenMessage(
  ticker: string,
  opts: SignalGenOptions = {}
): Promise<void> {
  const queueUrl = process.env.SIGNAL_QUEUE_URL;
  if (!queueUrl) {
    console.log("SIGNAL_QUEUE_URL not set, skipping signal gen message");
    return;
  }

  const body: Record<string, unknown> = { ticker };
  if (opts.test) {
    body.test = true;
  }
  if (opts.suppressEmail) {
    body.suppressEmail = true;
  }

  await sqs.send(
    new SendMessageCommand({
      QueueUrl: queueUrl,
      MessageBody: JSON.stringify(body),
    })
  );

  console.log(`Signal gen message sent for ${ticker}`);
}
