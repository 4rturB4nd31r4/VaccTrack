import { isNegativePatientNote } from "./clinicalNotes";
import type { Lang, VaccineKey } from "@/types/contract";

export interface ExcipientRule {
  id: string;
  pattern: RegExp;
  vaccines: readonly VaccineKey[];
}

/**
 * Clinically recognized Swiss SmPC / BAG excipient classes for the 8 evaluated vaccines.
 * Non-vaccine allergens (e.g. Penicillin, Amoxicillin, Pollen, Peanuts) do not match any rule
 * and therefore never trigger false contraindications.
 */
const EXCIPIENT_RULES: readonly ExcipientRule[] = [
  {
    id: "egg",
    pattern:
      /(?<![\p{L}\p{N}_])(?:h[üu]hnerei(?:weiss|weiß|protein)?|eiweiss|eiweiß|ovalbumin|egg(?:\s+protein)?|oeuf|œuf|prot[ée]ines?\s+d['’](?:oeuf|œuf)|uov[oa]|albumina(?:\s+d['’]uovo)?)(?![\p{L}\p{N}_])/iu,
    vaccines: ["influenza", "fsme"],
  },
  {
    id: "peg_polysorbate",
    pattern:
      /(?<![\p{L}\p{N}_])(?:peg(?:[-\s]?\d+)?|polyethylen(?:e)?\s*gly[ck]ol|poly[ée]thyl[èe]ne\s*glycol|macrogol|polysorbat(?:e|o)?(?:\s*\d+)?|trometamol)(?![\p{L}\p{N}_])/iu,
    vaccines: ["covid19", "herpes_zoster", "pneumococcal", "rsv"],
  },
  {
    id: "aminoglycoside_polymyxin",
    pattern:
      /(?<![\p{L}\p{N}_])(?:neomy[cz]in[ae]?|n[ée]omycine|kanamy[cz]in[ae]?|gentami[cz]in[ae]?|gentamycine|polymyxin(?:e|a)?(?:\s*b)?|streptomy[cz]in[ae]?)(?![\p{L}\p{N}_])/iu,
    vaccines: ["influenza", "fsme", "dt_dtpa", "meningococcal"],
  },
  {
    id: "formaldehyde",
    pattern:
      /(?<![\p{L}\p{N}_])(?:formaldehyd[e]?|formald[ée]hyde|formaldeide|glutaraldehyd[e]?|glutarald[ée]hyde|glutaraldeide)(?![\p{L}\p{N}_])/iu,
    vaccines: ["dt_dtpa", "fsme", "influenza"],
  },
  {
    id: "latex",
    pattern:
      /(?<![\p{L}\p{N}_])(?:(?:natur)?latex|kautschuk|caoutchouc|lattice)(?![\p{L}\p{N}_])/iu,
    vaccines: ["dt_dtpa", "fsme", "influenza", "meningococcal"],
  },
  {
    id: "aluminium",
    pattern: /(?<![\p{L}\p{N}_])(?:alumini?um|alluminio)(?![\p{L}\p{N}_])/iu,
    vaccines: ["dt_dtpa", "fsme", "herpes_zoster", "pneumococcal", "meningococcal", "rsv"],
  },
];

export interface ExcipientMatch {
  ruleId: string;
  term: string;
}

/**
 * Cross-check confirmed patient allergies/remarks against vaccine-specific excipients.
 * Returns matched allergy items strictly for the affected vaccine, or an empty array if unaffected.
 */
export function findExcipientMatches(
  allergiesText: string | null | undefined,
  remarksText: string | null | undefined,
  vaccineKey: VaccineKey,
): ExcipientMatch[] {
  const rawItems = [allergiesText, remarksText]
    .filter((value): value is string => Boolean(value?.trim()) && !isNegativePatientNote(value))
    .flatMap((value) => value.split(","))
    .map((item) => item.trim())
    .filter(Boolean);

  if (rawItems.length === 0) return [];

  const matches: ExcipientMatch[] = [];
  const seen = new Set<string>();
  for (const rule of EXCIPIENT_RULES) {
    if (!rule.vaccines.includes(vaccineKey)) continue;
    for (const item of rawItems) {
      if (rule.pattern.test(item)) {
        const key = `${rule.id}:${item.toLowerCase()}`;
        if (!seen.has(key)) {
          seen.add(key);
          matches.push({ ruleId: rule.id, term: item });
        }
      }
    }
  }
  return matches;
}

/** Brand-neutral pharmacist-facing excipient precaution note in the active UI language. */
export function formatExcipientReason(lang: Lang, matches: readonly ExcipientMatch[]): string | null {
  if (matches.length === 0) return null;
  const terms = [...new Set(matches.map((m) => m.term))].join(", ");
  switch (lang) {
    case "de":
      return `Gemeldete Allergie (${terms}) kann Hilfsstoffe dieses Impfstoffs betreffen – Fachinformation (Swissmedicinfo) prüfen oder ärztlich abklären.`;
    case "fr":
      return `Allergie déclarée (${terms}) pouvant concerner des excipients de ce vaccin\u202f: vérifier l’information professionnelle (Swissmedicinfo) ou consulter un médecin.`;
    case "it":
      return `Allergia segnalata (${terms}) che può riguardare eccipienti di questo vaccino: verificare l’informazione professionale (Swissmedicinfo) o consultare un medico.`;
    default:
      return `Reported allergy (${terms}) may affect excipients in this vaccine — check product information (Swissmedicinfo) or refer to a doctor.`;
  }
}

/** Plain-language patient note when an excipient allergy triggers medical verification for a vaccine. */
export function formatExcipientPatientNote(lang: Lang, matches: readonly ExcipientMatch[]): string | null {
  if (matches.length === 0) return null;
  const terms = [...new Set(matches.map((m) => m.term))].join(", ");
  switch (lang) {
    case "de":
      return `Wegen Ihrer gemeldeten Allergie (${terms}) sollte Ihre Ärztin oder Ihr Arzt zuerst prüfen, welcher Impfstoff für Sie geeignet ist.`;
    case "fr":
      return `En raison de votre allergie déclarée (${terms}), votre médecin doit d’abord vérifier quel vaccin vous convient.`;
    case "it":
      return `A causa dell’allergia segnalata (${terms}), il Suo medico deve prima verificare quale vaccino è adatto a Lei.`;
    default:
      return `Because of your reported allergy (${terms}), please ask your doctor to confirm which vaccine is safe for you.`;
  }
}
