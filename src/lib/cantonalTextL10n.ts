import type { Lang } from "@/types/contract";

type Quad = readonly [string, string, string, string];
const IDX: Record<Lang, 0 | 1 | 2 | 3> = { de: 0, fr: 1, en: 2, it: 3 };
const pick = (lang: Lang, tuple: Quad): string => tuple[IDX[lang]];

/** Localized display labels for all 6 Status values in 02_Cantonal_table.xlsx. */
const WORKBOOK_STATUS: Record<string, Quad> = {
  Confirmed: ["Bestätigt", "Confirmé", "Confirmed", "Confermato"],
  "Confirmed (pharmaSuisse only)": [
    "Bestätigt (nur pharmaSuisse)",
    "Confirmé (pharmaSuisse uniquement)",
    "Confirmed (pharmaSuisse only)",
    "Confermato (solo pharmaSuisse)",
  ],
  "Confirmed (cantonal text + pharmaSuisse)": [
    "Bestätigt (kantonaler Text + pharmaSuisse)",
    "Confirmé (texte cantonal + pharmaSuisse)",
    "Confirmed (cantonal text + pharmaSuisse)",
    "Confermato (testo cantonale + pharmaSuisse)",
  ],
  "Confirmed (pharmaSuisse; cantonal text is general)": [
    "Bestätigt (pharmaSuisse; allgemeiner kantonaler Text)",
    "Confirmé (pharmaSuisse\u202f; texte cantonal général)",
    "Confirmed (pharmaSuisse; cantonal text is general)",
    "Confermato (pharmaSuisse; testo cantonale generale)",
  ],
  "Confirmed (older cantonal text + pharmaSuisse)": [
    "Bestätigt (älterer kantonaler Text + pharmaSuisse)",
    "Confirmé (texte cantonal antérieur + pharmaSuisse)",
    "Confirmed (older cantonal text + pharmaSuisse)",
    "Confermato (testo cantonale precedente + pharmaSuisse)",
  ],
  "Confirmed (cantonal text prevails over pharmaSuisse)": [
    "Bestätigt (kantonaler Text hat Vorrang vor pharmaSuisse)",
    "Confirmé (le texte cantonal prévaut sur pharmaSuisse)",
    "Confirmed (cantonal text prevails over pharmaSuisse)",
    "Confermato (il testo cantonale prevale su pharmaSuisse)",
  ],
};

