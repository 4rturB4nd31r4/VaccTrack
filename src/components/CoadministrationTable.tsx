import { CalendarClock, CalendarRange, CheckCircle2, HelpCircle } from "lucide-react";
import type { AnalysisResponse } from "@/types/analysis";
import { COADMINISTRATION_SOURCES, vaccinationPairs, type VaccinePair } from "@/lib/coadministration";
import { cn } from "@/lib/utils";

const COPY = {
  en: {
    title: "Planning vaccines together", vaccines: "Vaccines", visit: "Same visit?", explanation: "What to know",
    intro: "This compares doses indicated now or scheduled for later. It applies to non-live formulations. Your pharmacist must confirm the products and dates. Vaccines are given at separate injection sites and must not be mixed. Pairwise compatibility does not approve an entire multi-vaccine visit.",
    empty: "Fewer than two doses can be compared. Vaccines with unclear indications are not included; resolve the information gaps first.",
    same_visit: "Generally possible", keep_dates: "Keep separate dates", confirm: "Professional confirmation needed",
    medical: "A medical assessment, age check or pharmacy condition must be clarified before planning a joint visit.",
    timing_unknown: "A dose date is not established. Confirm the schedule first.",
    different_dates: "The doses have different planned dates. Do not bring a dose forward to combine visits. This is a scheduling issue, not proof of incompatibility.",
    rule_missing: "I don't know whether these vaccines can be given together in your case. Ask your pharmacist or doctor to confirm.",
    non_live: "The Swiss plan permits non-live vaccines at the same visit. Confirm the exact formulations and individual precautions.",
    rsv: "Adult RSV vaccination can be given with influenza or COVID-19 vaccination. Product-specific precautions still apply.",
    sources: "Sources",
  },
  de: {
    title: "Impfungen gemeinsam planen", vaccines: "Impfungen", visit: "Gleicher Termin?", explanation: "Was zu beachten ist",
    intro: "Verglichen werden jetzt fällige oder später geplante Dosen mit Nicht-Lebendimpfstoffen. Die Apotheke muss Präparate und Termine bestätigen. An verschiedenen Stellen injizieren und nicht mischen. Die paarweise Kombination bestätigt nicht einen Termin mit allen Impfungen.",
    empty: "Weniger als zwei Dosen sind vergleichbar. Impfungen mit unklarer Indikation sind nicht enthalten; klären Sie zuerst die fehlenden Angaben.",
    same_visit: "Grundsätzlich möglich", keep_dates: "Getrennte Termine beibehalten", confirm: "Fachliche Bestätigung erforderlich",
    medical: "Ärztliche Abklärung, Alter oder Bedingungen der Apotheke müssen vor einem gemeinsamen Termin geklärt werden.",
    timing_unknown: "Ein Impftermin steht nicht fest. Zuerst das Impfschema klären.",
    different_dates: "Die Dosen sind zu unterschiedlichen Zeiten geplant. Keine Dosis vorziehen, um Termine zusammenzulegen. Dies bedeutet keine Unverträglichkeit.",
    rule_missing: "Ich weiß es nicht, ob diese Impfungen in Ihrem Fall gemeinsam möglich sind. Lassen Sie dies in der Apotheke oder Arztpraxis bestätigen.",
    non_live: "Der Schweizer Impfplan erlaubt Nicht-Lebendimpfstoffe am selben Termin. Präparate und individuelle Vorsichtsmassnahmen bestätigen lassen.",
    rsv: "Die RSV-Impfung bei Erwachsenen kann gleichzeitig mit Grippe oder COVID-19 erfolgen. Präparatspezifische Vorsichtsmassnahmen gelten weiterhin.",
    sources: "Quellen",
  },
  fr: {
    title: "Planifier les vaccinations ensemble", vaccines: "Vaccins", visit: "Même rendez-vous\u202f?", explanation: "À savoir",
    intro: "Ce tableau compare les doses indiquées maintenant ou prévues plus tard, avec des vaccins non vivants. La pharmacie doit confirmer les produits et les dates. Les injections se font à des sites distincts, sans mélanger les vaccins. Une compatibilité par paire ne valide pas une séance avec tous les vaccins.",
    empty: "Moins de deux doses peuvent être comparées. Les indications incertaines sont exclues\u202f; clarifiez d’abord les informations manquantes.",
    same_visit: "Généralement possible", keep_dates: "Conserver les dates distinctes", confirm: "Confirmation professionnelle nécessaire",
    medical: "Un avis médical, l’âge ou une condition de vaccination en pharmacie doit être clarifié avant de regrouper les rendez-vous.",
    timing_unknown: "La date d’une dose n’est pas établie. Confirmez d’abord le calendrier.",
    different_dates: "Les doses ont des dates prévues différentes. N’avancez pas une dose pour regrouper les visites. Il s’agit du calendrier, pas d’une incompatibilité démontrée.",
    rule_missing: "Je ne sais pas si ces vaccins peuvent être administrés ensemble dans votre cas. Faites-le confirmer par votre pharmacien ou médecin.",
    non_live: "Le plan suisse permet les vaccins non vivants lors du même rendez-vous. Faites confirmer les produits et les précautions individuelles.",
    rsv: "Chez l’adulte, le vaccin VRS peut être administré avec celui contre la grippe ou la COVID-19. Les précautions propres aux produits restent applicables.",
    sources: "Sources",
  },
  it: {
    title: "Pianificare insieme le vaccinazioni", vaccines: "Vaccini", visit: "Stesso appuntamento?", explanation: "Da sapere",
    intro: "Si confrontano le dosi indicate ora o programmate per il futuro, con vaccini non vivi. La farmacia deve confermare prodotti e date. Le iniezioni si effettuano in sedi separate, senza mescolare i vaccini. La compatibilità di una coppia non autorizza una seduta con tutti i vaccini.",
    empty: "Sono confrontabili meno di due dosi. Le indicazioni incerte sono escluse; chiarire prima le informazioni mancanti.",
    same_visit: "Generalmente possibile", keep_dates: "Mantenere date separate", confirm: "Conferma professionale necessaria",
    medical: "Occorre chiarire la valutazione medica, l’età o le condizioni della farmacia prima di programmare una visita congiunta.",
    timing_unknown: "La data di una dose non è stabilita. Confermare prima il calendario.",
    different_dates: "Le dosi hanno date previste diverse. Non anticipare una dose per riunire le visite. È una questione di calendario, non un’incompatibilità dimostrata.",
    rule_missing: "Non so se questi vaccini possano essere somministrati insieme nel suo caso. Chieda conferma al farmacista o al medico.",
    non_live: "Il piano svizzero consente vaccini non vivi nello stesso appuntamento. Confermare i prodotti e le precauzioni individuali.",
    rsv: "Negli adulti il vaccino RSV può essere somministrato insieme a quello antinfluenzale o contro COVID-19. Restano valide le precauzioni dei singoli prodotti.",
    sources: "Fonti",
  },
};

