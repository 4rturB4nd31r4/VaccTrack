import { Buffer } from "node:buffer";
import { z } from "zod";
import { bookletImageInfo } from "@/server/booklet-image";
import { buildBookletSession } from "@/server/booklet-session";
import { ApiError, limitedBody, runApi } from "@/server/http";
import { cantonSchema, languageSchema } from "@/server/session-schema";
import { isBundledBookletImage } from "../../../../vision_ocr/bundledImages";
import { HttpVisionEngine, VisionConfigurationError, VisionTimeoutError } from "../../../../vision_ocr/engine";
import { extractBookletFromBuffer } from "../../../../vision_ocr/extractor";

export const runtime = "nodejs";
export const maxDuration = 30;

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_BODY_BYTES = 24 * 1024 * 1024;
const MAX_IMAGES = 6;
const MAX_IMAGE_PIXELS = 35_000_000;

export async function POST(request: Request): Promise<Response> {
  return runApi(request, new ApiError("ocr_failed", 502), async (signal, measure) => {
    const uploadStart = performance.now();
    const body = limitedBody(request, MAX_BODY_BYTES, signal);
    const form = await body.formData().catch((error: unknown) => {
      if (error instanceof ApiError) throw error;
      throw new ApiError("invalid_upload", 400);
    });
    if (form.get("fictional_data_confirmed") !== "true") {
      throw new ApiError("fictional_data_required", 422);
    }
    const canton = cantonSchema.or(z.literal("")).safeParse(form.get("pharmacy_canton"));
    const appLanguage = languageSchema.safeParse(form.get("app_language"));
    const patientLanguage = languageSchema.safeParse(form.get("patient_language"));
    const files = form.getAll("images");
    if (!canton.success || !appLanguage.success || !patientLanguage.success ||
        files.length === 0 || files.length > MAX_IMAGES || files.some((file) => typeof file === "string" || file.size === 0)) {
      throw new ApiError("invalid_upload", 400);
    }

    const images = await Promise.all(files.map(async (file, index) => {
      if (typeof file === "string") throw new ApiError("invalid_upload", 400);
      if (file.size > MAX_FILE_BYTES) throw new ApiError("upload_too_large", 413);
      const bytes = Buffer.from(await file.arrayBuffer());
      const info = bookletImageInfo(bytes);
      if (!info || (file.type && info.mediaType !== file.type) || info.width * info.height > MAX_IMAGE_PIXELS) {
        throw new ApiError("invalid_upload", 400);
      }
      const extension = info.mediaType === "image/jpeg" ? "jpg" : "png";
      return {
        bytes,
        mediaType: info.mediaType,
        page: {
          page_index: index,
          page_id: "page_" + index,
          filename: "booklet-page-" + (index + 1) + "." + extension,
          width_px: info.width,
          height_px: info.height,
          rotation_deg: 0,
        },
      };
    }));

    const siblingAbort = new AbortController();
    const ocrSignal = AbortSignal.any([signal, siblingAbort.signal]);
    let ocrStart: number | undefined;
    try {
      const engine = HttpVisionEngine.fromEnv();
      // Check the entire batch before starting any external request.
      if (engine.requiresBundledImages && images.some(({ bytes }) => !isBundledBookletImage(bytes))) {
        throw new ApiError("fictional_booklet_required", 422);
      }
      measure("upload_preprocess", uploadStart);
      ocrStart = performance.now();
      const transcriptions = await Promise.all(images.map(({ bytes, mediaType, page }) =>
        extractBookletFromBuffer(bytes, {
          engine,
          mediaType,
          signal: ocrSignal,
          sourceImageName: page.filename,
        }),
      ));
      return buildBookletSession(
        images.map(({ page }) => page),
        transcriptions,
        canton.data,
        appLanguage.data,
        patientLanguage.data,
      );
    } catch (error) {
      siblingAbort.abort();
      if (error instanceof VisionConfigurationError) throw new ApiError("ocr_unavailable", 503);
      if (error instanceof VisionTimeoutError) throw new ApiError("request_timeout", 504);
      throw error;
    } finally {
      if (ocrStart !== undefined) measure("ocr", ocrStart);
      else measure("upload_preprocess", uploadStart);
    }
  });
}
