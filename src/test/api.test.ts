// @vitest-environment node
import { readFile, readdir } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as evaluate } from "../../app/api/v1/evaluate/route";
import { POST as extract } from "../../app/api/v1/extract/route";
import type { VaccineSessionPayload } from "@/types/contract";
import type { AnalysisResponse } from "@/types/analysis";
import { isBundledBookletImage } from "../../vision_ocr/bundledImages";
import { normalizeVaccine } from "../../vision_ocr/normalizer";
import { responsesFixture, copyFromRequest } from "./evaluation-fixture";

const origin = "http://localhost:3000";
const localVision = "http://127.0.0.1:8080/v1/chat/completions";
const openaiVision = "https://api.openai.com/v1/chat/completions";
const region = { x: 0.04, y: 0.25, width: 0.45, height: 0.12 };

async function upload(confirmed = true, multipart = true, alterLastPage = false) {
  const example = new URL("../../public/booklets/B1_Meier_p3-4.jpg", import.meta.url);
  const bytes = await readFile(example);
  const image = new Blob([new Uint8Array(bytes)], { type: "image/jpeg" });
  const altered = new Blob([image, "x"], { type: "image/jpeg" });
  const form = new FormData();
  form.append("images", !multipart && alterLastPage ? altered : image, "B1_Meier_p3-4.jpg");
  if (multipart) form.append("images", alterLastPage ? altered : image, "B1_Meier_p3-4.jpg");
  form.append("fictional_data_confirmed", String(confirmed));
  form.append("pharmacy_canton", "ZH");
  form.append("app_language", "fr");
  return new Request(origin + "/api/v1/extract", { method: "POST", body: form });
}

