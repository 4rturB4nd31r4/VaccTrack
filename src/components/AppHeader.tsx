"use client";

import { RotateCcw } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useSession } from "@/state/useSessionStore";
import { LANGS } from "@/lib/i18n";
import { formatSwissDate } from "@/lib/dates";
import { cn } from "@/lib/utils";

export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="7" fill="var(--primary)" />
      <path d="M13 7h6v6h6v6h-6v6h-6v-6H7v-6h6z" fill="var(--primary-foreground)" />
    </svg>
  );
}

export function AppHeader() {
  const { t, appLang, setAppLang, payload, reset, started } = useSession();
  return (
    <header className="no-print sticky top-0 z-30 border-b bg-card/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1600px] items-center gap-2 px-3 py-2 sm:gap-3 sm:px-4 sm:py-2.5">
        <Logo className="size-7 shrink-0 sm:size-8" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold leading-tight sm:text-base">{t.appName}</p>
          <p lang="en" className="truncate text-[11px] text-muted-foreground sm:text-xs">
            {t.tagline}
          </p>
        </div>
        <span className="hidden rounded-md bg-muted px-2 py-1 text-xs md:inline">
          {t.today}{" "}
          <span className="font-mono font-semibold">
            {formatSwissDate(payload.session_context.reference_date)}
          </span>
        </span>
        <div className="flex shrink-0 rounded-md border p-0.5" role="group" aria-label={t.interface}>
          {LANGS.map((l) => (
            <button
              type="button"
              key={l}
              onClick={() => setAppLang(l)}
              className={cn(
                "cursor-pointer rounded px-1.5 py-1 text-[11px] font-semibold uppercase sm:px-2 sm:text-xs",
                appLang === l ? "bg-ink text-ink-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {l}
            </button>
          ))}
        </div>
        {started && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" size="sm" aria-label={t.newSession} className="shrink-0 px-2 sm:px-3">
                <RotateCcw /> <span className="hidden sm:inline">{t.newSession}</span>
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t.newSessionConfirm}</AlertDialogTitle>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
                <AlertDialogAction onClick={reset}>{t.newSession}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
    </header>
  );
}
