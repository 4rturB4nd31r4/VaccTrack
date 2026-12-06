import type { AnalysisPermission, AnalysisStatus, AnalysisVaccine, DecisionCode } from "@/types/analysis";
import type { Lang } from "@/types/contract";
import { formatSwissDate } from "./dates";
import { DICTS, STATUS_LABELS } from "./i18n";

const copy = {
  unknownLabel: ["Ich weiß es nicht.", "Je ne sais pas.", "I don't know.", "Non lo so."],
  check: ["Prüfen Sie", "Vérifiez", "Check", "Verificare"],
  missing: ["Die Angaben, die anwendbare Regel oder deren Quelle müssen bestätigt werden.", "Les données, la règle applicable ou sa source doivent être confirmées.", "The information, applicable rule or source needs confirmation.", "Occorre confermare i dati, la regola applicabile o la sua fonte."],
  notes: ["Allergien oder zusätzliche Bemerkungen müssen mit der Apotheke abgeklärt werden.", "Les allergies ou remarques complémentaires doivent être clarifiées avec la pharmacie.", "Clarify the allergies or additional notes with the pharmacist.", "Chiarire le allergie o le osservazioni aggiuntive con il farmacista."],
  doctor: ["Vor einer Impfung ist eine ärztliche Abklärung erforderlich.", "Un avis médical est nécessaire avant la vaccination.", "A medical assessment is needed before vaccination.", "Occorre una valutazione medica prima della vaccinazione."],
  pregnancy: ["Schwangerschaft angegeben.", "Grossesse déclarée.", "Pregnancy reported.", "Gravidanza segnalata."],
  immune: ["Immunschwäche oder immunsuppressive Behandlung angegeben.", "Immunodéficience ou traitement immunosuppresseur déclaré.", "Immunodeficiency or immunosuppressive treatment reported.", "Immunodeficienza o trattamento immunosoppressivo segnalato."],
  allergy: ["Schwere Impfstoffallergie angegeben.", "Allergie vaccinale grave déclarée.", "Severe vaccine allergy reported.", "Allergia grave a un vaccino segnalata."],
  illness: ["Schwere akute Erkrankung angegeben.", "Maladie aiguë grave déclarée.", "Acute severe illness reported.", "Malattia acuta grave segnalata."],
  exposure: ["Postexpositionelle Situation angegeben.", "Situation post-exposition déclarée.", "Post-exposure situation reported.", "Situazione post-esposizione segnalata."],
  age: ["Das Alter liegt unter dem Mindestalter für diese Impfung in der Apotheke.", "L’âge est inférieur au minimum applicable à ce vaccin en pharmacie.", "Age is below the applicable minimum for this vaccine in the pharmacy.", "L’età è inferiore al minimo previsto per questo vaccino in farmacia."],
  history: ["Der Impfverlauf ist unbekannt oder unvollständig.", "L’historique vaccinal est inconnu ou incomplet.", "The vaccination history is unknown or incomplete.", "La storia vaccinale è sconosciuta o incompleta."],
  noDate: ["Ein genaues Datum für die nächste Dosis ist nicht gesichert.", "La date exacte de la prochaine dose n’est pas établie.", "An exact next dose date is not established.", "La data esatta della prossima dose non è stabilita."],
  immediate: ["Jetzt fällig; die Erlaubnis zur Verabreichung in der Apotheke ist separat zu prüfen.", "Dose due maintenant\u202f; l’autorisation de l’administrer en pharmacie doit être vérifiée séparément.", "Due now; permission to administer in the pharmacy must be checked separately.", "Dose dovuta ora; l’autorizzazione a somministrarla in farmacia va verificata separatamente."],
  noRx: ["OKP 2027 (Art. 12a KLV): Für diese Dosis ist die Kostenübernahme ohne ärztliche Anordnung ab 01.01.2027 bestätigt.", "AOS 2027 (art. 12a OPAS)\u202f: la prise en charge de cette dose sans ordonnance est confirmée dès le 01.01.2027.", "OKP 2027 (Art. 12a KLV): coverage of this dose without a prescription is confirmed from 01.01.2027.", "AOMS 2027 (art. 12a OPre): copertura di questa dose senza prescrizione confermata dal 01.01.2027."],
  noRxUnknown: ["OKP 2027 (Art. 12a KLV): Kostenübernahme ohne ärztliche Anordnung für diese Dosis nicht bestätigt.", "AOS 2027 (art. 12a OPAS)\u202f: prise en charge de cette dose sans ordonnance non confirmée.", "OKP 2027 (Art. 12a KLV): coverage of this dose without a prescription is not confirmed.", "AOMS 2027 (art. 12a OPre): copertura di questa dose senza prescrizione non confermata."],
  allowed: ["Impfung in der Apotheke erlaubt", "Vaccination autorisée en pharmacie", "Pharmacy vaccination allowed", "Vaccinazione consentita in farmacia"],
  follow_up_only: ["Nur Folgeimpfungen in der Apotheke", "Uniquement les doses suivantes en pharmacie", "Follow-up doses only in the pharmacy", "Solo dosi successive in farmacia"],
  not_allowed: ["In dieser Apotheke nicht erlaubt", "Non autorisée dans cette pharmacie", "Not allowed in this pharmacy", "Non consentita in questa farmacia"],
  doctor_needed: ["Ärztliche Abklärung erforderlich", "Avis médical nécessaire", "Medical assessment needed", "Valutazione medica necessaria"],
  ok: ["In Ordnung", "En ordre", "Up to date", "In regola"],
  action_needed: ["Aktion erforderlich", "Action nécessaire", "Action needed", "Azione necessaria"],
  unknown: ["Angaben zu klären", "Informations à clarifier", "Information to clarify", "Informazioni da chiarire"],
  up_to_date: ["In Ordnung", "En ordre", "Up to date", "In regola"],
  booster_due: ["Aktion erforderlich", "Action nécessaire", "Action needed", "Azione necessaria"],
  catch_up_needed: ["Aktion erforderlich", "Action nécessaire", "Action needed", "Azione necessaria"],
  info_missing: ["Ich weiß es nicht.", "Je ne sais pas.", "I don't know.", "Non lo so."],
  patientLead: ["Für Sie bedeutet das:", "Pour vous, cela signifie\u202f:", "For you, this means:", "Per Lei significa:"],
  actionLead: ["Nächster Schritt:", "Prochaine étape\u202f:", "Next step:", "Prossimo passo:"],
  calculationLead: ["Berechnung:", "Calcul\u202f:", "Calculation:", "Calcolo:"],
  neutralNote: ["Die Entscheidungen werden anhand der dokumentierten Regeln berechnet. Die Sprachhilfe ändert keine Entscheidung.", "Les décisions sont calculées à partir des règles documentées. L’aide rédactionnelle ne modifie aucune décision.", "Decisions are calculated from documented rules. Language assistance does not change a decision.", "Le decisioni sono calcolate dalle regole documentate. L’assistenza linguistica non modifica alcuna decisione."],
  permission: ["Erlaubnis in der Apotheke", "Autorisation en pharmacie", "Permission in the pharmacy", "Autorizzazione in farmacia"],
  clinical: ["Klinische Indikation", "Indication clinique", "Clinical indication", "Indicazione clinica"],
  dueImmediate: ["Sofort", "Immédiatement", "Immediate", "Subito"],
  dueConfirm: ["Zu klären", "À confirmer", "To be confirmed", "Da confermare"],
  dueNone: ["Keine", "Aucune", "None", "Nessuna"],
} satisfies Record<string, [string, string, string, string]>;

