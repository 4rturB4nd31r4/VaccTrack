import {
  analysisVaccines,
  buildAnalysisResponse,
  type AnalysisCantonMeta,
} from "@/lib/analysis-core";
import type { CantonRule } from "@/lib/cantons";
import type { AnalysisResponse, AnalysisVaccine } from "@/types/analysis";
import type { Citation, VaccineKey, VaccineSessionPayload } from "@/types/contract";
import { loadEvaluationEvidence, type EvaluationEvidence } from "./evidence-pack";
import { APPROVED_RULE_SOURCES } from "./rules-manifest";

export { analysisVaccines };

/** Locate an original excerpt without substituting punctuation or translating the rule. */
function exactPassage(page: string, quote: string): string {
  const characters: string[] = [];
  const positions: number[] = [];
  for (let index = 0; index < page.length; index++) {
    const char = page[index]!;
    if (/\s/.test(char)) {
      if (characters.at(-1) === " ") continue;
      characters.push(" ");
    } else characters.push(char);
    positions.push(index);
  }
  const needle = quote.replace(/\s+/g, " ").trim();
  const found = characters.join("").indexOf(needle);
  // A full original page is preferable to a purported quote that cannot be located.
  return found < 0 ? page : page.slice(positions[found], positions[found + needle.length - 1]! + 1);
}

function sourcesFor(citations: Citation[], evidence: EvaluationEvidence, key: VaccineKey): AnalysisVaccine["sources"] {
  const selected = new Map<string, AnalysisVaccine["sources"][number]>();
  const add = (id: string, quote?: string) => {
    const item = evidence.items.find((source) => source.id === id);
    if (!item) throw new Error("Missing rule source");
    const fragments = quote ? quote.split(/\s*\[?…\]?\s*/).filter(Boolean) : [item.passage];
    for (const fragment of fragments) {
      const passage = quote ? exactPassage(item.passage, fragment) : fragment;
      selected.set(`${id}:${passage}`, { document: item.document, version_date: item.version, passage });
    }
  };
  for (const citation of citations) {
    if (citation.source_id === "T01") continue;
    if (citation.source_id === "D04") { add("D04:p1:precedence"); continue; }
    const page = /PDF p\. (\d+)/.exec(citation.locator ?? "")?.[1];
    if (!page) throw new Error("Missing rule locator");
    add(`${citation.source_id}:p${page}`, citation.passage);
  }
  const rule = evidence.cantonal_rules.find((entry) => entry.vaccine_key === key);
  if (!rule) throw new Error("Missing cantonal rule");
  add(rule.evidence_id);
  add(evidence.cantonal_conditions_evidence_id);
  return [...selected.values()];
}

/** All medical/legal/coverage decisions and dates are completed before calling any LLM. */
export function computeAnalysis(session: VaccineSessionPayload): AnalysisResponse {
  const requested = analysisVaccines(session);
  let evidence: EvaluationEvidence | undefined;
  try {
    evidence = loadEvaluationEvidence(session.session_context.pharmacy_canton, requested);
    if (evidence.provenance.files.some((file) => APPROVED_RULE_SOURCES[file.file] !== file.sha256)) {
      evidence = undefined;
    }
  } catch {
    /* Missing or unreviewed rules produce unknown, never a guessed answer. */
  }
  if (!evidence) return buildAnalysisResponse(session);

  const workbookRules: Partial<Record<VaccineKey, CantonRule>> = {};
  const cantonalRules: Partial<Record<VaccineKey, AnalysisCantonMeta>> = {};
  for (const rule of evidence.cantonal_rules) {
    const p = ({
      Allowed: "Y",
      "Follow-up doses only": "F",
      "Not in cantonal list": "N",
    } as Record<string, CantonRule["p"]>)[rule.permission];
    if (p) {
      workbookRules[rule.vaccine_key] = {
        p,
        minAge: rule.min_age,
        note: rule.note,
        source: rule.source,
        url: rule.source_url,
        date: rule.source_date,
      };
    }
    cantonalRules[rule.vaccine_key] = {
      permission: rule.permission,
      min_age: rule.min_age,
      source: rule.source,
      source_url: rule.source_url,
    };
  }

  return buildAnalysisResponse(session, {
    cantonalRules,
    workbookRules,
    resolveSources: (citations, key) => sourcesFor(citations, evidence!, key),
  });
}