function evaluationRequest(payload: VaccineSessionPayload) {
  return new Request(origin + "/api/v1/evaluate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

function installVisionFixture(endpoint = localVision, date = "2022", birthDate = "14.03.1992") {
  vi.stubEnv("VISION_OCR_API_URL", endpoint);
  vi.stubEnv("VISION_OCR_MODEL", "test-model");
  vi.stubEnv("VISION_OCR_API_KEY", "");
  const mock = vi.fn(async (_url: URL, request: RequestInit) => {
    const body = JSON.parse(String(request.body));
    expect(body.store).toBe(false);
    expect(request.signal).toBeInstanceOf(AbortSignal);
    return Response.json({
      choices: [{
        finish_reason: "stop",
        message: {
          content: JSON.stringify({
            image_needs_review: false,
            patient: {
              birth_date_raw: birthDate,
              birth_date_confidence: 0.98,
              postal_code: "8003",
              allergies: [],
              remarks: null,
              needs_review: false,
              birth_date_region: region,
              postal_code_region: region,
            },
            doses: [{
              page_section: "A",
              date_raw: date,
              vaccine_raw: "FSME-Immun",
              lot_number: null,
              has_official_stamp: true,
              notes: null,
              confidence: 0.74,
              needs_review: false,
              uncertain_fields: [],
              region,
            }],
          }),
        },
      }],
    });
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("native booklet API", () => {
  it("extracts two pages, forces review of an uncertain dose, and returns the patient explainer", async () => {
    const provider = installVisionFixture();
    const response = await extract(await upload());
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Server-Timing")).toMatch(/^api;dur=\d+\.\d, upload_preprocess;dur=\d+\.\d, ocr;dur=\d+\.\d$/);
    expect(provider).toHaveBeenCalledTimes(2);
    expect(String(provider.mock.calls[0]?.[0])).toBe(localVision);

    const session = await response.json() as VaccineSessionPayload;
    expect(session.booklet_pages).toHaveLength(2);
    expect(session.booklet_pages[0]).toMatchObject({ width_px: 1920, height_px: 1404 });
    expect(session.patient_extracted.birth_date.value).toBe("1992-03-14");
    expect(session.patient_extracted.inferred_canton_region).toEqual({ page_index: 0, ...region });
    const [first, second] = session.vaccinations_extracted;
    expect(first).toMatchObject({
      date_precision: "year_only",
      date_year: 2022,
      mapped_antigens: ["FSME"],
      needs_review: true,
      source_region: { page_index: 0, ...region },
    });
    expect(second?.source_region?.page_index).toBe(1);
    expect(second?.id).not.toBe(first?.id);
    expect(first?.review_note).toContain("Comparez");

    const unreviewed = await evaluate(evaluationRequest(session));
    expect(unreviewed.status).toBe(422);
    expect(await unreviewed.json()).toEqual({ error: "review_required" });

    if (!first || !second) throw new Error("Missing extracted dose");
    Object.assign(first, {
      date_raw: "12.03.2022",
      date_parsed: "2022-03-12",
      date_year: 2022,
      date_month: 3,
      date_precision: "full",
      read_status: "verified",
      needs_review: false,
      verified_by_pharmacist: true,
    });
    second.ignored = true;
    vi.stubEnv("OPENAI_API_KEY", "test-evaluation-key");
    vi.stubEnv("OPENAI_EVALUATION_MODEL", "test-evaluation-model");
    const evaluationProvider = vi.fn(async (_url: unknown, init: RequestInit) => Response.json(responsesFixture(copyFromRequest(init))));
    vi.stubGlobal("fetch", evaluationProvider);
    const reviewed = await evaluate(evaluationRequest(session));
    expect(reviewed.status).toBe(200);
    expect(reviewed.headers.get("Server-Timing")).toMatch(/evaluation;dur=\d+\.\d/);
    const result = await reviewed.json() as AnalysisResponse;
    expect(result.vaccines.map(({ id }) => id)).toEqual(
      expect.arrayContaining(["influenza", "covid19", "fsme", "herpes_zoster", "dtp", "pneumococcal"]),
    );
    expect(result.language).toBe("fr");
    expect(result.patient_summary.has_red_flags).toBe(false);
    expect(result.vaccines.every((vaccine) => vaccine.patient_explainer.length > 0)).toBe(true);
    expect(provider).toHaveBeenCalledTimes(2);
    expect(evaluationProvider).toHaveBeenCalledTimes(1);
    expect(String(evaluationProvider.mock.calls[0]?.[0])).toBe("https://api.openai.com/v1/responses");
    expect(result.vaccines.find(({ id }) => id === "fsme")).toMatchObject({
      status: "unknown",
      decision: { code: "unknown_missing_data", next_due_date: null },
    });
  });

  it("requires fictional data consent before contacting local vision", async () => {
    const provider = installVisionFixture();
    const response = await extract(await upload(false, false));
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "fictional_data_required" });
    expect(provider).not.toHaveBeenCalled();
  });

  it("infers two-digit booklet years to dd.mm.yyyy with birth-date context, caps confidence, and requires review", async () => {
    installVisionFixture(localVision, "16.6.92", "14.03.1992");
    const withBirth = await extract(await upload(true, false));
    expect(withBirth.status).toBe(200);
    const sessionWithBirth = await withBirth.json() as VaccineSessionPayload;
    expect(sessionWithBirth.vaccinations_extracted[0]).toMatchObject({
      date_raw: "16.06.1992",
      date_inferred_from: "16.6.92",
      date_parsed: "1992-06-16",
      date_year: 1992,
      date_month: 6,
      date_precision: "full",
      confidence: 0.74,
      ocr_confidence: 0.74,
      read_status: "needs_review",
      needs_review: true,
      verified_by_pharmacist: false,
    });

    // Without birth date, high OCR confidence on 3.4.15 is normalized to 03.04.2015 and capped to 0.75
    vi.stubEnv("VISION_OCR_API_URL", localVision);
    vi.stubEnv("VISION_OCR_MODEL", "test-model");
    vi.stubEnv("VISION_OCR_API_KEY", "");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      choices: [{
        finish_reason: "stop",
        message: {
          content: JSON.stringify({
            image_needs_review: false,
            patient: {
              birth_date_raw: null,
              birth_date_confidence: 0,
              postal_code: "8003",
              allergies: [],
              remarks: null,
              needs_review: true,
              birth_date_region: region,
              postal_code_region: region,
            },
            doses: [{
              page_section: "FSME",
              date_raw: "3.4.15",
              vaccine_raw: "FSME-Immun",
              lot_number: null,
              has_official_stamp: true,
              notes: null,
              confidence: 0.96,
              needs_review: false,
              uncertain_fields: [],
              region,
            }],
          }),
        },
      }],
    })));
    const withoutBirth = await extract(await upload(true, false));
    expect(withoutBirth.status).toBe(200);
    const sessionWithoutBirth = await withoutBirth.json() as VaccineSessionPayload;
    expect(sessionWithoutBirth.vaccinations_extracted[0]).toMatchObject({
      date_raw: "03.04.2015",
      date_inferred_from: "3.4.15",
      date_parsed: "2015-04-03",
      date_precision: "full",
      confidence: 0.75,
      ocr_confidence: 0.96,
      read_status: "needs_review",
      needs_review: true,
    });

    // 4-digit OCR date with single-digit month (14.6.2004) normalizes to 14.06.2004 without date_inferred_from
    installVisionFixture(localVision, "14.6.2004", "14.03.1992");
    const singleDigitMonth = await extract(await upload(true, false));
    expect(singleDigitMonth.status).toBe(200);
    const singleDigitSession = await singleDigitMonth.json() as VaccineSessionPayload;
    expect(singleDigitSession.vaccinations_extracted[0]).toMatchObject({
      date_raw: "14.06.2004",
      date_parsed: "2004-06-14",
      date_precision: "full",
    });
    expect(singleDigitSession.vaccinations_extracted[0]?.date_inferred_from).toBeUndefined();

    // OCR normalizer recognizes booklet labels, Swiss PCV/MenACWY/Zoster, and printed sticker brand + subtitle lines
    expect(normalizeVaccine("Mencevax ACWY (Reise)").mapped_antigens).toEqual([
      "MENINGOCOCCAL_A",
      "MENINGOCOCCAL_C",
      "MENINGOCOCCAL_W",
      "MENINGOCOCCAL_Y",
    ]);
    expect(normalizeVaccine("Prevenar 20").mapped_antigens).toEqual(["PNEUMOCOCCAL"]);
    expect(normalizeVaccine("Prevenar® 20").mapped_antigens).toEqual(["PNEUMOCOCCAL"]);
    expect(normalizeVaccine("Zostavax").mapped_antigens).toEqual(["HERPES_ZOSTER"]);
    expect(normalizeVaccine("Revaxis® dT-IPV")).toMatchObject({
      mapped_antigens: ["DIPHTHERIA", "TETANUS", "POLIO"],
      needs_review: false,
    });
    expect(normalizeVaccine("Efluelda® Grippe Hochdosis")).toMatchObject({
      mapped_antigens: ["INFLUENZA"],
      needs_review: false,
    });
    expect(normalizeVaccine("Shingrix® Zona (Herpès zoster)")).toMatchObject({
      mapped_antigens: ["HERPES_ZOSTER"],
      needs_review: false,
    });
    expect(normalizeVaccine("Pneumovax® 23 Pneumokokken PPV23")).toMatchObject({
      mapped_antigens: ["PNEUMOCOCCAL"],
      needs_review: false,
    });
    expect(normalizeVaccine("Vaxigrip Tetra® Grippe 2024/25")).toMatchObject({
      mapped_antigens: ["INFLUENZA"],
      needs_review: false,
    });
    expect(normalizeVaccine("Bexsero® Méningocoques B")).toMatchObject({
      mapped_antigens: ["MENINGOCOCCAL_B"],
      needs_review: false,
    });
    expect(normalizeVaccine("Revaxis?")).toMatchObject({
      mapped_antigens: [],
      needs_review: true,
    });

    // Evaluating only a single user-selected vaccine returns HTTP 200 with only that vaccine
    sessionWithBirth.vaccinations_extracted[0]!.verified_by_pharmacist = true;
    sessionWithBirth.session_context.requested_vaccines = ["herpes_zoster"];
    const singleEval = await evaluate(evaluationRequest(sessionWithBirth));
    expect(singleEval.status).toBe(200);
    const singleResult = await singleEval.json() as AnalysisResponse;
    expect(singleResult.vaccines.map((v) => v.id)).toEqual(["herpes_zoster"]);
  });

  it("auto-selects inferred canton when pharmacy_canton is empty, normalizes tiny postcode regions, and rejects malformed Allergies", async () => {
    vi.stubEnv("VISION_OCR_API_URL", localVision);
    vi.stubEnv("VISION_OCR_MODEL", "test-model");
    vi.stubEnv("VISION_OCR_API_KEY", "");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      choices: [{
        finish_reason: "stop",
        message: {
          content: JSON.stringify({
            image_needs_review: false,
            patient: {
              birth_date_raw: "11.06.1948",
              birth_date_confidence: 0.97,
              postal_code: "3014",
              allergies: ["Penicillin?"],
              remarks: null,
              needs_review: true,
              birth_date_region: region,
              postal_code_region: { x: 0.205, y: 0.50, width: 0.03, height: 0.015 },
              allergies_region: { x: 0.112, y: 0.62, width: 0.09, height: 0.032 },
              remarks_region: null,
            },
            doses: [
              {
                page_section: "DTP",
                date_raw: "1968",
                vaccine_raw: "Tetanus",
                lot_number: null,
                has_official_stamp: false,
                notes: "lt. Pat.",
                confidence: 0.98,
                needs_review: true,
                uncertain_fields: ["date"],
                region,
              },
              {
                page_section: "DTP",
                date_raw: "16.03.2010",
                vaccine_raw: "Revaxis® dT-IPV",
                lot_number: "E0291-1",
                has_official_stamp: true,
                notes: null,
                confidence: 0.99,
                needs_review: false,
                uncertain_fields: [],
                region,
              },
            ],
          }),
        },
      }],
    })));
    const example = new URL("../../public/booklets/B3_Zbinden_p1-2.jpg", import.meta.url);
    const bytes = await readFile(example);
    const form = new FormData();
    form.append("images", new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }), "B3_Zbinden_p1-2.jpg");
    form.append("fictional_data_confirmed", "true");
    form.append("pharmacy_canton", "");
    form.append("app_language", "de");

    const response = await extract(new Request(origin + "/api/v1/extract", { method: "POST", body: form }));
    expect(response.status).toBe(200);
    const session = await response.json() as VaccineSessionPayload;
    expect(session.patient_extracted.inferred_canton_from_zip).toBe("BE");
    expect(session.session_context.pharmacy_canton).toBe("BE");
    expect(session.patient_extracted.inferred_canton_region).toMatchObject({
      page_index: 0,
      x: 0.205,
      y: 0.5,
    });
    expect(session.patient_extracted.inferred_canton_region!.width).toBeGreaterThanOrEqual(0.095);
    expect(session.patient_extracted.inferred_canton_region!.height).toBeGreaterThanOrEqual(0.036);
    // Collapsed allergies box expands to frame the printed cover box, and empty remarks box is derived below it
    expect(session.patient_extracted.allergies.source_region!.width).toBeGreaterThanOrEqual(0.36);
    expect(session.patient_extracted.allergies.source_region!.height).toBeGreaterThanOrEqual(0.095);
    expect(session.patient_extracted.remarks.source_region).not.toBeNull();
    expect(session.patient_extracted.remarks.source_region!.y).toBeGreaterThan(
      session.patient_extracted.allergies.source_region!.y +
        session.patient_extracted.allergies.source_region!.height,
    );
    expect(session.patient_extracted.allergies.read_status).toBe("unverifiable");

    // Clean year-only "1968" stays year_only + needs_review (confirmable, NOT illegible) even if VLM flagged "date"
    expect(session.vaccinations_extracted[0]).toMatchObject({
      date_raw: "1968",
      date_precision: "year_only",
      date_year: 1968,
      read_status: "needs_review",
      needs_review: true,
    });
    // High-confidence "Revaxis® dT-IPV" sticker maps cleanly to d, T, IPV and stays verified (not Check)
    expect(session.vaccinations_extracted[1]).toMatchObject({
      vaccine_raw: "Revaxis® dT-IPV",
      mapped_antigens: ["d", "T", "IPV"],
      read_status: "verified",
      needs_review: false,
    });

    // Malformed Allergies ("Penicillin?") must be rejected by /api/v1/evaluate even if rows are verified
    session.patient_extracted.birth_date.verified_by_pharmacist = true;
    session.vaccinations_extracted[0]!.verified_by_pharmacist = true;
    session.vaccinations_extracted[1]!.verified_by_pharmacist = true;
    const rejected = await evaluate(evaluationRequest(session));
    expect(rejected.status).toBe(422);
    expect(await rejected.json()).toEqual({ error: "review_required" });

    // Once fixed to a clean comma-separated list ("Penicillin"), evaluation succeeds
    session.patient_extracted.allergies.value = "Penicillin";
    session.patient_extracted.allergies.read_status = "verified";
    session.patient_extracted.allergies.verified_by_pharmacist = true;
    const accepted = await evaluate(evaluationRequest(session));
    expect(accepted.status).toBe(200);
  });

  it("flags post-reference dates and returns localizable warnings", async () => {
    installVisionFixture(localVision, "15.03.2027", "14.03.2027");
    const response = await extract(await upload(true, false));
    expect(response.status).toBe(200);
    const session = await response.json() as VaccineSessionPayload;
    expect(session.extraction_warning_codes).toContain("birth");
    expect(session.extraction_warnings).toEqual([expect.stringContaining("date de naissance")]);
    expect(session.patient_extracted.birth_date).toMatchObject({ value: null, needs_review: true });
    expect(session.vaccinations_extracted[0]).toMatchObject({
      date_raw: "15.03.2027",
      date_parsed: null,
      date_precision: "illegible",
      needs_review: true,
    });
  });

  it.each([
    "http://api.openai.com/v1/chat/completions",
    "https://api.openai.com/v1/responses",
    "https://api.openai.com/v1/chat/completions?extra=1",
    "https://example.com/v1/chat/completions",
  ])("rejects unauthorized remote endpoint %s even with a key", async (endpoint) => {
    const provider = installVisionFixture(endpoint);
    vi.stubEnv("VISION_OCR_API_KEY", "test-key");
    const response = await extract(await upload(true, false));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "ocr_unavailable" });
    expect(provider).not.toHaveBeenCalled();
  });

  it("requires a key for OpenAI and sends original scans with bearer authentication", async () => {
    const provider = installVisionFixture(openaiVision);
    const withoutKey = await extract(await upload(true, false));
    expect(withoutKey.status).toBe(503);
    expect(provider).not.toHaveBeenCalled();

    vi.stubEnv("VISION_OCR_API_KEY", "test-key");
    const withoutConfirmation = await extract(await upload(false, false));
    expect(withoutConfirmation.status).toBe(422);
    expect(provider).not.toHaveBeenCalled();

    const withOriginal = await extract(await upload(true, false));
    expect(withOriginal.status).toBe(200);
    expect(provider).toHaveBeenCalledTimes(1);
    expect(String(provider.mock.calls[0]?.[0])).toBe(openaiVision);
    expect(new Headers(provider.mock.calls[0]?.[1].headers).get("authorization")).toBe("Bearer test-key");
  });

  it("blocks an entire OpenAI batch when one file differs from the original and preserves local OCR", async () => {
    const provider = installVisionFixture(openaiVision);
    vi.stubEnv("VISION_OCR_API_KEY", "test-key");
    const external = await extract(await upload(true, true, true));
    expect(external.status).toBe(422);
    expect(await external.json()).toEqual({ error: "fictional_booklet_required" });
    expect(provider).not.toHaveBeenCalled();

    const localProvider = installVisionFixture();
    const local = await extract(await upload(true, false, true));
    expect(local.status).toBe(200);
    expect(localProvider).toHaveBeenCalledTimes(1);
    expect(new Headers(localProvider.mock.calls[0]?.[1].headers).has("authorization")).toBe(false);
  });

  it("recognizes all original pack pages and the samples served by the app", async () => {
    const originals = new URL("../../GSK_Data_Pack/03_Vaccination_booklets/", import.meta.url);
    const examples = new URL("../../public/booklets/", import.meta.url);
    const pages = (await readdir(originals)).filter((name) => name.endsWith(".jpg"));
    expect(pages).toHaveLength(12);
    for (const page of pages) {
      expect(isBundledBookletImage(await readFile(new URL(page, originals))), page).toBe(true);
      expect(isBundledBookletImage(await readFile(new URL(page, examples))), page).toBe(true);
    }
  });

  it("normalizes additional Swiss brand labels and handles 2-digit birth year, multi-page headers, and month_year future checks", async () => {
    expect(normalizeVaccine("Prevenar 20").mapped_antigens).toEqual(["PNEUMOCOCCAL"]);
    expect(normalizeVaccine("Vaxneuvance").mapped_antigens).toEqual(["PNEUMOCOCCAL"]);
    expect(normalizeVaccine("Capvaxive").mapped_antigens).toEqual(["PNEUMOCOCCAL"]);
    expect(normalizeVaccine("Mencevax ACWY (Reise)").mapped_antigens).toEqual([
      "MENINGOCOCCAL_A", "MENINGOCOCCAL_C", "MENINGOCOCCAL_W", "MENINGOCOCCAL_Y",
    ]);
    expect(normalizeVaccine("Trumenba").mapped_antigens).toEqual(["MENINGOCOCCAL_B"]);
    expect(normalizeVaccine("Repevax").mapped_antigens).toEqual(["DIPHTHERIA", "TETANUS", "PERTUSSIS", "POLIO"]);
    expect(normalizeVaccine("DTPa-IPV").mapped_antigens).toEqual(["DIPHTHERIA", "TETANUS", "PERTUSSIS", "POLIO"]);
    // B3 regression: IPV must be preserved for combined dTpa-IPV products,
    // while plain Boostrix dTpa must not acquire IPV implicitly.
    expect(normalizeVaccine("Boostrix Polio").mapped_antigens).toEqual([
      "DIPHTHERIA", "TETANUS", "PERTUSSIS", "POLIO",
    ]);
    expect(normalizeVaccine("Boostrix® dTpa").mapped_antigens).toEqual([
      "DIPHTHERIA", "TETANUS", "PERTUSSIS",
    ]);
    expect(normalizeVaccine("Boostrix IPV").mapped_antigens).toEqual([
      "DIPHTHERIA", "TETANUS", "PERTUSSIS", "POLIO",
    ]);
    expect(normalizeVaccine("dTpa-IPV").mapped_antigens).toEqual([
      "DIPHTHERIA", "TETANUS", "PERTUSSIS", "POLIO",
    ]);
    expect(normalizeVaccine("Revaxis dT-IPV").mapped_antigens).toEqual([
      "DIPHTHERIA", "TETANUS", "POLIO",
    ]);
    expect(normalizeVaccine("dT-IPV").mapped_antigens).toEqual([
      "DIPHTHERIA", "TETANUS", "POLIO",
    ]);
    // The OCR layer uses POLIO; the session layer intentionally translates it
    // to IPV for the frontend contract. The diseases are the same antigen, not
    // an additional tetanus/diphtheria antigen.
    expect(normalizeVaccine("Tetanus").mapped_antigens).toEqual(["TETANUS"]);
    expect(normalizeVaccine("IPV").mapped_antigens).toEqual(["POLIO"]);
    expect(normalizeVaccine("FSME Immun").mapped_antigens).toEqual(["TBE"]);
    expect(normalizeVaccine("Influvac Tetra").mapped_antigens).toEqual(["INFLUENZA"]);
    expect(normalizeVaccine("Fluarix Tetra").mapped_antigens).toEqual(["INFLUENZA"]);
    expect(normalizeVaccine("Havrix").mapped_antigens).toEqual(["HEPATITIS_A"]);

    vi.stubEnv("VISION_OCR_API_URL", localVision);
    vi.stubEnv("VISION_OCR_MODEL", "test-model");
    vi.stubEnv("VISION_OCR_API_KEY", "");
    let call = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      call += 1;
      const page1 = {
        image_needs_review: false,
        patient: {
          birth_date_raw: "30.09.07",
          birth_date_confidence: 0.96,
          postal_code: null,
          allergies: ["Keine"],
          remarks: null,
          needs_review: false,
          birth_date_region: region,
          postal_code_region: null,
          allergies_region: region,
        },
        doses: [{
          page_section: "A",
          date_raw: "01.2027",
          vaccine_raw: "Boostrix",
          lot_number: null,
          has_official_stamp: true,
          notes: null,
          confidence: 0.95,
          needs_review: false,
          uncertain_fields: [],
          region,
        }],
      };
      const page2 = {
        image_needs_review: false,
        patient: {
          birth_date_raw: null,
          birth_date_confidence: null,
          postal_code: "1007",
          allergies: [],
          remarks: "Secondary note",
          needs_review: false,
          postal_code_region: region,
          remarks_region: region,
        },
        doses: [],
      };
      return Response.json({
        choices: [{ finish_reason: "stop", message: { content: JSON.stringify(call === 1 ? page1 : page2) } }],
      });
    }));

    const response = await extract(await upload(true, true));
    expect(response.status).toBe(200);
    const session = await response.json() as VaccineSessionPayload;
    expect(session.patient_extracted.birth_date).toMatchObject({
      value: "2007-09-30",
      confidence: 0.75,
      needs_review: true,
    });
    expect(session.patient_extracted.inferred_canton_from_zip).toBe("VD");
    expect(session.patient_extracted.allergies.value).toBe("Keine");
    expect(session.patient_extracted.allergies.confidence).toBeGreaterThan(0);
    expect(session.patient_extracted.remarks.value).toBe("Secondary note");
    expect(session.patient_extracted.remarks.confidence).toBeGreaterThan(0);
    expect(session.vaccinations_extracted[0]).toMatchObject({
      date_raw: "01.2027",
      date_precision: "illegible",
      read_status: "unverifiable",
    });
  });

  it("rejects uncertain compound OCR labels, joins multi-page allergies with commas, and blocks antigen mismatches on /api/v1/evaluate", async () => {
    // Uncertain compound labels must never match aliases via token inclusion
    expect(normalizeVaccine("Boostrix® dTpa?")).toMatchObject({
      mapped_antigens: [],
      needs_review: true,
    });
    expect(normalizeVaccine("Boostrix® Polio?")).toMatchObject({
      mapped_antigens: [],
      needs_review: true,
    });
    expect(normalizeVaccine("FSME...")).toMatchObject({
      mapped_antigens: [],
      needs_review: true,
    });
    expect(normalizeVaccine("[illegible]")).toMatchObject({
      mapped_antigens: [],
      needs_review: true,
    });

    // Multi-page OCR merges Allergies with ", " (valid comma-separated list, never newline-malformed)
    vi.stubEnv("VISION_OCR_API_URL", localVision);
    vi.stubEnv("VISION_OCR_MODEL", "test-model");
    vi.stubEnv("VISION_OCR_API_KEY", "");
    let pageNo = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      pageNo += 1;
      return Response.json({
        choices: [{
          finish_reason: "stop",
          message: {
            content: JSON.stringify({
              image_needs_review: false,
              patient: {
                birth_date_raw: pageNo === 1 ? "14.03.1992" : null,
                birth_date_confidence: pageNo === 1 ? 0.98 : null,
                postal_code: pageNo === 1 ? "8003" : null,
                allergies: pageNo === 1 ? ["Penicillin"] : ["Latex"],
                remarks: null,
                needs_review: false,
                birth_date_region: region,
                postal_code_region: region,
                allergies_region: region,
              },
              doses: pageNo === 1
                ? [{
                    page_section: "DTP",
                    date_raw: "22.05.2017",
                    vaccine_raw: "Boostrix® dTpa",
                    lot_number: null,
                    has_official_stamp: true,
                    notes: null,
                    confidence: 0.98,
                    needs_review: false,
                    uncertain_fields: [],
                    region,
                  }]
                : [],
            }),
          },
        }],
      });
    }));

    const res = await extract(await upload(true, true));
    expect(res.status).toBe(200);
    const merged = await res.json() as VaccineSessionPayload;
    expect(merged.patient_extracted.allergies).toMatchObject({
      value: "Penicillin, Latex",
      read_status: "needs_review",
      needs_review: true,
    });
    expect(merged.patient_extracted.allergies.confidence).toBeGreaterThan(0);

    // /api/v1/evaluate rejects a mismatched antigen set (Boostrix® dTpa carrying IPV) even when verified_by_pharmacist=true
    merged.patient_extracted.birth_date.verified_by_pharmacist = true;
    merged.patient_extracted.allergies.verified_by_pharmacist = true;
    merged.vaccinations_extracted[0]!.verified_by_pharmacist = true;
    merged.vaccinations_extracted[0]!.mapped_antigens = ["d", "T", "pa", "IPV"];
    const badAntigen = await evaluate(evaluationRequest(merged));
    expect(badAntigen.status).toBe(422);
    expect(await badAntigen.json()).toEqual({ error: "review_required" });

    // Removing spurious IPV allows evaluation to succeed
    merged.vaccinations_extracted[0]!.mapped_antigens = ["d", "T", "pa"];
    vi.stubEnv("OPENAI_API_KEY", "test-evaluation-key");
    vi.stubEnv("OPENAI_EVALUATION_MODEL", "test-evaluation-model");
    vi.stubGlobal("fetch", vi.fn(async (_url: unknown, init: RequestInit) => Response.json(responsesFixture(copyFromRequest(init)))));
    const goodAntigen = await evaluate(evaluationRequest(merged));
    expect(goodAntigen.status).toBe(200);
  });

  it("maps MenC to MEN_C, resolves nationwide Swiss postcodes, extracts/derives field_regions, and allows confirming OTHER travel vaccines", async () => {
    vi.stubEnv("VISION_OCR_API_URL", localVision);
    vi.stubEnv("VISION_OCR_MODEL", "test-model");
    vi.stubEnv("VISION_OCR_API_KEY", "");
    const dateCell = { x: 0.52, y: 0.21, width: 0.08, height: 0.07 };
    const vaccineCell = { x: 0.61, y: 0.21, width: 0.15, height: 0.07 };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      choices: [{
        finish_reason: "stop",
        message: {
          content: JSON.stringify({
            image_needs_review: false,
            patient: {
              birth_date_raw: "14.03.1992",
              birth_date_confidence: 0.98,
              postal_code: "1201 Genève",
              allergies: [],
              remarks: null,
              needs_review: false,
              birth_date_region: region,
              postal_code_region: region,
            },
            doses: [
              {
                page_section: "Meningokokken",
                date_raw: "15.05.2020",
                vaccine_raw: "NeisVac-C",
                lot_number: null,
                has_official_stamp: true,
                notes: null,
                confidence: 0.98,
                needs_review: false,
                uncertain_fields: [],
                region: { x: 0.52, y: 0.21, width: 0.37, height: 0.078 },
                date_region: dateCell,
                vaccine_region: vaccineCell,
              },
              {
                page_section: "Reise",
                date_raw: "10.06.2024",
                vaccine_raw: "Stamaril",
                lot_number: null,
                has_official_stamp: true,
                notes: null,
                confidence: 0.96,
                needs_review: false,
                uncertain_fields: [],
                region: { x: 0.52, y: 0.31, width: 0.37, height: 0.078 },
              },
            ],
          }),
        },
      }],
    })));

    const example = new URL("../../public/booklets/B1_Meier_p1-2.jpg", import.meta.url);
    const bytes = await readFile(example);
    const form = new FormData();
    form.append("images", new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }), "B1_Meier_p1-2.jpg");
    form.append("fictional_data_confirmed", "true");
    form.append("pharmacy_canton", "");
    form.append("app_language", "fr");

    const res = await extract(new Request(origin + "/api/v1/extract", { method: "POST", body: form }));
    expect(res.status).toBe(200);
    const session = await res.json() as VaccineSessionPayload;

    // 1201 Genève auto-selects GE
    expect(session.patient_extracted.inferred_canton_from_zip).toBe("GE");
    expect(session.session_context.pharmacy_canton).toBe("GE");

    // Monovalent NeisVac-C maps to MEN_C (NOT MEN_ACWY) and preserves explicit VLM field_regions
    const mencRow = session.vaccinations_extracted[0]!;
    expect(mencRow.mapped_antigens).toEqual(["MEN_C"]);
    expect(mencRow.field_regions).toEqual({
      date: { page_index: 0, ...dateCell },
      vaccine: { page_index: 0, ...vaccineCell },
    });

    // Unrecognized Stamaril gets proportional fallback field_regions derived from its row region
    const stamarilRow = session.vaccinations_extracted[1]!;
    expect(stamarilRow.mapped_antigens).toEqual([]);
    expect(stamarilRow.field_regions?.date?.page_index).toBe(0);
    expect(stamarilRow.field_regions?.vaccine?.x).toBeGreaterThan(stamarilRow.field_regions!.date!.x);

    // Confirming Stamaril as OTHER allows /api/v1/evaluate to succeed (200) without ignoring the row
    mencRow.verified_by_pharmacist = true;
    stamarilRow.mapped_antigens = ["OTHER"];
    stamarilRow.verified_by_pharmacist = true;
    vi.stubEnv("OPENAI_API_KEY", "");
    vi.stubEnv("OPENAI_EVALUATION_MODEL", "");
    const evalRes = await evaluate(evaluationRequest(session));
    expect(evalRes.status).toBe(200);
  });
});
