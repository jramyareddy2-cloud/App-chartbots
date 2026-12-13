"use client";

import * as React from "react";
import Link from "next/link";
import { Building2, ChevronRight, FolderClosed, FolderOpen, Layers, Plus, Search } from "lucide-react";
import { cn, NO_ORG, orgLabel } from "@/lib/utils";
import type { Cloud, ProjectNode } from "@/lib/types";

/* The console's folder tree: organization / environment / application / project.
   A preview (the project being filled in on the form) is drawn into the tree as a dashed
   "new" entry, so you can see whether its folders already exist or will be created. */

type Preview = { cloud: Cloud; org: string; env: string; app: string; project_id: string };
type Tree = Map<string, Map<string, Map<string, ProjectNode[]>>>;

const ENV_ORDER = ["prod", "staging", "dev"];
const MODE: Record<ProjectNode["mode"], { label: string; cls: string }> = {
  live: { label: "Live", cls: "border-success/30 bg-success/10 text-success" },
  dry: { label: "Dry run", cls: "border-ochre/30 bg-ochre/10 text-ochre" },
  sample: { label: "Sample", cls: "border-border bg-muted text-muted-foreground" },
  preview: { label: "New", cls: "border-primary/40 bg-primary/10 text-primary" },
};

function build(nodes: ProjectNode[]): Tree {
  const t: Tree = new Map();
  for (const n of nodes) {
    if (!t.has(n.org)) t.set(n.org, new Map());
    const o = t.get(n.org)!;
    if (!o.has(n.env)) o.set(n.env, new Map());
    const e = o.get(n.env)!;
    if (!e.has(n.app)) e.set(n.app, []);
    e.get(n.app)!.push(n);
  }
  return t;
}

const envSort = (a: string, b: string) => (ENV_ORDER.indexOf(a) + 9) % 12 - (ENV_ORDER.indexOf(b) + 9) % 12 || a.localeCompare(b);

function Row({ depth, icon: Icon, label, open, onToggle, isNew, count, children }: {
  depth: number; icon: React.ComponentType<{ className?: string }>; label: string; open: boolean; onToggle: () => void;
  isNew?: boolean; count?: number; children?: React.ReactNode;
}) {
  return (
    <li>
      <button type="button" onClick={onToggle} aria-expanded={open}
        className={cn("flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-sm hover:bg-muted", isNew && "text-primary")}
        style={{ paddingLeft: depth * 18 + 4 }}>
        <ChevronRight className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} aria-hidden />
        <Icon className={cn("size-4 shrink-0", isNew ? "text-primary" : "text-ochre")} />
        <span className={cn("truncate font-medium", isNew && "italic")}>{label}</span>
        {isNew && <span className="rounded-full border border-dashed border-primary/50 px-1.5 text-[11px] text-primary">new folder</span>}
        {count !== undefined && <span className="ml-auto text-xs text-muted-foreground tabular-nums">{count}</span>}
      </button>
      {open && children && <ul>{children}</ul>}
    </li>
  );
}

