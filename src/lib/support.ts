import { z } from "zod";

export type SupportContact = {
  email?: string;
  url?: string;
};

export function getSupportContact(): SupportContact | undefined {
  const rawEmail = process.env.SUPPORT_EMAIL?.trim();
  const rawUrl = process.env.SUPPORT_URL?.trim();
  const email = rawEmail && z.email().safeParse(rawEmail).success ? rawEmail : undefined;

  let url: string | undefined;
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") url = parsed.toString();
    } catch {
      url = undefined;
    }
  }

  return email || url ? { email, url } : undefined;
}
