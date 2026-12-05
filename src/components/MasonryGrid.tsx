"use client";

import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Two-column masonry container so each card adapts vertically to its own content
 * without blank vertical voids or column-jumping when collapsible sections open.
 * Pass `estimateHeight` for static-height cards to balance both columns tightly.
 */
export function MasonryGrid<T>({
  items,
  getKey,
  renderItem,
  estimateHeight,
  twoColQuery = "(min-width: 1280px)",
  className,
  columnClassName,
}: {
  items: T[];
  getKey: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  estimateHeight?: (item: T) => number;
  twoColQuery?: string;
  className?: string;
  columnClassName?: string;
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
  if (estimateHeight) {
    let leftHeight = 0;
    let rightHeight = 0;
    for (const item of items) {
      const weight = Math.max(1, estimateHeight(item));
      if (leftHeight <= rightHeight) {
        left.push(item);
        leftHeight += weight;
      } else {
        right.push(item);
        rightHeight += weight;
      }
    }
  } else {
    items.forEach((item, index) => {
      if (index % 2 === 0) left.push(item);
      else right.push(item);
    });
  }

  return (
    <div className={cn("grid min-w-0 grid-cols-2 items-start gap-4", className)}>
      <div className={cn("flex min-w-0 flex-col gap-4", columnClassName)}>
        {left.map((item) => (
          <div key={getKey(item)} className="min-w-0">
            {renderItem(item)}
          </div>
        ))}
      </div>
      <div className={cn("flex min-w-0 flex-col gap-4", columnClassName)}>
        {right.map((item) => (
          <div key={getKey(item)} className="min-w-0">
            {renderItem(item)}
          </div>
        ))}
      </div>
    </div>
  );
}