/** Localized display text for all 21 cantonal General conditions entries in 02_Cantonal_table.xlsx. */
const GENERAL_CONDITIONS: Record<string, Quad> = {
  "Healthy persons who have completed their 16th year; no pregnant women; COVID-19 age per product information.": [
    "Gesunde Personen ab dem vollendeten 16. Lebensjahr; keine Schwangeren; COVID-19-Alter gemäss Fachinformation.",
    "Personnes en bonne santé dès 16 ans révolus\u202f; pas de femmes enceintes\u202f; âge COVID-19 selon l’information professionnelle.",
    "Healthy persons who have completed their 16th year; no pregnant women; COVID-19 age per product information.",
    "Persone sane a partire dal 16° anno compiuto; escluse le donne in gravidanza; età COVID-19 secondo l’informazione professionale.",
  ],
  "Persons from 16 (pharmaSuisse). Cantonal general conditions not checked: assume healthy, non-pregnant persons.": [
    "Personen ab 16 Jahren (pharmaSuisse). Kantonale Rahmenbedingungen nicht separat geprüft: von gesunden, nicht schwangeren Personen ausgehen.",
    "Personnes dès 16 ans (pharmaSuisse). Conditions générales cantonales non vérifiées\u202f: supposer des personnes en bonne santé et non enceintes.",
    "Persons from 16 (pharmaSuisse). Cantonal general conditions not checked: assume healthy, non-pregnant persons.",
    "Persone dai 16 anni (pharmaSuisse). Condizioni generali cantonali non verificate: presumere persone sane e non in gravidanza.",
  ],
  "Persons from 16; national vaccination plan, non-live vaccines only. Excluded: contraindication, pregnancy (unless prescribed), immunodeficiency, autoimmune disease.": [
    "Personen ab 16 Jahren; Schweizerischer Impfplan, nur Totimpfstoffe. Ausgeschlossen: Kontraindikation, Schwangerschaft (ausser auf Rezept), Immunschwäche, Autoimmunerkrankung.",
    "Personnes dès 16 ans\u202f; plan national de vaccination, vaccins non vivants uniquement. Exclus\u202f: contre-indication, grossesse (sauf ordonnance), immunodéficience, maladie auto-immune.",
    "Persons from 16; national vaccination plan, non-live vaccines only. Excluded: contraindication, pregnancy (unless prescribed), immunodeficiency, autoimmune disease.",
    "Persone dai 16 anni; calendario vaccinale nazionale, solo vaccini non vivi. Esclusi: controindicazione, gravidanza (salvo ricetta), immunodeficienza, malattia autoimmune.",
  ],
  "Healthy persons from 16 (GesV Art. 19). Since 01.01.2026: influenza, TBE, hepatitis A/B, diphtheria, tetanus, pertussis, polio, COVID-19 and further vaccinations per the Swiss vaccination plan.": [
    "Gesunde Personen ab 16 Jahren (GesV Art. 19). Seit 01.01.2026: Grippe, FSME, Hepatitis A/B, Diphtherie, Tetanus, Pertussis, Polio, COVID-19 und weitere Impfungen gemäss Schweizerischem Impfplan.",
    "Personnes en bonne santé dès 16 ans (GesV art. 19). Depuis le 01.01.2026\u202f: grippe, FSME, hépatite A/B, diphtérie, tétanos, coqueluche, polio, COVID-19 et autres vaccinations selon le Plan de vaccination suisse.",
    "Healthy persons from 16 (GesV Art. 19). Since 01.01.2026: influenza, TBE, hepatitis A/B, diphtheria, tetanus, pertussis, polio, COVID-19 and further vaccinations per the Swiss vaccination plan.",
    "Persone sane dai 16 anni (GesV art. 19). Dal 01.01.2026: influenza, FSME, epatite A/B, difterite, tetano, pertosse, polio, COVID-19 e ulteriori vaccinazioni secondo il Calendario vaccinale svizzero.",
  ],
  "Vaccines per Swiss vaccination plan, without prescription, persons from 16; no vaccination of pregnant persons.": [
    "Impfungen gemäss Schweizerischem Impfplan, ohne Rezept, Personen ab 16 Jahren; keine Impfung von Schwangeren.",
    "Vaccins selon le Plan de vaccination suisse, sans ordonnance, personnes dès 16 ans\u202f; pas de vaccination des femmes enceintes.",
    "Vaccines per Swiss vaccination plan, without prescription, persons from 16; no vaccination of pregnant persons.",
    "Vaccini secondo il Calendario vaccinale svizzero, senza ricetta, persone dai 16 anni; nessuna vaccinazione di persone in gravidanza.",
  ],
  "All vaccinations recommended in the Swiss vaccination plan, persons who have completed their 16th year, without prescription.": [
    "Alle im Schweizerischen Impfplan empfohlenen Impfungen, Personen ab dem vollendeten 16. Lebensjahr, ohne Rezept.",
    "Toutes les vaccinations recommandées dans le Plan de vaccination suisse, personnes dès 16 ans révolus, sans ordonnance.",
    "All vaccinations recommended in the Swiss vaccination plan, persons who have completed their 16th year, without prescription.",
    "Tutte le vaccinazioni raccomandate nel Calendario vaccinale svizzero, persone dal 16° anno compiuto, senza ricetta.",
  ],
  "Persons of at least 16 without particular risk.": [
    "Personen ab mindestens 16 Jahren ohne besonderes Risiko.",
    "Personnes d’au moins 16 ans sans risque particulier.",
    "Persons of at least 16 without particular risk.",
    "Persone di almeno 16 anni senza rischi particolari.",
  ],
  "Available in pharmacies without prescription from 16. Page states that if a vaccine is reimbursed, a prior doctor's prescription is needed (rule before the 2027 reform).": [
    "In Apotheken ab 16 Jahren ohne Rezept verfügbar. Die Kantonsseite hält fest, dass bei Kostenübernahme zuvor ein ärztliches Rezept nötig war (Regel vor der Reform 2027).",
    "Disponible en pharmacie sans ordonnance dès 16 ans. La page indique qu’une ordonnance préalable était requise pour le remboursement (règle antérieure à la réforme 2027).",
    "Available in pharmacies without prescription from 16. Page states that if a vaccine is reimbursed, a prior doctor's prescription is needed (rule before the 2027 reform).",
    "Disponibile in farmacia senza ricetta dai 16 anni. La pagina indica che per il rimborso era richiesta una ricetta medica preventiva (regola precedente alla riforma 2027).",
  ],
  "Healthy persons from 16 without particular vaccination risk (2020 rule).": [
    "Gesunde Personen ab 16 Jahren ohne besonderes Impfrisiko (Regelung 2020).",
    "Personnes en bonne santé dès 16 ans sans risque vaccinal particulier (règle 2020).",
    "Healthy persons from 16 without particular vaccination risk (2020 rule).",
    "Persone sane dai 16 anni senza rischi vaccinali particolari (regola 2020).",
  ],
  "Persons at least 16 without particular vaccination risk.": [
    "Personen ab mindestens 16 Jahren ohne besonderes Impfrisiko.",
    "Personnes d’au moins 16 ans sans risque vaccinal particulier.",
    "Persons at least 16 without particular vaccination risk.",
    "Persone di almeno 16 anni senza rischi vaccinali particolari.",
  ],
  "Persons over 16 without particular vaccination risk; all vaccinations per current Swiss plan (since 01.05.2025).": [
    "Personen ab 16 Jahren ohne besonderes Impfrisiko; alle Impfungen gemäss aktuellem Schweizerischem Impfplan (seit 01.05.2025).",
    "Personnes de plus de 16 ans sans risque vaccinal particulier\u202f; toutes les vaccinations selon le plan suisse actuel (depuis le 01.05.2025).",
    "Persons over 16 without particular vaccination risk; all vaccinations per current Swiss plan (since 01.05.2025).",
    "Persone sopra i 16 anni senza rischi vaccinali particolari; tutte le vaccinazioni secondo il calendario svizzero vigente (dal 01.05.2025).",
  ],
  "Persons at least 16 without particular risks (healthy).": [
    "Personen ab mindestens 16 Jahren ohne besondere Risiken (gesund).",
    "Personnes d’au moins 16 ans sans risques particuliers (en bonne santé).",
    "Persons at least 16 without particular risks (healthy).",
    "Persone di almeno 16 anni senza rischi particolari (sane).",
  ],
  "Persons who have completed their 16th year. Excluded: contraindication, pregnancy, immunodeficiency, autoimmune disease.": [
    "Personen ab dem vollendeten 16. Lebensjahr. Ausgeschlossen: Kontraindikation, Schwangerschaft, Immunschwäche, Autoimmunerkrankung.",
    "Personnes dès 16 ans révolus. Exclus\u202f: contre-indication, grossesse, immunodéficience, maladie auto-immune.",
    "Persons who have completed their 16th year. Excluded: contraindication, pregnancy, immunodeficiency, autoimmune disease.",
    "Persone dal 16° anno compiuto. Esclusi: controindicazione, gravidanza, immunodeficienza, malattia autoimmune.",
  ],
  "Persons who have completed their 16th year, no vaccine-specific health risk (in particular pregnancy).": [
    "Personen ab dem vollendeten 16. Lebensjahr ohne impfspezifisches Gesundheitsrisiko (insbesondere Schwangerschaft).",
    "Personnes dès 16 ans révolus, sans risque de santé spécifique au vaccin (en particulier grossesse).",
    "Persons who have completed their 16th year, no vaccine-specific health risk (in particular pregnancy).",
    "Persone dal 16° anno compiuto, senza rischi sanitari specifici per il vaccino (in particolare gravidanza).",
  ],
  "Healthy persons from 16; first and follow-up doses; single or combination vaccines.": [
    "Gesunde Personen ab 16 Jahren; Erst- und Folgedosen; Einzel- oder Kombinationsimpfstoffe.",
    "Personnes en bonne santé dès 16 ans\u202f; premières doses et doses de suivi\u202f; vaccins simples ou combinés.",
    "Healthy persons from 16; first and follow-up doses; single or combination vaccines.",
    "Persone sane dai 16 anni; prime dosi e dosi successive; vaccini singoli o combinati.",
  ],
  "Persons from 16 per Swiss vaccination plan, with departmental permit.": [
    "Personen ab 16 Jahren gemäss Schweizerischem Impfplan, mit departementaler Bewilligung.",
    "Personnes dès 16 ans selon le Plan de vaccination suisse, avec autorisation départementale.",
    "Persons from 16 per Swiss vaccination plan, with departmental permit.",
    "Persone dai 16 anni secondo il Calendario vaccinale svizzero, con autorizzazione dipartimentale.",
  ],
  "Excluded: persons under 16, pregnant women, immunocompromised patients. Vaccine and act paid by patient.": [
    "Ausgeschlossen: Personen unter 16 Jahren, Schwangere, Immungeschwächte. Impfstoff und Leistung zu Lasten der Person (kantonale Angaben vor Reform 2027).",
    "Exclus\u202f: personnes de moins de 16 ans, femmes enceintes, patients immunodéprimés. Vaccin et acte à charge du patient.",
    "Excluded: persons under 16, pregnant women, immunocompromised patients. Vaccine and act paid by patient.",
    "Esclusi: persone sotto i 16 anni, donne in gravidanza, pazienti immunodepressi. Vaccino e prestazione a carico del paziente.",
  ],
  "Healthy persons from 16; hepatitis follow-ups only if first dose by a doctor.": [
    "Gesunde Personen ab 16 Jahren; Hepatitis-Folgedosen nur nach ärztlicher Erstdosis.",
    "Personnes en bonne santé dès 16 ans\u202f; doses de suivi hépatite uniquement après première dose médicale.",
    "Healthy persons from 16; hepatitis follow-ups only if first dose by a doctor.",
    "Persone sane dai 16 anni; dosi successive per epatite solo dopo prima dose medica.",
  ],
  "Persons at least 16 without particular risk of side effects; vaccines in the Swiss vaccination plan.": [
    "Personen ab mindestens 16 Jahren ohne besonderes Risiko für Nebenwirkungen; Impfungen gemäss Schweizerischem Impfplan.",
    "Personnes d’au moins 16 ans sans risque particulier d’effets secondaires\u202f; vaccins du Plan de vaccination suisse.",
    "Persons at least 16 without particular risk of side effects; vaccines in the Swiss vaccination plan.",
    "Persone di almeno 16 anni senza rischi particolari di effetti collaterali; vaccini del Calendario vaccinale svizzero.",
  ],
  "Healthy persons from 16; all vaccinations recommended in Swiss plan at time of decision.": [
    "Gesunde Personen ab 16 Jahren; alle zum Entscheidungszeitpunkt im Schweizerischen Impfplan empfohlenen Impfungen.",
    "Personnes en bonne santé dès 16 ans\u202f; toutes les vaccinations recommandées dans le plan suisse au moment de la décision.",
    "Healthy persons from 16; all vaccinations recommended in Swiss plan at time of decision.",
    "Persone sane dai 16 anni; tutte le vaccinazioni raccomandate nel calendario svizzero al momento della decisione.",
  ],
  "Persons from 16, vaccinations per national plan. Not allowed: live vaccines, off-label use, contraindications, pregnancy (unless prescribed), immunodeficiency, autoimmune disease.": [
    "Personen ab 16 Jahren, Impfungen gemäss nationalem Impfplan. Nicht erlaubt: Lebendimpfstoffe, Off-Label-Anwendung, Kontraindikationen, Schwangerschaft (ausser auf Rezept), Immunschwäche, Autoimmunerkrankung.",
    "Personnes dès 16 ans, vaccinations selon le plan national. Non autorisés\u202f: vaccins vivants, usage hors étiquette, contre-indications, grossesse (sauf ordonnance), immunodéficience, maladie auto-immune.",
    "Persons from 16, vaccinations per national plan. Not allowed: live vaccines, off-label use, contraindications, pregnancy (unless prescribed), immunodeficiency, autoimmune disease.",
    "Persone dai 16 anni, vaccinazioni secondo il calendario nazionale. Non consentiti: vaccini vivi, uso off-label, controindicazioni, gravidanza (salvo ricetta), immunodeficienza, malattia autoimmune.",
  ],
};

