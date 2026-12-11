export type Cloud = "gcp" | "azure";
export type Status = "healthy" | "degraded" | "failing" | "provisioning" | "failed";

export interface Incident {
  rb: string;
  opened: number;
  need?: number;
  used?: number;
  limit?: number;
}

export interface Resource {
  id: string;
  cloud: Cloud;
  kind: string;
  name: string;
  region: string;
  size: string;
  count: number;
  env: "prod" | "staging" | "dev";
  status: Status;
  created: number;
  incident?: Incident;
  cost: number;
  label: string;
  inject: { id: string; title: string; sev: string }[];
}

export interface EstateEvent {
  id: string;
  ts: number;
  kind: "ok" | "fail" | "info";
  text: string;
  mttr?: number;
  res?: string;
}

export interface Health {
  ok: boolean;
  claude: boolean;
  model: string;
  persistent_store: boolean;
}

export interface RunbookInfo {
  title: string;
  sev: string;
  cloud: Cloud | "any";
  kinds: string[];
  steps: string[];
}

export interface Catalog {
  catalog: Record<Cloud, { label: string; regions: string[]; quota: Record<string, number> }>;
  runbooks: Record<string, RunbookInfo>;
}

export interface Spec {
  cloud: Cloud;
  kind: string;
  name: string;
  region: string;
  size: string;
  count: number;
  env: string;
}

/** One A2UI v0.8 server-to-client message: surfaceUpdate, dataModelUpdate, beginRendering or deleteSurface. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type A2Message = Record<string, any>;

export interface UserAction {
  name: string;
  surfaceId: string;
  sourceComponentId: string;
  timestamp: string;
  context: Record<string, unknown>;
}

export interface RunbookState {
  rb: string;
  res_id: string;
  i: number;
  ran: boolean;
  choice: string;
  done: boolean;
  started: number;
  log: { ts: number; text: string }[];
}
