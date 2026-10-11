import "server-only";
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";
import type { Readable } from "node:stream";

/**
 * Opens a web address the USER gave us, from our server. That is exactly how a server gets turned against its own network
 * («open http://169.254.169.254/…» or «http://localhost:5433»), so nothing here trusts the address:
 *  • only http / https, only the usual ports, no user:password@ tricks;
 *  • the host is resolved by OUR lookup, and every address it returns must be public — checked at connection time, so a name that
 *    answers differently the second time (DNS rebinding) is still refused; literal IPs are checked up front;
 *  • redirects are followed by hand (max 5) and every hop goes through the same checks;
 *  • the answer is cut at a size limit (also after decompression) and the whole thing has a deadline.
 */
export class LinkError extends Error {
  constructor(
    public code: "invalid_url" | "unsupported_scheme" | "blocked_host" | "blocked_port" | "too_many_redirects" | "timeout" | "network" | "certificate",
    message?: string,
  ) {
    super(message ?? code);
  }
}

const PORTS = new Set(["", "80", "443", "8080", "8443"]);
const CERT_CODES = /^(CERT_|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS_CERT|ERR_SSL_|HOSTNAME_MISMATCH)/;

/** Anything that isn't a normal public address: loopback, private ranges, link-local (cloud metadata!), CGNAT, multicast, documentation… */
export function isPrivateIp(ip: string): boolean {
  const v = net.isIP(ip);
  if (v === 4) {
    const [a, b, c] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113)
    );
  }
  if (v === 6) {
    const words = expandV6(ip);
    if (!words) return true;
    const embedded = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
    const [w0, w1, w2, w3, w4, w5, w6, w7] = words;
    if (words.every((w) => w === 0) || (words.slice(0, 7).every((w) => w === 0) && w7 === 1)) return true; // :: and ::1
    if (w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0 && (w5 === 0xffff || w5 === 0)) return isPrivateIp(embedded(w6, w7)); // ::ffff:a.b.c.d and the old ::a.b.c.d
    if (w0 === 0x64 && w1 === 0xff9b) return isPrivateIp(embedded(w6, w7)); // NAT64
    if (w0 === 0x2002) return isPrivateIp(embedded(w1, w2)); // 6to4
    if ((w0 & 0xfe00) === 0xfc00 || (w0 & 0xffc0) === 0xfe80 || (w0 & 0xff00) === 0xff00) return true; // unique-local, link-local, multicast
    if (w0 === 0x2001 && w1 === 0x0db8) return true; // documentation
    return false;
  }
  return true; // not an IP at all → never connect
}

function expandV6(ip: string): number[] | null {
  let s = ip.split("%")[0];
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (dotted) {
    const p = dotted[1].split(".").map(Number);
    s = s.slice(0, -dotted[1].length) + ((p[0] << 8) | p[1]).toString(16) + ":" + ((p[2] << 8) | p[3]).toString(16);
  }
  const [head, tail] = s.split("::");
  const h = head ? head.split(":") : [];
  const t = tail !== undefined ? (tail ? tail.split(":") : []) : [];
  const fill = tail !== undefined ? 8 - h.length - t.length : 0;
  if (fill < 0) return null;
  const all = [...h, ...Array(fill).fill("0"), ...t].map((x) => parseInt(x || "0", 16));
  return all.length === 8 && all.every((n) => Number.isInteger(n) && n >= 0 && n <= 0xffff) ? all : null;
}

/** Checks the URL itself (before any connection). Returns the parsed URL. */
export function parsePublicUrl(raw: string): URL {
  let text = raw.trim();
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = `https://${text}`; // «example.com/page»
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    throw new LinkError("invalid_url");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new LinkError("unsupported_scheme", u.protocol);
  if (u.username || u.password) throw new LinkError("invalid_url", "credentials in the address");
  if (!PORTS.has(u.port)) throw new LinkError("blocked_port", u.port);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost") || host === "localhost") throw new LinkError("blocked_host", host);
  if (net.isIP(host) && isPrivateIp(host)) throw new LinkError("blocked_host", host);
  return u;
}

/** dns.lookup that refuses non-public answers — runs for the real connection, so what we checked is what we connect to. */
function safeLookup(hostname: string, options: dns.LookupOptions, cb: (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void) {
  dns.lookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return cb(err, "", 0);
    const list = addrs as dns.LookupAddress[];
    if (!list.length || list.some((a) => isPrivateIp(a.address))) {
      const e: NodeJS.ErrnoException = new Error("blocked_host");
      e.code = "NOVA_BLOCKED_HOST";
      return cb(e, "", 0);
    }
    if (options.all) return cb(null, list);
    cb(null, list[0].address, list[0].family);
  });
}

