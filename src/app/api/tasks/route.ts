import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/server/http";
import { createTask, listTasks } from "@/server/services/task.service";
import { TASK_VIEWS, type TaskView } from "@/lib/validation/task";

/** GET /api/tasks?view=today|upcoming|all|completed */
export const GET = withUser(async (ctx, req: NextRequest) => {
  const view = req.nextUrl.searchParams.get("view") ?? "all";
  if (!TASK_VIEWS.includes(view as TaskView)) return NextResponse.json({ error: "INVALID_VIEW" }, { status: 400 });
  return NextResponse.json({ tasks: await listTasks(ctx, view as TaskView) });
});

/** POST /api/tasks  { title, description?, priority?, due?: {date,time}, estimatedMinutes?, category?, tags? } */
export const POST = withUser(async (ctx, req: NextRequest) => {
  const task = await createTask(ctx, await req.json());
  return NextResponse.json({ task }, { status: 201 });
});
