"use client";

/* Renders one A2UI surface with shadcn/ui components: the A2UI standard catalog
   (Column, Row, List, Card, Text, Icon, Image, Divider, Button, TextField,
   CheckBox, Slider, MultipleChoice, DateTimeInput, Tabs) plus R-Cloud-AI's custom
   Code, Badge and Meter. */
import * as React from "react";
import {
  AlertTriangle, Banknote, Bolt, Check, CircleX, Cloud, Database, HardDrive, Info, Network, Plus, RefreshCw, Search, Server, ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import type { UserAction } from "@/lib/types";
import { absPath, buildAction, resolve, type A2Surface } from "./model";
import { CodeBlock } from "@/components/code-block";

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  check: Check, warning: AlertTriangle, error: CircleX, info: Info, cloud: Cloud, bolt: Bolt, money: Banknote, shield: ShieldCheck,
  add: Plus, refresh: RefreshCw, search: Search, server: Server, database: Database, storage: HardDrive, network: Network,
};

const TONE: Record<string, string> = {
  ok: "border-success/30 bg-success/10 text-success",
  warn: "border-ochre/40 bg-ochre/10 text-ochre",
  bad: "border-brick/40 bg-brick/10 text-brick",
  info: "border-primary/30 bg-primary/5 text-primary",
};

/** **bold** and `code` only; everything else stays text. */
function Rich({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("**") && p.endsWith("**") ? (
          <b key={i}>{p.slice(2, -2)}</b>
        ) : p.startsWith("`") && p.endsWith("`") ? (
          <code key={i} className="rounded bg-muted px-1 font-mono text-[0.9em]">{p.slice(1, -1)}</code>
        ) : (
          <React.Fragment key={i}>{p}</React.Fragment>
        ),
      )}
    </>
  );
}

interface Props {
  surface: A2Surface;
  busy?: boolean;
  onAction: (a: UserAction) => void;
  onChange: (surfaceId: string, path: string, value: unknown) => void;
}

