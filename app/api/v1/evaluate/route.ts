import { ApiError, limitedBody, runApi } from "@/server/http";
import { sessionSchema } from "@/server/session-schema";
import { runConsultation } from "../../../../consultation";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request): Promise<Response> {
  return runApi(request, new ApiError("evaluation_failed", 500), async (signal, measure) => {
    const body = limitedBody(request, 512 * 1024, signal);
    const input: unknown = await body.json().catch((error: unknown) => {
      if (error instanceof ApiError) throw error;
      throw new ApiError("invalid_session", 400);
    });
    const checked = sessionSchema.safeParse(input);
    if (!checked.success) throw new ApiError("invalid_session", 400);
    const start = performance.now();
    try {
      return await runConsultation(checked.data, signal);
    } finally {
      measure("evaluation", start);
    }
  }, 115_000);
}
