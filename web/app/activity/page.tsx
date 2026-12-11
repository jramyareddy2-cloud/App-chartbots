"use client";

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CodeBlock } from "@/components/code-block";
import { useApp } from "@/components/app-provider";
import { api } from "@/lib/api";
import { ago } from "@/lib/estate";
import { cn } from "@/lib/utils";

const KIND = { ok: "Change", fail: "Failure", info: "Note" } as const;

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
      <section className="max-w-3xl space-y-3">
        <p className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">Activity</p>
        <h1 className="text-3xl font-extrabold tracking-tight sm:text-5xl">Every change, in order</h1>
        <p className="text-muted-foreground">
          {fixes.length ? `${fixes.length} incident${fixes.length > 1 ? "s" : ""} resolved here, in ${mttr} min on average.` : "No incidents resolved yet."}
        </p>
      </section>

      <div className="border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-32">When</TableHead>
              <TableHead className="w-24">Type</TableHead>
              <TableHead>What happened</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {events.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="text-muted-foreground tabular-nums">{ago(e.ts)}</TableCell>
                <TableCell><span className={cn("text-xs font-semibold", e.kind === "fail" && "text-brick")}>{KIND[e.kind]}</span></TableCell>
                <TableCell className="whitespace-normal">{e.text}</TableCell>
              </TableRow>
            ))}
            {!events.length && <TableRow><TableCell colSpan={3} className="text-muted-foreground">Nothing yet.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </div>

      <section aria-labelledby="real-h" className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3">
          <h2 id="real-h" className="text-xl font-bold">Put real resources in your new accounts</h2>
          <p className="text-muted-foreground">
            This console runs on a sandbox estate. To give your new Google Cloud and Azure accounts a small, mostly free-tier estate,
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
          <h2 className="text-xl font-bold">Or from Cloud Shell</h2>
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
