import "server-only";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Photos the user sends live on disk (never in the database, never re-sent to the model): the chat shows them from
 * /api/uploads/:id and the model works from a text transcription saved with the message. One folder per user.
 *
 * Where: a folder on disk (`.data/uploads`) in development; a PRIVATE Supabase Storage bucket in production (a serverless function has
 * no disk to keep files on) — chosen by the presence of SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY. Either way only our own route ever
 * serves a file, after checking that it belongs to the signed-in user (the bucket itself is never public).
 */
const supa = () => {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? { url, key, bucket: process.env.SUPABASE_BUCKET || "uploads" } : null;
};
const objectPath = (userId: string, id: string) => `${userId.replace(/[^A-Za-z0-9_-]/g, "_")}/${id}`;
const authHeaders = (key: string) => ({ Authorization: `Bearer ${key}`, apikey: key });

async function supaPut(c: NonNullable<ReturnType<typeof supa>>, objPath: string, buf: Buffer, mediaType: string, retry = true): Promise<void> {
  const r = await fetch(`${c.url}/storage/v1/object/${c.bucket}/${objPath}`, { method: "POST", headers: { ...authHeaders(c.key), "Content-Type": mediaType, "x-upsert": "false" }, body: new Uint8Array(buf) });
  if (r.ok) return;
  // First upload ever: the bucket doesn't exist yet. Make it (private) and try once more.
  if (retry && (r.status === 404 || r.status === 400)) {
    await fetch(`${c.url}/storage/v1/bucket`, { method: "POST", headers: { ...authHeaders(c.key), "Content-Type": "application/json" }, body: JSON.stringify({ id: c.bucket, name: c.bucket, public: false }) });
    return supaPut(c, objPath, buf, mediaType, false);
  }
  throw new Error(`storage_${r.status}`);
}

const ROOT = process.env.UPLOADS_DIR ?? path.join(process.cwd(), ".data", "uploads");
export const MAX_IMAGES = 20;
export const MAX_IMAGE_BYTES = 6 * 1024 * 1024; // the browser shrinks photos first; this is the hard server limit

export type ImageType = "image/jpeg" | "image/png" | "image/webp";

/** The real type comes from the file's own bytes — a client-declared type is never trusted. */
export function sniffImage(buf: Uint8Array): ImageType | null {
  if (buf.length > 12 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length > 12 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf.length > 12 && buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) return "image/webp";
  return null;
}

const ID = /^[a-f0-9]{24}$/;
const dir = (userId: string) => path.join(ROOT, userId.replace(/[^A-Za-z0-9_-]/g, "_"));

export async function saveImage(userId: string, buf: Buffer): Promise<{ id: string; mediaType: ImageType }> {
  const mediaType = sniffImage(buf);
  if (!mediaType || buf.length > MAX_IMAGE_BYTES) throw new Error("bad_image");
  const id = randomBytes(12).toString("hex");
  const c = supa();
  if (c) {
    await supaPut(c, objectPath(userId, id), buf, mediaType);
    return { id, mediaType };
  }
  await mkdir(dir(userId), { recursive: true });
  await writeFile(path.join(dir(userId), id), buf);
  return { id, mediaType };
}

/** Only the owner can read a file: the path is built from the signed-in user's id, never from the URL. */
export async function readImage(userId: string, id: string): Promise<{ buf: Buffer; mediaType: ImageType } | null> {
  if (!ID.test(id)) return null;
  const c = supa();
  if (c) {
    try {
      const r = await fetch(`${c.url}/storage/v1/object/authenticated/${c.bucket}/${objectPath(userId, id)}`, { headers: authHeaders(c.key) });
      if (!r.ok) return null;
      const buf = Buffer.from(await r.arrayBuffer());
      const mediaType = sniffImage(buf);
      return mediaType ? { buf, mediaType } : null;
    } catch {
      return null;
    }
  }
  try {
    const buf = await readFile(path.join(dir(userId), id));
    const mediaType = sniffImage(buf);
    return mediaType ? { buf, mediaType } : null;
  } catch {
    return null;
  }
}

export const uploadUrl = (id: string) => `/api/uploads/${id}`;
export const uploadIdFromUrl = (url: string) => /^\/api\/uploads\/([a-f0-9]{24})$/.exec(url)?.[1] ?? null;
