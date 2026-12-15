import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { problemResponse } from "@/lib/http";
import { normalizeMailgunMessageId, verifyMailgunSignature } from "@/lib/mailgun-webhook";

type MailgunEvent = {
  event?: string;
  severity?: string;
  reason?: string;
  recipient?: string;
  "delivery-status"?: { message?: string; description?: string };
  message?: { headers?: Record<string, string> };
};

type MailgunPayload = Record<string, unknown> & {
  signature?: string | { timestamp?: string; token?: string; signature?: string };
  timestamp?: string;
  token?: string;
  "event-data"?: MailgunEvent;
};

function stringValue(value: unknown) {
  return typeof value === "string" ? value : undefined;
}

function eventStatus(event: string, severity: string | undefined) {
  switch (event) {
    case "delivered":
      return "DELIVERED";
    case "failed":
      return severity === "permanent" ? "BOUNCED" : "FAILED";
    case "complained":
      return "COMPLAINED";
    case "unsubscribed":
      return "UNSUBSCRIBED";
    default:
      return null;
  }
}

async function readPayload(request: Request): Promise<MailgunPayload> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return (await request.json()) as MailgunPayload;
  }
  if (contentType.includes("form")) {
    return Object.fromEntries(await request.formData()) as MailgunPayload;
  }
  return (await request.json()) as MailgunPayload;
}

export async function POST(request: Request) {
  try {
    const signingKey = process.env.MAILGUN_WEBHOOK_SIGNING_KEY;
    if (!signingKey) {
      return problemResponse({
        status: 503,
        detail: "Mailgun webhook signing is not configured.",
      });
    }

    const payload = await readPayload(request);
    const nested = typeof payload.signature === "object" ? payload.signature : undefined;
    const timestamp = nested?.timestamp ?? payload.timestamp ?? "";
    const token = nested?.token ?? payload.token ?? "";
    const signature = nested?.signature ?? stringValue(payload.signature) ?? "";

    if (!verifyMailgunSignature({ timestamp, token, signature }, signingKey)) {
      return problemResponse({ status: 401, detail: "Invalid Mailgun webhook signature." });
    }

    const event = payload["event-data"] ?? (payload as unknown as MailgunEvent);
    const eventName = stringValue(event.event) ?? "";
    const messageId = normalizeMailgunMessageId(
      event.message?.headers?.["message-id"] ?? event.message?.headers?.["Message-Id"] ?? "",
    );
    const status = eventStatus(eventName, event.severity);

    if (!messageId || !status) {
      return NextResponse.json({ ok: true, updated: 0 });
    }

    // Scope provider message IDs to a single workspace when configured. A
    // deployment with multiple centers must set MAILGUN_CENTER_ID so a webhook
    // can never update another center's recipient rows.
    const configuredCenterId = process.env.MAILGUN_CENTER_ID?.trim();
    if (!configuredCenterId) {
      const centers = await db.center.count();
      if (centers > 1) {
        return problemResponse({
          status: 503,
          detail: "Set MAILGUN_CENTER_ID before accepting webhooks for multiple centers.",
        });
      }
    }
    const reason = event.reason ?? event["delivery-status"]?.description ?? event["delivery-status"]?.message ?? null;
    const recipient = event.recipient;
    const updated = await db.messageRecipient.updateMany({
      where: {
        providerMessageId: messageId,
        ...(configuredCenterId ? { centerId: configuredCenterId } : {}),
        ...(recipient ? { parentContact: { email: { equals: recipient, mode: "insensitive" } } } : {}),
      },
      data: {
        deliveryStatus: status,
        bounceReason: reason ? reason.slice(0, 500) : null,
      },
    });

    return NextResponse.json({ ok: true, updated: updated.count });
  } catch (error) {
    console.error("Mailgun webhook failed", error);
    return problemResponse({ status: 500, detail: "Could not process the Mailgun event." });
  }
}
