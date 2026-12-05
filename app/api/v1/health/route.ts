import { apiJson } from "@/server/http";
import { evaluationConfiguration } from "@/server/gpt-evaluation";
import { HttpVisionEngine } from "../../../../vision_ocr/engine";

export const runtime = "nodejs";

export function GET(): Response {
  const start = performance.now();
  let ocrConfigured = true;
  try {
    HttpVisionEngine.fromEnv();
  } catch {
    ocrConfigured = false;
  }
  let evaluationConfigured = true;
  try { evaluationConfiguration(); } catch { evaluationConfigured = false; }
  return apiJson({ status: "ok", data_freeze_date: "2026-12-02", ocr_configured: ocrConfigured,
    evaluation_engine: "deterministic", editorial_configured: evaluationConfigured }, 200, start);
}
