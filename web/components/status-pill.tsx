import { cn } from "@/lib/utils";
import { STATUS_LABEL } from "@/lib/estate";

const STYLE: Record<string, string> = {
  healthy: "border-success/30 bg-success/10 text-success",
  degraded: "border-ochre/40 bg-ochre/10 text-ochre",
  failing: "border-brick/40 bg-brick/10 text-brick",
  failed: "border-brick/40 bg-brick/10 text-brick",
  provisioning: "border-primary/40 border-dashed bg-primary/5 text-primary",
};

export function StatusPill({ status, className }: { status: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-semibold", STYLE[status], className)}>
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}
