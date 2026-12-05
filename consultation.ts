import { rowBlocks } from "@/lib/review";
import { ApiError } from "@/server/http";
import { evaluateSession } from "@/server/rules";
import type { EvaluationResponse, VaccineSessionPayload } from "@/types/contract";

export function runConsultation(session: VaccineSessionPayload): EvaluationResponse {
  const birth = session.patient_extracted.birth_date;
  const unconfirmedBirth = (birth.needs_review || birth.read_status !== "verified") && !birth.verified_by_pharmacist;
  const rows = session.vaccinations_extracted.filter((row) => !row.ignored);
  if (unconfirmedBirth || rows.some(rowBlocks)) throw new ApiError("review_required", 422);
  if (new Set(rows.map(({ id }) => id)).size !== rows.length) throw new ApiError("invalid_session", 400);

  const triage = session.pharmacist_triage;
  const history = triage.history_status === "from_booklet" && session.vaccinations_extracted.some(
    (row) => row.source === "ocr" && row.ignored,
  ) ? "partial_booklet" : triage.history_status;
  return evaluateSession({
    ...session,
    session_context: {
      ...session.session_context,
      requested_vaccines: [...new Set(session.session_context.requested_vaccines)],
    },
    pharmacist_triage: { ...triage, history_status: history },
    vaccinations_extracted: rows,
  });
}
