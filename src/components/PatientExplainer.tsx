"use client";

import { ArrowLeft, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSession } from "@/state/useSessionStore";
import { DICTS } from "@/lib/i18n";
import { analysisText } from "@/lib/analysis-copy";

export function PatientExplainer() {
  const { t, evaluation, setView } = useSession();
  if (!evaluation) return null;
  const pt = DICTS[evaluation.language];
  return (
    <div className="mx-auto max-w-3xl space-y-6 py-4">
      <div className="no-print flex flex-wrap justify-between gap-2">
        <Button variant="ghost" onClick={() => setView("verdict")}><ArrowLeft />{t.back}</Button>
        <Button variant="outline" onClick={() => window.print()}><Printer />{pt.print}</Button>
      </div>
      <article lang={evaluation.language} className="rounded-2xl border bg-card p-6 shadow-panel sm:p-10">
        <h1 className="text-3xl font-semibold">{pt.appName}</h1>
        <ul className="mt-6 space-y-3">
          {evaluation.vaccines.map((vaccine) => (
            <li key={vaccine.id} className="rounded-xl border p-4">
              <h2 className="text-xl font-semibold">{vaccine.name}</h2>
              <p className="mt-2 whitespace-pre-line break-words text-lg">{vaccine.patient_explainer}</p>
            </li>
          ))}
        </ul>
        <p className="mt-8 border-t pt-4 text-sm text-muted-foreground">{analysisText(evaluation.language, "neutralNote")}</p>
      </article>
    </div>
  );
}
