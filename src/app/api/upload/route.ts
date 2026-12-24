import { toUserMessage } from "@/lib/server/errors";
import { inspectUpload, readRequest } from "@/lib/server/validate";

export const runtime = "nodejs";

/** Check a picture before the workspace opens: is it usable, and how big is it? Nothing is stored. */
export async function POST(req: Request) {
  try {
    const { file } = await readRequest(req);
    return Response.json(await inspectUpload(file));
  } catch (err) {
    const { message, status } = toUserMessage(err);
    return Response.json({ error: message }, { status });
  }
}
