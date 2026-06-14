import { SQSClient, SendMessageCommand } from "@aws-sdk/client-sqs";

const sqs = new SQSClient({});

interface MacroDetails {
  reasoning: string;
  quote: string;
  event_date: string;
  source: string;
  url: string | null;
}

export async function sendSignalGenMessage(
  ticker: string,
  macro?: MacroDetails
): Promise<void> {
  const queueUrl = process.env.SIGNAL_QUEUE_URL;
  if (!queueUrl) {
    console.log("SIGNAL_QUEUE_URL not set, skipping signal gen message");
    return;
  }

  const body: Record<string, unknown> = { ticker };
  if (macro) {
    body.macro = macro;
  }

  await sqs.send(
    new SendMessageCommand({
      QueueUrl: queueUrl,
      MessageBody: JSON.stringify(body),
    })
  );

  console.log(`Signal gen message sent for ${ticker}`);
}