export function analysisText(lang: Lang, key: keyof typeof copy): string {
  return copy[key][({ de: 0, fr: 1, en: 2, it: 3 } as const)[lang]];
}

export const analysisStatusLabel = (lang: Lang, status: AnalysisStatus) => analysisText(lang, status);
export const analysisPermissionLabel = (lang: Lang, status: AnalysisPermission) => analysisText(lang, status);

/** Shared display priority ordering: action needed (0) -> information missing (1) -> up to date / not indicated (2). */
export const ANALYSIS_STATUS_PRIORITY: Record<AnalysisStatus, number> = {
  action_needed: 0,
  booster_due: 0,
  catch_up_needed: 0,
  unknown: 1,
  info_missing: 1,
  ok: 2,
  up_to_date: 2,
};

export type GranularStatus =
  | "up_to_date"
  | "not_indicated"
  | "booster_due"
  | "catch_up_needed"
  | "information_missing";

const BOOSTER_STEP_PREFIXES: Record<Lang, readonly string[]> = {
  de: ["Intervall gemäss Impfplan:", "Letzte dokumentierte Dosis:", "Nächster Termin:"],
  fr: ["Intervalle selon le plan de vaccination:", "Dernière dose documentée:", "Prochaine dose:"],
  en: ["Interval in the vaccination plan:", "Last documented dose:", "Next dose date:"],
  it: ["Intervallo secondo il piano vaccinale:", "Ultima dose documentata:", "Prossima dose:"],
};