/** Localized display text for all 33 Vaccine-specific note values in 02_Cantonal_table.xlsx. */
const VACCINE_NOTES: Record<string, Quad> = {
  "Age per product information": [
    "Mindestalter gemäss Fachinformation",
    "Âge selon l’information professionnelle",
    "Age per product information",
    "Età secondo l’informazione professionale",
  ],
  "Added 01.03.2026": [
    "Aufgenommen am 01.03.2026",
    "Ajouté le 01.03.2026",
    "Added 01.03.2026",
    "Aggiunto il 01.03.2026",
  ],
  "Listed as diphtheria, tetanus and pertussis": [
    "Aufgeführt als Diphtherie, Tetanus und Pertussis",
    "Indiqué comme diphtérie, tétanos et coqueluche",
    "Listed as diphtheria, tetanus and pertussis",
    "Indicato come difterite, tetano e pertosse",
  ],
  "Not on the AG list": [
    "Nicht auf der Liste des Kantons AG",
    "Ne figure pas sur la liste du canton d’AG",
    "Not on the AG list",
    "Non presente nella lista del Cantone AG",
  ],
  "From pharmaSuisse overview only": [
    "Nur aus der pharmaSuisse-Übersicht",
    "Issu uniquement de l’aperçu pharmaSuisse",
    "From pharmaSuisse overview only",
    "Solo dalla panoramica pharmaSuisse",
  ],
  "All six are non-live vaccines, so covered by 'national plan, non-live'": [
    "Alle sechs sind Totimpfstoffe und damit unter «nationaler Plan, nicht lebend» abgedeckt",
    "Ces six vaccins sont non vivants, donc couverts par «\u202fplan national, non vivant\u202f»",
    "All six are non-live vaccines, so covered by 'national plan, non-live'",
    "Tutti e sei sono vaccini non vivi, quindi coperti da «piano nazionale, non vivi»",
  ],
  "Covered by the general cantonal rule (vaccines per Swiss vaccination plan); confirmed by pharmaSuisse": [
    "Durch die allgemeine kantonale Regel (Impfungen gemäss Schweizerischem Impfplan) abgedeckt; von pharmaSuisse bestätigt",
    "Couvert par la règle cantonale générale (vaccins selon le Plan de vaccination suisse)\u202f; confirmé par pharmaSuisse",
    "Covered by the general cantonal rule (vaccines per Swiss vaccination plan); confirmed by pharmaSuisse",
    "Coperto dalla regola cantonale generale (vaccini secondo il Calendario vaccinale svizzero); confermato da pharmaSuisse",
  ],
  "The cantonal text only refers to the Swiss vaccination plan and does not name this vaccine; the pharmaSuisse overview (11.11.2026) lists it as not allowed. Treated as not allowed: refer to a doctor": [
    "Der kantonale Text verweist nur allgemein auf den Schweizerischen Impfplan und nennt diese Impfung nicht; die pharmaSuisse-Übersicht (11.11.2026) führt sie als nicht erlaubt. Als nicht erlaubt behandelt: an Ärztin/Arzt verweisen",
    "Le texte cantonal renvoie uniquement au Plan de vaccination suisse sans nommer ce vaccin\u202f; l’aperçu pharmaSuisse (11.11.2026) l’indique comme non autorisé. Traité comme non autorisé\u202f: orienter vers un médecin",
    "The cantonal text only refers to the Swiss vaccination plan and does not name this vaccine; the pharmaSuisse overview (11.11.2026) lists it as not allowed. Treated as not allowed: refer to a doctor",
    "Il testo cantonale rimanda solo al Calendario vaccinale svizzero senza nominare questo vaccino; la panoramica pharmaSuisse (11.11.2026) lo indica come non consentito. Trattato come non consentito: indirizzare al medico",
  ],
  "Via 'further vaccinations per Swiss plan'": [
    "Über «weitere Impfungen gemäss Schweizerischem Impfplan»",
    "Via «\u202fautres vaccinations selon le plan suisse\u202f»",
    "Via 'further vaccinations per Swiss plan'",
    "Tramite «ulteriori vaccinazioni secondo il calendario svizzero»",
  ],
  "Ordinance names tetanus vaccines; pharmaSuisse overview confirms dTpa allowed. Polio (IPV) not allowed in this canton: no dTpa-IPV combination": [
    "Verordnung nennt Tetanus-Impfstoffe; pharmaSuisse bestätigt dTpa als erlaubt. Polio (IPV) ist in diesem Kanton nicht erlaubt: keine dTpa-IPV-Kombination",
    "L’ordonnance cite les vaccins tétaniques\u202f; pharmaSuisse confirme dTpa autorisé. Polio (VPI) non autorisée dans ce canton\u202f: pas d’association dTpa-VPI",
    "Ordinance names tetanus vaccines; pharmaSuisse overview confirms dTpa allowed. Polio (IPV) not allowed in this canton: no dTpa-IPV combination",
    "L’ordinanza cita i vaccini antitetanici; pharmaSuisse conferma dTpa consentito. Polio (IPV) non consentita in questo cantone: nessuna combinazione dTpa-IPV",
  ],
  "Not in the ordinance list": [
    "Nicht in der Verordnungsliste aufgeführt",
    "Ne figure pas dans la liste de l’ordonnance",
    "Not in the ordinance list",
    "Non presente nell’elenco dell’ordinanza",
  ],
  "Listed on ge.ch": [
    "Auf ge.ch aufgeführt",
    "Indiqué sur ge.ch",
    "Listed on ge.ch",
    "Indicato su ge.ch",
  ],
  "Listed on ge.ch (VRS)": [
    "Auf ge.ch aufgeführt (VRS)",
    "Indiqué sur ge.ch (VRS)",
    "Listed on ge.ch (VRS)",
    "Indicato su ge.ch (VRS)",
  ],
  "2020 rule": ["Regelung 2020", "Règle 2020", "2020 rule", "Regola 2020"],
  "Not in the 2020 list": [
    "Nicht auf der Liste 2020",
    "Ne figure pas dans la liste 2020",
    "Not in the 2020 list",
    "Non presente nella lista 2020",
  ],
  "Immunocompetent persons, non-live vaccine only": [
    "Immunkompetente Personen, nur Totimpfstoff",
    "Personnes immunocompétentes, vaccin non vivant uniquement",
    "Immunocompetent persons, non-live vaccine only",
    "Persone immunocompetenti, solo vaccino non vivo",
  ],
  "All follow-up vaccinations per Swiss plan": [
    "Alle Folgeimpfungen gemäss Schweizerischem Impfplan",
    "Toutes les vaccinations de suivi selon le plan suisse",
    "All follow-up vaccinations per Swiss plan",
    "Tutte le vaccinazioni di richiamo secondo il calendario svizzero",
  ],
  "Only follow-up doses; first dose by a doctor": [
    "Nur Folgedosen; Erstdosis durch Ärztin/Arzt",
    "Uniquement les doses de suivi\u202f; première dose par un médecin",
    "Only follow-up doses; first dose by a doctor",
    "Solo dosi successive; prima dose da un medico",
  ],
  "Only via 'all follow-up vaccinations per Swiss plan'; first dose by a doctor": [
    "Nur über «alle Folgeimpfungen gemäss Schweizerischem Impfplan»; Erstdosis durch Ärztin/Arzt",
    "Uniquement via «\u202ftoutes les vaccinations de suivi selon le plan suisse\u202f»\u202f; première dose par un médecin",
    "Only via 'all follow-up vaccinations per Swiss plan'; first dose by a doctor",
    "Solo tramite «tutte le vaccinazioni di richiamo secondo il calendario svizzero»; prima dose da un medico",
  ],
  "Not named in Art. 9 (RSV is a single dose, so the follow-up rule does not apply)": [
    "Nicht in Art. 9 genannt (RSV ist eine Einzeldosis, daher gilt die Folgedosis-Regel nicht)",
    "Non mentionné à l’art. 9 (le VRS étant une dose unique, la règle des doses de suivi ne s’applique pas)",
    "Not named in Art. 9 (RSV is a single dose, so the follow-up rule does not apply)",
    "Non menzionato nell’art. 9 (VRS è una dose unica, quindi la regola delle dosi successive non si applica)",
  ],
  "Only persons over 65 (arrêté 05.09.2023); pharmaSuisse overview shows no age limit, cantonal text prevails": [
    "Nur Personen ab 65 Jahren (Erlass 05.09.2023); pharmaSuisse zeigt keine Altersgrenze, kantonaler Text hat Vorrang",
    "Uniquement les personnes dès 65 ans (arrêté 05.09.2023)\u202f; l’aperçu pharmaSuisse n’indique pas de limite d’âge, le texte cantonal prévaut",
    "Only persons over 65 (arrêté 05.09.2023); pharmaSuisse overview shows no age limit, cantonal text prevails",
    "Solo persone sopra i 65 anni (decreto 05.09.2023); pharmaSuisse non indica limiti d’età, prevale il testo cantonale",
  ],
  "DiTp listed": ["DiTp aufgeführt", "DiTp indiqué", "DiTp listed", "DiTp indicato"],
  "Not on the cantonal list (arrêté 05.09.2023). The pharmaSuisse overview (11.11.2026) shows it as allowed; cantonal text prevails": [
    "Nicht auf der kantonalen Liste (Erlass 05.09.2023). Die pharmaSuisse-Übersicht (11.11.2026) führt sie als erlaubt; der kantonale Text hat Vorrang",
    "Ne figure pas sur la liste cantonale (arrêté 05.09.2023). L’aperçu pharmaSuisse (11.11.2026) l’indique comme autorisé\u202f; le texte cantonal prévaut",
    "Not on the cantonal list (arrêté 05.09.2023). The pharmaSuisse overview (11.11.2026) shows it as allowed; cantonal text prevails",
    "Non presente nella lista cantonale (decreto 05.09.2023). La panoramica pharmaSuisse (11.11.2026) lo indica come consentito; prevale il testo cantonale",
  ],
  "Not on the cantonal list (arrêté 05.09.2023)": [
    "Nicht auf der kantonalen Liste (Erlass 05.09.2023)",
    "Ne figure pas sur la liste cantonale (arrêté 05.09.2023)",
    "Not on the cantonal list (arrêté 05.09.2023)",
    "Non presente nella lista cantonale (decreto 05.09.2023)",
  ],
  "Not in 2021 list; From pharmaSuisse overview only": [
    "Nicht auf der Liste 2021; nur aus der pharmaSuisse-Übersicht",
    "Ne figure pas dans la liste 2021\u202f; issu uniquement de l’aperçu pharmaSuisse",
    "Not in 2021 list; From pharmaSuisse overview only",
    "Non nella lista 2021; solo dalla panoramica pharmaSuisse",
  ],
  "dTpa-IPV listed": [
    "dTpa-IPV aufgeführt",
    "dTpa-VPI indiqué",
    "dTpa-IPV listed",
    "dTpa-IPV indicato",
  ],
  "Not in 2021 list": [
    "Nicht auf der Liste 2021",
    "Ne figure pas dans la liste 2021",
    "Not in 2021 list",
    "Non nella lista 2021",
  ],
  "On the SZ list": [
    "Auf der Liste des Kantons SZ",
    "Figure sur la liste du canton de SZ",
    "On the SZ list",
    "Presente nella lista del Cantone SZ",
  ],
  "Extended 2024": ["Erweitert 2024", "Étendu en 2024", "Extended 2024", "Esteso nel 2024"],
  "dTpa, extended 2024": [
    "dTpa, erweitert 2024",
    "dTpa, étendu en 2024",
    "dTpa, extended 2024",
    "dTpa, esteso nel 2024",
  ],
  "From pharmaSuisse overview only. Polio (IPV) not allowed in this canton: no dTpa-IPV combination": [
    "Nur aus der pharmaSuisse-Übersicht. Polio (IPV) ist in diesem Kanton nicht erlaubt: keine dTpa-IPV-Kombination",
    "Issu uniquement de l’aperçu pharmaSuisse. Polio (VPI) non autorisée dans ce canton\u202f: pas d’association dTpa-VPI",
    "From pharmaSuisse overview only. Polio (IPV) not allowed in this canton: no dTpa-IPV combination",
    "Solo dalla panoramica pharmaSuisse. Polio (IPV) non consentita in questo cantone: nessuna combinazione dTpa-IPV",
  ],
  "On the ZG list (21.12.2023)": [
    "Auf der Liste des Kantons ZG (21.12.2023)",
    "Figure sur la liste du canton de ZG (21.12.2023)",
    "On the ZG list (21.12.2023)",
    "Presente nella lista del Cantone ZG (21.12.2023)",
  ],
  "Not on the ZG list (21.12.2023)": [
    "Nicht auf der Liste des Kantons ZG (21.12.2023)",
    "Ne figure pas sur la liste du canton de ZG (21.12.2023)",
    "Not on the ZG list (21.12.2023)",
    "Non presente nella lista del Cantone ZG (21.12.2023)",
  ],
};

