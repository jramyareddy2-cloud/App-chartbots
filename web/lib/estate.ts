import type { Resource } from "./types";

export const CLOUD_LABEL = { gcp: "Google Cloud", azure: "Azure" } as const;
export const SCOPE = { gcp: "Project lumen-retail-prod", azure: "Resource group rg-r-cloud-ai" } as const;
export const STATUS_LABEL: Record<string, string> = {
  healthy: "Healthy",
  degraded: "Degraded",
  failing: "Failing",
  provisioning: "Provisioning",
  failed: "Failed",
};

export const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");

export function ago(ts: number) {
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
}

/** Deterministic metric series, seeded by resource id, bent upwards for unhealthy resources. */
export function series(r: Resource, n: number, base: number, spread: number) {
  let seed = [...r.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 2147483647, 7) || 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: n }, (_, i) => {
    let v = base + (rnd() - 0.5) * spread;
    if (r.status === "failing" && i > n * 0.75) v += spread * 3 * ((i - n * 0.75) / (n * 0.25));
    if (r.status === "degraded" && i > n * 0.6) v += spread * 1.2 * ((i - n * 0.6) / (n * 0.4));
    return r.status === "failed" ? 0 : Math.max(0, v);
  });
}

const BASE_P95: Record<string, number> = { vm: 120, k8s: 180, sql: 12, storage: 60, serverless: 140, network: 2 };

export function slo(r: Resource) {
  const target = r.env === "prod" ? 99.9 : 99.5;
  const avail = ({ healthy: 99.97, degraded: 99.82, failing: 99.41, provisioning: 100, failed: 0 } as const)[r.status] ?? 99.9;
  const used = Math.min(1, Math.max(0, (100 - avail) / (100 - target)));
  const mult = r.status === "failing" ? 4.2 : r.status === "degraded" ? 1.9 : 1;
  const base = series(r, 1, BASE_P95[r.kind] ?? 100, 30)[0];
  return { target, avail, used, p95: Math.round(base * mult), base };
}