export function A2SurfaceView({ surface, busy, onAction, onChange }: Props) {
  const s = surface;
  const R = (bv: unknown, ctx: string) => resolve(s, bv, ctx);

  const kids = (ch: unknown, ctx: string, depth: number): React.ReactNode[] => {
    if (!ch) return [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const c = (Array.isArray(ch) ? { explicitList: ch } : ch) as any;
    if (c.explicitList) return c.explicitList.map((id: string) => build(id, ctx, depth + 1));
    if (c.template) {
      const base = absPath(c.template.dataBinding, ctx);
      const arr = resolve(s, { path: base }, "");
      if (!arr || typeof arr !== "object") return [];
      return Object.keys(arr).map((k) => build(c.template.componentId, `${base}/${k}`, depth + 1, k));
    }
    return [];
  };

  const build = (id: string, ctx: string, depth: number, key?: string): React.ReactNode => {
    const k = key ? `${id}:${key}` : id + ctx;
    if (depth > 40) return null;
    const c = s.comps[id];
    if (!c) return <p key={k} className="text-sm text-brick">Missing component: {id}</p>;
    const type = Object.keys(c.component)[0];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p: any = c.component[type] ?? {};
    const style = c.weight ? { flex: c.weight } : undefined;
    const set = (bv: { path?: string } | undefined, v: unknown) => bv?.path && onChange(s.id, absPath(bv.path, ctx), v);
    const fid = `a2-${s.id}-${id}${ctx.replace(/\W/g, "-")}`;
    const label = (bv: unknown) => {
      const t = R(bv, ctx);
      return t == null ? null : <span className="mb-1 block text-[13px] font-medium text-muted-foreground">{String(t)}</span>;
    };

    switch (type) {
      case "Column":
      case "Row":
      case "List": {
        const row = type === "Row" || (type === "List" && p.direction === "horizontal");
        return (
          <div key={k} style={style} className={cn("flex gap-3", row ? "flex-row flex-wrap items-center" : "flex-col",
            p.distribution === "spaceBetween" && "justify-between", p.distribution === "end" && "justify-end", p.distribution === "center" && "justify-center",
            p.alignment === "start" && "items-start", p.alignment === "end" && "items-end")}>
            {kids(p.children, ctx, depth)}
          </div>
        );
      }
      case "Card":
        return (
          <Card key={k} style={style} className="bg-muted/40">
            <CardContent className="flex flex-col gap-3">
              {p.child ? build(p.child, ctx, depth + 1) : null}
              {kids(p.children, ctx, depth)}
            </CardContent>
          </Card>
        );
      case "Divider":
        return <Separator key={k} orientation={p.axis === "vertical" ? "vertical" : "horizontal"} />;
      case "Text": {
        const t = String(R(p.text, ctx) ?? "");
        const hint = p.usageHint ?? "body";
        const cls = hint === "h1" || hint === "h2" || hint === "h3" ? "font-heading text-xl font-bold tracking-tight"
          : hint === "h4" || hint === "h5" ? "text-base font-bold" : hint === "caption" ? "text-sm text-muted-foreground" : "text-[15px]";
        return <p key={k} style={style} className={cls}><Rich text={t} /></p>;
      }
      case "Icon": {
        const name = typeof p.name === "string" ? p.name : String(R(p.name, ctx) ?? "info");
        const I = ICONS[name] ?? Info;
        return <I key={k} className="size-6 shrink-0" />;
      }
      case "Image": {
        const u = String(R(p.url, ctx) ?? "");
        // Only https and data: images; never markup from the agent.
        // eslint-disable-next-line @next/next/no-img-element
        return u.startsWith("https://") || u.startsWith("data:image/") ? <img key={k} src={u} alt="" className="max-w-full rounded" /> : null;
      }
      case "Button": {
        const child = p.child && s.comps[p.child]?.component?.Text ? String(R(s.comps[p.child].component.Text.text, ctx) ?? "") : null;
        return (
          <Button key={k} type="button" disabled={busy} variant={p.primary ? "default" : "outline"} size="lg"
            className="h-10 px-4 text-left whitespace-normal"
            onClick={() => { const a = buildAction(s, p.action, id, ctx); if (a) onAction(a); }}>
            {child ?? (p.child ? build(p.child, ctx, depth + 1) : "OK")}
          </Button>
        );
      }
      case "TextField": {
        const v = R(p.text, ctx);
        const t = p.textFieldType ?? "shortText";
        const common = {
          id: fid, disabled: busy, value: v == null ? "" : String(v),
          className: "text-base",
        };
        return (
          <label key={k} htmlFor={fid} className="block" style={style}>
            {label(p.label)}
            {t === "longText" ? (
              <Textarea {...common} onChange={(e) => set(p.text, e.target.value)} />
            ) : (
              <Input {...common} className="h-10 text-base" type={t === "number" ? "number" : t === "obscured" ? "password" : t === "date" ? "date" : "text"}
                onChange={(e) => set(p.text, t === "number" ? (e.target.value === "" ? "" : Number(e.target.value)) : e.target.value)} />
            )}
          </label>
        );
      }
      case "DateTimeInput": {
        const v = R(p.value, ctx);
        return (
          <Input key={k} id={fid} disabled={busy} className="h-10" type={p.enableDate && p.enableTime ? "datetime-local" : p.enableTime ? "time" : "date"}
            value={v == null ? "" : String(v)} onChange={(e) => set(p.value, e.target.value)} />
        );
      }
      case "CheckBox":
        return (
          <label key={k} className="flex items-center gap-3 text-[15px]">
            <Switch checked={Boolean(R(p.value, ctx))} disabled={busy} onCheckedChange={(v: boolean) => set(p.value, v)} />
            {String(R(p.label, ctx) ?? "")}
          </label>
        );
      case "Slider": {
        const v = Number(R(p.value, ctx) ?? p.minValue ?? 0);
        return (
          <div key={k} style={style}>
            {label(p.label)}
            <div className="flex items-center gap-4">
              <Slider className="flex-1" min={p.minValue ?? 0} max={p.maxValue ?? 100} step={p.step ?? 1} value={[v]} disabled={busy}
                onValueChange={(val: number | readonly number[]) => set(p.value, Array.isArray(val) ? val[0] : val)} aria-label={String(R(p.label, ctx) ?? "Value")} />
              <output className="min-w-[2ch] text-right text-xl font-bold tabular-nums">{v}</output>
            </div>
          </div>
        );
      }
      case "MultipleChoice": {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const opts = (p.options ?? []).map((o: any) => ({ label: String(R(o.label, ctx) ?? o.value), value: String(o.value) }));
        const max = p.maxAllowedSelections ?? 1;
        const raw = R(p.selections, ctx);
        const isArr = Array.isArray(raw);
        const sel = isArr ? (raw as unknown[]).map(String) : raw == null || raw === "" ? [] : [String(raw)];
        const pick = (v: string) => {
          let next = max === 1 ? [v] : sel.includes(v) ? sel.filter((x) => x !== v) : [...sel, v].slice(-max);
          if (max === 1 && sel[0] === v) next = [v];
          set(p.selections, max === 1 && !isArr ? next[0] : next);
        };
        return (
          <div key={k} style={style}>
            {label(p.label)}
            <div role={max === 1 ? "radiogroup" : "group"} className="flex flex-wrap gap-1.5">
              {opts.map((o: { label: string; value: string }) => (
                <button key={o.value} type="button" disabled={busy} aria-pressed={sel.includes(o.value)} onClick={() => pick(o.value)}
                  className="min-h-9 rounded-md border border-border bg-card px-3 py-1.5 font-mono text-[13px] transition-colors hover:border-primary aria-pressed:border-primary aria-pressed:bg-foreground aria-pressed:text-background disabled:opacity-50">
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        );
      }
      case "Tabs":
        return <A2Tabs key={k} items={(p.tabItems ?? []).map((t: { title: unknown; child: string }) => ({ title: String(R(t.title, ctx) ?? ""), node: build(t.child, ctx, depth + 1) }))} />;
      case "Modal":
        return (
          <details key={k} className="rounded-md border p-3">
            <summary className="cursor-pointer">{build(p.entryPointChild, ctx, depth + 1)}</summary>
            <div className="mt-3">{build(p.contentChild, ctx, depth + 1)}</div>
          </details>
        );
      case "Code":
        return <CodeBlock key={k} code={String(R(p.text, ctx) ?? "")} />;
      case "Badge": {
        const tone = String(R(p.tone, ctx) ?? "info");
        return (
          <span key={k} className={cn("inline-block self-start rounded-md border px-2.5 py-1 text-sm", TONE[tone] ?? TONE.info)}>
            {String(R(p.text, ctx) ?? "")}
          </span>
        );
      }
      case "Meter": {
        const v = Math.max(0, Math.min(100, Number(R(p.value, ctx)) || 0));
        return (
          <div key={k} className="grid grid-cols-[minmax(0,10em)_minmax(0,1fr)_auto] items-center gap-3 text-sm">
            <span className="text-muted-foreground">{String(R(p.label, ctx) ?? "")}</span>
            <span className="h-2.5 border bg-card"><i className={cn("block h-full", v >= 90 ? "bg-brick" : v >= 75 ? "bg-ochre" : "bg-primary")} style={{ width: `${v}%` }} /></span>
            <span className="tabular-nums">{Math.round(v)}%</span>
          </div>
        );
      }
      default:
        return <p key={k} className="text-sm text-brick">Unsupported component: {type}</p>;
    }
  };

  if (!s.root) return null;
  return <div className={cn("flex flex-col gap-3", busy && "opacity-60")} data-surface={s.id}>{build(s.root, "", 0)}</div>;
}

function A2Tabs({ items }: { items: { title: string; node: React.ReactNode }[] }) {
  const [i, setI] = React.useState(0);
  return (
    <div>
      <div role="tablist" className="flex gap-1 border-b">
        {items.map((t, j) => (
          <button key={j} role="tab" aria-selected={i === j} onClick={() => setI(j)}
            className="border-b-2 border-transparent px-3 py-2 aria-selected:border-primary aria-selected:text-primary aria-selected:font-bold">{t.title}</button>
        ))}
      </div>
      <div className="pt-3">{items[i]?.node}</div>
    </div>
  );
}