export function localizeWorkbookStatus(raw: string, lang: Lang): string | null {
  const tuple = WORKBOOK_STATUS[raw.trim()];
  return tuple ? pick(lang, tuple) : null;
}

export function localizeGeneralConditions(raw: string, lang: Lang): string {
  const tuple = GENERAL_CONDITIONS[raw.trim()];
  return tuple ? pick(lang, tuple) : raw.trim();
}

export function localizeVaccineNote(raw: string, lang: Lang): string {
  const tuple = VACCINE_NOTES[raw.trim()];
  return tuple ? pick(lang, tuple) : raw.trim();
}

/** Localize embedded English metadata connectors inside cantonal legal source names while keeping official titles intact. */
export function localizeCantonalSourceName(raw: string, lang: Lang): string {
  let out = raw.trim();
  if (lang === "en") return out;
  out = out.replace(
    /;\s*summary by\s+/i,
    pick(lang, ["; Zusammenfassung: ", "\u202f; résumé\u202f: ", "; summary by ", "; sintesi: "]),
  );
  out = out.replace(
    /\(amendment\s+/i,
    pick(lang, ["(Änderung ", "(modification ", "(amendment ", "(modifica "]),
  );
  out = out.replace(
    /(,\s*|\()version\s+/i,
    (_, prefix: string) =>
      `${prefix}${pick(lang, ["Fassung ", "version ", "version ", "versione "])}`,
  );
  return out;
}
