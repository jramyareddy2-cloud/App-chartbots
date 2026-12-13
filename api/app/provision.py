"""Provisioning pipeline (sandbox estate) and the rule-based fallback planner."""
from __future__ import annotations

import asyncio
import re
import time
from typing import AsyncIterator

from .catalog import APIS, CLOUDS, KINDS, api_label, cost, normalize, parse_apis, quota_use, validate, vcpu
from .iac import cli, terraform
from .store import store

STAGES = ["Validate request", "Check regional quota", "Plan changes", "Create resource", "Configure network and tags", "Health check"]


async def run(raw: dict) -> AsyncIterator[dict]:
    """Yields {stage, state, detail} events, then one {result} event."""
    s = normalize(raw)
    res = await store.resources()

    def ev(i: int, state: str, detail: str = "") -> dict:
        return {"stage": i, "state": state, "detail": detail}

    yield ev(0, "run")
    await asyncio.sleep(0.4)
    errs = validate(s, res)
    if errs:
        yield ev(0, "fail", " ".join(errs))
        yield {"result": {"ok": False, "errors": errs, "spec": s}}
        return
    yield ev(0, "done", "Name, region, size and count are valid")
    yield ev(1, "run")
    await asyncio.sleep(0.5)
    need = vcpu(s)
    q = quota_use(res, s["cloud"], s["region"], need)
    rid = ("g-" if s["cloud"] == "gcp" else "a-") + s["name"] + "-" + hex(int(time.time() * 1000))[-4:]
    if need and q["after"] > q["limit"]:
        msg = f'Needs {need} vCPU; {q["used"]} of {q["limit"]} already used in {s["region"]}.'
        yield ev(1, "fail", msg)
        r = {**s, "id": rid, "status": "failed", "created": int(time.time() * 1000),
             "incident": {"rb": "quota", "opened": int(time.time() * 1000), "need": need, "used": q["used"], "limit": q["limit"]}}
        await store.put(r)
        await store.event("fail", f'Provisioning {s["name"]} failed: regional vCPU quota exceeded in {s["region"]}', res=rid)
        yield {"result": {"ok": False, "quota": True, "errors": [msg], "res": r}}
        return
    yield ev(1, "done", f'{need} vCPU requested; {q["after"]} of {q["limit"]} in use afterwards' if need else "No vCPU quota needed")
    yield ev(2, "run")
    await asyncio.sleep(0.4)
    yield ev(2, "done", "1 to add, 0 to change, 0 to destroy")
    yield ev(3, "run")
    r = {**s, "id": rid, "status": "provisioning", "created": int(time.time() * 1000)}
    await store.put(r)
    label = KINDS[s["cloud"]][s["kind"]]["label"]
    await store.event("info", f'Provisioning {label} {s["name"]} in {s["region"]}', res=rid)
    await asyncio.sleep(1.4 if s["kind"] == "k8s" else 0.9)
    yield ev(3, "done", f"{label} created")
    yield ev(4, "run")
    await asyncio.sleep(0.4)
    yield ev(4, "done", f'Tagged env={s["env"]}, managed-by=r-cloud-ai')
    yield ev(5, "run")
    await asyncio.sleep(0.6)
    r = await store.patch(rid, {"status": "healthy"})
    yield ev(5, "done", "Endpoint answered; status healthy")
    await store.event("ok", f'{s["name"]} is live in {s["region"]} (about ${cost(s)} a month)', res=rid)
    yield {"result": {"ok": True, "res": r, "cli": cli(r), "terraform": terraform(r)}}


