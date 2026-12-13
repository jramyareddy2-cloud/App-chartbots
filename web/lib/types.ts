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

export interface ProjectApi {
  id: string;
  label: string;
  default: boolean;
  billing: boolean;
  required?: boolean;
}

export interface ProjectOptions {
  steps: Record<Cloud, { id: string; label: string }[]>;
  apis: Record<Cloud, ProjectApi[]>;
  regions: Record<Cloud, string[]>;
  live: Record<Cloud, boolean>;
  connected: Record<Cloud, boolean>;
  server_live: Record<Cloud, boolean>;
  gcp_parent: string | null;
}

export interface CloudSignIn { configured: boolean; connected: boolean; who: string | null; exp: number | null; shared?: boolean; }
export interface SharedCloud { cloud?: Cloud; configured: boolean; connected: boolean; who: string | null; by: string | null; at: number | null; admin: boolean; can_use: boolean; }

export interface ProjectSpec {
  cloud: Cloud;
  project_id: string;
  display_name: string;
  region: string;
  apis: string[];
  identity: string;
  network: boolean;
  cidr: string;
  env: string;
  owner: string;
  org: string;
  app: string;
  org_id: string;
}

export interface ProjectNode {
  cloud: Cloud;
  org: string;
  env: string;
  app: string;
  project_id: string;
  name: string;
  region: string;
  mode: "live" | "dry" | "sample" | "preview";
  ts: number;
}

/** A request to delete a real project or resource group; an administrator approves it. */
export interface AccessRequest { id: string; email: string; wants: string[]; note: string; at: number; status: string; }

export interface Entitlement {
  email: string;
  /** Your own pending access request, if any (from /api/entitlements/me). */
  request?: AccessRequest | null;
  orgs: { id: string; name: string }[];
  /** Administrators only: every organization granted to anyone. */
  known_orgs?: { id: string; name: string }[];
  no_org: boolean;
  azure: boolean;
  updated_by?: string;
  updated_at?: number;
}

export interface DeleteRequest {
  id: string;
  cloud: Cloud;
  project_id: string;
  reason: string;
  requested_by: string;
  requested_at: number;
  status: "pending" | "deleted" | "rejected" | "failed";
  decided_by?: string;
  decided_at?: number;
  message?: string;
}

/** One project made with New project, for the Activity page. */
export interface ProjectLogEntry {
  ts: number;
  cloud: Cloud;
  project_id: string;
  name: string;
  org: string;
  org_id?: string;
  env: string;
  app: string;
  region: string;
  mode: "live" | "dry";
  parent?: string | null;
  number?: string | null;
  identity?: string;
  user: string;
  /** The Google account the Live run used. */
  google?: string;
  microsoft?: string;
  deleted_at?: number;
  deleted_by?: string;
}

export type StepStatus = "wait" | "run" | "pending" | "done" | "warn" | "failed" | "skipped";

export interface StepResult {
  status: StepStatus;
  summary: string;
  details: [string, string][];
  ctx: Record<string, unknown>;
  commands?: string;
  rest?: string;
  terraform?: string;
  cost?: { items: { item: string; monthly: number; note: string }[]; total: number; later: string[]; basis: string };
}

export interface ProjectReport {
  report: A2Message[];
  remediation: A2Message[];
  passes: number;
  warns: number;
  by: "claude" | "rules";
  note: string | null;
}

/** Where "Add a resource" plans: null is the sample estate. */
export interface Target {
  cloud: Cloud;
  id: string;
}

export interface TargetInfo extends Target {
  label: string;
  detail: string;
  managed: boolean;
}

export interface TargetCheck {
  label: string;
  status: "pass" | "fail" | "unknown";
  detail: string;
  fix: string;
}

export interface TargetPlan {
  target: Target;
  spec: Spec;
  live: boolean;
  checks: TargetCheck[];
  ready: boolean;
  blockers: number;
  monthly: number;
  cli: string;
  terraform: string;
  stop: string;
}
