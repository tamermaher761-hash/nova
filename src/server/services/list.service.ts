import "server-only";
import { db } from "@/server/db/client";
import { NotFoundError, ValidationError } from "@/server/errors";
import type { ServiceContext } from "./context";

/** Named lists with tick-off items («قائمة التسوق»), and quick notes. Names match loosely: «التسوق» = «قائمة التسوق» = «تسوق». */
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[ً-ٟـ]/g, "")
    .replace(/[إأآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/^(قائمه|قايمه|لستة|ليستة|list)\s+/, "")
    .replace(/^ال/, "")
    .replace(/\s+/g, " ")
    .trim();

export type ListDTO = { id: string; name: string; open: { id: string; text: string }[]; done: { id: string; text: string }[] };

async function findList(ctx: ServiceContext, name: string) {
  const want = norm(name);
  const all = await db.userList.findMany({ where: { userId: ctx.userId }, include: { items: { orderBy: { createdAt: "asc" } } } });
  return all.find((l) => norm(l.name) === want) ?? all.find((l) => norm(l.name).includes(want) || want.includes(norm(l.name))) ?? null;
}

const toDTO = (l: { id: string; name: string; items: { id: string; text: string; done: boolean }[] }): ListDTO => ({
  id: l.id,
  name: l.name,
  open: l.items.filter((i) => !i.done).map(({ id, text }) => ({ id, text })),
  done: l.items.filter((i) => i.done).map(({ id, text }) => ({ id, text })),
});

export async function addToList(ctx: ServiceContext, name: string, items: string[]) {
  const clean = [...new Set(items.map((i) => i.trim()).filter(Boolean))].slice(0, 50);
  if (!name.trim() || !clean.length) throw new ValidationError("Empty", { items: "شو بدي أضيف؟" });
  let list = await findList(ctx, name);
  const created = !list;
  list ??= await db.userList.create({ data: { userId: ctx.userId, name: name.trim().slice(0, 60) }, include: { items: true } });
  const have = new Set(list.items.filter((i) => !i.done).map((i) => norm(i.text)));
  const fresh = clean.filter((t) => !have.has(norm(t)));
  if (fresh.length) await db.listItem.createMany({ data: fresh.map((text) => ({ listId: list!.id, text: text.slice(0, 200) })) });
  await db.userList.update({ where: { id: list.id }, data: { updatedAt: new Date() } });
  return { list: await getList(ctx, list.name), added: fresh, alreadyThere: clean.filter((t) => !fresh.includes(t)), created };
}

export async function getList(ctx: ServiceContext, name: string): Promise<ListDTO> {
  const l = await findList(ctx, name);
  if (!l) throw new NotFoundError("List");
  return toDTO(l);
}

export async function allLists(ctx: ServiceContext): Promise<ListDTO[]> {
  const rows = await db.userList.findMany({ where: { userId: ctx.userId }, include: { items: { orderBy: { createdAt: "asc" } } }, orderBy: { updatedAt: "desc" }, take: 30 });
  return rows.map(toDTO);
}

/** Tick, untick or remove the items whose text contains each of `matches`. «all» = every open item. */
export async function changeItems(ctx: ServiceContext, name: string, matches: string[] | "all", action: "check" | "uncheck" | "remove") {
  const l = await findList(ctx, name);
  if (!l) throw new NotFoundError("List");
  const want = matches === "all" ? null : matches.map(norm).filter(Boolean);
  const hit = l.items.filter((i) => (want ? want.some((w) => norm(i.text).includes(w)) : action === "uncheck" ? i.done : !i.done));
  const ids = hit.map((i) => i.id);
  if (ids.length) {
    if (action === "remove") await db.listItem.deleteMany({ where: { id: { in: ids } } });
    else await db.listItem.updateMany({ where: { id: { in: ids } }, data: { done: action === "check" } });
  }
  const missed = want ? want.filter((w) => !l.items.some((i) => norm(i.text).includes(w))) : [];
  return { list: await getList(ctx, l.name), changed: hit.map((i) => i.text), notFound: missed };
}

export async function clearDone(ctx: ServiceContext, name: string) {
  const l = await findList(ctx, name);
  if (!l) throw new NotFoundError("List");
  const r = await db.listItem.deleteMany({ where: { listId: l.id, done: true } });
  return { list: await getList(ctx, l.name), removed: r.count };
}

export async function deleteList(ctx: ServiceContext, name: string) {
  const l = await findList(ctx, name);
  if (!l) throw new NotFoundError("List");
  await db.userList.delete({ where: { id: l.id } });
  return { name: l.name, items: l.items.length };
}

// ── notes ──────────────────────────────────────────────────────────────────────────────────────
export async function saveNote(ctx: ServiceContext, input: { title?: string | null; content: string }) {
  const content = input.content.trim();
  if (!content) throw new ValidationError("Empty", { content: "الملاحظة فاضية" });
  const n = await db.note.create({ data: { userId: ctx.userId, title: input.title?.trim().slice(0, 100) || null, content: content.slice(0, 5000), source: ctx.actor === "AI" ? "AI_CHAT" : "MANUAL" } });
  return { id: n.id, title: n.title, content: n.content };
}

export async function findNotes(ctx: ServiceContext, query?: string, limit = 8) {
  const q = query?.trim();
  const rows = await db.note.findMany({
    where: { userId: ctx.userId, deletedAt: null, ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { content: { contains: q, mode: "insensitive" } }] } : {}) },
    orderBy: { updatedAt: "desc" },
    take: limit,
  });
  return rows.map((n) => ({ id: n.id, title: n.title, content: n.content.slice(0, 600), updated: n.updatedAt.toISOString().slice(0, 10) }));
}

export async function deleteNote(ctx: ServiceContext, id: string) {
  const r = await db.note.updateMany({ where: { id, userId: ctx.userId, deletedAt: null }, data: { deletedAt: new Date() } });
  if (!r.count) throw new NotFoundError("Note");
}
