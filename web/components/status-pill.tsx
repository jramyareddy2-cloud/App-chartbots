import { cn } from "@/lib/utils";
import { STATUS_LABEL } from "@/lib/estate";

const STYLE: Record<string, string> = {
  healthy: "border-foreground/40 text-foreground",
  degraded: "border-ochre bg-ochre/15 text-foreground",
  failing: "border-brick bg-brick text-white",
  failed: "border-brick bg-brick text-white",
  provisioning: "border-dashed border-foreground/50 text-foreground",
};

export function StatusPill({ status, className }: { status: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium", STYLE[status], className)}>
      <span aria-hidden className={cn("size-1.5 rounded-full bg-current", status === "healthy" && "bg-foreground/60")} />
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}
