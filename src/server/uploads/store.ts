import "server-only";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { get as blobGet, put as blobPut } from "@vercel/blob";

/**
 * Photos the user sends live on disk (never in the database, never re-sent to the model): the chat shows them from
 * /api/uploads/:id and the model works from a text transcription saved with the message. One folder per user.
 *
 * Where: a folder on disk (`.data/uploads`) in development; a PRIVATE Vercel Blob store in production (a serverless function has no
 * disk to keep files on) — chosen by the presence of BLOB_READ_WRITE_TOKEN. Either way only our own route ever serves a file, after
 * checking that it belongs to the signed-in user.
 */
const blobEnabled = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN);
const blobPath = (userId: string, id: string) => `uploads/${userId.replace(/[^A-Za-z0-9_-]/g, "_")}/${id}`;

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
  if (blobEnabled()) {
    await blobPut(blobPath(userId, id), buf, { access: "private", addRandomSuffix: false, contentType: mediaType });
    return { id, mediaType };
  }
  await mkdir(dir(userId), { recursive: true });
  await writeFile(path.join(dir(userId), id), buf);
  return { id, mediaType };
}

/** Only the owner can read a file: the path is built from the signed-in user's id, never from the URL. */
export async function readImage(userId: string, id: string): Promise<{ buf: Buffer; mediaType: ImageType } | null> {
  if (!ID.test(id)) return null;
  if (blobEnabled()) {
    try {
      const r = await blobGet(blobPath(userId, id), { access: "private" });
      if (!r || r.statusCode !== 200) return null;
      const buf = Buffer.from(await new Response(r.stream).arrayBuffer());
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
