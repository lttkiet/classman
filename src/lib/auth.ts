import { betterAuth } from "better-auth";
import { twoFactor } from "better-auth/plugins";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email";

/**
 * Resolve the auth base URL.
 *
 * When `BETTER_AUTH_URL` is set (production/Vercel) it is used as-is so
 * redirects and callbacks point at the public origin.
 *
 * Otherwise (local dev / self-hosted LAN) a dynamic config is used so the app
 * accepts sign-in from localhost and from private LAN ranges
 * (10.x, 172.16-31.x, 192.168.x) without hard-coding a machine's DHCP address.
 * better-auth resolves `baseURL` per request from the `Host` header and trusts
 * matching `Origin` values, which is what fixes "Invalid origin" on LAN.
 */
const configuredUrl = process.env.BETTER_AUTH_URL?.trim();
const baseURL: string | {
  allowedHosts: string[];
  protocol: "http";
  fallback: string;
} = configuredUrl
  ? configuredUrl
  : {
    allowedHosts: [
      "localhost",
      "127.0.0.1",
      "::1",
      // Private IPv4 ranges (wildcard patterns cover DHCP-assigned LAN IPs).
      "10.*.*.*",
      "172.16.*.*",
      "172.17.*.*",
      "172.18.*.*",
      "172.19.*.*",
      "172.20.*.*",
      "172.21.*.*",
      "172.22.*.*",
      "172.23.*.*",
      "172.24.*.*",
      "172.25.*.*",
      "172.26.*.*",
      "172.27.*.*",
      "172.28.*.*",
      "172.29.*.*",
      "172.30.*.*",
      "172.31.*.*",
      "192.168.*.*",
      // Tailscale / CGNAT range 100.64.0.0/10 (100.64.0.0 – 100.127.255.255).
      "100.6*.*.*",
      "100.7*.*.*",
      "100.8*.*.*",
      "100.9*.*.*",
      "100.10*.*.*",
      "100.11*.*.*",
      "100.12*.*.*",
    ],
    protocol: "http",
    fallback: "http://localhost:3000",
  };

export const auth = betterAuth({
  appName: "Classman",
  baseURL,
  ...(process.env.NODE_ENV === "development"
    ? {
        trustedOrigins: [
          ...(configuredUrl ? [new URL(configuredUrl).origin] : []),
          "http://localhost:3000",
          "http://127.0.0.1:3000",
          "http://[::1]:3000",
        ],
      }
    : {}),
  secret: process.env.BETTER_AUTH_SECRET,
  database: prismaAdapter(db, { provider: "postgresql" }),
  plugins: [twoFactor({ issuer: "Classman" })],
  user: {
    deleteUser: {
      enabled: true,
    },
    changeEmail: {
      enabled: true,
      sendChangeEmailConfirmation: async ({ user, newEmail, url }) => {
        await sendEmail(user.email, "Confirm your Classman email change", `Confirm the change to ${newEmail}: ${url}`);
      },
    },
  },
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    sendResetPassword: async ({ user, url }) => {
      await sendEmail(user.email, "Reset your Classman password", `Reset your password: ${url}`);
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      await sendEmail(user.email, "Verify your Classman email", `Verify your email: ${url}`);
    },
  },
});
