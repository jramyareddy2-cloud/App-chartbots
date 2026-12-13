"""R-Cloud-AI API: estate, live provisioning agent (Google ADK + Claude), provisioning
pipeline, and scripted troubleshooting (LangGraph)."""
from __future__ import annotations

from dotenv import load_dotenv

load_dotenv()  # api/.env for local runs; real environment variables win

import hmac
import secrets
import json
import re
import time
import uuid
import os
from typing import Any

from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from . import a2ui as A
from . import agent, projects, provision, targets, troubleshoot_graph as tg
from .catalog import CLOUDS, KINDS, catalog_json, cost
from .iac import cli, terraform
from .runbooks import DEFS, injectable
from .store import store

app = FastAPI(title="R-Cloud-AI API", version="1.0.0")
app.add_middleware(CORSMiddleware, allow_origins=os.getenv("CORS_ORIGINS", "http://localhost:3000").split(","),
                   allow_methods=["*"], allow_headers=["*"])


@app.middleware("http")
async def require_site_key(request, call_next):
    """With API_SHARED_KEY set, only the signed-in website (which adds x-rca-key) can call /api.
    /api/health stays open so uptime checks work; it returns no estate data."""
    want = os.getenv("API_SHARED_KEY", "")
    path = request.url.path
    if want and path.startswith("/api/") and path != "/api/health" and request.method != "OPTIONS":
        got = request.headers.get("x-rca-key", "")
        if not hmac.compare_digest(got.encode(), want.encode()):
            return JSONResponse({"detail": "Not authorized."}, status_code=401)
    # Cloud tokens from the person's own sign-in, forwarded by the website. Only trusted when the
    # site key matched (or no key is configured, as in local development).
    projects.USER.set({"gcp": request.headers.get("x-cloud-gcp") or None,
                       "azure": request.headers.get("x-cloud-azure") or None,
                       "email": (request.headers.get("x-rca-user") or "").strip().lower()[:120] or None,
                       "google": (request.headers.get("x-cloud-gcp-who") or "").strip()[:160] or None,
                       "microsoft": (request.headers.get("x-cloud-azure-who") or "").strip()[:160] or None,
                       "owner": (request.headers.get("x-rca-owner") or "").strip().lower()[:120] or None,
                       "admin": request.headers.get("x-rca-admin") == "1"})
    return await call_next(request)


class Turn(BaseModel):
    role: str
    content: str