const STATUS_STYLE: Record<VaccinePair["status"], string> = {
  same_visit: "border-success/20 bg-success-soft text-success",
  keep_dates: "border-info/25 bg-info-soft text-info",
  confirm: "border-warning/35 bg-warning-soft text-foreground/85",
};

function StatusIcon({ status }: { status: VaccinePair["status"] }) {
  if (status === "same_visit") return <CheckCircle2 className="size-3 shrink-0" />;
  if (status === "keep_dates") return <CalendarClock className="size-3 shrink-0" />;
  return <HelpCircle className="size-3 shrink-0 text-warning" />;
}

export function CoadministrationTable({ analysis }: { analysis: AnalysisResponse }) {
  const copy = COPY[analysis.language];
  const pairs = vaccinationPairs(analysis);
  const sourceIds = [...new Set(pairs.flatMap((pair) => (pair.source === null ? [] : [pair.source])))].sort();

  return (
    <section aria-labelledby="coadministration-title" className="mt-7 border-t border-border/80 pt-6 print:mt-5 print:pt-4">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary text-foreground/80 print:border print:border-border/60">
          <CalendarRange className="size-4" />
        </span>
        <div className="min-w-0 space-y-1">
          <h2
            id="coadministration-title"
            className="text-lg font-semibold tracking-tight text-foreground print:break-after-avoid"
          >
            {copy.title}
          </h2>
          <p className="text-xs leading-relaxed text-muted-foreground">{copy.intro}</p>
        </div>
      </div>

      {pairs.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-border/80 bg-card/70 px-4 py-3 text-sm text-muted-foreground">
          {copy.empty}
        </p>
      ) : (
        <div className="mt-4 overflow-hidden rounded-2xl border border-border/85 bg-card shadow-[0_1px_3px_rgba(15,23,42,0.04),0_6px_18px_-12px_rgba(15,23,42,0.12)] print:mt-3 print:rounded-xl print:shadow-none">
          <div className="overflow-x-auto">
            <table className="block w-full border-collapse text-left text-xs leading-relaxed md:table md:table-fixed print:table print:table-fixed">
              <caption className="sr-only">{copy.title}</caption>
              <thead className="max-md:sr-only border-b border-border/80 bg-muted/45 md:table-header-group print:not-sr-only print:table-header-group">
                <tr>
                  <th
                    scope="col"
                    className="w-[30%] px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground print:px-3 print:py-2"
                  >
                    {copy.vaccines}
                  </th>
                  <th
                    scope="col"
                    className="w-[26%] px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground print:px-3 print:py-2"
                  >
                    {copy.visit}
                  </th>
                  <th
                    scope="col"
                    className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground print:px-3 print:py-2"
                  >
                    {copy.explanation}
                  </th>
                </tr>
              </thead>
              <tbody className="block divide-y divide-border/60 md:table-row-group print:table-row-group">
                {pairs.map((pair) => (
                  <tr
                    key={`${pair.first.id}-${pair.second.id}`}
                    className="block space-y-2 p-3.5 break-inside-avoid transition-colors hover:bg-muted/25 md:table-row md:space-y-0 md:p-0 print:table-row print:space-y-0 print:p-0"
                  >
                    <th
                      scope="row"
                      className="block break-words p-0 text-[13px] font-semibold text-foreground md:table-cell md:px-4 md:py-3 md:align-top md:text-xs print:table-cell print:px-3 print:py-2 print:align-top print:text-xs"
                    >
                      {pair.first.name} + {pair.second.name}
                    </th>
                    <td className="block p-0 md:table-cell md:px-4 md:py-3 md:align-top print:table-cell print:px-3 print:py-2 print:align-top">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-snug",
                          STATUS_STYLE[pair.status],
                        )}
                      >
                        <StatusIcon status={pair.status} />
                        <span>{copy[pair.status]}</span>
                      </span>
                    </td>
                    <td className="block break-words p-0 text-foreground/85 md:table-cell md:px-4 md:py-3 md:align-top print:table-cell print:px-3 print:py-2 print:align-top">
                      {copy[pair.reason]}
                      {pair.source !== null && (
                        <>
                          {" "}
                          <a
                            href={COADMINISTRATION_SOURCES[pair.source].url}
                            className="cursor-pointer font-medium text-primary underline decoration-primary/40 underline-offset-2 transition-colors hover:decoration-primary"
                            target="_blank"
                            rel="noreferrer"
                          >
                            [{pair.source + 1}]
                          </a>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {sourceIds.length > 0 && (
        <div className="mt-3 rounded-xl border border-border/60 bg-muted/30 px-3.5 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
          <p className="font-semibold text-foreground/85">{copy.sources}</p>
          <ul className="mt-1 space-y-0.5">
            {sourceIds.map((id) => {
              const source = COADMINISTRATION_SOURCES[id];
              return (
                <li key={id}>
                  [{id + 1}]{" "}
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noreferrer"
                    className="cursor-pointer underline decoration-border underline-offset-2 transition-colors hover:text-primary hover:decoration-primary"
                  >
                    {source.document}
                  </a>{" "}
                  · {source.version} · {source.locator}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