export function ProjectTree({ nodes, preview, className }: { nodes: ProjectNode[] | null; preview?: Preview | null; className?: string }) {
  const [closed, setClosed] = React.useState<Set<string>>(new Set());
  const [q, setQ] = React.useState("");
  const toggle = (k: string) => setClosed((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  const real = nodes ?? [];
  const has = (p: Partial<Preview>) => (k: "org" | "env" | "app") => real.some((n) =>
    n.org === p.org && (k === "org" || n.env === p.env) && (k !== "app" || n.app === p.app));
  const pv = preview && (preview.org || preview.env || preview.app || preview.project_id) ? {
    cloud: preview.cloud, org: preview.org || "organization", env: preview.env || "environment", app: preview.app || "application",
    project_id: preview.project_id || "new-project", name: "", region: "", mode: "preview" as const, ts: Date.now(),
  } : null;
  const exists = pv ? has(pv) : () => true;
  const query = q.trim().toLowerCase();
  const shown = [...real, ...(pv ? [pv] : [])].filter((n) => !query || [n.org, n.env, n.app, n.project_id].some((x) => x.includes(query)) || n.mode === "preview");
  const tree = build(shown);
  const pvKey = pv ? `${pv.org}/${pv.env}/${pv.app}` : "";
  const isOpen = (k: string) => !closed.has(k) || (!!pvKey && pvKey.startsWith(k));
  const keys: string[] = [];
  tree.forEach((envs, org) => { keys.push(org); envs.forEach((apps, env) => { keys.push(`${org}/${env}`); apps.forEach((_, app) => keys.push(`${org}/${env}/${app}`)); }); });
  const anyClosed = keys.some((k) => closed.has(k));

  return (
    <div className={cn("border bg-card", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div>
          <h2 className="flex items-center gap-2 font-semibold"><Layers className="size-4 text-primary" aria-hidden />Project folders</h2>
          <p className="text-xs text-muted-foreground">Organization / environment / application / project</p>
        </div>
        <div className="flex items-center gap-2">
        {keys.length > 0 && (
          <button type="button" onClick={() => setClosed(anyClosed ? new Set() : new Set(keys))}
            className="h-8 rounded-md border bg-background px-2.5 text-xs font-medium text-muted-foreground hover:border-primary/50 hover:text-primary">
            {anyClosed ? "Expand all" : "Collapse all"}
          </button>
        )}
        <label className="relative">
          <span className="sr-only">Filter projects</span>
          <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter"
            className="h-8 w-36 rounded-md border bg-background pr-2 pl-7 text-sm outline-none focus-visible:border-primary" />
        </label>
        </div>
      </div>
      <div className="max-h-[420px] overflow-auto p-2">
        {!nodes ? (
          <p className="p-3 text-sm text-muted-foreground">Loading folders…</p>
        ) : !tree.size ? (
          <p className="p-3 text-sm text-muted-foreground">{query ? "Nothing matches." : "No projects yet. Fill in the form to see where yours will go."}</p>
        ) : (
          <ul>
            {[...tree.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([org, envs]) => (
              <Row key={org} depth={0} icon={Building2} label={orgLabel(org)} open={isOpen(org)} onToggle={() => toggle(org)}
                isNew={pv?.org === org && org !== NO_ORG && !exists("org")} count={[...envs.values()].reduce((a, m) => a + [...m.values()].reduce((x, l) => x + l.length, 0), 0)}>
                {[...envs.entries()].sort(([a], [b]) => envSort(a, b)).map(([env, apps]) => (
                  <Row key={env} depth={1} icon={isOpen(`${org}/${env}`) ? FolderOpen : FolderClosed} label={env}
                    open={isOpen(`${org}/${env}`)} onToggle={() => toggle(`${org}/${env}`)} isNew={pv?.org === org && pv.env === env && !exists("env")}>
                    {[...apps.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([app, projects]) => (
                      <Row key={app} depth={2} icon={isOpen(`${org}/${env}/${app}`) ? FolderOpen : FolderClosed} label={app}
                        open={isOpen(`${org}/${env}/${app}`)} onToggle={() => toggle(`${org}/${env}/${app}`)}
                        isNew={pv?.org === org && pv.env === env && pv.app === app && !exists("app")}>
                        {projects.map((p) => {
                          const m = MODE[p.mode];
                          const body = (
                            <>
                              {p.mode === "preview" ? <Plus className="size-3.5 shrink-0 text-primary" aria-hidden /> : <span className="size-3.5 shrink-0" />}
                              <span className={cn("rounded px-1 text-[10px] font-bold", p.cloud === "gcp" ? "bg-[var(--series-1)]/15 text-[var(--series-1)]" : "bg-[var(--series-2)]/15 text-[var(--series-2)]")}>
                                {p.cloud === "gcp" ? "GCP" : "AZ"}
                              </span>
                              <span className={cn("truncate font-mono text-[13px]", p.mode === "preview" && "text-primary italic")}>{p.project_id}</span>
                              <span className={cn("ml-auto shrink-0 rounded-full border px-1.5 text-[11px]", m.cls)}>{m.label}</span>
                            </>
                          );
                          return (
                            <li key={`${p.cloud}:${p.project_id}`}>
                              {p.mode === "preview" ? (
                                <div className="rca-fade-up flex items-center gap-1.5 rounded-md border border-dashed border-primary/50 bg-primary/5 py-1 pr-2 text-sm" style={{ paddingLeft: 3 * 18 + 4 }}>{body}</div>
                              ) : (
                                <Link href={`/provision?mode=resource&target=${p.cloud}:${encodeURIComponent(p.project_id)}`}
                                  title="Raise a maintenance request for this project"
                                  className="flex items-center gap-1.5 rounded-md py-1 pr-2 text-sm hover:bg-muted" style={{ paddingLeft: 3 * 18 + 4 }}>{body}</Link>
                              )}
                            </li>
                          );
                        })}
                      </Row>
                    ))}
                  </Row>
                ))}
              </Row>
            ))}
          </ul>
        )}
      </div>
      <p className="border-t px-4 py-2 text-xs text-muted-foreground">Click a project to raise a maintenance request for it.</p>
    </div>
  );
}
