import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda";
import { getSSMParam, putSSMParam } from "../../shared/ssm";

const SSM_PREFIX = "/trump-pump";
const LAST_SEEN_PARAM = `${SSM_PREFIX}/disclosure-scraper/last-seen-date`;
const OGE_API_URL = "https://extapps2.oge.gov/201/Presiden.nsf/API.xsp/v2/rest";
const FILINGS_BUCKET = process.env.FILINGS_BUCKET || "trump-pump-filings-615292856538";
const FILING_PROCESSOR_FUNCTION = process.env.FILING_PROCESSOR_FUNCTION || "trump-pump-filing-processor";

const s3 = new S3Client({});
const lambda = new LambdaClient({});

interface OGEEntry {
  type: string;
  name: string;
  agency: string;
  title: string;
  level: string;
  docDate: string;
  amended: string;
}

interface OGEResponse {
  draw?: number;
  recordsTotal: number;
  recordsFiltered: number;
  data: OGEEntry[];
}

interface Filing {
  pdfUrl: string;
  pdfFilename: string;
  docDate: string;
}

function extractPdfUrl(typeHtml: string): string | null {
  const match = typeHtml.match(/href='([^']+)'/);
  return match ? match[1] : null;
}

function extractTypeLabel(typeHtml: string): string {
  const match = typeHtml.match(/>([^<]+)</);
  return match ? match[1].trim() : typeHtml;
}

function extractFilename(pdfUrl: string): string {
  const decoded = decodeURIComponent(pdfUrl);
  const parts = decoded.split("/");
  return parts[parts.length - 1];
}

async function fetchRecentEntries(): Promise<OGEEntry[]> {
  const url = `${OGE_API_URL}?draw=1&start=0&length=1000`;
  const response = await fetch(url, {
    headers: { "User-Agent": "TrumpPump/1.0" },
  });

  if (!response.ok) {
    throw new Error(`OGE API failed: ${response.status} ${response.statusText}`);
  }

  const data: OGEResponse = await response.json();
  console.log(`Fetched ${data.data.length} entries (total: ${data.recordsTotal})`);
  return data.data;
}

function findTrump278Filings(entries: OGEEntry[]): Filing[] {
  const filings: Filing[] = [];

  for (const entry of entries) {
    if (!entry.name.toLowerCase().includes("trump")) continue;

    const typeLabel = extractTypeLabel(entry.type);
    if (!typeLabel.toLowerCase().includes("278 transaction")) continue;

    const pdfUrl = extractPdfUrl(entry.type);
    if (!pdfUrl) {
      console.log(`No PDF URL found for entry: ${entry.name} ${entry.docDate}`);
      continue;
    }

    filings.push({
      pdfUrl,
      pdfFilename: extractFilename(pdfUrl),
      docDate: entry.docDate,
    });
  }

  return filings;
}

function parseDocDate(docDate: string): Date {
  // Format: "2026-05-14T04:20:28"
  return new Date(docDate);
}

async function downloadPdf(url: string): Promise<Buffer> {
  const response = await fetch(url, {
    headers: { "User-Agent": "TrumpPump/1.0" },
  });

  if (!response.ok) {
    throw new Error(`PDF download failed: ${response.status} ${response.statusText}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

async function uploadToS3(bucket: string, key: string, pdfBuffer: Buffer): Promise<void> {
  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: pdfBuffer,
      ContentType: "application/pdf",
    })
  );
  console.log(`Uploaded to s3://${bucket}/${key}`);
}

async function invokeFilingProcessor(bucket: string, key: string): Promise<void> {
  const payload = JSON.stringify({ bucket, key });

  await lambda.send(
    new InvokeCommand({
      FunctionName: FILING_PROCESSOR_FUNCTION,
      InvocationType: "Event", // async — don't wait for Opus to finish
      Payload: Buffer.from(payload),
    })
  );

  console.log(`Invoked filing-processor for ${key} (async)`);
}

interface LambdaEvent {
  test?: boolean;
}

export async function handler(event: LambdaEvent = {}): Promise<{ found: number; processed: number }> {
  const testMode = event.test ?? false;
  if (testMode) console.log("*** TEST MODE — skipping filing-processor invocation ***");
  // Get the last-seen date from SSM
  const lastSeenStr = await getSSMParam(LAST_SEEN_PARAM);
  const lastSeenDate = lastSeenStr ? new Date(lastSeenStr) : new Date("2026-05-14T00:00:00");
  console.log(`Last seen date: ${lastSeenDate.toISOString()}`);

  // Fetch recent entries from OGE
  const entries = await fetchRecentEntries();

  // Filter for Trump 278-T filings
  const filings = findTrump278Filings(entries);
  console.log(`Found ${filings.length} Trump 278-T filing(s) total`);

  // Find new filings (newer than last seen)
  const newFilings = filings.filter((f) => parseDocDate(f.docDate) > lastSeenDate);
  console.log(`${newFilings.length} new filing(s) since ${lastSeenDate.toISOString()}`);

  if (newFilings.length === 0) {
    console.log("No new filings found.");
    return { found: filings.length, processed: 0 };
  }

  // Process each new filing
  let latestDate = lastSeenDate;

  for (const filing of newFilings) {
    console.log(`Processing: ${filing.pdfFilename} (${filing.docDate})`);

    // Download PDF
    const pdfBuffer = await downloadPdf(filing.pdfUrl);
    console.log(`Downloaded ${(pdfBuffer.length / 1024 / 1024).toFixed(1)}MB PDF`);

    // Upload to S3
    const s3Key = filing.pdfFilename;
    await uploadToS3(FILINGS_BUCKET, s3Key, pdfBuffer);

    // Invoke filing processor (skip in test mode)
    if (testMode) {
      console.log(`Test mode: skipping filing-processor invocation for ${s3Key}`);
    } else {
      await invokeFilingProcessor(FILINGS_BUCKET, s3Key);
    }

    // Track latest date
    const docDate = parseDocDate(filing.docDate);
    if (docDate > latestDate) {
      latestDate = docDate;
    }
  }

  // Update last-seen date
  await putSSMParam(LAST_SEEN_PARAM, latestDate.toISOString());
  console.log(`Updated last seen date to ${latestDate.toISOString()}`);

  return { found: filings.length, processed: newFilings.length };
}
