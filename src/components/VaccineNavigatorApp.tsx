"use client";

import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { SessionProvider, useSession } from "@/state/useSessionStore";
import { AppHeader } from "@/components/AppHeader";
import { BookletStart, BookletViewer } from "@/components/BookletViewer";
import { ExtractionTable, PatientPanel } from "@/components/ExtractionTable";
import { TriagePanel } from "@/components/TriagePanel";
import { VerdictDashboard } from "@/components/VerdictDashboard";
import { PatientExplainer } from "@/components/PatientExplainer";

function Workspace() {
  const { started, view, t } = useSession();
  if (view === "patient") return <PatientExplainer />;
  if (!started) {
    return (
      <div className="mx-auto max-w-3xl py-6">
        <BookletStart />
      </div>
    );
  }
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="lg:sticky lg:top-[68px] lg:h-[calc(100vh-88px)]">
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          {t.booklet}
        </h2>
        <BookletViewer />
      </div>
      <div className="min-w-0 space-y-4">
        {view === "verdict" ? (
          <VerdictDashboard />
        ) : (
          <>
            <PatientPanel />
            <ExtractionTable />
            <TriagePanel />
          </>
        )}
      </div>
    </div>
  );
}

export function VaccineNavigatorApp() {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <TooltipProvider delayDuration={200}>
          <div className="min-h-screen bg-background">
            <AppHeader />
            <main className="mx-auto max-w-[1600px] p-4">
              <Workspace />
            </main>
          </div>
          <Toaster />
        </TooltipProvider>
      </SessionProvider>
    </QueryClientProvider>
  );
}
