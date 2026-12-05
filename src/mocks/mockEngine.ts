// Stand-in for POST /api/v1/evaluate aligned with the frozen 02.12.2026 GSK data pack.
// Replaced automatically once NEXT_PUBLIC_API_URL points to the production rules engine.
import { CANTONS } from "@/lib/cantons";
import { addYears, ageOn, formatSwissDate } from "@/lib/dates";
import { analysisPermissionLabel, analysisText } from "@/lib/analysis-copy";
import { VACCINE_NAMES } from "@/lib/i18n";
import { inferHistoryStatus, isHistoryIncomplete } from "@/lib/review";
import {
  analysisId,
  type AnalysisPermission,
  type AnalysisResponse,
  type AnalysisStatus,
} from "@/types/analysis";
import {
  CORE_VACCINES,
  type AssessmentStatus,
  type Citation,
  type EvaluationResponse,
  type FollowUpQuestion,
  type Lang,
  type PharmacyPermission,
  type TraceStep,
  type VaccinationEntry,
  type VaccineAssessment,
  type VaccineKey,
  type VaccineSessionPayload,
} from "@/types/contract";

const D01: Citation = {
  source_id: "D01",
  document: "Schweizerischer Impfplan 2026 (BAG / EKIF)",
  version: "Stand Februar 2026",
  date: "2026-02-01",
  passage: "",
  url: "https://www.bag.admin.ch/dam/de/sd-web/Oj0BSN-w-Ggs/Schweizerischer%20Impfplan_2026_DE_Web_final%20(3).pdf",
};

const D02: Citation = {
  source_id: "D02",
  document: "Referenzdokument Prophylaktische Impfungen (KLV Art. 12a)",
  version: "Version of 01.01.2027",
  date: "2027-01-01",
  passage:
    "Vaccinations listed in Art. 12a KLV are covered by OKP from 01.01.2027 and exempt from the franchise (co-payment unchanged).",
  url: "https://www.bag.admin.ch/dam/de/sd-web/i47oc0NkmKhD/KLV_Art.%2012a_Referenzdokument%20Prophylaktische%20Impfungen%20vom%201.%20Januar%202027.pdf",
};

const D03: Citation = {
  source_id: "D03",
  document: "BAG – Kommentar zu den Änderungen der KLV (AS 2026 336)",
  version: "Änderung vom 09.06.2026",
  date: "2026-06-24",
  passage:
    "Medical order needed for OKP: immunodeficiency; unknown status without record; pregnancy; live vaccines; post-exposure (except tetanus after injury with complete basic immunisation); catch-up of basic immunisation against diphtheria, tetanus and/or polio.",
  url: "https://www.bag.admin.ch/dam/it/sd-web/hB7uwEMylr2J/Kommentar%20zu%20den%20%C3%84nderungen%20der%20KLV%20per%201.7.2026%20und%201.1.2027.pdf",
};

const D05: Citation = {
  source_id: "D05",
  document:
    "BAG Bulletin 2026 (1, 36–88): Empfehlungen zur Impfung und Immunisierung gegen RSV, Update 2026",
  version: "Published 29.09.2026",
  date: "2026-09-29",
  passage:
    "RSV vaccination is recommended for adults aged 75+, risk groups aged 60+, and pregnant women. Basic insurance (OKP) currently does not reimburse RSV vaccination for non-pregnant adults.",
  url: "https://www.bag.admin.ch/de/bag-bulletin-2026-1-36",
};

const ANTIGENS: Record<VaccineKey, readonly string[]> = {
  dt_dtpa: ["T", "d", "pa"],
  fsme: ["FSME"],
  influenza: ["INFLUENZA"],
  covid19: ["COVID19"],
  herpes_zoster: ["HZ"],
  pneumococcal: ["PNEUMO"],
  meningococcal: ["MEN_ACWY", "MEN_B", "MENINGOCOCCAL_C"],
  rsv: ["RSV"],
};

const AUTOIMMUNE_EXCLUDED_CANTONS = new Set(["ZH", "AR", "SG"]);
const PREGNANCY_STRICTLY_EXCLUDED_CANTONS = new Set(["AG", "BL", "SO", "SG", "TI"]);
const IMMUNOCOMPROMISED_STRICTLY_EXCLUDED_CANTONS = new Set(["ZH", "AR", "SG", "TI"]);
const NO_IPV_COMBO_CANTONS = new Set(["VD", "FR"]);
const SEASON_2026_START = "2026-09-01";

