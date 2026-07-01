import { Resend } from "resend";
import { getSSMParam } from "./ssm";

const SSM_PREFIX = "/trump-pump";
export const ALERTS_FROM_EMAIL = "alerts@trump-pump.lol";

interface ClerkUser {
  id: string;
  email_addresses: Array<{
    email_address: string;
    id: string;
  }>;
  primary_email_address_id: string;
  unsafe_metadata?: Record<string, unknown>;
}

// Fetch primary email addresses for all active `subscriber`-plan Clerk users
// who haven't opted out of email notifications.
export async function getSubscriberEmails(clerkSecretKey: string): Promise<string[]> {
  const headers = { Authorization: `Bearer ${clerkSecretKey}` };
  const emails: string[] = [];
  let offset = 0;
  const limit = 100;

  while (true) {
    const res = await fetch(
      `https://api.clerk.com/v1/users?limit=${limit}&offset=${offset}`,
      { headers }
    );

    if (!res.ok) {
      console.error(`Clerk API error: ${res.status} ${await res.text()}`);
      break;
    }

    const users = (await res.json()) as ClerkUser[];
    if (users.length === 0) break;

    // Check subscriptions in parallel (batches of 10 to avoid rate limits)
    const CONCURRENCY = 10;
    for (let i = 0; i < users.length; i += CONCURRENCY) {
      const batch = users.slice(i, i + CONCURRENCY);
      const results = await Promise.all(
        batch.map(async (user) => {
          try {
            const subRes = await fetch(
              `https://api.clerk.com/v1/users/${user.id}/billing/subscription`,
              { headers }
            );
            if (!subRes.ok) return null;
            const sub = (await subRes.json()) as any;
            const isActive = sub.status === "active" &&
              sub.subscription_items?.some(
                (item: any) => item.plan?.slug === "subscriber" && item.status === "active"
              );
            if (!isActive) return null;
            // Respect email notification preference (default: opted in)
            if (user.unsafe_metadata?.emailNotifications === false) return null;
            const primary = user.email_addresses.find(
              (e) => e.id === user.primary_email_address_id
            );
            return primary?.email_address ?? null;
          } catch {
            return null;
          }
        })
      );
      for (const email of results) {
        if (email) emails.push(email);
      }
    }

    if (users.length < limit) break;
    offset += limit;
  }

  return emails;
}

// Resolve who should receive an email. In test mode, only the owner (FROM
// address) is notified; otherwise fetch the current subscriber list.
export async function resolveEmailRecipients(testMode: boolean): Promise<string[]> {
  if (testMode) {
    console.log("Test mode: sending email only to owner");
    return [ALERTS_FROM_EMAIL];
  }

  const clerkSecretKey = await getSSMParam(`${SSM_PREFIX}/clerk-secret-key`, true);
  if (!clerkSecretKey) {
    console.log("Clerk secret key not found in SSM, skipping email notifications");
    return [];
  }

  const subscribers = await getSubscriberEmails(clerkSecretKey);
  if (subscribers.length === 0) {
    console.log("No subscribers found, skipping email notifications");
  }
  return subscribers;
}

// Send one email to many recipients via BCC batches (max 50 per Resend call).
export async function sendBulkEmail(opts: {
  resendApiKey: string;
  recipients: string[];
  subject: string;
  html: string;
  text: string;
}): Promise<void> {
  const resend = new Resend(opts.resendApiKey);
  const BATCH_SIZE = 50;

  for (let i = 0; i < opts.recipients.length; i += BATCH_SIZE) {
    const batch = opts.recipients.slice(i, i + BATCH_SIZE);
    try {
      await resend.emails.send({
        from: `Trump Pump <${ALERTS_FROM_EMAIL}>`,
        to: ALERTS_FROM_EMAIL,
        bcc: batch,
        subject: opts.subject,
        html: opts.html,
        text: opts.text,
      });
      console.log(`Email batch sent (${batch.length} recipients)`);
    } catch (err) {
      console.error(`Resend send failed for batch starting at ${i}:`, err);
    }
  }
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
