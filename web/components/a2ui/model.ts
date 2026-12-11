/* A2UI v0.8 client model: applies server messages to surfaces and keeps each
   surface's data model. Pure functions, so React state updates stay immutable. */
import type { A2Message, UserAction } from "@/lib/types";

export interface A2Component {
  id: string;
  weight?: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  component: Record<string, any>;
}

export interface A2Surface {
  id: string;
  comps: Record<string, A2Component>;
  data: Record<string, unknown>;
  root?: string;
}

export type Surfaces = Record<string, A2Surface>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type BoundValue = { path?: string; literalString?: string; literalNumber?: number; literalBoolean?: boolean } | any;

export function getPath(obj: unknown, path: string): unknown {
  if (!path || path === "/") return obj;
  let cur: unknown = obj;
  for (const p of path.split("/").filter(Boolean)) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

export function setPath<T extends Record<string, unknown>>(obj: T, path: string, val: unknown): T {
  const parts = path.split("/").filter(Boolean);
  if (!parts.length) return (val as T) ?? obj;
  const root = structuredClone(obj);
  let cur: Record<string, unknown> = root;
  for (const p of parts.slice(0, -1)) {
    if (typeof cur[p] !== "object" || cur[p] === null) cur[p] = {};
    cur = cur[p] as Record<string, unknown>;
  }
  cur[parts[parts.length - 1]] = val;
  return root;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function fromContents(contents: any[] | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const e of contents ?? []) {
    if (!e || typeof e.key !== "string") continue;
    if ("valueString" in e) out[e.key] = String(e.valueString);
    else if ("valueNumber" in e) out[e.key] = Number(e.valueNumber);
    else if ("valueBoolean" in e) out[e.key] = Boolean(e.valueBoolean);
    else if ("valueMap" in e) out[e.key] = fromContents(e.valueMap);
    else if ("valueArray" in e) out[e.key] = e.valueArray;
    else if ("value" in e) out[e.key] = e.value;
  }
  return out;
}

export const absPath = (path: string, ctx: string) => (path.startsWith("/") ? path : `${ctx}/${path}`);

export function resolve(s: A2Surface, bv: BoundValue, ctx = ""): unknown {
  if (bv == null) return undefined;
  if (typeof bv !== "object") return bv;
  if (typeof bv.path === "string") {
    const v = getPath(s.data, absPath(bv.path, ctx));
    if (v !== undefined) return v;
  }
  return bv.literalString ?? bv.literalNumber ?? bv.literalBoolean ?? bv.literalArray;
}

const KINDS = ["surfaceUpdate", "dataModelUpdate", "beginRendering", "deleteSurface"] as const;

/** Applies messages in order. Returns the new surfaces and any per-message errors. */
export function apply(surfaces: Surfaces, messages: A2Message[]): { surfaces: Surfaces; errors: string[] } {
  const next: Surfaces = { ...surfaces };
  const errors: string[] = [];
  for (const m of messages) {
    const kind = KINDS.find((k) => m && typeof m === "object" && k in m);
    if (!kind) {
      errors.push("Unknown A2UI message: " + Object.keys(m ?? {}).join(","));
      continue;
    }
    const b = m[kind] ?? {};
    const sid = String(b.surfaceId ?? "main");
    if (kind === "deleteSurface") {
      delete next[sid];
      continue;
    }
    const s: A2Surface = next[sid] ? { ...next[sid], comps: { ...next[sid].comps } } : { id: sid, comps: {}, data: {} };
    if (kind === "surfaceUpdate") {
      for (const c of b.components ?? []) if (c?.id && c.component && typeof c.component === "object") s.comps[String(c.id)] = c;
    } else if (kind === "dataModelUpdate") {
      const obj = fromContents(b.contents);
      const path = b.path || "/";
      const prev = getPath(s.data, path);
      const merged = prev && typeof prev === "object" ? { ...(prev as object), ...obj } : obj;
      s.data = path === "/" ? merged : setPath(s.data, path, merged);
    } else {
      s.root = String(b.root ?? "root");
    }
    next[sid] = s;
  }
  for (const s of Object.values(next)) if (!s.root && s.comps.root) s.root = "root";
  return { surfaces: next, errors };
}

export function buildAction(
  s: A2Surface,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  action: { name?: string; context?: any },
  compId: string,
  ctx: string,
): UserAction | null {
  if (!action?.name) return null;
  const context: Record<string, unknown> = {};
  if (Array.isArray(action.context)) {
    for (const c of action.context) context[c.key] = structuredClone(resolve(s, c.value, ctx) ?? null);
  } else if (action.context && typeof action.context === "object") {
    for (const [k, v] of Object.entries(action.context)) context[k] = structuredClone(resolve(s, v, ctx) ?? null);
  }
  return { name: String(action.name), surfaceId: s.id, sourceComponentId: compId, timestamp: new Date().toISOString(), context };
}