const Q: Record<string, Record<Lang, [string, string]>> = {
  is_pregnant: {
    de: [
      "Besteht aktuell eine Schwangerschaft oder Stillzeit?",
      "Ändert Kontraindikationen, OKP-Ausnahmen und Pertussis-/RSV-Indikation.",
    ],
    fr: [
      "Grossesse ou allaitement en cours\u202f?",
      "Modifie contre-indications, exceptions AOS et indication coqueluche/VRS.",
    ],
    en: [
      "Is the person pregnant or breastfeeding?",
      "Changes contraindications, OKP exceptions and pertussis/RSV indication.",
    ],
    it: [
      "È in corso una gravidanza o l'allattamento?",
      "Cambia controindicazioni, eccezioni AOMS e indicazione pertosse/VRS.",
    ],
  },
  is_immunocompromised: {
    de: [
      "Liegt eine Immunschwäche vor?",
      "Immunschwäche erfordert eine ärztliche Anordnung.",
    ],
    fr: [
      "Y a-t-il une immunodéficience\u202f?",
      "L'immunodéficience nécessite une ordonnance médicale.",
    ],
    en: [
      "Is the person immunocompromised?",
      "Immunodeficiency requires a medical order.",
    ],
    it: [
      "È presente un'immunodeficienza?",
      "L'immunodeficienza richiede una prescrizione medica.",
    ],
  },
  lives_or_visits_fsme_risk_area: {
    de: [
      "Aufenthalt in einem FSME-Risikogebiet?",
      "Bestimmt, ob die FSME-Impfung empfohlen ist.",
    ],
    fr: [
      "Séjour en zone à risque FSME\u202f?",
      "Détermine si le vaccin FSME est recommandé.",
    ],
    en: [
      "Time spent in a TBE risk area?",
      "Decides whether TBE vaccination is recommended.",
    ],
    it: [
      "Soggiorni in zona a rischio FSME?",
      "Determina se il vaccino FSME è raccomandato.",
    ],
  },
};

function matchesVaccine(entry: VaccinationEntry, key: VaccineKey): boolean {
  const targets = ANTIGENS[key];
  return entry.mapped_antigens.some((a) => targets.includes(a));
}

function conservativeIso(entry: VaccinationEntry): string | null {
  if (entry.date_parsed) return entry.date_parsed;
  if (entry.date_precision === "month_year" && entry.date_year && entry.date_month) {
    return `${entry.date_year}-${String(entry.date_month).padStart(2, "0")}-01`;
  }
  if (entry.date_precision === "year_only" && entry.date_year) {
    return `${entry.date_year}-01-01`;
  }
  return null;
}

function collectDoses(rows: VaccinationEntry[], key: VaccineKey) {
  const matched = rows.filter((r) => matchesVaccine(r, key));
  const dated = matched
    .map((entry) => ({ entry, sortIso: conservativeIso(entry) }))
    .filter((x): x is { entry: VaccinationEntry; sortIso: string } => x.sortIso !== null);
  dated.sort((a, b) => a.sortIso.localeCompare(b.sortIso));
  const last = dated.at(-1);
  return {
    all: matched,
    dated: dated.map((x) => x.entry),
    last: last?.entry,
    lastIso: last?.sortIso ?? null,
  };
}

function isPpv23Only(entry: VaccinationEntry): boolean {
  return /\b(?:pneumovax|ppv\s*23|ppsv\s*23)\b/i.test(
    `${entry.vaccine_raw} ${entry.notes ?? ""}`,
  );
}

function cantonalConflictNote(canton: string, key: VaccineKey): string | null {
  if (canton !== "NE") return null;
  if (key === "herpes_zoster") {
    return "NE: cantonal arrêté (05.09.2023, min. age 65) prevails over pharmaSuisse summary (11.11.2026).";
  }
  if (key === "pneumococcal" || key === "meningococcal") {
    return "NE: cantonal arrêté (05.09.2023, not in cantonal list) prevails over pharmaSuisse summary (11.11.2026).";
  }
  return null;
}

