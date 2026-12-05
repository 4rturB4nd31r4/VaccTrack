"use client";

import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Row-first two-column masonry container so each card adapts vertically to its own content
 * without blank vertical voids or column-jumping when collapsible sections open.
 */
export function MasonryGrid<T>({
  items,
  getKey,
  renderItem,
  twoColQuery = "(min-width: 1280px)",
  className,
}: {
  items: T[];
  getKey: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  twoColQuery?: string;
  className?: string;
}) {
  const [twoCol, setTwoCol] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(twoColQuery);
    const update = () => setTwoCol(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [twoColQuery]);

  if (!twoCol || items.length <= 1) {
    return (
      <div className={cn("flex min-w-0 flex-col gap-4", className)}>
        {items.map((item) => (
          <div key={getKey(item)} className="min-w-0">
            {renderItem(item)}
          </div>
        ))}
      </div>
    );
  }

  const left: T[] = [];
  const right: T[] = [];
  items.forEach((item, index) => {
    if (index % 2 === 0) left.push(item);
    else right.push(item);
  });

  return (
    <div className={cn("grid min-w-0 grid-cols-2 items-start gap-4", className)}>
      <div className="flex min-w-0 flex-col gap-4">
        {left.map((item) => (
          <div key={getKey(item)} className="min-w-0">
            {renderItem(item)}
          </div>
        ))}
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        {right.map((item) => (
          <div key={getKey(item)} className="min-w-0">
            {renderItem(item)}
          </div>
        ))}
      </div>
    </div>
  );
}
