"use client";

import { ArrowLeft, Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSession } from "@/state/useSessionStore";
import { DICTS } from "@/lib/i18n";
import { analysisText } from "@/lib/analysis-copy";

export function PatientExplainer() {
  const { t, evaluation, evaluationPending, setView } = useSession();
  if (!evaluation) return null;
  const lang = evaluation.language;
  const pt = DICTS[lang];

  const handlePrint = () => {
    const prevLang = document.documentElement.lang;
    const prevTitle = document.title;
    document.documentElement.lang = lang;
    document.title = pt.appName;
    let restored = false;
    const restore = () => {
      if (restored) return;
      restored = true;
      document.documentElement.lang = prevLang;
      document.title = prevTitle;
    };
    window.addEventListener("afterprint", restore, { once: true });
    try {
      window.print();
    } finally {
      window.setTimeout(restore, 0);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 py-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" onClick={() => setView("verdict")}>
          <ArrowLeft /> {t.back}
        </Button>
        <Button variant="outline" disabled={evaluationPending} onClick={handlePrint}>
          {evaluationPending ? <Loader2 className="animate-spin" /> : <Printer />} {t.print}
        </Button>
      </div>
      <article lang={lang} className="rounded-2xl border bg-card p-6 shadow-panel sm:p-10">
        <h1 className="text-3xl font-semibold">{pt.appName}</h1>
        <ul className="mt-6 space-y-3">
          {evaluation.vaccines.map((vaccine) => (
            <li key={vaccine.id} className="rounded-xl border p-4">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-xl font-semibold">{vaccine.name}</h2>
                <span className="text-sm font-semibold">{analysisText(lang, vaccine.status)}</span>
              </div>
              <p className="mt-2 whitespace-pre-line break-words text-lg">{vaccine.patient_explainer}</p>
            </li>
          ))}
        </ul>
        <p className="mt-8 border-t pt-4 text-sm text-muted-foreground">{analysisText(lang, "neutralNote")}</p>
      </article>
    </div>
  );
}