export function mockEvaluate(p: VaccineSessionPayload): EvaluationResponse {
  const ctx = p.session_context;
  const ref = ctx.reference_date;
  const t = p.pharmacist_triage;
  const historyStatus = inferHistoryStatus(p);
  const bd = p.patient_extracted.birth_date.value;
  const age = bd ? ageOn(bd, ref) : null;
  const rows = p.vaccinations_extracted.filter(
    (r) => !r.ignored && (r.read_status !== "unverifiable" || r.verified_by_pharmacist),
  );
  const unreadable = p.vaccinations_extracted.filter(
    (r) => !r.ignored && r.read_status === "unverifiable" && !r.verified_by_pharmacist,
  );
  const canton = CANTONS[ctx.pharmacy_canton];
  const risk = t.has_chronic_condition === true || t.risk_conditions.length > 0;

  const assess = (key: VaccineKey): VaccineAssessment => {
    const rule = canton?.rules[key];
    const { all, last, lastIso } = collectDoses(rows, key);
    const trace: TraceStep[] = [];
    const push = (label: string, detail: string) =>
      trace.push({ step: trace.length + 1, label, detail });

    if (age !== null && bd) {
      push(
        "Age on reference date",
        `${age} years (born ${formatSwissDate(bd)}, reference ${formatSwissDate(ref)})`,
      );
    }

    let status: AssessmentStatus = "not_recommended";
    let next: string | null = null;
    let reason = "";
    let okp = true;
    let abstained = false;
    const blocking = unreadable.filter((r) => matchesVaccine(r, key));

    if (age === null) {
      status = "information_missing";
      reason = "Date of birth missing.";
    } else if (blocking.length > 0) {
      status = "unverifiable";
      abstained = true;
      reason = `${blocking.length} unreadable entry/entries for this vaccine — cannot calculate safely.`;
    } else if (key === "dt_dtpa") {
      if (!last || !lastIso) {
        status =
          historyStatus === "unknown_no_booklet" ? "information_missing" : "catch_up_needed";
        reason = "No documented diphtheria/tetanus dose.";
      } else {
        const interval = age >= 65 ? 10 : 20;
        next = addYears(lastIso, interval);
        const dateNote =
          last.date_precision === "full"
            ? formatSwissDate(last.date_parsed)
            : `${last.date_raw} (conservative ${formatSwissDate(lastIso)})`;
        push(
          "Last valid dose",
          `${dateNote} (${last.vaccine_raw} → ${last.mapped_antigens.join(", ")})`,
        );
        push(
          `Interval rule (${age >= 65 ? "65+" : "25–64"} y)`,
          `Every ${interval} years per Swiss vaccination plan 2026`,
        );
        push(
          "Next due date",
          `${formatSwissDate(lastIso)} + ${interval} years = ${formatSwissDate(next)}`,
        );
        status = next > ref ? "up_to_date" : "booster_due";
        reason = `Last dose ${dateNote}; next booster ${formatSwissDate(next)}.`;
      }
    } else if (key === "fsme") {
      if (t.lives_or_visits_fsme_risk_area === false) {
        reason = "No exposure to TBE risk area.";
      } else if (all.length >= 3 && last && lastIso) {
        next = addYears(lastIso, 10);
        push("Documented doses", `${all.length} doses (basic immunisation complete)`);
        push("Booster rule", "Every 10 years after complete basic immunisation");
        push(
          "Next due date",
          `${formatSwissDate(lastIso)} + 10 years = ${formatSwissDate(next)}`,
        );
        status = next > ref ? "up_to_date" : "booster_due";
        reason = `${all.length} doses; next booster ${formatSwissDate(next)}.`;
      } else {
        push("Documented doses", `${all.length} of 3 doses for basic immunisation`);
        status = all.length > 0 ? "catch_up_needed" : "information_missing";
        reason =
          all.length > 0
            ? `Only ${all.length} of 3 doses documented — complete the series.`
            : "No TBE dose documented.";
      }
    } else if (key === "influenza" || key === "covid19") {
      const indicated = age >= 65 || risk || t.is_pregnant === true;
      const gotThisSeason = Boolean(lastIso && lastIso >= SEASON_2026_START);
      push(
        "Indication",
        indicated ? "65+, risk factor or pregnancy" : "Healthy adult under 65: on request",
      );
      if (last && lastIso) {
        push("Last documented dose", `${formatSwissDate(lastIso)} (${last.vaccine_raw})`);
      }
      if (!indicated) {
        status = "not_recommended";
        reason = "Not routinely recommended for healthy adults under 65.";
      } else if (gotThisSeason) {
        status = "up_to_date";
        reason = "2026/27 seasonal dose already documented.";
      } else {
        status = "booster_due";
        reason = "Seasonal dose recommended for autumn/winter 2026/27.";
      }
    } else if (key === "herpes_zoster") {
      const indicated = age >= 65 || (age >= 50 && t.is_immunocompromised === true);
      push("Indication", "From 65 years, or from 50 with immunodeficiency (2 doses)");
      push("Documented doses", `${all.length} of 2 doses`);
      if (!indicated) {
        status = "not_recommended";
        reason = "Recommended from age 65 (or 50+ with immunodeficiency).";
      } else if (all.length >= 2) {
        status = "up_to_date";
        reason = "Two-dose herpes zoster series complete.";
      } else if (all.length === 1) {
        status = "catch_up_needed";
        reason = "1 of 2 doses documented — 2nd dose needed (2–6 months after 1st dose).";
      } else {
        status = "catch_up_needed";
        reason = "Two-dose series recommended.";
      }
    } else if (key === "pneumococcal") {
      const indicated = age >= 65 || risk;
      const pcvDoses = all.filter((d) => !isPpv23Only(d));
      const onlyPpv23 = all.length > 0 && pcvDoses.length === 0;
      push("Indication", "From 65 years or with risk factors (1 conjugate PCV dose)");
      if (onlyPpv23 && lastIso) {
        push(
          "Prior formulation",
          `Only PPV23 documented (${formatSwissDate(lastIso)}); 1 conjugate PCV dose still recommended per Swiss plan 2026`,
        );
      }
      if (!indicated) {
        status = "not_recommended";
        reason = "Recommended from age 65 or with risk factors.";
      } else if (pcvDoses.length > 0) {
        status = "up_to_date";
        reason = "Conjugate pneumococcal dose documented.";
      } else if (onlyPpv23) {
        status = "catch_up_needed";
        reason = "Prior PPV23 only — one conjugate PCV dose recommended (KLV Art. 12a covers PCV).";
      } else {
        status = "catch_up_needed";
        reason = "One conjugate pneumococcal dose recommended.";
      }
    } else if (key === "meningococcal") {
      const menBDoses = all.filter((d) => d.mapped_antigens.includes("MEN_B"));
      const incompleteMenB = menBDoses.length === 1;
      push("Indication", "Adolescents/young adults catch-up or specific risk groups");
      if (incompleteMenB) {
        push("Documented MenB doses", "1 of 2 doses documented");
        status = "catch_up_needed";
        reason = "1 of 2 MenB doses documented — complete the 2-dose series.";
      } else if (risk) {
        status = all.length > 0 ? "up_to_date" : "catch_up_needed";
        reason = all.length > 0 ? "Meningococcal dose documented." : "Check specific risk indication.";
      } else {
        status = all.length > 0 ? "up_to_date" : "not_recommended";
        reason =
          all.length > 0
            ? "Meningococcal vaccination documented."
            : "Only for specific age or risk groups.";
      }
    } else if (key === "rsv") {
      const indicated = age >= 75 || (age >= 60 && risk) || t.is_pregnant === true;
      okp = t.is_pregnant === true;
      push("Indication", "75+, 60+ with risk factors, or pregnancy (GW 32–36)");
      push(
        "OKP status (D05)",
        okp
          ? "Covered by OKP for maternal vaccination in pregnancy"
          : "Not reimbursed by OKP for non-pregnant adults",
      );
      status = indicated ? (last ? "up_to_date" : "catch_up_needed") : "not_recommended";
      reason = indicated
        ? last
          ? "Single RSV dose documented."
          : "One RSV dose recommended."
        : "Recommended from age 75 (or 60+ with risk factors / pregnancy).";
    }

    // Cantonal permission & federal/cantonal clinical exclusion precedence
    let perm: PharmacyPermission = "unknown_check_canton";
    let doctorReason: string | null = null;
    let cantonalHardBlock = false;

    if (rule) {
      if (rule.p === "N") {
        perm = "doctor_only";
        doctorReason = "Not in the cantonal list for pharmacies.";
        cantonalHardBlock = true;
      } else if (age !== null && rule.minAge !== null && age < rule.minAge) {
        perm = "doctor_only";
        doctorReason = `Below cantonal minimum age (${rule.minAge}).`;
        cantonalHardBlock = true;
      } else if (rule.p === "F") {
        if (all.length === 0) {
          perm = "doctor_only";
          doctorReason = "Follow-up doses only in this canton and no verified earlier dose.";
          cantonalHardBlock = true;
        } else {
          perm = "allowed_follow_up_only";
        }
      } else {
        perm = "allowed_no_prescription";
      }
    }

    if (!cantonalHardBlock && perm !== "unknown_check_canton") {
      if (t.has_severe_vaccine_allergy === true) {
        perm = "doctor_only";
        doctorReason = "Severe vaccine allergy / previous anaphylaxis: refer to doctor.";
      } else if (t.has_acute_severe_illness === true) {
        perm = "doctor_only";
        doctorReason = "Acute severe illness today: postpone or refer to doctor.";
      } else if (
        t.has_autoimmune_disease === true &&
        AUTOIMMUNE_EXCLUDED_CANTONS.has(ctx.pharmacy_canton)
      ) {
        perm = "doctor_only";
        doctorReason = `Autoimmune disease excluded by cantonal conditions (${ctx.pharmacy_canton}).`;
      } else if (t.is_immunocompromised === true) {
        if (IMMUNOCOMPROMISED_STRICTLY_EXCLUDED_CANTONS.has(ctx.pharmacy_canton)) {
          perm = "doctor_only";
          doctorReason = `Immunodeficiency excluded by cantonal conditions (${ctx.pharmacy_canton}).`;
        } else {
          perm = t.has_medical_prescription ? "allowed_with_prescription" : "doctor_only";
          doctorReason = "Immunodeficiency: medical order required.";
        }
      } else if (t.is_pregnant === true) {
        if (PREGNANCY_STRICTLY_EXCLUDED_CANTONS.has(ctx.pharmacy_canton)) {
          perm = "doctor_only";
          doctorReason = `Pregnancy excluded by cantonal conditions (${ctx.pharmacy_canton}).`;
        } else {
          perm = t.has_medical_prescription ? "allowed_with_prescription" : "doctor_only";
          doctorReason = "Pregnancy: medical order required.";
        }
      } else if (historyStatus === "unknown_no_booklet") {
        perm = t.has_medical_prescription ? "allowed_with_prescription" : "doctor_only";
        doctorReason = "Unknown vaccination status without booklet: medical order required for OKP.";
      } else if (t.is_post_exposure === true && !(key === "dt_dtpa" && all.length >= 3)) {
        perm = t.has_medical_prescription ? "allowed_with_prescription" : "doctor_only";
        doctorReason = "Post-exposure vaccination requires a medical order.";
      } else if (key === "dt_dtpa" && status === "catch_up_needed") {
        perm = t.has_medical_prescription ? "allowed_with_prescription" : "doctor_only";
        doctorReason = "Catch-up of basic immunisation requires a medical order.";
      }
    }

    const citations: Citation[] = [key === "rsv" ? D05 : { ...D01, passage: reason }, D02];
    if (rule?.source) {
      citations.push({
        source_id: "T01",
        document: `Cantonal table – ${ctx.pharmacy_canton}: ${rule.source}`,
        version: "Freeze 02.12.2026",
        date: rule.date ?? "",
        passage: `${ctx.pharmacy_canton}|${key}: ${
          rule.p === "Y"
            ? "Allowed"
            : rule.p === "F"
              ? "Follow-up doses only"
              : "Not in cantonal list"
        }${rule.minAge ? ` (min. age ${rule.minAge})` : ""}.${rule.note ? ` ${rule.note}` : ""}`,
        url: rule.url ?? "",
      });
    }
    if (doctorReason || perm === "allowed_with_prescription") citations.push(D03);

    return {
      vaccine_key: key,
      display_name: VACCINE_NAMES[key][ctx.app_language],
      status,
      pharmacy_permission: perm,
      cantonal_min_age: rule?.minAge ?? null,
      combo_restriction:
        key === "dt_dtpa" && NO_IPV_COMBO_CANTONS.has(ctx.pharmacy_canton)
          ? "Polio (IPV) not allowed in this canton: no dTpa-IPV combination."
          : null,
      cantonal_conflict_note: cantonalConflictNote(ctx.pharmacy_canton, key),
      okp_reimbursed: okp,
      okp_note: okp
        ? "From 01.01.2027 billable to OKP (no franchise; co-payment remains)."
        : key === "rsv"
          ? "Not covered by OKP for non-pregnant adults (BAG Bulletin 2026 / D05)."
          : "Not covered by OKP for this profile.",
      franchise_exempt: okp,
      doctor_needed: perm === "doctor_only",
      doctor_reason: perm === "doctor_only" ? doctorReason : null,
      abstained,
      where_to_check: abstained ? (key === "rsv" ? D05.url : D01.url) : null,
      summary_reason: reason,
      next_due_date: next,
      related_vaccination_ids: Array.from(
        new Set([...all.map((r) => r.id), ...blocking.map((r) => r.id)]),
      ),
      calculation_trace: trace,
      citations,
    };
  };

  const assessments = ctx.requested_vaccines.map(assess);
  const follow: FollowUpQuestion[] = [];
  const ask = (field: FollowUpQuestion["field"], affects: VaccineKey[]) => {
    const q = Q[field]?.[ctx.app_language];
    if (q) follow.push({ field, question: q[0], reason: q[1], affects_vaccines: affects });
  };
  if (t.is_pregnant === null && age !== null && age < 50) {
    ask("is_pregnant", ["dt_dtpa", "influenza", "covid19", "rsv"]);
  }
  if (t.is_immunocompromised === null) {
    ask("is_immunocompromised", ["herpes_zoster", "pneumococcal"]);
  }
  if (t.lives_or_visits_fsme_risk_area === null) {
    ask("lives_or_visits_fsme_risk_area", ["fsme"]);
  }

  return {
    reference_date: ref,
    pharmacy_canton: ctx.pharmacy_canton,
    computed_age_years: age,
    history_status: historyStatus,
    pending_follow_up_questions: follow,
    vaccine_assessments: assessments,
    patient_explainers: {
      de: explain(assessments, "de"),
      fr: explain(assessments, "fr"),
      en: explain(assessments, "en"),
      it: explain(assessments, "it"),
    },
  };
}

