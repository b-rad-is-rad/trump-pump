import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

export async function eventExists(
  tableName: string,
  ticker: string,
  sortKey: string
): Promise<boolean> {
  const result = await ddb.send(
    new GetCommand({
      TableName: tableName,
      Key: { ticker, sort_key: sortKey },
    })
  );
  return !!result.Item;
}

export async function writeEvent(
  tableName: string,
  ticker: string,
  sortKey: string,
  eventType: string,
  eventDate: string,
  eventDetails: Record<string, unknown>
): Promise<void> {
  await ddb.send(
    new PutCommand({
      TableName: tableName,
      Item: {
        ticker,
        sort_key: sortKey,
        event_type: eventType,
        event_date: eventDate,
        event_details: eventDetails,
      },
    })
  );
}

export async function writeEventIfNew(
  tableName: string,
  ticker: string,
  sortKey: string,
  eventType: string,
  eventDate: string,
  eventDetails: Record<string, unknown>
): Promise<boolean> {
  const exists = await eventExists(tableName, ticker, sortKey);
  if (exists) return false;
  await writeEvent(tableName, ticker, sortKey, eventType, eventDate, eventDetails);
  return true;
}