class AgentTurn(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    history: list[Turn] = []
    target: dict[str, Any] | None = None
    use_claude: bool = True  # False: the built-in planner answers and Claude is not called


class Spec(BaseModel):
    cloud: str
    kind: str
    name: str
    region: str
    size: str
    count: int = 1
    env: str = "dev"
    target: dict[str, Any] | None = None


class Inject(BaseModel):
    rb: str


class RBStart(BaseModel):
    res_id: str


class RBAct(BaseModel):
    state: dict[str, Any]
    action: dict[str, Any]


@app.get("/api/health")
async def health() -> dict:
    return {"ok": True, "claude": agent.configured(), "model": agent.MODEL, "persistent_store": store.persistent}


@app.get("/api/catalog")
async def catalog() -> dict:
    return {"catalog": catalog_json(),
            "runbooks": {k: {"title": d["title"], "sev": d["sev"], "cloud": d["cloud"], "kinds": d["kinds"], "steps": [s["title"] for s in d["steps"]]}
                         for k, d in DEFS.items()}}


@app.get("/api/estate")
async def estate() -> dict:
    res = await store.resources()
    for r in res:
        r["cost"] = cost(r)
        r["label"] = KINDS[r["cloud"]][r["kind"]]["label"]
        r["inject"] = [] if r.get("incident") else injectable(r)
    return {"resources": res, "events": (await store.events())[:60]}


@app.post("/api/estate/reset")
async def reset() -> dict:
    await store.reset()
    return {"ok": True}


@app.delete("/api/resources/{rid}")
async def decommission(rid: str) -> dict:
    r = await store.get(rid)
    if not r:
        raise HTTPException(404, "No such resource")
    await store.remove(rid)
    await store.event("info", f'Decommissioned {r["name"]} ({CLOUDS[r["cloud"]]["label"]})')
    return {"ok": True}


@app.post("/api/resources/{rid}/inject")
async def inject(rid: str, body: Inject) -> dict:
    r = await store.get(rid)
    if not r or body.rb not in {i["id"] for i in injectable(r)}:
        raise HTTPException(400, "That fault does not apply to this resource")
    d = DEFS[body.rb]
    await store.patch(rid, {"status": d["status"], "incident": {"rb": body.rb, "opened": time.time_ns() // 1_000_000}})
    await store.event("fail", f'Fault injected on {r["name"]}: {d["title"]} ({d["sev"]})', res=rid)
    return {"ok": True}


@app.post("/api/iac")
async def iac(spec: Spec) -> dict:
    s = spec.model_dump()
    return {"cli": cli(s), "terraform": terraform(s)}


def _target(raw: Any) -> dict | None:
    try:
        return targets.parse(raw)
    except targets.TargetError as e:
        raise HTTPException(422, str(e))


@app.post("/api/agent/turn")
async def agent_turn(body: AgentTurn) -> dict:
    """One turn of the live provisioning agent. Returns A2UI messages for surface 'provision'."""
    res = await store.resources()
    tgt = _target(body.target)
    fallback_note = None
    if not body.use_claude:
        pass
    elif agent.configured():
        try:
            return {"mode": "claude", **await agent.turn(body.message, [t.model_dump() for t in body.history], res, tgt)}
        except agent.AgentError as e:
            fallback_note = f"The Advanced planner could not answer ({e}). The built-in planner answered instead."
        except Exception as e:  # noqa: BLE001 - surface any SDK/ADK failure, then fall back
            fallback_note = f"The Advanced planner could not answer ({type(e).__name__}). The built-in planner answered instead."
    else:
        fallback_note = "The Advanced planner is not set up on the server, so the built-in planner answered."
    pool = [] if tgt else res
    if provision.wants_api_list(body.message, tgt):
        cloud = provision.guess_cloud(body.message, tgt)
        n = len(provision.APIS[cloud])
        return {"mode": "local", "note": fallback_note,
                "say": f'Here are the {n} {"APIs" if cloud == "gcp" else "resource providers"} I can plan for. Press Enable on one, or ask for several.',
                "messages": A.api_list_surface(cloud, tgt)}
    p = provision.local_plan(body.message, pool, tgt)
    return {"mode": "local", "note": fallback_note, "say": f'Plan for {p["spec"]["name"]} is ready. Edit anything, then press {"Write Terraform" if tgt else "Provision"}.',
            "messages": A.plan_surface(p["spec"], p["why"], p["suggestions"], pool, target=tgt)}


@app.post("/api/agent/estimate")
async def estimate(spec: Spec) -> dict:
    s = spec.model_dump()
    tgt = _target(s.pop("target", None))
    return {**A.estimate(s, await store.resources(), tgt), "cli": cli(s, tgt), "terraform": terraform(s, tgt)}


@app.post("/api/provision")
async def provision_stream(spec: Spec) -> StreamingResponse:
    async def gen():
        if spec.target:  # real targets are plan-only; never run the pipeline for them
            yield json.dumps({"result": {"ok": False, "errors": ["Real projects are plan-only: use Write Terraform."]}}) + "\n"
            return
        if str(spec.kind).lower() == "apis":
            yield json.dumps({"result": {"ok": False, "errors": ["Turning on APIs needs a real project: pick one as the Target project, then use Write Terraform."]}}) + "\n"
            return
        async for ev in provision.run(spec.model_dump(exclude={"target"})):
            yield json.dumps(ev) + "\n"
    return StreamingResponse(gen(), media_type="application/x-ndjson")


@app.post("/api/runbooks/start")
async def rb_start(body: RBStart) -> dict:
    state = await tg.start(body.res_id)
    if not state:
        raise HTTPException(400, "That resource has no open incident with a runbook")
    return {"state": tg.public(state), "messages": state["messages"]}


@app.post("/api/runbooks/act")
async def rb_act(body: RBAct) -> dict:
    if body.state.get("rb") not in DEFS:
        raise HTTPException(400, "Unknown runbook")
    state = await tg.act(body.state, body.action)
    return {"state": tg.public(state), "messages": state.get("messages", []), "error": state.get("error") or None}


@app.post("/api/runbooks/diagnose")
async def rb_diagnose(body: RBAct) -> dict:
    state = body.state
    r = await store.get(state.get("res_id", ""))
    if not r:
        raise HTTPException(404, "No such resource")
    if not agent.configured():
        raise HTTPException(503, "The Advanced AI is not set up on the server.")
    d = DEFS.get(state.get("rb") or (r.get("incident") or {}).get("rb", ""))
    ctx = {"resource": {k: r[k] for k in ("cloud", "kind", "name", "region", "size", "count", "env", "status")},
           "incident": d["title"] if d else None, "severity": d["sev"] if d else None, "symptom": d["symptom"](r) if d else None,
           "steps_completed": [s["title"] for s in (d["steps"] if d else [])][: state.get("i", 0) + (1 if state.get("ran") else 0)],
           "chosen_fix": state.get("choice"), "log": state.get("log", [])}
    try:
        return await agent.diagnose(ctx)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"The Advanced AI could not review this incident ({type(e).__name__})") from e


# ---------------------------------------------------------------- blank projects (zero cost)

class ProjectStep(BaseModel):
    spec: dict[str, Any]
    step: str
    ctx: dict[str, Any] = {}
    mode: str = "dry"


class ProjectReport(BaseModel):
    spec: dict[str, Any]
    ctx: dict[str, Any] = {}
    ai: bool = False  # Claude writes the summary only when asked: project runs make no paid calls by default


def _spec(raw: dict) -> dict:
    try:
        return projects.normalize(raw)
    except projects.SpecError as e:
        raise HTTPException(422, str(e))


async def _live_ok(cloud: str, token: str | None) -> None:
    if projects.user_token(cloud):
        if cloud == "azure":
            try:
                await projects.resolve_azure_sub()
            except projects.CloudError as e:
                raise HTTPException(401, f"Your Microsoft sign-in did not work ({e}). Sign in again.")
        return
    if not projects.options()["server_live"][cloud]:
        raise HTTPException(403, "Sign in to this cloud first: choose Live and complete the sign-in window.")
    if not projects.check_token(token):
        raise HTTPException(401, "Wrong operator passcode.")


@app.get("/api/projects/options")
async def project_options() -> dict:
    return projects.options()


@app.get("/api/projects/orgs")
async def project_orgs() -> dict:
    """Google Cloud organizations the signed-in account can see (Live sign-in only; never the server's own credentials)."""
    if not projects.user_token("gcp"):
        return {"signed_in": False, "orgs": []}
    try:
        r = await projects._gcp("POST", "https://cloudresourcemanager.googleapis.com/v3/organizations:search", {"pageSize": 50})
    except projects.CloudError as e:
        return {"signed_in": True, "orgs": [], "error": str(e)}
    orgs = [{"id": o["name"].split("/", 1)[1], "name": o.get("displayName") or o["name"], "state": o.get("state")}
            for o in r.get("organizations", []) if o.get("name", "").startswith("organizations/")]
    return {"signed_in": True, "orgs": [o for o in orgs if o["state"] in (None, "ACTIVE")]}


@app.get("/api/projects/log")
async def project_log() -> dict:
    return {"log": (await store.project_log())[:100]}


@app.get("/api/projects/tree")
async def project_tree() -> dict:
    return {"projects": await store.projects()}


class NameCheck(BaseModel):
    cloud: str = Field(pattern="^(gcp|azure)$")
    name: str = Field(min_length=1, max_length=80)


@app.post("/api/projects/name-check")
async def project_name_check(body: NameCheck) -> dict:
    """Whether a project or resource group name is already used, with the next free name."""
    return await projects.name_check(body.cloud, body.name)


@app.post("/api/projects/validate")
async def project_validate(body: ProjectReport) -> dict:
    s = _spec(body.spec)
    return {"spec": s, "commands": {k: projects.commands(s, k) for k in ("create", "read", "apis", "identity", "network")}}


@app.post("/api/projects/step")
async def project_step(body: ProjectStep, x_operator_token: str | None = Header(default=None)) -> dict:
    s = _spec(body.spec)
    if body.step not in {i for i, _ in projects.STEPS[s["cloud"]]} - {"report", "remediation"}:
        raise HTTPException(400, "Unknown step")
    live = body.mode == "live"
    if live:
        await _entitled(s)
        await _live_ok(s["cloud"], x_operator_token)
    return await projects.run_step(s, body.step, body.ctx, live)


@app.post("/api/projects/report")
async def project_report(body: ProjectReport) -> dict:
    s = _spec(body.spec)
    summary, note = None, None
    if body.ai and agent.configured():
        try:
            summary = await agent.summarize_report(s, projects.findings(s, body.ctx))
        except Exception as e:  # noqa: BLE001 - the deterministic report stands on its own
            note = f"The Advanced AI could not summarize ({type(e).__name__}); showing the scripted summary."
    out = projects.build_report(s, body.ctx, summary)
    return {**out, "by": "claude" if summary else "rules", "note": note}


# --------------------------------------------------------------------------- entitlements
# Live runs need an entitlement for the destination: a Google Cloud organization, No organization,
# or Azure. Administrators can create anywhere. Dry runs create nothing, so they're open to everyone.

EMAIL_RE = re.compile(r"^[^\s@:,]+@[^\s@:,]+\.[^\s@:,]{2,}$")


def _me() -> str:
    return (projects.USER.get().get("email") or "").lower()


def _blank(email: str = "") -> dict:
    return {"email": email, "orgs": [], "no_org": False, "azure": False}


async def _entitled(s: dict) -> None:
    u = projects.USER.get()
    if u.get("admin"):
        return
    e = (await store.entitlements()).get(_me()) or _blank()
    if s["cloud"] == "azure":
        if not e.get("azure"):
            raise HTTPException(403, "You aren't entitled to create Azure resource groups yet. Ask an administrator to add it on the Entitlements page.")
        return
    if s.get("org_id"):
        if s["org_id"] not in {o["id"] for o in e.get("orgs", [])}:
            raise HTTPException(403, f"You aren't entitled to create projects in organization {s['org_id']}. Ask an administrator to add it on the Entitlements page.")
    elif not e.get("no_org"):
        raise HTTPException(403, "You aren't entitled to create projects without an organization. Ask an administrator to add it on the Entitlements page.")


class AccessRequest(BaseModel):
    wants: list[str] = []   # "org:<id>|<name>", "no_org", "azure"
    note: str = ""


class EntitlementBody(BaseModel):
    email: str
    orgs: list[dict] = []
    no_org: bool = False
    azure: bool = False


@app.get("/api/entitlements/me")
async def entitlements_me() -> dict:
    u = projects.USER.get()
    all_e = await store.entitlements()
    e = all_e.get(_me()) or _blank(_me())
    # Administrators can create anywhere, so they're offered every organization granted to anyone.
    known: dict[str, dict] = {}
    if u.get("admin"):
        for row in all_e.values():
            for o in row.get("orgs") or []:
                known.setdefault(o["id"], {"id": o["id"], "name": o.get("name") or o["id"]})
    reqs = await store.access_requests()
    mine = next((r for r in reqs if r["email"] == _me() and r["status"] == "pending"), None)
    return {**e, "admin": bool(u.get("admin")), "known_orgs": list(known.values()), "request": mine,
            "any": bool(u.get("admin") or e.get("orgs") or e.get("no_org") or e.get("azure"))}


@app.post("/api/entitlements/request")
async def entitlements_request(body: AccessRequest) -> dict:
    """Anyone signed in asks an administrator for access. One pending request per person; asking again updates it."""
    me = _me()
    if not me:
        raise HTTPException(401, "Sign in first.")
    wants = [w[:120] for w in body.wants[:10] if w == "no_org" or w == "azure" or w.startswith("org:")]
    rows = await store.access_requests()
    now = int(time.time() * 1000)
    row = next((r for r in rows if r["email"] == me and r["status"] == "pending"), None)
    if row:
        row.update({"wants": wants, "note": body.note.strip()[:300], "at": now})
    else:
        row = {"id": secrets.token_hex(6), "email": me, "wants": wants, "note": body.note.strip()[:300], "at": now, "status": "pending"}
        rows.insert(0, row)
        await store.event("info", f"{me} requested access to create projects")
    await store.save_access_requests(rows)
    return row


@app.get("/api/entitlements/requests")
async def entitlements_requests() -> dict:
    if not projects.USER.get().get("admin"):
        raise HTTPException(403, "Administrators only.")
    return {"requests": [r for r in await store.access_requests() if r["status"] == "pending"]}


@app.post("/api/entitlements/requests/{rid}/dismiss")
async def entitlements_request_dismiss(rid: str) -> dict:
    if not projects.USER.get().get("admin"):
        raise HTTPException(403, "Administrators only.")
    rows = await store.access_requests()
    row = next((r for r in rows if r["id"] == rid), None)
    if not row:
        raise HTTPException(404, "Request not found.")
    row.update({"status": "dismissed", "by": _me(), "done_at": int(time.time() * 1000)})
    await store.save_access_requests(rows)
    await store.event("info", f"Access request from {row['email']} dismissed by {_me()}")
    return row


@app.get("/api/entitlements")
async def entitlements_list() -> dict:
    if not projects.USER.get().get("admin"):
        raise HTTPException(403, "Administrators only.")
    return {"entitlements": await store.entitlements()}


@app.put("/api/entitlements")
async def entitlements_set(body: EntitlementBody) -> dict:
    if not projects.USER.get().get("admin"):
        raise HTTPException(403, "Administrators only.")
    email = body.email.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(422, "Enter a valid email address.")
    orgs, seen = [], set()
    for o in body.orgs[:20]:
        oid = str(o.get("id") or "").strip()
        if not projects.ORG_ID.match(oid) or oid in seen:
            raise HTTPException(422, f"Not a Google Cloud organization ID: {oid or '(empty)'}")
        seen.add(oid)
        orgs.append({"id": oid, "name": str(o.get("name") or oid)[:80]})
    ents = await store.entitlements()
    before = ents.get(email) or _blank(email)
    row = {"email": email, "orgs": orgs, "no_org": body.no_org, "azure": body.azure,
           "updated_by": _me(), "updated_at": int(time.time() * 1000)}
    ents[email] = row
    await store.save_entitlements(ents)
    # Granting anything closes that person's pending access request.
    if orgs or body.no_org or body.azure:
        reqs = await store.access_requests()
        hit = False
        for r in reqs:
            if r["email"] == email and r["status"] == "pending":
                r.update({"status": "granted", "by": _me(), "done_at": row["updated_at"]}); hit = True
        if hit:
            await store.save_access_requests(reqs)
    what = [f"organization {o['name']}" for o in orgs] + (["No organization"] if body.no_org else []) + (["Azure"] if body.azure else [])
    if (before.get("orgs"), before.get("no_org"), before.get("azure")) != (orgs, body.no_org, body.azure):
        await store.event("info", f"Entitlements for {email} set by {_me()}: {', '.join(what) if what else 'none (dry runs only)'}")
    return row


def _admin() -> None:
    if not projects.USER.get().get("admin"):
        raise HTTPException(403, "Only an administrator can delete projects. Request a deletion instead.")


@app.post("/api/projects/delete")
async def project_delete(body: ProjectReport, x_operator_token: str | None = Header(default=None)) -> dict:
    _admin()
    s = _spec(body.spec)
    await _live_ok(s["cloud"], x_operator_token)
    try:
        msg = await projects.delete(s)
        await store.remove_project(s["cloud"], s["project_id"])
        return {"ok": True, "message": msg}
    except projects.CloudError as e:
        raise HTTPException(502, f"{e} (HTTP {e.status})")


# ---------------------------------------------------------------- deletion requests (an administrator approves)

class DeleteRequest(BaseModel):
    cloud: str
    project_id: str
    reason: str = ""


class DeleteDecision(BaseModel):
    action: str


@app.get("/api/projects/delete-requests")
async def delete_requests() -> dict:
    return {"requests": await store.delete_requests(), "admin": bool(projects.USER.get().get("admin"))}


@app.post("/api/projects/delete-requests")
async def request_delete(body: DeleteRequest) -> dict:
    pid = body.project_id.strip()
    ok = {"gcp": projects.GCP_ID, "azure": projects.AZ_RG}.get(body.cloud)
    if not ok or not ok.match(pid):
        raise HTTPException(422, "That isn't a valid project ID or resource group name.")
    who = projects.USER.get().get("email") or "unknown"
    rows = await store.delete_requests()
    if any(r["cloud"] == body.cloud and r["project_id"] == pid and r["status"] in ("pending", "failed") for r in rows):
        raise HTTPException(409, f"A deletion request for {pid} is already waiting for an administrator.")
    req = {"id": uuid.uuid4().hex[:10], "cloud": body.cloud, "project_id": pid, "reason": body.reason.strip()[:300],
           "requested_by": who, "requested_at": int(time.time() * 1000), "status": "pending"}
    await store.save_delete_requests([req] + rows)
    await store.event("info", f"Deletion of {pid} ({CLOUDS[body.cloud]['label']}) requested by {who}; waiting for an administrator")
    return req


@app.post("/api/projects/delete-requests/{rid}")
async def decide_delete(rid: str, body: DeleteDecision) -> dict:
    _admin()
    rows = await store.delete_requests()
    req = next((r for r in rows if r["id"] == rid), None)
    if not req:
        raise HTTPException(404, "No such request.")
    if req["status"] not in ("pending", "failed"):
        raise HTTPException(409, f"This request is already {req['status']}.")
    who = projects.USER.get().get("email") or "unknown"
    req.update(decided_by=who, decided_at=int(time.time() * 1000))
    if body.action == "reject":
        req["status"] = "rejected"
        await store.save_delete_requests(rows)
        await store.event("info", f"Deletion of {req['project_id']} rejected by {who} (requested by {req['requested_by']})")
        return req
    if body.action != "approve":
        raise HTTPException(400, "Choose approve or reject.")
    cloud = req["cloud"]
    if not projects.user_token(cloud):
        raise HTTPException(400, f"Sign in to {CLOUDS[cloud]['label']} first (the sign-in button on this page), then approve. "
                                 "The deletion runs with your own sign-in.")
    await _live_ok(cloud, None)
    try:
        req["message"] = await projects.delete({"cloud": cloud, "project_id": req["project_id"]})
        req["status"] = "deleted"
        await store.remove_project(cloud, req["project_id"])
        await store.mark_project_deleted(cloud, req["project_id"], who)
        await store.event("ok", f"Deleted {req['project_id']} ({CLOUDS[cloud]['label']}): requested by {req['requested_by']}, approved by {who}")
    except projects.CloudError as e:
        req.update(status="failed", message=f"{e} (HTTP {e.status})")
        await store.event("fail", f"Deleting {req['project_id']} failed after approval by {who}: {e}")
    await store.save_delete_requests(rows)
    return req


# ---------------------------------------------------------------- target projects for "Add a resource"

class TargetPlan(BaseModel):
    spec: dict[str, Any]
    target: dict[str, Any]


@app.get("/api/targets")
async def list_targets(x_operator_token: str | None = Header(default=None)) -> dict:
    """Real projects / resource groups. Listing them needs the operator passcode."""
    ok = projects.check_token(x_operator_token)
    if x_operator_token and not ok:
        raise HTTPException(401, "Wrong operator passcode.")
    allowed = {c: projects.live_allowed(c, x_operator_token) for c in ("gcp", "azure")}
    if projects.user_token("azure"):
        try:
            await projects.resolve_azure_sub()
        except projects.CloudError:
            allowed["azure"] = False
    return {**await targets.list_targets(allowed), "authorized": any(allowed.values())}


@app.post("/api/targets/plan")
async def target_plan(body: TargetPlan, x_operator_token: str | None = Header(default=None)) -> dict:
    """Readiness checks + Terraform for a real target. Never creates anything."""
    t = _target(body.target)
    if not t:
        raise HTTPException(422, "Pick a real project or resource group.")
    live = projects.live_allowed(t["cloud"], x_operator_token)
    if live and t["cloud"] == "azure" and projects.user_token("azure"):
        try:
            await projects.resolve_azure_sub()
        except projects.CloudError:
            live = False
    try:
        out = await targets.plan(body.spec, t, live)
    except targets.TargetError as e:
        raise HTTPException(422, str(e))
    await store.event("info", f'Wrote a plan (not applied) for {out["spec"]["name"]} in {targets.describe(t)}')
    return out
