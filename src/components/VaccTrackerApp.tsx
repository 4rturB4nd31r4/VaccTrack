"use client";

import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SessionProvider, useSession } from "@/state/useSessionStore";
import { AppHeader } from "@/components/AppHeader";
import { AppFooter } from "@/components/AppFooter";
import { BookletStart, BookletViewer } from "@/components/BookletViewer";
import { ExtractionTable, PatientPanel } from "@/components/ExtractionTable";
import { TriagePanel } from "@/components/TriagePanel";
import { VerdictDashboard } from "@/components/VerdictDashboard";
import { PatientExplainer } from "@/components/PatientExplainer";

function Workspace() {
  const { started, view, t, evaluation, evaluationPending, evaluationError, runEvaluation, setView } = useSession();
  if ((view === "verdict" || view === "patient") && !evaluation) {
    return (
      <div className="mx-auto max-w-xl space-y-3 rounded-lg border bg-card p-4 sm:p-5">
        {evaluationPending && <p role="status">{t.evaluating}</p>}
        {evaluationError && <p role="alert">{t[`api_${evaluationError}`]}</p>}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setView("triage")}>{t.backToTriage}</Button>
          {evaluationError && <Button onClick={() => void runEvaluation()}>{t.evaluate}</Button>}
        </div>
      </div>
    );
  }
  if (view === "patient") return <PatientExplainer />;
  if (!started) {
    return (
      <div className="mx-auto max-w-3xl py-2 sm:py-6">
        <BookletStart />
      </div>
    );
  }
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="flex min-w-0 flex-col lg:sticky lg:top-[68px] lg:h-[calc(100vh-132px)] lg:self-start">
        <h2 className="mb-2 shrink-0 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          {t.booklet}
        </h2>
        <div className="min-h-0 flex-1">
          <BookletViewer />
        </div>
      </div>
      <div className="min-w-0 space-y-4">
        {view === "verdict" ? (
          <VerdictDashboard />
        ) : view === "triage" ? (
          <TriagePanel />
        ) : (
          <>
            <PatientPanel />
            <ExtractionTable />
          </>
        )}
      </div>
    </div>
  );
}

export function VaccTrackerApp() {
  return (
    <SessionProvider>
      <TooltipProvider delayDuration={200}>
        <div className="flex min-h-screen flex-col bg-background">
          <AppHeader />
          <main className="mx-auto w-full max-w-[1600px] flex-1 p-3 sm:p-4">
            <Workspace />
          </main>
          <AppFooter />
        </div>
      </TooltipProvider>
    </SessionProvider>
  );
}
