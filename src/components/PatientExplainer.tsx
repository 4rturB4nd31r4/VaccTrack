"use client";

import { useState } from "react";
import { ArrowLeft, CheckCircle2, CircleDot, Printer, Stethoscope, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSession } from "@/state/useSessionStore";
import { DICTS, VACCINE_NAMES } from "@/lib/i18n";
import { tts, usingMock } from "@/lib/api";

export function PatientExplainer() {
  const { t, evaluation, setView, payload } = useSession();
  const [busy, setBusy] = useState(false);
  if (!evaluation) return null;
  const lang = payload.session_context.patient_language;
  const pt = DICTS[lang];
  const ex = evaluation.patient_explainer;
  const relevant = evaluation.vaccine_assessments.filter((a) => a.status !== "not_recommended");
  const speak = async () => {
    setBusy(true);
    const blob = await tts([ex.headline, ex.plain_summary, ...ex.action_items].join(". "), lang).catch(
      () => null,
    );
    setBusy(false);
    if (blob) void new Audio(URL.createObjectURL(blob)).play();
  };
  return (
    <div className="mx-auto max-w-3xl space-y-6 py-4">
      <div className="no-print flex flex-wrap justify-between gap-2">
        <Button variant="ghost" onClick={() => setView("verdict")}>
          <ArrowLeft /> {t.back}
        </Button>
        <div className="flex gap-2">
          {!usingMock && (
            <Button variant="outline" onClick={() => void speak()} disabled={busy}>
              <Volume2 /> {pt.listen}
            </Button>
          )}
          <Button variant="outline" onClick={() => window.print()}>
            <Printer /> {pt.print}
          </Button>
        </div>
      </div>
      <article lang={lang} className="rounded-2xl border bg-card p-6 shadow-panel sm:p-10">
        <h1 className="text-3xl font-semibold leading-tight sm:text-4xl">{ex.headline}</h1>
        {ex.plain_summary && <p className="mt-4 text-xl leading-relaxed">{ex.plain_summary}</p>}
        <ul className="mt-6 space-y-3">
          {relevant.map((a) => {
            const done = a.status === "up_to_date";
            const doctor =
              a.doctor_needed ||
              a.abstained ||
              a.status === "information_missing" ||
              a.status === "unverifiable";
            return (
              <li key={a.vaccine_key} className="flex gap-4 rounded-xl border p-4">
                {done ? (
                  <CheckCircle2 className="size-8 shrink-0 text-success" />
                ) : doctor ? (
                  <Stethoscope className="size-8 shrink-0 text-info" />
                ) : (
                  <CircleDot className="size-8 shrink-0 text-primary" />
                )}
                <div>
                  <p className="text-xl font-semibold">{VACCINE_NAMES[a.vaccine_key][lang]}</p>
                  <p className="text-lg text-muted-foreground">
                    {done
                      ? `${pt.notNeeded}${a.next_due_date ? ` (${a.next_due_date.slice(0, 4)})` : ""}`
                      : doctor
                        ? pt.referDoctor
                        : `${pt.recommended} · ${pt.hereToday}`}
                  </p>
                </div>
              </li>
            );
          })}
          {relevant.length === 0 && (
            <li className="text-xl">{ex.action_items[0] ?? pt.notNeeded}</li>
          )}
        </ul>
        <p className="mt-8 border-t pt-4 text-sm text-muted-foreground">{ex.disclaimer}</p>
      </article>
    </div>
  );
}
