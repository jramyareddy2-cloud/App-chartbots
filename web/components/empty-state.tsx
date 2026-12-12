import type { LucideIcon } from "lucide-react";

/** A friendly empty state: an icon, one line on what's missing and an optional hint. */
export function EmptyState({ icon: Icon, title, hint }: { icon: LucideIcon; title: string; hint?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-5 py-10 text-center">
      <span className="grid size-11 place-items-center rounded-full bg-primary/10 text-primary"><Icon className="size-5" aria-hidden /></span>
      <p className="font-medium">{title}</p>
      {hint && <p className="max-w-md text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}
