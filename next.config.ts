import type { NextConfig } from "next";

const extraDevOrigins = (process.env.DEV_ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  poweredByHeader: false,
  output: "standalone",
  // Allow the dev server (HMR) to be used from localhost, Tailscale, or configured LAN origins.
  allowedDevOrigins: [
    "localhost",
    "127.0.0.1",
    "*.ts.net",
    ...extraDevOrigins,
  ],
};

export default nextConfig;