export const PX: Record<
  Lang,
  { h: string; due: string; ok: string; doc: string; none: string; disc: string; until: string }
> = {
  de: {
    h: "Ihr Impfstatus im Überblick",
    due: "Empfohlen",
    ok: "Aktuell geschützt",
    doc: "Bitte mit Ihrer Ärztin oder Ihrem Arzt besprechen",
    none: "Derzeit besteht kein Handlungsbedarf.",
    disc: "Diese Übersicht dient der neutralen Information und ersetzt keine medizinische Beratung. Die Entscheidung über eine Impfung treffen Sie gemeinsam mit Ihrer Apothekerin, Ihrem Apotheker oder Ihrer Ärztin bzw. Ihrem Arzt.",
    until: "bis",
  },
  fr: {
    h: "Votre statut vaccinal en bref",
    due: "Recommandé",
    ok: "Protection à jour",
    doc: "À discuter avec votre médecin",
    none: "Aucune action nécessaire pour le moment.",
    disc: "Ce résumé est informatif et ne remplace pas un conseil médical. La décision de vous faire vacciner se prend avec votre pharmacien·ne ou votre médecin.",
    until: "jusqu'en",
  },
  en: {
    h: "Your vaccination status at a glance",
    due: "Recommended",
    ok: "Protected",
    doc: "Please discuss with your doctor",
    none: "Nothing needs to be done right now.",
    disc: "This overview is for information only and does not replace medical advice. You decide about vaccination together with your pharmacist or doctor.",
    until: "until",
  },
  it: {
    h: "Il Suo stato vaccinale in breve",
    due: "Raccomandato",
    ok: "Protezione in regola",
    doc: "Ne parli con il Suo medico",
    none: "Al momento non serve fare nulla.",
    disc: "Questa panoramica è informativa e non sostituisce una consulenza medica. La decisione sulla vaccinazione la prende con il Suo farmacista o medico.",
    until: "fino al",
  },
};

