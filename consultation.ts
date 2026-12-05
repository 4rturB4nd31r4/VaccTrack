import { isValidCommaList, rowBlocks, toWirePayload } from "@/lib/review";
import { ApiError } from "@/server/http";
import { writeAnalysisCopy } from "@/server/gpt-evaluation";
import { computeAnalysis } from "@/server/analysis";
import type { AnalysisResponse } from "@/types/analysis";
import type { VaccineSessionPayload } from "@/types/contract";

export async function runConsultation(session: VaccineSessionPayload, signal?: AbortSignal): Promise<AnalysisResponse> {
  const birth = session.patient_extracted.birth_date;
  const unconfirmedBirth = (birth.needs_review || birth.read_status !== "verified") && !birth.verified_by_pharmacist;
  const malformedPatientText =
    !isValidCommaList(session.patient_extracted.allergies.value) ||
    !isValidCommaList(session.patient_extracted.remarks.value);
  const rows = session.vaccinations_extracted.filter((row) => !row.ignored);
  if (unconfirmedBirth || malformedPatientText || rows.some(rowBlocks)) {
    throw new ApiError("review_required", 422);
  }
  if (new Set(rows.map(({ id }) => id)).size !== rows.length) throw new ApiError("invalid_session", 400);

  const hasIgnored =
    Boolean(session.has_ignored_entries) || session.vaccinations_extracted.some((row) => row.ignored);
  const clean = toWirePayload({
    ...session,
    session_context: {
      ...session.session_context,
      requested_vaccines: [...new Set(session.session_context.requested_vaccines)],
    },
    vaccinations_extracted: rows,
    has_ignored_entries: hasIgnored,
  });
  const decision = computeAnalysis(clean);
  if (process.env.NEXT_PUBLIC_DEMO_MODE === "true") return decision;
  return writeAnalysisCopy(decision, signal);
}
