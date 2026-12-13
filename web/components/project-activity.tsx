"use client";

import * as React from "react";
import Link from "next/link";
import { FolderPlus, UserRound } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { ago } from "@/lib/estate";
import type { ProjectLogEntry } from "@/lib/types";
import { cn, orgLabel } from "@/lib/utils";

/** Projects made with Provision → New project: who made each one, its ID and where it went. */
export function ProjectActivity() {
  const [log, setLog] = React.useState<ProjectLogEntry[] | null>(null);
  React.useEffect(() => {
    api.projectLog().then((r) => setLog(r.log)).catch(() => setLog([]));
  }, []);
  const live = log?.filter((p) => p.mode === "live").length ?? 0;
  const people = new Set(log?.map((p) => p.user)).size;

  return (
    <section aria-labelledby="proj-h" className="border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary" aria-hidden><FolderPlus className="size-4" /></span>
          <div>
            <h2 id="proj-h" className="font-semibold">Project creation</h2>
            <p className="text-sm text-muted-foreground">
              {log === null ? "Loading…" : log.length
                ? `${log.length} run${log.length > 1 ? "s" : ""}, ${live} live, by ${people} ${people > 1 ? "people" : "person"}.`
                : "Projects made with New project appear here, with who made them."}
            </p>
          </div>
        </div>
        <Link href="/provision?mode=project" className="text-sm font-medium text-primary underline-offset-2 hover:underline">New project</Link>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-28">When</TableHead>
            <TableHead>Project ID</TableHead>
            <TableHead>Project name</TableHead>
            <TableHead>Destination</TableHead>
            <TableHead className="w-24">Run</TableHead>
            <TableHead>Created by</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {(log ?? []).map((p) => (
            <TableRow key={`${p.ts}-${p.project_id}`}>
              <TableCell className="text-muted-foreground tabular-nums">{ago(p.ts)}</TableCell>
              <TableCell>
                <code className="font-mono text-xs">{p.project_id}</code>
                {p.mode === "live" && p.number && <span className="block text-xs text-muted-foreground">No. {p.number}</span>}
              </TableCell>
              <TableCell>{p.name}</TableCell>
              <TableCell className="whitespace-normal">
                <span className="text-xs text-muted-foreground">{p.cloud === "gcp" ? "Google Cloud" : "Azure"} · </span>
                {orgLabel(p.org)} / {p.env} / {p.app}
              </TableCell>
              <TableCell>
                <span className={cn("inline-flex rounded-full border px-2 py-0.5 text-xs font-medium",
                  p.mode === "live" ? "border-success/30 bg-success/10 text-success" : "border-border bg-muted text-muted-foreground")}>
                  {p.mode === "live" ? "Live" : "Dry run"}
                </span>
              </TableCell>
              <TableCell>
                <span className="inline-flex items-center gap-1.5"><UserRound className="size-3.5 text-muted-foreground" aria-hidden />{p.user}</span>
                {p.google && <span className="block text-xs text-muted-foreground">Google: {p.google}</span>}
              </TableCell>
            </TableRow>
          ))}
          {log && !log.length && <TableRow><TableCell colSpan={6}><EmptyState icon={FolderPlus} title="No projects yet" hint="Projects you create on Provision → New project appear here, with who made them." /></TableCell></TableRow>}
        </TableBody>
      </Table>
    </section>
  );
}
