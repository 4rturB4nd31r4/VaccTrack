import { DICTS, STATUS_LABELS, VACCINE_NAMES } from "@/lib/i18n";
import type { Lang, PatientExplainer, VaccineAssessment } from "@/types/contract";

const localeIndex: Record<Lang, number> = { de: 0, fr: 1, en: 2, it: 3 };

const messages = {
  birth: ["Geburtsdatum fehlt oder ist nicht bestätigt.", "Date de naissance manquante ou non confirmée.", "Date of birth is missing or unconfirmed.", "Data di nascita mancante o non confermata."],
  under16: ["Der Apothekenpfad gilt ab 16 Jahren.", "Le parcours en pharmacie s’applique dès 16 ans.", "The pharmacy pathway applies from age 16.", "Il percorso in farmacia si applica dai 16 anni."],
  record: ["Der Impfverlauf ist unvollständig. Ausweis oder frühere Impfdokumentation prüfen.", "L’historique est incomplet. Vérifier le carnet ou les documents de vaccination antérieurs.", "The history is incomplete. Check the booklet or earlier vaccination records.", "L’anamnesi è incompleta. Verificare il libretto o i precedenti documenti vaccinali."],
  unreadable: ["Eine Angabe ist unleserlich, widersprüchlich oder nicht bestätigt. Originaleintrag prüfen.", "Une donnée est illisible, contradictoire ou non confirmée. Vérifier l’entrée originale.", "An entry is unreadable, contradictory or unconfirmed. Check the original entry.", "Un dato è illeggibile, contraddittorio o non confermato. Verificare l’annotazione originale."],
  treatment: ["Das genaue Risikoprofil oder Behandlungsschema muss ärztlich geklärt werden.", "Le profil de risque ou le schéma de traitement précis doit être vérifié par un médecin.", "A doctor needs to verify the specific risk profile or treatment schedule.", "Il medico deve verificare il profilo di rischio o il trattamento specifico."],
  pregnancySchedule: ["Für die Berechnung sind Schwangerschaftswoche und Impfungen in dieser Schwangerschaft zu prüfen.", "Le calcul nécessite de vérifier la semaine de grossesse et les doses reçues pendant cette grossesse.", "Check the week of pregnancy and doses given during this pregnancy to determine the schedule.", "Per il calcolo verificare la settimana di gravidanza e le dosi ricevute durante questa gravidanza."],
  risk: ["Die für diese Impfung massgebenden Risikofaktoren sind nicht geklärt.", "Les facteurs de risque pertinents pour ce vaccin restent à vérifier.", "The risk factors relevant to this vaccine need checking.", "Occorre verificare i fattori di rischio rilevanti per questo vaccino."],
  exposure: ["Aufenthalt in einem FSME-Risikogebiet nicht geklärt.", "Séjour en zone à risque de FSME à vérifier.", "Exposure in a TBE risk area is unconfirmed.", "Occorre verificare l’esposizione in un’area a rischio FSME."],
  noExposure: ["Ohne Aufenthalt in einem FSME-Risikogebiet besteht keine Indikation.", "Sans séjour en zone à risque de FSME, la vaccination n’est pas indiquée.", "Vaccination is not indicated without exposure in a TBE risk area.", "Senza esposizione in un’area a rischio FSME la vaccinazione non è indicata."],
  noIndication: ["Für die erfassten Angaben ergibt sich keine Empfehlung.", "Les renseignements saisis ne donnent lieu à aucune recommandation.", "The recorded information does not indicate vaccination.", "I dati registrati non indicano la vaccinazione."],
  seasonalUnclear: ["Die Zugehörigkeit der dokumentierten Dosis zur aktuellen Saison ist zu prüfen.", "Vérifier si la dose documentée correspond à la saison en cours.", "Check whether the documented dose belongs to the current season.", "Verificare se la dose documentata appartiene alla stagione in corso."],
  seasonalDocumented: ["Eine Dosis für die aktuelle Saison ist dokumentiert.", "Une dose pour la saison en cours est documentée.", "A dose for the current season is documented.", "È documentata una dose per la stagione in corso."],
  seasonalDue: ["Die jährliche Impfung für diese Saison ist fällig.", "La vaccination annuelle pour cette saison est à faire.", "The annual vaccination for this season is due.", "È il momento della vaccinazione annuale per questa stagione."],
  seasonalWait: ["Die nächste saisonale Impfung ist ab {date} vorgesehen.", "La prochaine vaccination saisonnière est prévue à partir du {date}.", "The next seasonal vaccination is planned from {date}.", "La prossima vaccinazione stagionale è prevista dal {date}."],
  covidInfection: ["Eine bestätigte COVID-19-Infektion in den letzten sechs Monaten oder deren Datum muss geklärt werden.", "Vérifier s’il y a eu une infection confirmée au COVID-19 dans les six derniers mois et sa date.", "Verify whether there was a confirmed COVID-19 infection in the last six months and when.", "Verificare se negli ultimi sei mesi c’è stata un’infezione da COVID-19 confermata e in quale data."],
  covidQuestion: ["Gab es in den letzten sechs Monaten eine bestätigte COVID-19-Infektion?", "Y a-t-il eu une infection confirmée au COVID-19 au cours des six derniers mois ?", "Was there a confirmed COVID-19 infection in the last six months?", "Negli ultimi sei mesi c’è stata un’infezione da COVID-19 confermata?"],
  doseCount: ["{count} von {total} Dosen dokumentiert.", "{count} doses documentées sur {total}.", "{count} of {total} doses documented.", "{count} dosi documentate su {total}."],
  incomplete: ["Die Grundimmunisierung ist unvollständig. Fehlende Dosen abklären.", "La primovaccination est incomplète. Vérifier quelles doses restent à administrer.", "The primary series is incomplete. Check which doses remain.", "La vaccinazione di base è incompleta. Verificare le dosi mancanti."],
  complete: ["Das empfohlene Impfschema ist dokumentiert.", "Le schéma vaccinal recommandé est documenté.", "The recommended vaccination schedule is documented.", "Lo schema vaccinale raccomandato è documentato."],
  dueDate: ["Der berechnete Termin ist {date}.", "La date calculée est le {date}.", "The calculated date is {date}.", "La data calcolata è il {date}."],
  firstDose: ["Eine erste Dosis ist gemäss Impfplan vorgesehen.", "Une première dose est prévue par le plan de vaccination.", "A first dose is recommended in the vaccination plan.", "Il piano vaccinale prevede una prima dose."],
  formulation: ["Der genaue Impfstofftyp oder die Abstände sind zu prüfen.", "Vérifier le type exact de vaccin ou les intervalles.", "Check the exact vaccine type or dose intervals.", "Verificare il tipo esatto di vaccino o gli intervalli."],
  lastDose: ["Letzte dokumentierte Dosis", "Dernière dose documentée", "Last documented dose", "Ultima dose documentata"],
  ageAtDose: ["Alter bei dieser Dosis", "Âge lors de cette dose", "Age at this dose", "Età a questa dose"],
  yearsOld: ["{n} Jahre", "{n} ans", "{n} years", "{n} anni"],
  interval: ["Intervall gemäss Impfplan", "Intervalle selon le plan de vaccination", "Interval in the vaccination plan", "Intervallo secondo il piano vaccinale"],
  durationYears: ["{n} Jahre", "{n} ans", "{n} years", "{n} anni"],
  durationMonths: ["{n} Monate", "{n} mois", "{n} months", "{n} mesi"],
  nextDose: ["Nächster Termin", "Prochaine dose", "Next dose date", "Prossima dose"],
  series: ["Dokumentierte Grundimmunisierung", "Primovaccination documentée", "Documented primary series", "Vaccinazione di base documentata"],
  patientAge: ["Alter", "Âge", "Age", "Età"],
  seasonWindow: ["Saisonfenster", "Fenêtre saisonnière", "Season window", "Finestra stagionale"],
  documentedDoses: ["Dokumentierte Dosen", "Doses documentées", "Documented doses", "Dosi documentate"],
  noDosesRecorded: ["Keine Dosis dokumentiert", "Aucune dose documentée", "No dose documented", "Nessuna dose documentata"],
  doseSingular: ["1 Dosis", "1 dose", "1 dose", "1 dose"],
  dosePlural: ["{n} Dosen", "{n} doses", "{n} doses", "{n} dosi"],
  indicationRule: ["Regel gemäss Impfplan", "Règle selon le plan de vaccination", "Vaccination plan rule", "Regola del piano vaccinale"],
  dt25: ["Mit 25 Jahren ist eine Pertussis-Auffrischung vorgesehen.", "Un rappel contre la coqueluche est prévu à 25 ans.", "A pertussis booster is recommended at age 25.", "A 25 anni è previsto un richiamo contro la pertosse."],
  infantContact: ["Regelmässiger Kontakt mit einem Säugling unter sechs Monaten ist zu klären.", "Vérifier s’il y a un contact régulier avec un nourrisson de moins de six mois.", "Check for regular contact with an infant under six months.", "Verificare il contatto regolare con un lattante sotto i sei mesi."],
  pertussisContact: ["Pertussis-Auffrischung bei regelmässigem Kontakt mit einem Säugling.", "Rappel contre la coqueluche en cas de contact régulier avec un nourrisson.", "Pertussis booster for regular contact with an infant.", "Richiamo contro la pertosse in caso di contatto regolare con un lattante."],
  cantonUnknown: ["Die Berechtigung ist für dieses Profil im kantonalen Text zu prüfen.", "Vérifier l’autorisation pour ce profil dans le texte cantonal.", "Check the cantonal text for permission for this profile.", "Verificare l’autorizzazione per questo profilo nel testo cantonale."],
  cantonDenied: ["Die Impfung steht nicht auf der kantonalen Liste für Apotheken.", "Ce vaccin ne figure pas sur la liste cantonale pour les pharmacies.", "This vaccination is outside the cantonal pharmacy list.", "La vaccinazione non è nella lista cantonale per le farmacie."],
  cantonMin: ["Das kantonale Mindestalter ist {n} Jahre.", "L’âge minimal cantonal est de {n} ans.", "The cantonal minimum age is {n} years.", "L’età minima cantonale è di {n} anni."],
  cantonFollow: ["Dieser Kanton erlaubt in der Apotheke nur Folgedosen nach der Erstdosis beim Arzt.", "Ce canton autorise uniquement les doses de suivi en pharmacie, après la première dose chez le médecin.", "This canton allows only follow-up doses in pharmacies, after the first dose by a doctor.", "Questo cantone consente in farmacia solo dosi successive alla prima dose medica."],
  cantonConflict: ["Bei widersprüchlichen Angaben gilt der kantonale Text.", "En cas de divergence, le texte cantonal prévaut.", "Where sources disagree, the cantonal text takes precedence.", "In caso di divergenza prevale il testo cantonale."],
  cantonIpv: ["Kombinationen mit IPV (Polio) sind in diesem Kanton ausgeschlossen.", "Les associations avec le VPI (polio) sont exclues dans ce canton.", "Combinations with IPV (polio) are excluded in this canton.", "Le combinazioni con IPV (polio) sono escluse in questo cantone."],
  pregnancyDenied: ["Der Kanton schliesst Impfungen in der Apotheke während der Schwangerschaft aus.", "Le canton exclut la vaccination en pharmacie pendant la grossesse.", "The canton excludes pharmacy vaccination during pregnancy.", "Il cantone esclude la vaccinazione in farmacia durante la gravidanza."],
  immuneDenied: ["Der Kanton schliesst Impfungen in der Apotheke bei Immunschwäche aus.", "Le canton exclut la vaccination en pharmacie en cas d’immunodéficience.", "The canton excludes pharmacy vaccination in immunodeficiency.", "Il cantone esclude la vaccinazione in farmacia in caso di immunodeficienza."],
  autoimmuneDenied: ["Der Kanton schliesst Impfungen in der Apotheke bei Autoimmunerkrankung aus.", "Le canton exclut la vaccination en pharmacie en cas de maladie auto-immune.", "The canton excludes pharmacy vaccination with autoimmune disease.", "Il cantone esclude la vaccinazione in farmacia in caso di malattia autoimmune."],
  allergy: ["Bei einer gemeldeten schweren Impfreaktion ist eine ärztliche Abklärung nötig.", "Une réaction vaccinale grave signalée nécessite un avis médical.", "A reported severe vaccine reaction requires medical assessment.", "Una reazione vaccinale grave segnalata richiede una valutazione medica."],
  illness: ["Bei einer gemeldeten schweren akuten Erkrankung ist eine ärztliche Abklärung nötig.", "Une affection aiguë grave signalée nécessite un avis médical.", "A reported severe acute illness requires medical assessment.", "Una malattia acuta grave segnalata richiede una valutazione medica."],
  pregnancyRx: ["Bei Schwangerschaft verlangt die OKP eine ärztliche Anordnung.", "En cas de grossesse, l’AOS exige une ordonnance médicale.", "Basic insurance requires a medical order during pregnancy.", "In gravidanza l’AOMS richiede una prescrizione medica."],
  immuneRx: ["Bei Immunschwäche verlangt die OKP eine ärztliche Anordnung.", "En cas d’immunodéficience, l’AOS exige une ordonnance médicale.", "Basic insurance requires a medical order for immunodeficiency.", "In caso di immunodeficienza l’AOMS richiede una prescrizione medica."],
  historyRx: ["Bei unbekanntem Impfstatus ohne Dokumentation verlangt die OKP eine ärztliche Anordnung.", "Si le statut vaccinal est inconnu et sans documentation, l’AOS exige une ordonnance médicale.", "When vaccination status is unknown and undocumented, basic insurance requires a medical order.", "Se lo stato vaccinale è sconosciuto e non documentato, l’AOMS richiede una prescrizione medica."],
  exposureRx: ["Nach einer Exposition ist eine ärztliche Abklärung nötig. Ausnahme für Tetanus nach Verletzung separat prüfen.", "Après une exposition, un avis médical est nécessaire. Vérifier séparément l’exception pour le tétanos après une blessure.", "An exposure requires medical assessment. Check the exception for tetanus after injury separately.", "Dopo un’esposizione occorre una valutazione medica. Verificare separatamente l’eccezione per il tetano dopo una ferita."],
  catchupRx: ["Zum Nachholen der dT-Grundimmunisierung verlangt die OKP eine ärztliche Anordnung.", "Pour rattraper la primovaccination dT, l’AOS exige une ordonnance médicale.", "Basic insurance requires a medical order for dT primary-series catch-up.", "Per recuperare la vaccinazione di base dT l’AOMS richiede una prescrizione medica."],
  safety: ["Diese Angabe ist nötig, um die Impfentscheidung in der Apotheke zu prüfen.", "Cette information est nécessaire pour vérifier si la vaccination peut être réalisée en pharmacie.", "This information is needed to determine whether the pharmacy may vaccinate.", "Questa informazione serve per stabilire se la farmacia può vaccinare."],
  okp: ["Bei erfüllten Voraussetzungen übernimmt die OKP die Impfung in der Apotheke ab 01.01.2027. Die Franchise entfällt; der Selbstbehalt bleibt.", "Si les conditions sont remplies, l’AOS prend en charge la vaccination en pharmacie dès le 01.01.2027. La franchise est supprimée et la quote-part demeure.", "If the conditions are met, basic insurance covers pharmacy vaccination from 01.01.2027. The deductible does not apply; the co-payment remains.", "Se le condizioni sono soddisfatte, l’AOMS copre la vaccinazione in farmacia dal 01.01.2027. La franchigia non si applica; la quota parte rimane."],
  okpNo: ["Für diese Dosis ist keine Abrechnung durch diese Apotheke bestätigt.", "La facturation de cette dose par cette pharmacie n’est pas confirmée.", "Billing this dose through this pharmacy is not confirmed.", "La fatturazione di questa dose da parte della farmacia non è confermata."],
  okpUnknown: ["Die Kostenübernahme durch die OKP ist für diesen Fall zu klären.", "La prise en charge par l’AOS est à vérifier pour ce cas.", "Check basic insurance coverage for this case.", "Per questo caso occorre verificare la copertura AOMS."],
  rsvNoOkp: ["Für Nichtschwangere ist die RSV-Impfung laut BAG derzeit keine OKP-Leistung.", "Selon l’OFSP, la vaccination contre le VRS hors grossesse n’est actuellement pas prise en charge par l’AOS.", "According to the FOPH, basic insurance currently does not cover RSV vaccination outside pregnancy.", "Secondo l’UFSP, l’AOMS al momento non rimborsa la vaccinazione VRS fuori dalla gravidanza."],
  headline: ["Ihre Impfungen im Überblick", "Vos vaccinations en bref", "Your vaccinations at a glance", "Le Sue vaccinazioni in breve"],
  patientSummary: ["Hier sehen Sie, was fällig ist und was noch geprüft werden muss.", "Voici ce qui est à faire et ce qui doit encore être vérifié.", "Here is what is due and what still needs checking.", "Qui può vedere cosa è in scadenza e cosa va ancora verificato."],
  patientCheck: ["Bitte lassen Sie die Angaben in der Apotheke prüfen.", "Demandez à votre pharmacien de vérifier les informations.", "Ask your pharmacist to check the information.", "Chieda al farmacista di verificare le informazioni."],
  patientDisclaimer: ["Ihre Apothekerin, Ihr Apotheker oder Ihre Ärztin oder Ihr Arzt bespricht mit Ihnen, welche Impfung für Sie infrage kommt.", "Votre pharmacien ou votre médecin discute avec vous des vaccinations qui vous concernent.", "Your pharmacist or doctor can discuss which vaccinations are appropriate for you.", "Il Suo farmacista o il Suo medico discuterà con Lei quali vaccinazioni sono adatte."],
} satisfies Record<string, [string, string, string, string]>;