/**
 * Resolve a wire-compatible AnalysisVaccine into the granular 5-state clinical badge
 * (up_to_date, not_indicated, booster_due, catch_up_needed, information_missing)
 * without altering the strict API contract.
 */
export function resolveGranularStatus(
  vaccine: Pick<AnalysisVaccine, "id" | "status" | "decision" | "calculation">,
  lang: Lang,
): GranularStatus {
  if (
    vaccine.status === "unknown" ||
    vaccine.status === "info_missing" ||
    vaccine.decision.code === "unknown_missing_data"
  ) {
    return "information_missing";
  }
  if (vaccine.status === "ok" || vaccine.status === "up_to_date") {
    return vaccine.decision.code === "not_indicated" ? "not_indicated" : "up_to_date";
  }
  if (vaccine.status === "booster_due") return "booster_due";
  if (vaccine.status === "catch_up_needed") return "catch_up_needed";

  // action_needed (due_now): separate boosters (seasonal or post-primary DTP/FSME) from primary/catch-up doses.
  if (vaccine.id === "influenza" || vaccine.id === "covid19") return "booster_due";
  if (vaccine.id === "dtp" || vaccine.id === "fsme") {
    const prefixes = BOOSTER_STEP_PREFIXES[lang];
    const hasBoosterTrace = vaccine.calculation.steps.some((step) =>
      prefixes.some((prefix) => step.includes(prefix)),
    );
    return hasBoosterTrace ? "booster_due" : "catch_up_needed";
  }
  return "catch_up_needed";
}

export function granularStatusLabel(
  lang: Lang,
  status: GranularStatus,
  audience: "pharmacist" | "patient" = "pharmacist",
): string {
  if (status === "not_indicated") {
    return audience === "patient" ? DICTS[lang].notNeeded : STATUS_LABELS.not_recommended[lang];
  }
  return STATUS_LABELS[status][lang];
}

/** Localized user-facing display label for decision.next_due_label (Swiss dd.mm.yyyy for future dates). */
export function formatNextDueLabel(lang: Lang, code: DecisionCode, nextDueDate: string | null): string {
  if (code === "due_now") return analysisText(lang, "dueImmediate");
  if (code === "unknown_missing_data") return analysisText(lang, "dueConfirm");
  if (code === "scheduled_future" && nextDueDate) return formatSwissDate(nextDueDate);
  return analysisText(lang, "dueNone");
}

export interface PatientExplainerInput {
  lang: Lang;
  code: DecisionCode;
  permission: AnalysisPermission;
  nextDueDate: string | null;
  coveredWithoutRx: boolean;
  /** True when the rule engine explicitly determines OKP does not cover this dose (e.g. non-pregnant adult RSV). */
  okpNotCovered?: boolean;
  excipientNote?: string | null;
  compactSource?: string | null;
}

const patientWhereNote: Record<AnalysisPermission, [string, string, string, string]> = {
  allowed: [
    "Sie können diese Impfung direkt hier in der Apotheke erhalten.",
    "Vous pouvez recevoir ce vaccin directement dans cette pharmacie.",
    "You can receive this vaccination directly at this pharmacy.",
    "Può ricevere questa vaccinazione direttamente in questa farmacia.",
  ],
  follow_up_only: [
    "Diese Apotheke darf Folgeimpfungen durchführen, sofern bereits eine Erstdosis erfolgt ist.",
    "Cette pharmacie peut administrer les doses de suivi si vous avez déjà reçu une première dose.",
    "This pharmacy can give follow-up doses once a first dose has been given by a doctor.",
    "Questa farmacia può somministrare le dosi successive dopo una prima dose medica.",
  ],
  not_allowed: [
    "In diesem Kanton dürfen Apotheken diese Impfung nicht durchführen – bitte vereinbaren Sie einen Arzttermin.",
    "Dans ce canton, les pharmacies ne peuvent pas faire ce vaccin\u202f; prenez rendez-vous chez votre médecin.",
    "Pharmacies in this canton cannot give this vaccine, so please book an appointment with your doctor.",
    "In questo cantone le farmacie non possono eseguire questo vaccino: prenoti un appuntamento dal Suo medico.",
  ],
  doctor_needed: [
    "Bitte besprechen Sie diese Impfung zuerst mit Ihrer Ärztin oder Ihrem Arzt.",
    "Veuillez d’abord en discuter avec votre médecin.",
    "Please discuss this vaccination with your doctor first.",
    "Ne parli prima con il Suo medico.",
  ],
};

