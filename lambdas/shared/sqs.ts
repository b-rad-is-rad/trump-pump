import { SQSClient, SendMessageCommand } from "@aws-sdk/client-sqs";

const sqs = new SQSClient({});

export async function sendSignalGenMessage(
  ticker: string,
  test?: boolean
): Promise<void> {
  const queueUrl = process.env.SIGNAL_QUEUE_URL;
  if (!queueUrl) {
    console.log("SIGNAL_QUEUE_URL not set, skipping signal gen message");
    return;
  }

  const body: Record<string, unknown> = { ticker };
  if (test) {
    body.test = true;
  }

  await sqs.send(
    new SendMessageCommand({
      QueueUrl: queueUrl,
      MessageBody: JSON.stringify(body),
    })
  );

  console.log(`Signal gen message sent for ${ticker}`);
}
