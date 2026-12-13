import type { AccessRequest, A2Message, Catalog, Cloud, CloudSignIn, SharedCloud, EstateEvent, Health, DeleteRequest, Entitlement, ProjectLogEntry, ProjectNode, ProjectOptions, ProjectReport, ProjectSpec, Resource, RunbookState, Spec, StepResult, Target, TargetInfo, TargetPlan, UserAction } from "./types";

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    let detail = res.statusText;
    try {
      detail = (await res.json()).detail ?? detail;
    } catch {}
    throw new Error(String(detail));
  }
  return res.json() as Promise<T>;
}

const post = <T,>(path: string, body: unknown) => call<T>(path, { method: "POST", body: JSON.stringify(body) });

export const api = {
  health: () => call<Health>("/api/health"),
  catalog: () => call<Catalog>("/api/catalog"),
  estate: () => call<{ resources: Resource[]; events: EstateEvent[] }>("/api/estate"),
  reset: () => post<{ ok: boolean }>("/api/estate/reset", {}),
  decommission: (id: string) => call<{ ok: boolean }>(`/api/resources/${encodeURIComponent(id)}`, { method: "DELETE" }),
  inject: (id: string, rb: string) => post<{ ok: boolean }>(`/api/resources/${encodeURIComponent(id)}/inject`, { rb }),
  iac: (spec: Spec) => post<{ cli: string; terraform: string }>("/api/iac", spec),
  estimate: (spec: Spec, target: Target | null = null) =>
    post<{ est: string; quota: string; tone: string; cli: string; terraform: string }>("/api/agent/estimate", { ...spec, target }),
  agentTurn: (message: string, history: { role: string; content: string }[], target: Target | null = null, useClaude = false) =>
    post<{ mode: "claude" | "local"; say: string; note?: string; messages: A2Message[] }>("/api/agent/turn", { message, history, target, use_claude: useClaude }),
  targets: (token?: string) =>
    call<{ targets: TargetInfo[]; errors: Record<string, string>; can_list: Record<string, boolean>; authorized: boolean }>("/api/targets", {
      headers: token ? { "x-operator-token": token } : {},
    }),
  targetPlan: (spec: Spec, target: Target, token?: string) =>
    call<TargetPlan>("/api/targets/plan", {
      method: "POST",
      body: JSON.stringify({ spec, target }),
      headers: token ? { "x-operator-token": token } : {},
    }),
  runbookStart: (res_id: string) => post<{ state: RunbookState; messages: A2Message[] }>("/api/runbooks/start", { res_id }),
  runbookAct: (state: RunbookState, action: UserAction | { name: string; context?: Record<string, unknown> }) =>
    post<{ state: RunbookState; messages: A2Message[]; error: string | null }>("/api/runbooks/act", { state, action }),
  projectOptions: () => call<ProjectOptions>("/api/projects/options"),
  gcpOrgs: () => call<{ signed_in: boolean; orgs: { id: string; name: string }[]; error?: string }>("/api/projects/orgs"),
  cloudStatus: () => call<Record<Cloud, CloudSignIn>>("/auth/cloud/status"),
  sharedCloud: (cloud: Cloud = "gcp") => call<SharedCloud>(`/auth/cloud/shared?cloud=${cloud}`),
  sharedCloudUse: (cloud: Cloud = "gcp") => call<{ ok: boolean; who: string }>("/auth/cloud/shared", { method: "POST", body: JSON.stringify({ action: "use", cloud }), headers: { "content-type": "application/json" } }),
  sharedCloudDisconnect: (cloud: Cloud = "gcp") => call<{ ok: boolean }>("/auth/cloud/shared", { method: "POST", body: JSON.stringify({ action: "disconnect", cloud }), headers: { "content-type": "application/json" } }),
  cloudSignOut: (cloud: Cloud) => call<{ ok: boolean }>("/auth/cloud/status", { method: "POST", body: JSON.stringify({ cloud }), headers: { "content-type": "application/json" } }),
  projectNameCheck: (cloud: Cloud, name: string) =>
    post<{ name: string; taken: boolean; suggestion: string | null; checked_cloud: boolean }>("/api/projects/name-check", { cloud, name }),
  projectTree: () => call<{ projects: ProjectNode[] }>("/api/projects/tree"),
  projectLog: () => call<{ log: ProjectLogEntry[] }>("/api/projects/log"),
  myEntitlements: () => call<Entitlement & { admin: boolean; any: boolean }>("/api/entitlements/me"),
  entitlements: () => call<{ entitlements: Record<string, Entitlement> }>("/api/entitlements"),
  requestAccess: (wants: string[], note = "") => post<AccessRequest>("/api/entitlements/request", { wants, note }),
  accessRequests: () => call<{ requests: AccessRequest[] }>("/api/entitlements/requests"),
  dismissAccessRequest: (id: string) => post<AccessRequest>(`/api/entitlements/requests/${id}/dismiss`, {}),
  setEntitlement: (e: Pick<Entitlement, "email" | "orgs" | "no_org" | "azure">) =>
    call<Entitlement>("/api/entitlements", { method: "PUT", body: JSON.stringify(e), headers: { "content-type": "application/json" } }),
  deleteRequests: () => call<{ requests: DeleteRequest[]; admin: boolean }>("/api/projects/delete-requests"),
  requestDelete: (cloud: Cloud, project_id: string, reason = "") => post<DeleteRequest>("/api/projects/delete-requests", { cloud, project_id, reason }),
  decideDelete: (id: string, action: "approve" | "reject") => post<DeleteRequest>(`/api/projects/delete-requests/${id}`, { action }),
  projectValidate: (spec: ProjectSpec) => post<{ spec: ProjectSpec }>("/api/projects/validate", { spec, ctx: {} }),
  projectStep: (spec: ProjectSpec, step: string, ctx: Record<string, unknown>, mode: "dry" | "live", token?: string) =>
    call<StepResult>("/api/projects/step", {
      method: "POST",
      body: JSON.stringify({ spec, step, ctx, mode }),
      headers: token ? { "x-operator-token": token } : {},
    }),
  projectReport: (spec: ProjectSpec, ctx: Record<string, unknown>, ai = false) => post<ProjectReport>("/api/projects/report", { spec, ctx, ai }),
  projectDelete: (spec: ProjectSpec, token: string) =>
    call<{ ok: boolean; message: string }>("/api/projects/delete", {
      method: "POST",
      body: JSON.stringify({ spec, ctx: {} }),
      headers: { "x-operator-token": token },
    }),
  diagnose: (state: RunbookState) =>
    post<{ say: string; messages: A2Message[] }>("/api/runbooks/diagnose", { state, action: { name: "diagnose" } }),

  /** Streams provisioning stages (NDJSON) and resolves with the final result. */
  async provision(
    spec: Spec,
    onStage: (i: number, state: string, detail: string) => void,
  ): Promise<{ ok: boolean; errors?: string[]; quota?: boolean; res?: Resource; cli?: string; terraform?: string }> {
    const res = await fetch("/api/provision", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(spec),
    });
    if (!res.ok || !res.body) throw new Error(`Provisioning request failed (${res.status})`);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (value) buf += decoder.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        const ev = JSON.parse(line);
        if (ev.result) return ev.result;
        onStage(ev.stage, ev.state, ev.detail ?? "");
      }
      if (done) break;
    }
    if (buf.trim()) {
      const ev = JSON.parse(buf);
      if (ev.result) return ev.result;
    }
    throw new Error("Provisioning stream ended without a result");
  },
};