def local_plan(text: str, resources: list[dict], target: dict | None = None) -> dict:
    """Keyword planner used when Claude is not configured. Mirrors the agent's output shape."""
    t = f" {text.lower()} "
    cloud = target["cloud"] if target else "azure" if re.search(r"azure|microsoft|\baks\b|app service|vnet|storage account", t) else "gcp"
    if re.search(r"\b(enable|turn on|switch on|activate|register)\b", t) and re.search(r"\bapis?\b|provider|googleapis|microsoft\.", t) \
            or re.search(r"\bapis\b|resource providers?|\.googleapis\.com", t):
        return _api_plan(t, cloud, target)
    kind = ("k8s" if re.search(r"gke|\baks\b|kubernetes|k8s|cluster", t) else "sql" if re.search(r"sql|database|postgres|\bdb\b", t)
            else "storage" if re.search(r"bucket|storage|blob|static site|backup", t)
            else "serverless" if re.search(r"cloud run|app service|web ?app|serverless|\bapi\b", t)
            else "network" if re.search(r"vpc|vnet|network", t) else "vm")
    env = "prod" if "prod" in t else "staging" if "stag" in t else "dev"
    regs = CLOUDS[cloud]["regions"]
    region = next((r for r in regs if r in t), None) or (
        regs[2] if re.search(r"europe|\beu\b|london|paris|frankfurt", t) else regs[3] if re.search(r"india|asia|mumbai", t)
        else regs[1] if cloud == "azure" and "west" in t else (regs[1] if cloud == "gcp" else regs[0]) if "east" in t else regs[0])
    k = KINDS[cloud][kind]
    sizes = list(k["sizes"])
    if re.search(r"small|cheap|tiny|micro|low cost", t):
        size = sizes[0]
    elif re.search(r"large|big|heavy", t):
        size = sizes[-1]
    else:
        size = sizes[min(len(sizes) - 1, -(-len(sizes) // 2) if env == "prod" else 1 if env == "staging" else 0)]
    m = re.search(r"(\d+)\s*(nodes?|instances?|vms?|replicas?|workers?)", t)
    count = int(m.group(1)) if m else (3 if kind == "k8s" else (2 if env == "prod" else 0 if cloud == "gcp" else 1) if kind == "serverless" else 1)
    if "count" in k:
        count = max(k["count"][0], min(k["count"][1], count))
    short = {"vm": "vm", "k8s": "gke" if cloud == "gcp" else "aks", "sql": "db", "storage": "store",
             "serverless": "run" if cloud == "gcp" else "web", "network": "vpc" if cloud == "gcp" else "vnet"}[kind]
    base = f"lumen{env}store" if cloud == "azure" and kind == "storage" else f"{env}-{short}"
    used = {r["name"] for r in resources if r["cloud"] == cloud}
    name, i = base, 2
    while name in used:
        name = f"{base}{i}" if cloud == "azure" and kind == "storage" else f"{base}-{i}"
        i += 1
    spec = {"cloud": cloud, "kind": kind, "name": name, "region": region, "size": size, "count": count, "env": env}
    why = f'Read from your request: {k["label"]}, {env}, {region}.'
    need = vcpu(spec)
    q = quota_use(resources, cloud, region, need)
    if target:
        why += f' Planned for {target["id"]}; nothing is created until you apply the Terraform.'
    elif need and q["after"] > q["limit"]:
        alts = [g for g in regs if quota_use(resources, cloud, g, need)["after"] <= quota_use(resources, cloud, g, need)["limit"]]
        if alts:
            spec["region"] = alts[0]
            why += f' {region} has only {q["limit"] - q["used"]} vCPU free, so the plan uses {alts[0]}.'
        else:
            why += f" No region has {need} vCPU free; provisioning will fail on quota."
    sugg = []
    if env != "prod":
        sugg.append("Same resource sized for production")
    if sizes.index(size) > 0:
        sugg.append("Make it cheaper")
    sugg.append(f'Show the {"Azure" if cloud == "gcp" else "Google Cloud"} equivalent')
    return {"spec": spec, "why": why, "suggestions": sugg}


def guess_cloud(text: str, target: dict | None = None) -> str:
    t = f" {text.lower()} "
    return target["cloud"] if target else "azure" if re.search(r"azure|microsoft|\baks\b|app service|vnet|storage account|provider", t) else "gcp"


def wants_api_list(text: str, target: dict | None = None) -> bool:
    """"list the APIs", "what APIs are available", "which providers can I register" (no API named)."""
    t = f" {text.lower()} "
    return bool(re.search(r"\b(list|show|what|which|available|all|catalog|options?|supported)\b", t)
                and re.search(r"\bapis?\b|\bproviders?\b", t)
                and not parse_apis(guess_cloud(text, target), re.sub(r"\b(apis?|providers?)\b", " ", t)))


def _api_plan(t: str, cloud: str, target: dict | None) -> dict:
    """Plan for turning on APIs (Google Cloud) or registering resource providers (Azure)."""
    env = "prod" if "prod" in t else "staging" if "stag" in t else "dev"
    names = parse_apis(cloud, t)
    first = api_label(cloud, names[0]).lower().replace("/", "").replace(" ", "-").replace("(", "").replace(")", "") if names else "apis"
    spec = {"cloud": cloud, "kind": "apis", "name": f"enable-{first}"[:40].strip("-"), "region": CLOUDS[cloud]["regions"][0],
            "size": ", ".join(names), "count": len(names), "env": env}
    what = "APIs" if cloud == "gcp" else "resource providers"
    if names:
        why = f'Read from your request: {"turn on" if cloud == "gcp" else "register"} {", ".join(api_label(cloud, n) for n in names)}.'
    else:
        why = f'No {what} named yet. Type them in the list, for example {"bigquery, pubsub" if cloud == "gcp" else "Microsoft.Storage, Microsoft.KeyVault"}.'
    if target:
        why += f' Planned for {target["id"]}; nothing changes until you apply the Terraform or run the command.'
    else:
        why += " Pick a real project as the target to get the readiness checks and Terraform for it."
    if cloud == "azure":
        why += " Providers are registered for the whole subscription."
    picks = [n for n, _, _ in APIS[cloud] if n not in names]
    sugg = [f"Enable the {api_label(cloud, picks[0])} and {api_label(cloud, picks[1])} {what} too"] if len(picks) > 1 else []
    sugg.append("Enable Cloud Logging and Cloud Monitoring APIs" if cloud == "gcp" else "Register Microsoft.Insights and Microsoft.OperationalInsights")
    return {"spec": spec, "why": why, "suggestions": sugg}
