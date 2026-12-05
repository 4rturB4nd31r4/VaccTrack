// Single API layer. Uses frozen mocks until NEXT_PUBLIC_API_URL points at the FastAPI backend.
import { mockEvaluate } from "@/mocks/mockEngine";
import type { EvaluationResponse, Lang, VaccineSessionPayload } from "@/types/contract";
import { toWirePayload } from "./review";

const BASE = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
export const usingMock = !BASE;

export interface HealthResponse {
  status: string;
  data_freeze_date: string;
}

export async function health(): Promise<HealthResponse> {
  if (usingMock) {
    return { status: "mock", data_freeze_date: "2026-12-02" };
  }
  const r = await fetch(`${BASE}/health`);
  if (!r.ok) throw new Error(`Health check failed (${r.status})`);
  return (await r.json()) as HealthResponse;
}

export async function extract(
  files: File[],
  ctx: { pharmacy_canton: string; app_language: Lang; patient_language: Lang },
): Promise<VaccineSessionPayload | null> {
  if (usingMock) return null;
  const fd = new FormData();
  files.forEach((f) => fd.append("images", f));
  Object.entries(ctx).forEach(([k, v]) => fd.append(k, v));
  const r = await fetch(`${BASE}/api/v1/extract`, { method: "POST", body: fd });
  if (!r.ok) throw new Error(`Extraction failed (${r.status})`);
  return (await r.json()) as VaccineSessionPayload;
}

export async function evaluate(p: VaccineSessionPayload): Promise<EvaluationResponse> {
  const wire = toWirePayload(p);
  if (usingMock) {
    await new Promise((res) => setTimeout(res, 250));
    return mockEvaluate(wire);
  }
  const r = await fetch(`${BASE}/api/v1/evaluate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(wire),
  });
  if (!r.ok) throw new Error(`Evaluation failed (${r.status})`);
  return (await r.json()) as EvaluationResponse;
}

export async function tts(text: string, language: Lang): Promise<Blob | null> {
  if (usingMock) return null;
  const r = await fetch(`${BASE}/api/v1/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, language }),
  });
  return r.ok ? r.blob() : null;
}
