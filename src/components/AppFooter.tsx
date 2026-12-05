"use client";

import { useSession } from "@/state/useSessionStore";

export function AppFooter() {
  const { t } = useSession();
  return (
    <footer className="no-print border-t bg-card/80">
      <div className="mx-auto flex max-w-[1600px] flex-col items-center justify-between gap-1 px-4 py-2.5 text-xs text-muted-foreground sm:flex-row">
        <span>{t.footerCopyright}</span>
        <span>{t.footerAuthors}</span>
      </div>
    </footer>
  );
}
