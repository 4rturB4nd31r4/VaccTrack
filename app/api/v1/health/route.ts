import { apiJson } from "@/server/http";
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
  return apiJson({ status: "ok", data_freeze_date: "2026-12-02", ocr_configured: ocrConfigured }, 200, start);
}