const patientFutureWhereNote: Record<AnalysisPermission, [string, string, string, string]> = {
  allowed: [
    "Wenn es so weit ist, können Sie die Auffrischung hier in der Apotheke machen lassen.",
    "Le moment venu, vous pourrez faire ce rappel dans cette pharmacie.",
    "When it is due, you can get it at this pharmacy.",
    "Quando sarà il momento, potrà farla in questa farmacia.",
  ],
  follow_up_only: [
    "Wenn es so weit ist, ist diese Folgeimpfung hier in der Apotheke möglich.",
    "Le moment venu, ce rappel pourra être fait dans cette pharmacie.",
    "When it is due, this follow-up dose can be given at this pharmacy.",
    "Quando sarà il momento, questo richiamo potrà essere fatto in questa farmacia.",
  ],
  not_allowed: [
    "Wenn es so weit ist, wenden Sie sich bitte an Ihre Ärztin oder Ihren Arzt.",
    "Le moment venu, adressez-vous à votre médecin.",
    "When it is due, please arrange it with your doctor.",
    "Quando sarà il momento, si rivolga al Suo medico.",
  ],
  doctor_needed: [
    "Wenn es so weit ist, klären Sie die Impfung bitte mit Ihrer Ärztin oder Ihrem Arzt ab.",
    "Le moment venu, vérifiez cette vaccination avec votre médecin.",
    "When it is due, please check it with your doctor.",
    "Quando sarà il momento, verifichi questa vaccinazione con il Suo medico.",
  ],
};

function pickLocale(lang: Lang, tuple: readonly [string, string, string, string]): string {
  return tuple[({ de: 0, fr: 1, en: 2, it: 3 } as const)[lang]];
}

const okpCoveredPatientNote: readonly [string, string, string, string] = [
  "Ab 01.01.2027 übernimmt die Grundversicherung die Kosten ohne Rezept (ohne Franchise, Selbstbehalt bleibt).",
  "Dès le 01.01.2027, l’assurance de base la prend en charge sans ordonnance (sans franchise, quote-part maintenue).",
  "From 01.01.2027, basic insurance covers it without a prescription (no deductible; co-payment remains).",
  "Dal 01.01.2027 l’assicurazione di base la copre senza ricetta (senza franchigia; resta la quota parte).",
];

const okpSelfPayPatientNote: readonly [string, string, string, string] = [
  "Die Grundversicherung übernimmt diese Impfung derzeit nicht (Selbstzahlung; prüfen Sie eine allfällige Zusatzversicherung).",
  "L’assurance de base ne prend actuellement pas en charge cette vaccination (à votre charge\u202f; vérifiez une éventuelle assurance complémentaire).",
  "Basic insurance does not currently cover this vaccination (self-pay; check any supplementary insurance).",
  "L’assicurazione di base attualmente non copre questa vaccinazione (a Suo carico; verifichi un’eventuale assicurazione complementare).",
];

/** Remove a redundant trailing "(source: ...)" parenthetical when a card displays a dedicated Reference footer. */
export function stripTrailingSourceNote(text: string): string {
  return text.replace(/\s*\((?:source|Quelle|fonte)\u202f?:\s*[^)]+\)\s*$/iu, "").trim();
}

/** Detect whether an evaluated vaccine's OKP text explicitly marks it as non-covered / self-pay (e.g. non-pregnant RSV). */
export function isExplicitlySelfPay(insuranceText: string, coveredWithoutRx: boolean): boolean {
  if (coveredWithoutRx) return false;
  return /keine OKP-Leistung|n’est actuellement pas prise en charge par l’AOS|does not cover RSV vaccination outside pregnancy|non rimborsa la vaccinazione VRS/i.test(
    insuranceText,
  );
}

