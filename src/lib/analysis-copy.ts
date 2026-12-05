import type { AnalysisPermission, AnalysisStatus } from "@/types/analysis";
import type { Lang } from "@/types/contract";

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
  immediate: ["Jetzt fällig; die Erlaubnis zur Verabreichung in der Apotheke ist separat zu prüfen.", "Dose due maintenant ; l’autorisation de l’administrer en pharmacie doit être vérifiée séparément.", "Due now; permission to administer in the pharmacy must be checked separately.", "Dose dovuta ora; l’autorizzazione a somministrarla in farmacia va verificata separatamente."],
  noRx: ["OKP 2027 (Art. 12a KLV): Für diese Dosis ist die Kostenübernahme ohne ärztliche Anordnung ab 01.01.2027 bestätigt.", "AOS 2027 (art. 12a OPAS) : la prise en charge de cette dose sans ordonnance est confirmée dès le 01.01.2027.", "OKP 2027 (Art. 12a KLV): coverage of this dose without a prescription is confirmed from 01.01.2027.", "AOMS 2027 (art. 12a OPre): copertura di questa dose senza prescrizione confermata dal 01.01.2027."],
  noRxUnknown: ["OKP 2027 (Art. 12a KLV): Kostenübernahme ohne ärztliche Anordnung für diese Dosis nicht bestätigt.", "AOS 2027 (art. 12a OPAS) : prise en charge de cette dose sans ordonnance non confirmée.", "OKP 2027 (Art. 12a KLV): coverage of this dose without a prescription is not confirmed.", "AOMS 2027 (art. 12a OPre): copertura di questa dose senza prescrizione non confermata."],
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
  patientLead: ["Für Sie bedeutet das:", "Pour vous, cela signifie :", "For you, this means:", "Per Lei significa:"],
  actionLead: ["Nächster Schritt:", "Prochaine étape :", "Next step:", "Prossimo passo:"],
  calculationLead: ["Berechnung:", "Calcul :", "Calculation:", "Calcolo:"],
  neutralNote: ["Die Entscheidungen werden anhand der dokumentierten Regeln berechnet. Die Sprachhilfe ändert keine Entscheidung.", "Les décisions sont calculées à partir des règles documentées. L’aide rédactionnelle ne modifie aucune décision.", "Decisions are calculated from documented rules. Language assistance does not change a decision.", "Le decisioni sono calcolate dalle regole documentate. L’assistenza linguistica non modifica alcuna decisione."],
  permission: ["Erlaubnis in der Apotheke", "Autorisation en pharmacie", "Permission in the pharmacy", "Autorizzazione in farmacia"],
  clinical: ["Klinische Indikation", "Indication clinique", "Clinical indication", "Indicazione clinica"],
} satisfies Record<string, [string, string, string, string]>;

export function analysisText(lang: Lang, key: keyof typeof copy): string {
  return copy[key][({ de: 0, fr: 1, en: 2, it: 3 } as const)[lang]];
}

export const analysisStatusLabel = (lang: Lang, status: AnalysisStatus) => analysisText(lang, status);
export const analysisPermissionLabel = (lang: Lang, status: AnalysisPermission) => analysisText(lang, status);
