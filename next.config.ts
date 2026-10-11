import type { NextConfig } from "next";
import { securityHeaders } from "./src/server/security/headers";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  devIndicators: false, // the floating "N" badge covered the bottom nav on phones
  experimental: {
    // The dev MCP server mirrors every browser log line into .next/dev/logs; on some machines those
    // writes are picked up by the file watcher → rebuild → full page reload → new log line → loop.
    mcpServer: false,
  },
  // The service worker must never be cached, or updates never reach installed apps.
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders(process.env.NODE_ENV !== "production") },
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
