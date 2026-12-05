import type { Lang } from "@/types/contract";

export const OCR_COPY = {
  de: {
    page: "Einige Seiten sind unvollständig oder schwer zu lesen. Bitte mit dem Original vergleichen.",
    noDoses: "Keine Impfdosen erkannt. Bitte Impfpass prüfen und fehlende Dosen ergänzen.",
    birth: "Das Geburtsdatum konnte nicht eindeutig gelesen werden. Bitte im Original nachsehen.",
    row: "Bitte Eintrag, Impfdatum und Anmerkungen mit dem Original vergleichen.",
  },
  fr: {
    page: "Certaines pages sont incomplètes ou difficiles à lire. Comparez-les à l’original.",
    noDoses: "Aucune dose détectée. Vérifiez le carnet et ajoutez les doses manquantes.",
    birth: "La date de naissance n’a pas pu être lue avec certitude. Vérifiez-la dans l’original.",
    row: "Comparez l’entrée, la date de vaccination et les remarques à l’original.",
  },
  en: {
    page: "Some pages are incomplete or hard to read. Check them against the original.",
    noDoses: "No doses detected. Check the booklet and add any missing doses.",
    birth: "The birth date could not be read with certainty. Check the original.",
    row: "Check the entry, vaccination date and notes against the original.",
  },
  it: {
    page: "Alcune pagine sono incomplete o difficili da leggere. Confrontatele con l’originale.",
    noDoses: "Nessuna dose rilevata. Controllate il libretto e aggiungete le dosi mancanti.",
    birth: "Non è stato possibile leggere con certezza la data di nascita. Verificatela sull’originale.",
    row: "Controllate la voce, la data di vaccinazione e le osservazioni sull’originale.",
  },
} satisfies Record<Lang, Record<"page" | "noDoses" | "birth" | "row", string>>;
