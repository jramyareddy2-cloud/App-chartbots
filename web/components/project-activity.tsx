"use client";

import * as React from "react";
import Link from "next/link";
import { ExternalLink, FolderPlus, Search, UserRound, X } from "lucide-react";
import { Input } from "@/components/ui/input";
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
  const [mode, setMode] = React.useState<"all" | "live" | "dry">("all");
  const [q, setQ] = React.useState("");
  const [all, setAll] = React.useState(false);
  const needle = q.trim().toLowerCase();
  const rows = (log ?? []).filter((p) =>
    (mode === "all" || p.mode === mode) &&
    (!needle || [p.project_id, p.name, p.user, p.google, p.microsoft, orgLabel(p.org), p.env, p.app].some((v) => v?.toLowerCase().includes(needle))));
  const SHOW = 8;
  const shownRows = all ? rows : rows.slice(0, SHOW);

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
      {!!log?.length && (
        <div className="flex flex-wrap items-center gap-2 border-b px-5 py-3">
          <div role="group" aria-label="Filter by run type" className="flex flex-wrap gap-2">
            {([["all", "All", log.length], ["live", "Live", live], ["dry", "Dry run", log.length - live]] as const).map(([k, label, n]) => (
              <button key={k} type="button" aria-pressed={mode === k} onClick={() => { setMode(k); setAll(false); }}
                className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors",
                  mode === k ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:border-primary/50 hover:text-primary")}>
                {label} <b className={cn("font-semibold tabular-nums", mode !== k && "text-muted-foreground")}>{n}</b>
              </button>
            ))}
          </div>
          <div className="relative ml-auto w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input value={q} onChange={(e) => { setQ(e.target.value); setAll(false); }} placeholder="Project, person or destination" aria-label="Search project runs" className="pl-8 pr-8" />
            {q && <button type="button" onClick={() => setQ("")} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"><X className="size-4" /></button>}
          </div>
        </div>
      )}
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
          {shownRows.map((p, i) => (
            <TableRow key={`${p.ts}-${p.project_id}`} className="rca-ts-in" style={{ animationDelay: `${Math.min(i, 8) * 25}ms` }}>
              <TableCell className="text-muted-foreground tabular-nums"><time dateTime={new Date(p.ts).toISOString()} title={new Date(p.ts).toLocaleString()}>{ago(p.ts)}</time></TableCell>
              <TableCell>
                {p.mode === "live" && p.cloud === "gcp" ? (
                  <a href={`https://console.cloud.google.com/home/dashboard?project=${encodeURIComponent(p.project_id)}`} target="_blank" rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-xs text-primary underline-offset-2 hover:underline" title="Open in Google Cloud console">
                    {p.project_id}<ExternalLink className="size-3" aria-hidden /><span className="sr-only"> (opens Google Cloud console)</span>
                  </a>
                ) : <code className="font-mono text-xs">{p.project_id}</code>}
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
                {p.microsoft && <span className="block text-xs text-muted-foreground">Microsoft: {p.microsoft}</span>}
              </TableCell>
            </TableRow>
          ))}
          {!!log?.length && !rows.length && <TableRow><TableCell colSpan={6} className="py-6 text-center text-muted-foreground">No runs match{needle ? ` "${q.trim()}"` : ""}.</TableCell></TableRow>}
          {log && !log.length && <TableRow><TableCell colSpan={6}><EmptyState icon={FolderPlus} title="No projects yet" hint="Projects you create on Provision → New project appear here, with who made them." /></TableCell></TableRow>}
        </TableBody>
      </Table>
      {rows.length > SHOW && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3 text-sm text-muted-foreground">
          <span>Showing {shownRows.length} of {rows.length}</span>
          <button type="button" className="font-medium text-primary underline-offset-2 hover:underline" onClick={() => setAll((a) => !a)}>{all ? "Show fewer" : `Show all ${rows.length}`}</button>
        </div>
      )}
    </section>
  );
}
