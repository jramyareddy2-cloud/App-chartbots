"""Estate store.

Serverless functions (Vercel) keep no memory between requests, so the store is
pluggable:
  * Upstash Redis over REST when KV_REST_API_URL / KV_REST_API_TOKEN are set
    (the variables Vercel's Upstash integration injects), and
  * process memory otherwise (local development).
"""
from __future__ import annotations

import json
import os
from urllib.parse import unquote, urlparse
import time
import uuid
from typing import Any

import httpx

H, D = 3600_000, 86_400_000

SEED = [
    ("g-web-1", "gcp", "vm", "web-frontend-1", "us-central1", "e2-standard-4", 1, "prod", "healthy", 41 * D, None),
    ("g-batch-1", "gcp", "vm", "batch-worker-1", "us-central1", "e2-standard-2", 1, "prod", "degraded", 33 * D, ("disk-full", 2.2 * H)),
    ("g-gke-1", "gcp", "k8s", "gke-prod", "us-central1", "e2-standard-4", 3, "prod", "failing", 58 * D, ("crashloop", 0.6 * H)),
    ("g-sql-1", "gcp", "sql", "orders-db", "us-central1", "db-custom-2-7680", 1, "prod", "degraded", 58 * D, ("sql-conn", 1.4 * H)),
    ("g-bkt-1", "gcp", "storage", "lumen-assets-prod", "us-central1", "1 TB", 1, "prod", "healthy", 90 * D, None),
    ("g-run-1", "gcp", "serverless", "pricing-api", "europe-west1", "1 vCPU / 512 MiB", 1, "prod", "healthy", 21 * D, None),
    ("g-vpc-1", "gcp", "network", "prod-vpc", "us-central1", "custom subnets", 1, "prod", "healthy", 120 * D, None),
    ("a-jump-1", "azure", "vm", "jumpbox-01", "eastus", "B2s", 1, "prod", "failing", 64 * D, ("nsg-ssh", 0.3 * H)),
    ("a-aks-1", "azure", "k8s", "aks-analytics", "westeurope", "D2s_v5", 3, "prod", "healthy", 47 * D, None),
    ("a-sql-1", "azure", "sql", "reporting-sqldb", "eastus", "S3", 1, "prod", "healthy", 75 * D, None),
    ("a-st-1", "azure", "storage", "lumenlogs01", "eastus", "Standard_LRS 5 TB", 1, "prod", "healthy", 75 * D, None),
    ("a-app-1", "azure", "serverless", "storefront-web", "eastus", "P1v3", 2, "prod", "failing", 30 * D, ("app-502", 0.9 * H)),
    ("a-vnet-1", "azure", "network", "vnet-prod", "eastus", "10.20.0.0/16", 1, "prod", "healthy", 120 * D, None),
    ("a-build-1", "azure", "vm", "build-agent-02", "westeurope", "D2s_v5", 1, "dev", "healthy", 12 * D, None),
]


def now_ms() -> int:
    return int(time.time() * 1000)


def seed_resources() -> list[dict]:
    n = now_ms()
    out = []
    for rid, cloud, kind, name, region, size, count, env, status, age, inc in SEED:
        r: dict[str, Any] = {"id": rid, "cloud": cloud, "kind": kind, "name": name, "region": region, "size": size,
                             "count": count, "env": env, "status": status, "created": n - int(age)}
        if inc:
            r["incident"] = {"rb": inc[0], "opened": n - int(inc[1])}
        out.append(r)
    return out


class MemoryBackend:
    def __init__(self) -> None:
        self.data: dict[str, str] = {}

    async def get(self, key: str) -> str | None:
        return self.data.get(key)

    async def set(self, key: str, value: str) -> None:
        self.data[key] = value


class UpstashBackend:
    def __init__(self, url: str, token: str) -> None:
        self.url, self.headers = url.rstrip("/"), {"Authorization": f"Bearer {token}"}

    async def _cmd(self, *args: str) -> Any:
        async with httpx.AsyncClient(timeout=10) as c:
            r = await c.post(self.url, headers=self.headers, json=list(args))
            r.raise_for_status()
            return r.json().get("result")

    async def get(self, key: str) -> str | None:
        return await self._cmd("GET", key)

    async def set(self, key: str, value: str) -> None:
        await self._cmd("SET", key, value)


def _backend():
    url, token = (os.getenv("KV_REST_API_URL") or "").strip(), (os.getenv("KV_REST_API_TOKEN") or "").strip()
    ok = url.startswith(("https://", "http://")) and token and not token.startswith("[")
    if not ok:
        # Upstash also gives a rediss://default:<token>@<host>:<port> address; its REST API is https://<host>
        # with the same token. Used when the REST settings are missing or malformed.
        for k in ("KV_URL", "REDIS_URL"):
            u = urlparse((os.getenv(k) or "").strip())
            if u.scheme in ("redis", "rediss") and u.hostname and u.password and u.hostname.endswith(".upstash.io"):
                url, token, ok = f"https://{u.hostname}", unquote(u.password), True
                break
    # Anything else falls back to memory instead of failing every request.
    return UpstashBackend(url, token) if ok else MemoryBackend()