/** Extract an embedded excipient precaution sentence so editorial rephrasing never drops an allergy warning. */
export function extractExcipientPatientNote(text: string): string | null {
  const match =
    /(?:Wegen Ihrer gemeldeten Allergie \([^)]+\)[^.]*\.|En raison de votre allergie déclarée \([^)]+\)[^.]*\.|Because of your reported allergy \([^)]+\)[^.]*\.|A causa dell’allergia segnalata \([^)]+\)[^.]*\.)/u.exec(
      text,
    );
  return match ? match[0] : null;
}

function sourceNoteSuffix(lang: Lang, compactSource: string | null | undefined): string {
  if (!compactSource) return "";
  return pickLocale(lang, [
    ` (Quelle: ${compactSource})`,
    ` (source\u202f: ${compactSource})`,
    ` (source: ${compactSource})`,
    ` (fonte: ${compactSource})`,
  ]);
}

/**
 * Deterministic, brand-neutral plain-language explanation written directly for the patient.
 * Preserves the exact clinical/legal decision and mandatory explicit uncertainty phrasing.
 */
export function buildPatientExplainer(input: PatientExplainerInput): string {
  const {
    lang,
    code,
    permission,
    nextDueDate,
    coveredWithoutRx,
    okpNotCovered,
    excipientNote,
    compactSource,
  } = input;
  const idx = ({ de: 0, fr: 1, en: 2, it: 3 } as const)[lang];

  if (code === "unknown_missing_data") {
    const base = pickLocale(lang, [
      `${analysisText(lang, "unknownLabel")} Einige Angaben im Impfausweis oder Fragebogen müssen zuerst geklärt werden, bevor eine sichere Empfehlung möglich ist. Bitte prüfen Sie dies gemeinsam mit Ihrer Apotheke oder Ihrer Ärztin bzw. Ihrem Arzt.`,
      `${analysisText(lang, "unknownLabel")} Certaines informations de votre carnet ou de votre questionnaire doivent d’abord être vérifiées avant de vous conseiller avec certitude. Faites le point avec votre pharmacie ou votre médecin.`,
      `${analysisText(lang, "unknownLabel")} Some details in your booklet or health questionnaire still need to be checked before giving a safe answer. Please review this together with your pharmacist or doctor.`,
      `${analysisText(lang, "unknownLabel")} Alcune informazioni del Suo libretto o del questionario vanno prima verificate per darLe una risposta sicura. Ne parli con la farmacia o con il Suo medico.`,
    ]);
    return [base + sourceNoteSuffix(lang, compactSource), excipientNote].filter(Boolean).join(" ");
  }

  if (code === "due_now") {
    const dueSentence = pickLocale(lang, [
      "Diese Impfung ist jetzt für Sie empfohlen.",
      "Cette vaccination est recommandée pour vous maintenant.",
      "This vaccination is recommended for you now.",
      "Questa vaccinazione è raccomandata per Lei adesso.",
    ]);
    const where = excipientNote ?? patientWhereNote[permission][idx];
    const okpSentence = coveredWithoutRx
      ? pickLocale(lang, okpCoveredPatientNote)
      : okpNotCovered
        ? pickLocale(lang, okpSelfPayPatientNote)
        : null;
    return [dueSentence, where, okpSentence].filter(Boolean).join(" ");
  }

  if (code === "scheduled_future" && nextDueDate) {
    const date = formatSwissDate(nextDueDate);
    const protectedSentence = pickLocale(lang, [
      `Sie sind aktuell geschützt. Die nächste Dosis ist am ${date} vorgesehen.`,
      `Vous êtes actuellement protégé·e. La prochaine dose est prévue le ${date}.`,
      `You are currently protected. Your next dose is planned for ${date}.`,
      `Al momento è protetto/a. La prossima dose è prevista per il ${date}.`,
    ]);
    const where = excipientNote ?? patientFutureWhereNote[permission][idx];
    return [protectedSentence, where].filter(Boolean).join(" ");
  }

  if (code === "completed_no_booster") {
    const done = pickLocale(lang, [
      "Ihr Impfschutz ist vollständig – derzeit ist keine weitere Dosis nötig.",
      "Votre protection est complète\u202f: aucune dose supplémentaire n’est nécessaire pour le moment.",
      "Your protection is complete — no further dose is needed right now.",
      "La Sua protezione è completa: al momento non serve nessuna dose aggiuntiva.",
    ]);
    return [done, excipientNote].filter(Boolean).join(" ");
  }

  // not_indicated
  const notNeeded = pickLocale(lang, [
    "Aufgrund Ihres Alters und Ihrer Angaben ist diese Impfung für Sie derzeit nicht empfohlen.",
    "Selon votre âge et votre situation, cette vaccination n’est pas recommandée pour vous actuellement.",
    "Based on your age and details, this vaccination is not recommended for you at the moment.",
    "In base alla Sua età e ai Suoi dati, questa vaccinazione non è raccomandata per Lei al momento.",
  ]);
  return [notNeeded, excipientNote].filter(Boolean).join(" ");
}

