/** The caller's address as the host sees it. On Vercel the platform sets these headers itself (a client can't forge them); locally there are none. */
export function clientIp(headers: Headers): string {
  const real = headers.get("x-real-ip")?.trim();
  const first = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = real || first || "";
  return /^[0-9a-fA-F:.]{3,45}$/.test(ip) ? ip.toLowerCase() : "unknown";
}

/** Addresses we never block or count (nobody to block): the local machine and «unknown». */
export const isUnblockable = (ip: string) => ip === "unknown" || ip === "::1" || ip === "127.0.0.1" || ip.startsWith("::ffff:127.");