export type Message = keyof typeof messages;

export function say(lang: Lang, key: Message, values: Record<string, string | number> = {}): string {
  return messages[key][localeIndex[lang]]!.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ""));
}

export function makePatientExplainer(assessments: VaccineAssessment[], lang: Lang): PatientExplainer {
  const t = DICTS[lang];
  const actions = assessments.filter((item) => item.status !== "not_recommended").map((item) => {
    const activity = item.doctor_needed
      ? t.referDoctor
      : item.abstained || item.pharmacy_permission === "unknown_check_canton"
        ? say(lang, "patientCheck")
        : STATUS_LABELS[item.status][lang];
    return `${VACCINE_NAMES[item.vaccine_key][lang]} · ${activity}`;
  });
  return {
    language: lang,
    headline: say(lang, "headline"),
    plain_summary: actions.length ? say(lang, "patientSummary") : t.notNeeded,
    action_items: actions,
    disclaimer: say(lang, "patientDisclaimer"),
  };
}

export function makePatientExplainers(assessments: VaccineAssessment[]): Record<Lang, PatientExplainer> {
  return {
    de: makePatientExplainer(assessments, "de"),
    fr: makePatientExplainer(assessments, "fr"),
    en: makePatientExplainer(assessments, "en"),
    it: makePatientExplainer(assessments, "it"),
  };
}