class Store:
    """The estate is small, so it is kept as two JSON documents: resources and events."""

    def __init__(self) -> None:
        self.b = _backend()
        self.persistent = isinstance(self.b, UpstashBackend)

    async def resources(self) -> list[dict]:
        raw = await self.b.get("meridian:res")
        if raw is None:
            res = seed_resources()
            await self.b.set("meridian:res", json.dumps(res))
            await self.event("info", "Sample estate loaded: 14 resources across Google Cloud and Azure")
            return res
        return json.loads(raw)

    async def save(self, res: list[dict]) -> None:
        await self.b.set("meridian:res", json.dumps(res))

    async def get(self, rid: str) -> dict | None:
        return next((r for r in await self.resources() if r["id"] == rid), None)

    async def put(self, r: dict) -> dict:
        res = [x for x in await self.resources() if x["id"] != r["id"]] + [r]
        await self.save(res)
        return r

    async def patch(self, rid: str, fields: dict) -> dict | None:
        r = await self.get(rid)
        if not r:
            return None
        r.update(fields)
        for k in [k for k, v in fields.items() if v is None]:
            r.pop(k, None)
        return await self.put(r)

    async def remove(self, rid: str) -> None:
        await self.save([x for x in await self.resources() if x["id"] != rid])

    async def events(self) -> list[dict]:
        raw = await self.b.get("meridian:log")
        return json.loads(raw) if raw else []

    async def event(self, kind: str, text: str, **extra: Any) -> dict:
        e = {"id": uuid.uuid4().hex[:12], "ts": now_ms(), "kind": kind, "text": text, **extra}
        log = [e] + await self.events()
        await self.b.set("meridian:log", json.dumps(log[:80]))
        return e

    async def projects(self) -> list[dict]:
        """The console's folder tree: org / env / app / project, for projects made with New project."""
        raw = await self.b.get("meridian:projects")
        if raw is None:
            seed = [
                {"cloud": "gcp", "org": "lumen-retail", "env": "prod", "app": "retail-platform", "project_id": "lumen-retail-prod",
                 "name": "Lumen Retail prod", "region": "us-central1", "mode": "sample", "ts": now_ms() - 86_400_000 * 120},
                {"cloud": "azure", "org": "lumen-retail", "env": "prod", "app": "storefront", "project_id": "rg-r-cloud-ai",
                 "name": "rg-r-cloud-ai", "region": "eastus", "mode": "sample", "ts": now_ms() - 86_400_000 * 90},
            ]
            await self.b.set("meridian:projects", json.dumps(seed))
            return seed
        return json.loads(raw)

    async def add_project(self, p: dict) -> None:
        rows = [x for x in await self.projects() if not (x["cloud"] == p["cloud"] and x["project_id"] == p["project_id"])]
        rows.append({**p, "ts": now_ms()})
        await self.b.set("meridian:projects", json.dumps(rows[-200:]))

    async def project_log(self) -> list[dict]:
        raw = await self.b.get("meridian:project-log")
        return json.loads(raw) if raw else []

    async def log_project(self, p: dict) -> None:
        """Every project New project creates, newest first: kept after the project is deleted."""
        await self.b.set("meridian:project-log", json.dumps([{**p, "ts": now_ms()}] + (await self.project_log())[:199]))

    async def delete_requests(self) -> list[dict]:
        raw = await self.b.get("meridian:delete-requests")
        return json.loads(raw) if raw else []

    async def save_delete_requests(self, rows: list[dict]) -> None:
        await self.b.set("meridian:delete-requests", json.dumps(rows[:200]))

    async def access_requests(self) -> list[dict]:
        raw = await self.b.get("meridian:access-requests")
        return json.loads(raw) if raw else []

    async def save_access_requests(self, rows: list[dict]) -> None:
        await self.b.set("meridian:access-requests", json.dumps(rows[:200]))

    async def entitlements(self) -> dict:
        """Who may create real projects where: {email: {orgs: [{id, name}], no_org, azure, updated_by, updated_at}}."""
        raw = await self.b.get("meridian:entitlements")
        return json.loads(raw) if raw else {}

    async def save_entitlements(self, ents: dict) -> None:
        await self.b.set("meridian:entitlements", json.dumps(ents))

    async def mark_project_deleted(self, cloud: str, project_id: str, by: str) -> None:
        log = await self.project_log()
        for p in log:
            if p["cloud"] == cloud and p["project_id"] == project_id and not p.get("deleted_at"):
                p.update(deleted_at=now_ms(), deleted_by=by)
        await self.b.set("meridian:project-log", json.dumps(log))

    async def remove_project(self, cloud: str, project_id: str) -> None:
        rows = [x for x in await self.projects() if not (x["cloud"] == cloud and x["project_id"] == project_id)]
        await self.b.set("meridian:projects", json.dumps(rows))

    async def reset(self) -> None:
        from .catalog import reset_quota
        reset_quota()
        await self.save(seed_resources())
        await self.event("info", "Sample estate reset: 14 resources across Google Cloud and Azure")


store = Store()
