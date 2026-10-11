export const MAX_PHOTOS = 20;

/** Phone photos are 3–10 MB: shrink in the browser (long edge ≤ maxEdge, JPEG) so 20 of them upload fast and stay readable. */
export async function shrinkImage(file: File, maxEdge = 1600, quality = 0.82): Promise<Blob> {
  const bmp = await createImageBitmap(file); // honours EXIF rotation in modern browsers
  const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("no canvas");
  g.fillStyle = "#fff"; // transparent PNGs → white, not black
  g.fillRect(0, 0, w, h);
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", quality));
  if (!blob) throw new Error("encode failed");
  return blob;
}

/** More photos → a little smaller each, so the whole message stays light (still sharp enough to read handwriting). */
export const edgeFor = (count: number) => (count <= 4 ? 1800 : count <= 10 ? 1500 : 1200);

/** Why a photo failed, in the person's words. `e` is what shrinkImage / uploadImage threw. */
export function uploadFailure(e: unknown): string {
  const code = e instanceof Error ? e.message : "";
  if (code === "415") return "الصورة مش مدعومة. استخدم JPEG أو PNG أو WebP.";
  if (code === "413") return "الصورة كبيرة كثير.";
  if (code === "429") return "رفعت صور كثير بسرعة. استنى شوي وجرّب.";
  if (code === "401") return "انتهت جلستك. سجّل دخول وجرّب كمان مرة.";
  if (/^\d{3}$/.test(code)) return "ما قدرت أحفظ الصورة عالسيرفر. جرّب كمان مرة بعد شوي.";
  return "ما قدرت أقرأ هالصورة. إذا هي HEIC (آيفون)، غيّر الكاميرا لـ «الأكثر توافقاً» أو جرّب صورة ثانية.";
}

export async function uploadImage(blob: Blob): Promise<{ id: string; url: string; mediaType: string }> {
  const form = new FormData();
  form.append("file", blob, "photo.jpg");
  const r = await fetch("/api/uploads", { method: "POST", body: form });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}
