const REQUEST_DEADLINE_MS = 27_000;

export class ApiError extends Error {
  constructor(readonly code: string, readonly status: number) {
    super(code);
  }
}

export function apiJson(data: unknown, status: number, start: number, phases: Record<string, number> = {}): Response {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Server-Timing": [["api", performance.now() - start] as const, ...Object.entries(phases)].map(([name, ms]) => `${name};dur=${ms.toFixed(1)}`).join(", "),
    },
  });
}

export async function runApi(
  request: Request,
  fallback: ApiError,
  run: (signal: AbortSignal, measure: (name: string, since: number) => void) => Promise<unknown>,
  deadlineMs = REQUEST_DEADLINE_MS,
): Promise<Response> {
  const start = performance.now();
  const phases: Record<string, number> = {};
  const measure = (name: string, since: number) => { phases[name] = performance.now() - since; };
  const timeout = new AbortController();
  const signal = AbortSignal.any([request.signal, timeout.signal]);
  const timer = setTimeout(() => timeout.abort(), deadlineMs);
  let abort: () => void = () => {};
  try {
    const interrupted = new Promise<never>((_, reject) => {
      abort = () => reject(new ApiError("request_timeout", 504));
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
    });
    const data = await Promise.race([interrupted, run(signal, measure)]);
    return apiJson(data, 200, start, phases);
  } catch (error) {
    const failure = error instanceof ApiError ? error : fallback;
    return apiJson({ error: failure.code }, failure.status, start, phases);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

export function limitedBody(request: Request, maxBytes: number, signal: AbortSignal): Response {
  if (Number(request.headers.get("content-length")) > maxBytes) {
    throw new ApiError("upload_too_large", 413);
  }
  let bytes = 0;
  const body = request.body?.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > maxBytes) throw new ApiError("upload_too_large", 413);
        controller.enqueue(chunk);
      },
    }),
    { signal },
  );
  return new Response(body, { headers: request.headers });
}