export type Fetched = {
  finalUrl: URL;
  chain: URL[]; // every address on the way, the first one included
  status: number;
  contentType: string;
  disposition: string;
  body: Buffer;
  truncated: boolean;
  /** An error that came AFTER we had a usable answer is not stored; connection-level failures throw. */
};

type Opts = { maxBytes?: number; timeoutMs?: number; maxRedirects?: number };

export async function fetchPublic(raw: string, opts: Opts = {}): Promise<Fetched> {
  const maxBytes = opts.maxBytes ?? 700_000;
  const deadline = Date.now() + (opts.timeoutMs ?? 10_000);
  const maxRedirects = opts.maxRedirects ?? 5;
  let url = parsePublicUrl(raw);
  const chain: URL[] = [url];
  for (let hop = 0; ; hop++) {
    const res = await request(url, deadline);
    const status = res.statusCode ?? 0;
    const loc = res.headers.location;
    if (status >= 300 && status < 400 && loc) {
      res.resume();
      if (hop >= maxRedirects) throw new LinkError("too_many_redirects");
      let next: URL;
      try {
        next = new URL(loc, url);
      } catch {
        throw new LinkError("invalid_url");
      }
      url = parsePublicUrl(next.href);
      chain.push(url);
      continue;
    }
    const type = String(res.headers["content-type"] ?? "").toLowerCase();
    const disposition = String(res.headers["content-disposition"] ?? "").toLowerCase();
    // We only READ text-like pages; for anything else the headers are the whole answer.
    const readable = /^(text\/|application\/(xhtml\+xml|json|xml|ld\+json))/.test(type) || !type;
    if (!readable || /attachment/.test(disposition)) {
      res.destroy();
      return { finalUrl: url, chain, status, contentType: type, disposition, body: Buffer.alloc(0), truncated: false };
    }
    const { body, truncated } = await readBody(res, maxBytes, deadline);
    return { finalUrl: url, chain, status, contentType: type, disposition, body, truncated };
  }
}

function request(u: URL, deadline: number): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    const lib = u.protocol === "https:" ? https : http;
    const left = deadline - Date.now();
    if (left <= 0) return reject(new LinkError("timeout"));
    const req = lib.request(
      {
        protocol: u.protocol,
        hostname: u.hostname.replace(/^\[|\]$/g, ""),
        port: u.port || undefined,
        path: `${u.pathname}${u.search}`,
        method: "GET",
        lookup: safeLookup as never,
        headers: { "User-Agent": "Mozilla/5.0 (compatible; Oplex-LinkCheck/1.0)", Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5", "Accept-Encoding": "gzip, deflate, br", "Accept-Language": "ar,en;q=0.8" },
      },
      resolve,
    );
    const timer = setTimeout(() => req.destroy(new LinkError("timeout")), left);
    req.on("response", () => clearTimeout(timer));
    req.on("error", (e: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      if (e instanceof LinkError) return reject(e);
      if (e.code === "NOVA_BLOCKED_HOST") return reject(new LinkError("blocked_host", u.hostname));
      if (CERT_CODES.test(e.code ?? "")) return reject(new LinkError("certificate", e.code));
      reject(new LinkError("network", e.code ?? e.message));
    });
    req.end();
  });
}

function readBody(res: http.IncomingMessage, maxBytes: number, deadline: number): Promise<{ body: Buffer; truncated: boolean }> {
  return new Promise((resolve, reject) => {
    const enc = String(res.headers["content-encoding"] ?? "").toLowerCase();
    const stream: Readable = enc === "gzip" ? res.pipe(zlib.createGunzip()) : enc === "deflate" ? res.pipe(zlib.createInflate()) : enc === "br" ? res.pipe(zlib.createBrotliDecompress()) : res;
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const finish = (truncated: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      res.destroy();
      stream.destroy();
      resolve({ body: Buffer.concat(chunks), truncated });
    };
    const timer = setTimeout(() => finish(true), Math.max(500, deadline - Date.now()));
    stream.on("data", (c: Buffer) => {
      size += c.length;
      chunks.push(size > maxBytes ? c.subarray(0, c.length - (size - maxBytes)) : c);
      if (size >= maxBytes) finish(true);
    });
    stream.on("end", () => finish(false));
    stream.on("error", (e) => {
      if (done) return;
      if (chunks.length) return finish(true); // a broken tail after a usable start is still a usable page
      done = true;
      clearTimeout(timer);
      reject(new LinkError("network", e.message));
    });
  });
}