/**
 * Natural, concise alternative patient-facing wording for optional editorial selection.
 * Preserves every clinical, permission, excipient, OKP/self-pay, date, and source fact without formulaic prefixes.
 */
export function buildCompactPatientExplainer(input: PatientExplainerInput): string {
  const {
    lang,
    code,
    permission,
    nextDueDate,
    coveredWithoutRx,
    okpNotCovered,
    excipientNote,
    compactSource,
  } = input;
  const idx = ({ de: 0, fr: 1, en: 2, it: 3 } as const)[lang];

  if (code === "unknown_missing_data") {
    const base = pickLocale(lang, [
      `${analysisText(lang, "unknownLabel")} Fehlende oder unbestätigte Angaben im Ausweis oder Fragebogen müssen vor einer Empfehlung geklärt werden. Bitte besprechen Sie dies mit Ihrer Apotheke oder Ihrer Ärztin bzw. Ihrem Arzt.`,
      `${analysisText(lang, "unknownLabel")} Des informations manquantes ou non confirmées doivent être clarifiées avant de vous recommander ce vaccin. Parlez-en à votre pharmacie ou à votre médecin.`,
      `${analysisText(lang, "unknownLabel")} Missing or unconfirmed booklet or triage details must be clarified before giving a safe recommendation. Please check this with your pharmacist or doctor.`,
      `${analysisText(lang, "unknownLabel")} Alcuni dati mancanti o non confermati vanno chiariti prima di dare una raccomandazione sicura. Verifichi con la farmacia o con il Suo medico.`,
    ]);
    return [base + sourceNoteSuffix(lang, compactSource), excipientNote].filter(Boolean).join(" ");
  }

  if (code === "due_now") {
    const dueSentence = pickLocale(lang, [
      "Eine Dosis ist für Sie aktuell fällig.",
      "Une dose est actuellement recommandée pour vous.",
      "You are due for this vaccination now.",
      "È attualmente il momento di fare questa vaccinazione.",
    ]);
    const where = excipientNote ?? patientWhereNote[permission][idx];
    const okpSentence = coveredWithoutRx
      ? pickLocale(lang, okpCoveredPatientNote)
      : okpNotCovered
        ? pickLocale(lang, okpSelfPayPatientNote)
        : null;
    return [dueSentence, where, okpSentence].filter(Boolean).join(" ");
  }

  if (code === "scheduled_future" && nextDueDate) {
    const date = formatSwissDate(nextDueDate);
    const protectedSentence = pickLocale(lang, [
      `Ihr Impfschutz ist bis zum ${date} aktuell.`,
      `Votre protection est à jour jusqu’au ${date}.`,
      `Your protection is up to date until ${date}.`,
      `La Sua protezione è aggiornata fino al ${date}.`,
    ]);
    const where = excipientNote ?? patientFutureWhereNote[permission][idx];
    return [protectedSentence, where].filter(Boolean).join(" ");
  }

  if (code === "completed_no_booster") {
    const done = pickLocale(lang, [
      "Die empfohlene Impfserie ist abgeschlossen; aktuell ist keine weitere Dosis erforderlich.",
      "Votre schéma vaccinal est complet\u202f; aucune nouvelle dose n’est nécessaire actuellement.",
      "Your vaccination series is complete; no additional dose is needed at this time.",
      "Il Suo ciclo vaccinale è completo; al momento non è necessaria un’ulteriore dose.",
    ]);
    return [done, excipientNote].filter(Boolean).join(" ");
  }

  const notNeeded = pickLocale(lang, [
    "Nach Ihrem Alter und Ihren Angaben ist diese Impfung aktuell nicht erforderlich.",
    "Compte tenu de votre âge et de votre situation, ce vaccin n’est pas nécessaire actuellement.",
    "This vaccination is not currently recommended based on your age and health details.",
    "Questa vaccinazione non è attualmente raccomandata in base alla Sua età e ai Suoi dati.",
  ]);
  return [notNeeded, excipientNote].filter(Boolean).join(" ");
}