export function explain(a: VaccineAssessment[], lang: Lang) {
  const x = PX[lang];
  const items: string[] = [];
  // French typography: narrow no-break space before the colon.
  const sep = lang === "fr" ? "\u202f: " : ": ";
  for (const v of a) {
    const name = VACCINE_NAMES[v.vaccine_key][lang] + sep;
    if (v.status === "up_to_date") {
      items.push(`${name}${x.ok}${v.next_due_date ? ` ${x.until} ${v.next_due_date.slice(0, 4)}` : ""}.`);
    } else if (v.status === "booster_due" || v.status === "catch_up_needed") {
      items.push(`${name}${v.doctor_needed ? x.doc : x.due}.`);
    } else if (v.status === "unverifiable" || v.status === "information_missing") {
      items.push(`${name}${x.doc}.`);
    }
  }
  return {
    language: lang,
    headline: x.h,
    plain_summary: items.length ? "" : x.none,
    action_items: items,
    disclaimer: x.disc,
  };
}

/** Local UI/UX mock adapter producing the public AnalysisResponse without calling the backend API. */
export function mockAnalysis(p: VaccineSessionPayload): AnalysisResponse {
  const selected = CORE_VACCINES.filter((key) =>
    p.session_context.requested_vaccines.includes(key),
  );
  const requested = selected.length > 0 ? selected : [...CORE_VACCINES];
  const res = mockEvaluate({
    ...p,
    session_context: { ...p.session_context, requested_vaccines: requested },
  });
  const lang = p.session_context.app_language;
  const triage = p.pharmacist_triage;
  const flags: string[] = [];
  if (triage.is_pregnant === true) flags.push(analysisText(lang, "pregnancy"));
  if (triage.is_immunocompromised === true) flags.push(analysisText(lang, "immune"));
  if (triage.has_severe_vaccine_allergy === true) flags.push(analysisText(lang, "allergy"));
  if (triage.has_acute_severe_illness === true) flags.push(analysisText(lang, "illness"));
  if (triage.is_post_exposure === true) flags.push(analysisText(lang, "exposure"));
  if (res.computed_age_years !== null && res.computed_age_years < 16) flags.push(analysisText(lang, "age"));
  if (isHistoryIncomplete(p)) flags.push(analysisText(lang, "history"));

  return {
    language: lang,
    patient_summary: {
      age: res.computed_age_years,
      canton: res.pharmacy_canton,
      has_red_flags: flags.length > 0,
      red_flag_reasons: flags,
    },
    vaccines: res.vaccine_assessments.map((a) => {
      const status: AnalysisStatus =
        a.abstained || a.status === "information_missing" || a.status === "unverifiable"
          ? "unknown"
          : a.status === "not_recommended"
            ? "ok"
            : a.status === "up_to_date" ? "ok" : "action_needed";
      const perm: AnalysisPermission =
        a.pharmacy_permission === "allowed_no_prescription"
          ? "allowed"
          : a.pharmacy_permission === "allowed_follow_up_only"
            ? "follow_up_only"
            : a.pharmacy_permission === "doctor_only" && a.doctor_reason === "Not in the cantonal list for pharmacies."
              ? "not_allowed"
              : "doctor_needed";
      const nextDate =
        status === "unknown"
          ? null
          : a.next_due_date && a.next_due_date <= res.reference_date
            ? "Immediate"
            : a.next_due_date;
      const steps =
        status === "unknown"
          ? []
          : a.calculation_trace.map((step) => `${step.label}: ${step.detail}`);
      const coveredWithoutRx =
        status !== "unknown" && perm === "allowed" && a.okp_reimbursed === true;
      const reason =
        [a.doctor_reason, a.combo_restriction, a.cantonal_conflict_note].filter(Boolean).join(" ") ||
        analysisPermissionLabel(lang, perm);
      return {
        id: analysisId(a.vaccine_key),
        name: VACCINE_NAMES[a.vaccine_key][lang],
        status,
        decision: {
          code: status === "unknown" ? "unknown_missing_data" : nextDate === "Immediate" ? "due_now" :
            nextDate ? "scheduled_future" : a.status === "not_recommended" ? "not_indicated" : "completed_no_booster",
          headline: a.summary_reason,
          next_due_date: nextDate === "Immediate" ? null : nextDate,
          next_due_label: status === "unknown" ? "To be confirmed" : nextDate === "Immediate" ? "Immediate" : nextDate ?? "None",
          booklet_check_hint: status === "unknown" ? a.where_to_check : null,
        },
        pharmacy_permission: {
          status: perm,
          label: analysisPermissionLabel(lang, perm),
          reason,
        },
        insurance_okp_2027: {
          covered_without_rx: coveredWithoutRx,
          text: `${analysisText(lang, coveredWithoutRx ? "noRx" : "noRxUnknown")} ${a.okp_note ?? ""}`.trim(),
        },
        calculation: { available: steps.length > 0, steps },
        sources: a.citations.map((c) => ({
          document: c.document,
          version_date: c.version || c.date,
          passage: c.passage || c.document,
        })),
        patient_explainer: `${a.summary_reason} ${analysisPermissionLabel(lang, perm)}.`,
      };
    }),
  };
}
