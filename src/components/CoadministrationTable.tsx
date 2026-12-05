import type { AnalysisResponse } from "@/types/analysis";
import { COADMINISTRATION_SOURCES, vaccinationPairs } from "@/lib/coadministration";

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
    title: "Planifier les vaccinations ensemble", vaccines: "Vaccins", visit: "Même rendez-vous ?", explanation: "À savoir",
    intro: "Ce tableau compare les doses indiquées maintenant ou prévues plus tard, avec des vaccins non vivants. La pharmacie doit confirmer les produits et les dates. Les injections se font à des sites distincts, sans mélanger les vaccins. Une compatibilité par paire ne valide pas une séance avec tous les vaccins.",
    empty: "Moins de deux doses peuvent être comparées. Les indications incertaines sont exclues ; clarifiez d’abord les informations manquantes.",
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

export function CoadministrationTable({ analysis }: { analysis: AnalysisResponse }) {
  const copy = COPY[analysis.language];
  const pairs = vaccinationPairs(analysis);
  const sourceIds = [...new Set(pairs.flatMap((pair) => pair.source === null ? [] : [pair.source]))].sort();
  return (
    <section aria-labelledby="coadministration-title" className="mt-6 border-t pt-4 print:mt-4">
      <h2 id="coadministration-title" className="text-lg font-semibold print:break-after-avoid">{copy.title}</h2>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{copy.intro}</p>
      {pairs.length === 0 ? <p className="mt-3 text-sm">{copy.empty}</p> : (
        <table className="mt-3 w-full table-fixed border-collapse text-left text-xs leading-relaxed">
          <caption className="sr-only">{copy.title}</caption>
          <thead className="bg-muted print:table-header-group">
            <tr>
              <th scope="col" className="w-[30%] border p-2">{copy.vaccines}</th>
              <th scope="col" className="w-[25%] border p-2">{copy.visit}</th>
              <th scope="col" className="border p-2">{copy.explanation}</th>
            </tr>
          </thead>
          <tbody>{pairs.map((pair) => (
            <tr key={`${pair.first.id}-${pair.second.id}`} className="break-inside-avoid">
              <th scope="row" className="break-words border p-2 font-medium">{pair.first.name} + {pair.second.name}</th>
              <td className="break-words border p-2 font-semibold">{copy[pair.status]}</td>
              <td className="break-words border p-2">{copy[pair.reason]}{pair.source !== null && (
                <> <a href={COADMINISTRATION_SOURCES[pair.source].url} className="underline" target="_blank" rel="noreferrer">[{pair.source + 1}]</a></>
              )}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {sourceIds.length > 0 && <div className="mt-3 text-xs text-muted-foreground">
        <p className="font-semibold">{copy.sources}</p>
        {sourceIds.map((id) => {
          const source = COADMINISTRATION_SOURCES[id];
          return <p key={id}>[{id + 1}] <a href={source.url} target="_blank" rel="noreferrer" className="underline">{source.document}</a> · {source.version} · {source.locator}</p>;
        })}
      </div>}
    </section>
  );
}
