import nodemailer from "nodemailer";

const mailgunApiKey = process.env.MAILGUN_API_KEY;
const mailgunDomain = process.env.MAILGUN_DOMAIN;
const mailgunApiBase = process.env.MAILGUN_API_BASE || "https://api.mailgun.net/v3";

const mailgunFrom = process.env.MAILGUN_FROM || `Classman <hello@${mailgunDomain ?? "localhost"}>`;
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 150;

export type EmailResult =
  | { provider: "mailgun"; id: string | null }
  | { provider: "smtp"; id: null }
  | { provider: "preview"; id: null };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function retryable(status: number) {
  return status === 408 || status === 429 || status >= 500;
}

// Try Mailgun API first. Returns false only when Mailgun is not configured so
// sendEmail can decide between SMTP fallback and a development preview.
async function sendViaMailgun(to: string, subject: string, text: string): Promise<false | { id: string | null }> {
  if (!mailgunApiKey || !mailgunDomain) {
    console.info(`Mailgun not configured - skipping email send to ${to}`);
    return false;
  }

  const formData = new URLSearchParams();
  formData.append("from", mailgunFrom);
  formData.append("to", to);
  formData.append("subject", subject);
  formData.append("text", text);

  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(`${mailgunApiBase}/${mailgunDomain}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`api:${mailgunApiKey}`).toString("base64")}`,
        },
        body: formData,
        signal: AbortSignal.timeout(10_000),
      });

      if (response.ok) {
        const payload = await response.json().catch(() => null) as { id?: string } | null;
        return { id: payload?.id ?? null };
      }

      const errorText = await response.text().catch(() => "Unknown error");
      lastError = new Error(`Mailgun API error (${response.status}): ${errorText}`);
      if (!retryable(response.status) || attempt === MAX_ATTEMPTS) break;
    } catch (error) {
      lastError = error;
      if (attempt === MAX_ATTEMPTS) break;
    }
    await sleep(RETRY_DELAY_MS * 2 ** (attempt - 1));
  }

  throw lastError instanceof Error ? lastError : new Error("Mailgun send failed.");
}

export async function sendEmail(to: string, subject: string, text: string): Promise<EmailResult> {
  let mailgunError: unknown;
  try {
    const result = await sendViaMailgun(to, subject, text);
    if (result) return { provider: "mailgun", id: result.id };
  } catch (error) {
    mailgunError = error;
    console.error("Mailgun send failed:", error);
  }

  // Fall back to SMTP only when explicitly configured (production with real SMTP credentials).
  const hasSmtpConfig = !!process.env.SMTP_HOST && !!process.env.SMTP_FROM;
  if (hasSmtpConfig) {
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT ?? 587),
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
        : undefined,
    });
    await transport.sendMail({ from: process.env.SMTP_FROM, to, subject, text });
    return { provider: "smtp", id: null };
  }

  // Surface Mailgun failures to callers (invitation emailSent flags, message delivery).
  if (mailgunError) throw mailgunError;

  // If neither Mailgun nor SMTP is configured, inform via console (development mode)
  console.info(`Email preview for ${to}: ${subject}\n${text}`);
  return { provider: "preview", id: null };
}
