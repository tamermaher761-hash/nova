import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/server/http";
import { deleteTask, getTask, updateTask } from "@/server/services/task.service";

type Ctx = RouteContext<"/api/tasks/[id]">;

export const GET = withUser(async (ctx, _req: NextRequest, { params }: Ctx) => {
  const { id } = await params;
  return NextResponse.json({ task: await getTask(ctx, id) });
});

/** PATCH /api/tasks/:id — any subset of fields, plus `status`. */
export const PATCH = withUser(async (ctx, req: NextRequest, { params }: Ctx) => {
  const { id } = await params;
  return NextResponse.json({ task: await updateTask(ctx, id, await req.json()) });
});

/** DELETE /api/tasks/:id — soft delete. */
export const DELETE = withUser(async (ctx, _req: NextRequest, { params }: Ctx) => {
  const { id } = await params;
  await deleteTask(ctx, id);
  return new NextResponse(null, { status: 204 });
});
