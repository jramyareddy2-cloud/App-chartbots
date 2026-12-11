"""Meridian API: estate, live provisioning agent (Google ADK + Claude), provisioning
pipeline, and scripted troubleshooting (LangGraph)."""
from __future__ import annotations

import json
import time
import os
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from . import a2ui as A
from . import agent, provision, troubleshoot_graph as tg
from .catalog import CLOUDS, KINDS, catalog_json, cost
from .iac import cli, terraform
from .runbooks import DEFS, injectable
from .store import store

app = FastAPI(title="Meridian API", version="1.0.0")
app.add_middleware(CORSMiddleware, allow_origins=os.getenv("CORS_ORIGINS", "http://localhost:3000").split(","),
                   allow_methods=["*"], allow_headers=["*"])


class Turn(BaseModel):
    role: str
    content: str


class AgentTurn(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    history: list[Turn] = []


class Spec(BaseModel):
    cloud: str
    kind: str
    name: str
    region: str
    size: str
    count: int = 1
    env: str = "dev"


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


@app.post("/api/agent/turn")
async def agent_turn(body: AgentTurn) -> dict:
    """One turn of the live provisioning agent. Returns A2UI messages for surface 'provision'."""
    res = await store.resources()
    if agent.configured():
        try:
            return {"mode": "claude", **await agent.turn(body.message, [t.model_dump() for t in body.history], res)}
        except agent.AgentError as e:
            fallback_note = f"Claude could not answer ({e}). The local planner answered instead."
        except Exception as e:  # noqa: BLE001 - surface any SDK/ADK failure, then fall back
            fallback_note = f"Claude could not answer ({type(e).__name__}). The local planner answered instead."
    else:
        fallback_note = "Claude is not configured on the server (set ANTHROPIC_API_KEY), so the local planner answered."
    p = provision.local_plan(body.message, res)
    return {"mode": "local", "note": fallback_note, "say": f'Plan for {p["spec"]["name"]} is ready. Edit anything, then press Provision.',
            "messages": A.plan_surface(p["spec"], p["why"], p["suggestions"], res)}


@app.post("/api/agent/estimate")
async def estimate(spec: Spec) -> dict:
    s = spec.model_dump()
    return {**A.estimate(s, await store.resources()), "cli": cli(s), "terraform": terraform(s)}


@app.post("/api/provision")
async def provision_stream(spec: Spec) -> StreamingResponse:
    async def gen():
        async for ev in provision.run(spec.model_dump()):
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
        raise HTTPException(503, "Claude is not configured on the server (set ANTHROPIC_API_KEY)")
    d = DEFS.get(state.get("rb") or (r.get("incident") or {}).get("rb", ""))
    ctx = {"resource": {k: r[k] for k in ("cloud", "kind", "name", "region", "size", "count", "env", "status")},
           "incident": d["title"] if d else None, "severity": d["sev"] if d else None, "symptom": d["symptom"](r) if d else None,
           "steps_completed": [s["title"] for s in (d["steps"] if d else [])][: state.get("i", 0) + (1 if state.get("ran") else 0)],
           "chosen_fix": state.get("choice"), "log": state.get("log", [])}
    try:
        return await agent.diagnose(ctx)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"Claude could not review this incident ({type(e).__name__})") from e
