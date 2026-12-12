"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Activity, CircleCheckBig, Info, Rocket, Stethoscope, TriangleAlert } from "lucide-react";
import { PageBanner } from "@/components/page-banner";
import { ProjectActivity } from "@/components/project-activity";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CodeBlock } from "@/components/code-block";
import { useApp } from "@/components/app-provider";
import { api } from "@/lib/api";
import { ago } from "@/lib/estate";
import { cn } from "@/lib/utils";

const KIND = {
  ok: { label: "Change", icon: CircleCheckBig, cls: "border-success/30 bg-success/10 text-success" },
  fail: { label: "Failure", icon: TriangleAlert, cls: "border-brick/30 bg-brick/10 text-brick" },
  info: { label: "Note", icon: Info, cls: "border-primary/30 bg-primary/10 text-primary" },
} as const;

export default function ActivityPage() {
  const { events, refresh } = useApp();
  const [confirm, setConfirm] = React.useState(false);

  const fixes = events.filter((e) => e.mttr);
  const mttr = fixes.length ? Math.round(fixes.reduce((a, e) => a + (e.mttr ?? 0), 0) / fixes.length / 60000) : null;

  async function reset() {
    if (!confirm) return setConfirm(true);
    await api.reset();
    setConfirm(false);
    toast("Sandbox estate restored to its starting state");
    await refresh();
  }

  return (
    <div className="space-y-10">
      <PageBanner eyebrow="Activity" icon={Activity} title="Every change, in order"
        text={fixes.length ? `${fixes.length} incident${fixes.length > 1 ? "s" : ""} resolved here, in ${mttr} min on average. Every plan, deployment, failure and fix is recorded below.` : "Every plan, deployment, failure and fix is recorded here as it happens."}
        stats={[
          { label: "Events", value: events.length },
          { label: "Changes", value: events.filter((e) => e.kind === "ok").length, tone: "ok" },
          { label: "Failures", value: events.filter((e) => e.kind === "fail").length, tone: events.some((e) => e.kind === "fail") ? "bad" : undefined },
          { label: "Incidents resolved", value: fixes.length },
        ]} />

      {events.length < 4 && (
        <section aria-label="Make something happen" className="grid gap-3 md:grid-cols-2">
          <Link href="/provision?mode=resource" className="group flex items-center gap-4 border bg-card p-5 transition-colors hover:border-primary">
            <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary" aria-hidden><Rocket className="size-5" /></span>
            <span><span className="block font-semibold group-hover:text-primary">Raise a maintenance request</span><span className="text-sm text-muted-foreground">Claude plans it; the pipeline and its result are logged here.</span></span>
          </Link>
          <Link href="/troubleshoot" className="group flex items-center gap-4 border bg-card p-5 transition-colors hover:border-primary">
            <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-ochre/10 text-ochre" aria-hidden><Stethoscope className="size-5" /></span>
            <span><span className="block font-semibold group-hover:text-primary">Work an incident</span><span className="text-sm text-muted-foreground">Each fix and its postmortem is added to this log.</span></span>
          </Link>
        </section>
      )}

      <ProjectActivity />

      <div className="border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-32">When</TableHead>
              <TableHead className="w-28">Type</TableHead>
              <TableHead>What happened</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {events.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="text-muted-foreground tabular-nums">{ago(e.ts)}</TableCell>
                <TableCell>{(() => { const k = KIND[e.kind]; return <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium", k.cls)}><k.icon className="size-3" aria-hidden />{k.label}</span>; })()}</TableCell>
                <TableCell className="whitespace-normal">{e.text}</TableCell>
              </TableRow>
            ))}
            {!events.length && <TableRow><TableCell colSpan={3} className="text-muted-foreground">Nothing yet.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </div>

      <section aria-labelledby="real-h" className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <div className="space-y-3">
          <h2 id="real-h" className="text-lg font-semibold">Put real resources in your new accounts</h2>
          <p className="text-muted-foreground">
            This console runs on a sandbox estate. To give your new Google Cloud and Azure accounts a small sample estate,
            apply the Terraform in <code>infra/</code> with OpenTofu or Terraform, or run the seed scripts in each cloud&apos;s browser shell.
            Each has a teardown.
          </p>
          <CodeBlock code={`# Google Cloud
cd infra/gcp
tofu init && tofu apply -var project_id=YOUR_PROJECT

# Azure
cd infra/azure
tofu init && tofu apply -var subscription_id=YOUR_SUBSCRIPTION

# remove everything again
tofu destroy`} />
        </div>
        <div className="space-y-3">
          <h2 className="text-lg font-semibold">Or from Cloud Shell</h2>
          <CodeBlock code={`# Google Cloud Shell
bash scripts/seed-gcp.sh up
bash scripts/seed-gcp.sh down

# Azure Cloud Shell (Bash)
bash scripts/seed-azure.sh up
bash scripts/seed-azure.sh down`} />
          <div className="flex flex-wrap items-center gap-3 border-t pt-4">
            <Button variant={confirm ? "destructive" : "outline"} onClick={reset}>
              {confirm ? "Yes, reset the sandbox" : "Reset the sandbox estate"}
            </Button>
            {confirm && <Button variant="ghost" onClick={() => setConfirm(false)}>Keep it</Button>}
            <span className="text-sm text-muted-foreground">Restores the 14 starting resources and clears the log.</span>
          </div>
        </div>
      </section>
    </div>
  );
}
