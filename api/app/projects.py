"""Blank-project workflow for Google Cloud and Azure, kept to zero-cost actions.

Create project -> read details -> enable APIs -> create service identity ->
(optional) network -> generate Terraform -> cost estimate -> SRE report ->
remediation plan -> STOP. Nothing is applied after the identity/network steps:
Terraform is generated for review only, and no VMs, clusters or billable
resources are ever created.

Two modes:
  dry  - every call is simulated; the exact gcloud/az commands are shown.
  live - real API calls, only when the server holds cloud credentials AND
         MERIDIAN_OPERATOR_TOKEN is set and supplied by the caller.

The client drives the workflow one step at a time (each request stays well
under serverless time limits) and passes the accumulated context back in.
"""
from __future__ import annotations

import asyncio
import hmac
import ipaddress
import json
import os
import random
import re
import time
from typing import Any

import httpx

from . import a2ui as A
from .catalog import CLOUDS

# ---------------------------------------------------------------- catalog

STEPS = {
    "gcp": [
        ("folders", "Create folders (org / env / app)"),
        ("create", "Create project"),
        ("read", "Read project details"),
        ("apis", "Enable APIs"),
        ("identity", "Create service account"),
        ("network", "Create VPC network"),
        ("terraform", "Generate Terraform"),
        ("cost", "Show cost estimate"),
        ("report", "Generate SRE report"),
        ("remediation", "Generate remediation plan"),
    ],
    "azure": [
        ("folders", "Place in hierarchy (org / env / app)"),
        ("create", "Create resource group"),
        ("read", "Read resource group details"),
        ("apis", "Register resource providers"),
        ("identity", "Create managed identity"),
        ("network", "Create virtual network"),
        ("terraform", "Generate Terraform"),
        ("cost", "Show cost estimate"),
        ("report", "Generate SRE report"),
        ("remediation", "Generate remediation plan"),
    ],
}

# billing: the API cannot be enabled on a project without a billing account.
GCP_APIS = [
    {"id": "cloudresourcemanager.googleapis.com", "label": "Resource Manager", "default": True, "billing": False},
    {"id": "serviceusage.googleapis.com", "label": "Service Usage", "default": True, "billing": False},
    {"id": "iam.googleapis.com", "label": "IAM", "default": True, "billing": False, "required": True},
    {"id": "iamcredentials.googleapis.com", "label": "IAM Credentials", "default": True, "billing": False},
    {"id": "logging.googleapis.com", "label": "Cloud Logging", "default": False, "billing": False},
    {"id": "monitoring.googleapis.com", "label": "Cloud Monitoring", "default": False, "billing": False},
    {"id": "compute.googleapis.com", "label": "Compute Engine (needed for a VPC)", "default": False, "billing": True},
    {"id": "run.googleapis.com", "label": "Cloud Run", "default": False, "billing": True},
    {"id": "container.googleapis.com", "label": "Kubernetes Engine", "default": False, "billing": True},
]

AZURE_PROVIDERS = [
    {"id": "Microsoft.ManagedIdentity", "label": "Managed identities", "default": True, "billing": False, "required": True},
    {"id": "Microsoft.Network", "label": "Networking", "default": True, "billing": False},
    {"id": "Microsoft.Insights", "label": "Monitor and activity logs", "default": True, "billing": False},
    {"id": "Microsoft.PolicyInsights", "label": "Azure Policy insights", "default": False, "billing": False},
    {"id": "Microsoft.Storage", "label": "Storage", "default": False, "billing": False},
    {"id": "Microsoft.KeyVault", "label": "Key Vault", "default": False, "billing": False},
    {"id": "Microsoft.Compute", "label": "Compute", "default": False, "billing": False},
    {"id": "Microsoft.ContainerService", "label": "AKS", "default": False, "billing": False},
]

BILLING_APIS = {a["id"] for a in GCP_APIS if a["billing"]}


# Per-request cloud tokens from a person's own sign-in (the website's "Live" popup).
# The website keeps them in encrypted cookies and forwards them as headers; the API never stores them.
import contextvars
USER: contextvars.ContextVar[dict] = contextvars.ContextVar("cloud_user", default={})


def user_token(cloud: str) -> str | None:
    return USER.get().get(cloud) or None


def _gcp_creds_present() -> bool:
    if os.getenv("GCP_CREDENTIALS_JSON"):
        return True
    f = os.getenv("GCP_CREDENTIALS_FILE")
    return bool(f) and os.path.isfile(os.path.expandvars(f))


def options() -> dict:
    tok = bool(os.getenv("MERIDIAN_OPERATOR_TOKEN"))
    return {
        "steps": {c: [{"id": i, "label": l} for i, l in s] for c, s in STEPS.items()},
        "apis": {"gcp": GCP_APIS, "azure": AZURE_PROVIDERS},
        "regions": {c: CLOUDS[c]["regions"] for c in ("gcp", "azure")},
        "live": {
            "gcp": bool(user_token("gcp")) or (tok and _gcp_creds_present()),
            "azure": bool(user_token("azure")) or (tok and server_azure()),
        },
        "connected": {"gcp": bool(user_token("gcp")), "azure": bool(user_token("azure"))},
        "server_live": {"gcp": tok and _gcp_creds_present(), "azure": tok and server_azure()},
        "gcp_parent": os.getenv("GCP_PARENT") or None,
    }


# ---------------------------------------------------------------- validation

GCP_ID = re.compile(r"^[a-z][a-z0-9-]{4,28}[a-z0-9]$")
GCP_SA = re.compile(r"^[a-z][a-z0-9-]{4,28}[a-z0-9]$")
AZ_RG = re.compile(r"^[A-Za-z0-9._()-]{1,89}[A-Za-z0-9_()-]$")
AZ_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$")
LABEL = re.compile(r"^[a-z0-9_-]{0,63}$")
FOLDER = re.compile(r"^[a-z0-9][a-z0-9-]{1,29}$")
# The project name people type. GCP project IDs add "-" and 4 characters, so the name stops at 25.
NAME = {"gcp": re.compile(r"^[a-z][a-z0-9-]{2,23}[a-z0-9]$"), "azure": re.compile(r"^[a-z][a-z0-9-]{2,58}[a-z0-9]$")}


def owner_label(email: str | None) -> str:
    """An email as a label value: rcloudai@ops.com becomes rcloudai."""
    local = (email or "").split("@")[0].lower()
    return re.sub(r"[^a-z0-9_-]+", "-", local).strip("-")[:63] or "r-cloud-ai-admin"


def _suffix() -> str:
    return "".join(random.choice("abcdefghijklmnopqrstuvwxyz0123456789") for _ in range(4))
ORG_ID = re.compile(r"^[0-9]{6,20}$")


class SpecError(ValueError):
    pass


def normalize(raw: dict) -> dict:
    cloud = raw.get("cloud")
    if cloud not in STEPS:
        raise SpecError("Choose Google Cloud or Azure.")
    s = {
        "cloud": cloud,
        "project_id": str(raw.get("project_id", "")).strip(),
        "display_name": str(raw.get("display_name", "")).strip().lower(),
        "region": str(raw.get("region", "")).strip(),
        "apis": [str(a) for a in raw.get("apis") or []],
        "identity": str(raw.get("identity", "")).strip(),
        "network": bool(raw.get("network")),
        "cidr": str(raw.get("cidr") or "").strip(),
        "env": str(raw.get("env") or "").strip().lower(),
        # Always the site administrator, never the person running it (MERIDIAN_OWNER overrides).
        "owner": owner_label(os.getenv("MERIDIAN_OWNER") or USER.get().get("owner")),
        "org": str(raw.get("org") or "").strip().lower(),
        "app": str(raw.get("app") or "").strip().lower(),
        "org_id": str(raw.get("org_id") or "").strip(),
    }
    errs = []
    catalog = {a["id"]: a for a in (GCP_APIS if cloud == "gcp" else AZURE_PROVIDERS)}
    s["apis"] = [a for a in dict.fromkeys(s["apis"]) if a in catalog]
    for a in catalog.values():  # required ones are always on
        if a.get("required") and a["id"] not in s["apis"]:
            s["apis"].insert(0, a["id"])
    # People only name the project. The ID, the service account and the owner label are worked out here.
    name = s["display_name"]
    if not NAME[cloud].match(name):
        errs.append("Project name: 4-25 lowercase letters, digits or hyphens, starting with a letter." if cloud == "gcp"
                    else "Name: 4-60 lowercase letters, digits or hyphens, starting with a letter.")
    elif cloud == "gcp":
        # Keep an ID made earlier for this name (a rerun continues the same project); otherwise make one.
        if not re.fullmatch(re.escape(name) + r"-[a-z0-9]{4}", s["project_id"]):
            s["project_id"] = f"{name}-{_suffix()}"
        s["identity"] = f"{name}-sa"[:30].rstrip("-")
    else:
        s["project_id"] = name
        s["identity"] = f"id-{name}"[:64]
    if errs:
        pass
    elif cloud == "gcp":
        if not GCP_ID.match(s["project_id"]):
            errs.append("Project ID: 6-30 lowercase letters, digits or hyphens, starting with a letter.")
        if not re.match(r"^[A-Za-z0-9 '\"!-]{4,30}$", s["display_name"] or "x"):
            errs.append("Project name: 4-30 letters, digits, spaces or hyphens.")
        if not GCP_SA.match(s["identity"]):
            errs.append("Service account ID: 6-30 lowercase letters, digits or hyphens, starting with a letter.")
        if s["network"] and "compute.googleapis.com" not in s["apis"]:
            s["apis"].append("compute.googleapis.com")
    else:
        if not AZ_RG.match(s["project_id"]):
            errs.append("Resource group: up to 90 letters, digits, '.', '_', '-' or brackets, not ending in '.'.")
        if not AZ_NAME.match(s["identity"]):
            errs.append("Identity name: 3-64 letters, digits, '-' or '_', starting with a letter or digit.")
        if s["network"] and "Microsoft.Network" not in s["apis"]:
            s["apis"].append("Microsoft.Network")
    if s["region"] not in CLOUDS[cloud]["regions"]:
        errs.append("Pick a region from the list.")
    if not FOLDER.match(s["org"]):
        errs.append("Organization: 2-30 lowercase letters, digits or hyphens.")
    if s["env"] not in ("dev", "staging", "prod"):
        errs.append("Environment: choose dev, staging or prod.")
    if not FOLDER.match(s["app"]):
        errs.append("Application: 2-30 lowercase letters, digits or hyphens.")
    if cloud != "gcp":
        s["org_id"] = ""
    if s["org_id"] and not ORG_ID.match(s["org_id"]):
        errs.append("Organization ID: the number from your Google Cloud organization, for example 123456789012.")
    if not LABEL.match(s["owner"]) or not s["owner"]:
        errs.append("Owner label: lowercase letters, digits, '-' or '_'.")
    if s["network"]:
        try:
            net = ipaddress.ip_network(s["cidr"], strict=True)
            if not net.is_private or net.version != 4 or not 16 <= net.prefixlen <= 24:
                raise ValueError
        except ValueError:
            errs.append("Network range: a private IPv4 block between /16 and /24, for example 10.10.0.0/20.")
    if errs:
        raise SpecError(" ".join(errs))
    return s


def labels(s: dict) -> dict:
    return {"org": s["org"], "env": s["env"], "app": s["app"], "owner": s["owner"], "managed-by": "r-cloud-ai"}


def org_parent(s: dict) -> str:
    """The organization the env and app folders go under: from the form, else from GCP_PARENT."""
    if s.get("org_id"):
        return f'organizations/{s["org_id"]}'
    env = os.getenv("GCP_PARENT") or ""
    return env if env.startswith("organizations/") else ""


def path(s: dict) -> str:
    return f'{s["org"]} / {s["env"]} / {s["app"]} / {s["project_id"]}'


def net_names(s: dict) -> dict:
    if s["cloud"] == "gcp":
        return {"network": f'{s["project_id"]}-vpc'[:63], "subnet": f'{s["region"]}-main'}
    if not s["cidr"]:  # network off: names only, no range
        return {"network": f'vnet-{s["project_id"]}'[:64], "subnet": "default", "subnet_cidr": ""}
    net = ipaddress.ip_network(s["cidr"])
    sub = next(net.subnets(new_prefix=max(24, net.prefixlen))) if net.prefixlen < 24 else net
    return {"network": f'vnet-{s["project_id"]}'[:64], "subnet": "default", "subnet_cidr": str(sub)}


# ---------------------------------------------------------------- commands shown to the user

def commands(s: dict, step: str) -> str:
    p, r = s["project_id"], s["region"]
    if s["cloud"] == "gcp":
        lab = ",".join(f"{k}={v}" for k, v in labels(s).items())
        org = org_parent(s)
        parent = os.getenv("GCP_PARENT") or ""
        flag = (" --folder=APP_FOLDER_ID" if org
                else f" --folder={parent.split('/')[1]}" if parent.startswith("folders/") else "")
        n = net_names(s)
        return {
            "folders": (f'gcloud resource-manager folders create --display-name="{s["env"]}" --organization={org.split("/")[1]}\n'
                        f'gcloud resource-manager folders create --display-name="{s["app"]}" --folder=ENV_FOLDER_ID'
                        if org else "# No organization ID: Google Cloud only allows folders inside an organization."),
            "create": f'gcloud projects create {p} --name="{s["display_name"]}" --labels={lab}{flag}',
            "read": f"gcloud projects describe {p}\ngcloud billing projects describe {p}   # billingEnabled: false means no charges",
            "apis": f"gcloud services enable {' '.join(s['apis'])} --project={p}",
            "identity": f'gcloud iam service-accounts create {s["identity"]} --project={p} \\\n  --display-name="R-Cloud-AI automation" --description="No keys; grant roles as needed"',
            "network": f"gcloud compute networks create {n['network']} --project={p} --subnet-mode=custom\n"
                       f"gcloud compute networks subnets create {n['subnet']} --project={p} --network={n['network']} \\\n"
                       f"  --region={r} --range={s['cidr']} --enable-private-ip-google-access",
        }.get(step, "")
    tags = " ".join(f"{k}={v}" for k, v in labels(s).items())
    n = net_names(s)
    return {
        "folders": f"# Resource groups can't sit inside folders; the path is kept as tags.\n# {path(s)}",
        "create": f"az group create --name {p} --location {r} --tags {tags}",
        "read": f"az group show --name {p}\naz account show --query '{{name:name, id:id, state:state}}'",
        "apis": "\n".join(f"az provider register --namespace {a}" for a in s["apis"]),
        "identity": f"az identity create --resource-group {p} --name {s['identity']} --tags {tags}",
        "network": f"az network vnet create --resource-group {p} --name {n['network']} --address-prefix {s['cidr']} \\\n"
                   f"  --subnet-name {n['subnet']} --subnet-prefixes {n['subnet_cidr']} --tags {tags}",
    }.get(step, "")


# ---------------------------------------------------------------- live clients

class CloudError(Exception):
    def __init__(self, status: int, message: str, reason: str = ""):
        super().__init__(message)
        self.status, self.reason = status, reason


async def _call(method: str, url: str, token: str, body: Any = None, headers: dict | None = None) -> dict:
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.request(method, url, json=body, headers={"authorization": f"Bearer {token}", **(headers or {})})
    try:
        data = r.json() if r.content else {}
    except ValueError:
        data = {"raw": r.text[:300]}
    if r.status_code >= 400:
        err = data.get("error", {}) if isinstance(data, dict) else {}
        msg = err.get("message") if isinstance(err, dict) else str(err)
        reason = ""
        if isinstance(err, dict):
            reason = err.get("status") or err.get("code") or ""
            for d in err.get("details") or []:
                reason = d.get("reason") or reason
        raise CloudError(r.status_code, msg or r.reason_phrase, str(reason))
    return data


_gcp_creds = None


def _gcp_token_sync() -> tuple[str, str | None]:
    global _gcp_creds
    import google.auth.transport.requests
    import google.oauth2.credentials
    from google.oauth2 import service_account
    if _gcp_creds is None:
        raw = os.getenv("GCP_CREDENTIALS_JSON")
        if not raw:
            with open(os.path.expandvars(os.environ["GCP_CREDENTIALS_FILE"]), encoding="utf-8") as fh:
                raw = fh.read()
        info = json.loads(raw)
        scopes = ["https://www.googleapis.com/auth/cloud-platform"]
        if info.get("type") == "service_account":
            _gcp_creds = service_account.Credentials.from_service_account_info(info, scopes=scopes)
        else:
            _gcp_creds = google.oauth2.credentials.Credentials.from_authorized_user_info(info, scopes=scopes)
    if not _gcp_creds.valid:
        _gcp_creds.refresh(google.auth.transport.requests.Request())
    return _gcp_creds.token, getattr(_gcp_creds, "quota_project_id", None)


def server_azure() -> bool:
    return all(os.getenv(k) for k in ("AZURE_TENANT_ID", "AZURE_CLIENT_ID", "AZURE_CLIENT_SECRET", "AZURE_SUBSCRIPTION_ID"))


async def _gcp(method: str, url: str, body: Any = None) -> dict:
    if user_token("gcp"):
        return await _call(method, url, user_token("gcp"), body)
    token, quota = await asyncio.to_thread(_gcp_token_sync)
    return await _call(method, url, token, body, {"x-goog-user-project": quota} if quota else None)


_az_token: dict = {}


async def _azure(method: str, path: str, body: Any = None, api: str = "2021-04-01") -> dict:
    sep = "&" if "?" in path else "?"
    if user_token("azure"):
        return await _call(method, f"https://management.azure.com{path}{sep}api-version={api}", user_token("azure"), body)
    if _az_token.get("exp", 0) < time.time() + 60:
        async with httpx.AsyncClient(timeout=20) as c:
            r = await c.post(f'https://login.microsoftonline.com/{os.environ["AZURE_TENANT_ID"]}/oauth2/v2.0/token', data={
                "grant_type": "client_credentials", "client_id": os.environ["AZURE_CLIENT_ID"],
                "client_secret": os.environ["AZURE_CLIENT_SECRET"], "scope": "https://management.azure.com/.default"})
        if r.status_code >= 400:
            raise CloudError(r.status_code, "Azure sign-in failed: check AZURE_TENANT_ID, AZURE_CLIENT_ID and AZURE_CLIENT_SECRET.")
        d = r.json()
        _az_token.update(token=d["access_token"], exp=time.time() + int(d.get("expires_in", 3000)))
    return await _call(method, f"https://management.azure.com{path}{sep}api-version={api}", _az_token["token"], body)


OP_NAME = re.compile(r"^[A-Za-z0-9._:/-]{3,200}$")


async def _wait(get, deadline: float) -> dict | None:
    """Polls an operation until done or the deadline; None means still running."""
    while True:
        op = await get()
        if op.get("done") or op.get("status") == "DONE":
            return op
        if time.time() > deadline:
            return None
        await asyncio.sleep(2)


def _op_error(op: dict) -> str | None:
    e = op.get("error")
    if not e:
        return None
    if isinstance(e, dict) and e.get("errors"):  # compute style
        return "; ".join(x.get("message", "") for x in e["errors"])
    return e.get("message") if isinstance(e, dict) else str(e)


# ---------------------------------------------------------------- step results

def result(status: str, summary: str, ctx: dict, details: list | None = None, **extra: Any) -> dict:
    return {"status": status, "summary": summary, "details": details or [], "ctx": ctx, **extra}


async def run_step(s: dict, step: str, ctx: dict, live: bool) -> dict:
    ctx = dict(ctx or {})
    ctx["mode"] = "live" if live else "dry"
    if step == "network" and not s["network"]:
        return result("skipped", "Network is optional and was not selected.", ctx)
    if step == "terraform":
        return result("done", "Terraform written for review. It has not been applied.", ctx, terraform=terraform(s, ctx))
    if step == "cost":
        c = cost(s, ctx)
        return result("done", f"Estimated monthly cost: ${c['total']:.2f}", ctx, cost=c)
    if step in ("report", "remediation"):
        raise ValueError("report steps are built by build_report")
    fn = (_live if live else _dry)[s["cloud"]][step]
    try:
        out = await fn(s, ctx)
    except CloudError as e:
        out = result("failed", _explain(s, step, e), ctx)
    out.setdefault("commands", commands(s, step))
    if step == "create" and out["status"] == "done":
        from .store import store
        await store.add_project({"cloud": s["cloud"], "org": s["org"], "env": s["env"], "app": s["app"], "project_id": s["project_id"],
                                 "name": s["display_name"], "region": s["region"], "mode": ctx["mode"], "parent": ctx.get("parent")})
        # Project creation history for the Activity page: who made which project, where.
        await store.log_project({"cloud": s["cloud"], "project_id": s["project_id"], "name": s["display_name"],
                                 "org": s["org"], "org_id": s["org_id"], "env": s["env"], "app": s["app"], "region": s["region"],
                                 "mode": ctx["mode"], "parent": ctx.get("parent"), "number": ctx.get("project_number"),
                                 "identity": s["identity"], "user": USER.get().get("email") or "unknown",
                                 **({"google": USER.get().get("google")} if ctx["mode"] == "live" and s["cloud"] == "gcp" and USER.get().get("google") else {}),
                                 **({"microsoft": USER.get().get("microsoft")} if ctx["mode"] == "live" and s["cloud"] == "azure" and USER.get().get("microsoft") else {})})
    return out


def _explain(s: dict, step: str, e: CloudError) -> str:
    m = str(e)
    if s["cloud"] == "gcp" and step == "create" and ("parent" in m.lower() or e.status == 403) and not os.getenv("GCP_PARENT"):
        return (f"{m} Service accounts can only create projects inside an organization or folder: set GCP_PARENT, "
                "or give the server user credentials from `gcloud auth application-default login`.")
    if e.status == 409:
        return f"{m} The name is taken: GCP project IDs are unique across all of Google Cloud. Pick another." if s["cloud"] == "gcp" else m
    return f"{m} (HTTP {e.status})"


# ---------------------------------------------------------------- dry run

def _rid(n: int) -> str:
    return "".join(random.choice("0123456789") for _ in range(n))


async def _dry_pause() -> None:
    await asyncio.sleep(random.uniform(0.35, 0.8))


def _folders_skipped(s, ctx):
    ctx["folder_path"] = path(s)
    return result("skipped", "No organization ID, so no folders: Google Cloud only allows folders inside an organization. "
                             "The project is created on its own, and org, env and app are kept as labels and in the console's folder tree.", ctx,
                  [["Path", path(s).replace("no-org", "No organization", 1) if s["org"] == "no-org" else path(s)],
                   ["Labels", f'org={s["org"]}, env={s["env"]}, app={s["app"]}']])


async def _dry_gcp_folders(s, ctx):
    await _dry_pause()
    org = org_parent(s)
    if not org:
        return _folders_skipped(s, ctx)
    env_id, app_id = _rid(12), _rid(12)
    ctx.update(parent=f"folders/{app_id}", folders={"env": env_id, "app": app_id}, folder_path=path(s))
    return result("done", f'Folders {s["env"]} and {s["app"]} would be created under {org} (or reused if they exist).', ctx,
                  [["Organization", f'{s["org"]} ({org})'], ["Env folder", f'{s["env"]} · folders/{env_id}'], ["App folder", f'{s["app"]} · folders/{app_id}']],
                  rest="POST https://cloudresourcemanager.googleapis.com/v3/folders")


async def _dry_az_folders(s, ctx):
    await _dry_pause()
    ctx["folder_path"] = path(s)
    return result("done", "Resource groups can't sit inside folders, so the path is kept as tags and in the console's folder tree.", ctx,
                  [["Path", path(s)], ["Tags", f'org={s["org"]}, env={s["env"]}, app={s["app"]}']])


async def _dry_gcp_create(s, ctx):
    await _dry_pause()
    ctx.update(project_number=_rid(12), created_at=int(time.time() * 1000), parent=ctx.get("parent") or os.getenv("GCP_PARENT"))
    return result("done", f'Project {s["project_id"]} would be created with no billing account.', ctx,
                  [["Project ID", s["project_id"]], ["Name", s["display_name"]], ["Parent", ctx.get("parent") or "none (no organization)"],
                   ["Labels", ", ".join(f"{k}={v}" for k, v in labels(s).items())]],
                  rest="POST https://cloudresourcemanager.googleapis.com/v3/projects")


async def _dry_gcp_read(s, ctx):
    await _dry_pause()
    ctx["billing"] = False
    return result("done", "Project is ACTIVE. Billing: not linked, so nothing can be charged.", ctx,
                  [["Project number", ctx.get("project_number", "—")], ["State", "ACTIVE"], ["Parent", ctx.get("parent") or "none (no organization)"],
                   ["Billing", "not linked"]], rest=f'GET https://cloudresourcemanager.googleapis.com/v3/projects/{s["project_id"]}')


async def _dry_gcp_apis(s, ctx):
    await _dry_pause()
    ok = [a for a in s["apis"] if a not in BILLING_APIS]
    bad = {a: "needs a billing account" for a in s["apis"] if a in BILLING_APIS}
    ctx.update(apis_enabled=ok, apis_failed=bad, compute=False)
    st = "warn" if bad else "done"
    msg = f"{len(ok)} API(s) enabled." + (f" {len(bad)} need a billing account and would not enable: {', '.join(bad)}." if bad else "")
    return result(st, msg, ctx, [[a, "enabled"] for a in ok] + [[a, "not enabled: needs billing"] for a in bad],
                  rest=f'POST https://serviceusage.googleapis.com/v1/projects/{s["project_id"]}/services:batchEnable')


async def _dry_gcp_identity(s, ctx):
    await _dry_pause()
    ctx["identity_email"] = f'{s["identity"]}@{s["project_id"]}.iam.gserviceaccount.com'
    ctx["identity_id"] = _rid(21)
    return result("done", "Service account created with no keys and no roles.", ctx,
                  [["Email", ctx["identity_email"]], ["Keys", "none"], ["Roles", "none yet"]],
                  rest=f'POST https://iam.googleapis.com/v1/projects/{s["project_id"]}/serviceAccounts')


async def _dry_gcp_network(s, ctx):
    await _dry_pause()
    if not ctx.get("compute"):
        return result("skipped", "Skipped: a VPC needs the Compute Engine API, which needs a billing account. "
                                 "Link billing and run again to create it.", ctx)
    n = net_names(s)
    ctx["net"] = {**n, "cidr": s["cidr"]}
    return result("done", "Custom-mode VPC created.", ctx, [["Network", n["network"]], ["Subnet", f'{n["subnet"]} {s["cidr"]}']])


async def _dry_az_create(s, ctx):
    await _dry_pause()
    ctx.update(subscription="00000000-0000-0000-0000-000000000000", created_at=int(time.time() * 1000))
    return result("done", f'Resource group {s["project_id"]} would be created in {s["region"]}.', ctx,
                  [["Name", s["project_id"]], ["Location", s["region"]], ["Tags", ", ".join(f"{k}={v}" for k, v in labels(s).items())]],
                  rest=f'PUT https://management.azure.com/subscriptions/{{subscription}}/resourcegroups/{s["project_id"]}')


async def _dry_az_read(s, ctx):
    await _dry_pause()
    ctx["sub_name"] = "Azure subscription 1"
    return result("done", "Resource group is Succeeded and empty.", ctx,
                  [["Provisioning state", "Succeeded"], ["Subscription", ctx["sub_name"]], ["Resources", "0"]])


async def _dry_az_apis(s, ctx):
    await _dry_pause()
    ctx["apis_enabled"] = s["apis"]
    return result("done", f"{len(s['apis'])} resource provider(s) registered on the subscription.", ctx,
                  [[a, "Registered"] for a in s["apis"]])


async def _dry_az_identity(s, ctx):
    await _dry_pause()
    ctx.update(principal_id=f"{_rid(8)}-{_rid(4)}-{_rid(4)}-{_rid(4)}-{_rid(12)}", client_id=f"{_rid(8)}-{_rid(4)}-{_rid(4)}-{_rid(4)}-{_rid(12)}")
    return result("done", "User-assigned managed identity created. No secrets and no role assignments.", ctx,
                  [["Name", s["identity"]], ["Principal ID", ctx["principal_id"]], ["Role assignments", "none yet"]])


async def _dry_az_network(s, ctx):
    await _dry_pause()
    n = net_names(s)
    ctx["net"] = {**n, "cidr": s["cidr"]}
    return result("done", "Virtual network created.", ctx, [["VNet", f'{n["network"]} {s["cidr"]}'], ["Subnet", f'{n["subnet"]} {n["subnet_cidr"]}']])


# ---------------------------------------------------------------- live

def _deadline() -> float:
    return time.time() + 40


async def _gcp_folder(parent: str, name: str) -> str | None:
    """Returns folders/ID for a folder with this display name under parent, creating it if needed.
    None means Google is still creating it (try again)."""
    base = "https://cloudresourcemanager.googleapis.com/v3"
    token = ""
    while True:
        q = f"{base}/folders?parent={parent}&pageSize=100" + (f"&pageToken={token}" if token else "")
        page = await _gcp("GET", q)
        for f in page.get("folders", []):
            if f.get("displayName") == name and f.get("state", "ACTIVE") == "ACTIVE":
                return f["name"]
        token = page.get("nextPageToken") or ""
        if not token:
            break
    op = await _gcp("POST", f"{base}/folders", {"displayName": name, "parent": parent})
    if not OP_NAME.match(op.get("name", "")):
        raise CloudError(500, "Unexpected operation name from Resource Manager.")
    done = await _wait(lambda: _gcp("GET", f'{base}/{op["name"]}'), _deadline())
    if done is None:
        return None
    if err := _op_error(done):
        raise CloudError(400, err)
    return done.get("response", {}).get("name")


async def _gcp_folders(s, ctx):
    org = org_parent(s)
    if not org:
        return _folders_skipped(s, ctx)
    env = await _gcp_folder(org, s["env"])
    if not env:
        return result("pending", f'Google is still creating the {s["env"]} folder…', ctx)
    app = await _gcp_folder(env, s["app"])
    if not app:
        return result("pending", f'Google is still creating the {s["app"]} folder…', ctx)
    ctx.update(parent=app, folders={"env": env.split("/")[1], "app": app.split("/")[1]}, folder_path=path(s))
    return result("done", f'Folders ready: {s["env"]} / {s["app"]} under {org}.', ctx,
                  [["Organization", org], ["Env folder", env], ["App folder", app]], rest="POST https://cloudresourcemanager.googleapis.com/v3/folders")


async def _az_folders(s, ctx):
    return await _dry_az_folders(s, ctx)


async def _gcp_create(s, ctx):
    pid = s["project_id"]
    base = "https://cloudresourcemanager.googleapis.com/v3"
    op_name = ctx.get("op") if ctx.get("op_step") == "create" else None
    if not op_name:
        body: dict = {"projectId": pid, "displayName": s["display_name"], "labels": labels(s)}
        if ctx.get("parent") or os.getenv("GCP_PARENT"):
            body["parent"] = ctx.get("parent") or os.environ["GCP_PARENT"]
        try:
            op = await _gcp("POST", f"{base}/projects", body)
        except CloudError as e:
            if e.status == 409:  # already exists: fine if it is ours to read
                p = await _gcp("GET", f"{base}/projects/{pid}")
                ctx.update(project_number=p["name"].split("/")[1], parent=p.get("parent"), created_at=int(time.time() * 1000))
                return result("done", f"Project {pid} already exists and you can manage it; reusing it.", ctx, [["Project number", ctx["project_number"]]])
            raise
        op_name = op.get("name", "")
    if not OP_NAME.match(op_name or ""):
        raise CloudError(500, "Unexpected operation name from Resource Manager.")
    op = await _wait(lambda: _gcp("GET", f"{base}/{op_name}"), _deadline())
    if op is None:
        ctx.update(op=op_name, op_step="create")
        return result("pending", "Google is still creating the project…", ctx)
    ctx.pop("op", None)
    if err := _op_error(op):
        raise CloudError(400, err)
    p = op.get("response", {})
    ctx.update(project_number=str(p.get("name", "/")).split("/")[-1], parent=p.get("parent"), created_at=int(time.time() * 1000), created=True)
    from .store import store
    await store.event("ok", f'Created GCP project {pid} (live, no billing account) by {USER.get().get("email") or "unknown"}')
    return result("done", f"Project {pid} created with no billing account.", ctx,
                  [["Project ID", pid], ["Project number", ctx["project_number"]], ["Parent", p.get("parent") or "none"]],
                  rest="POST https://cloudresourcemanager.googleapis.com/v3/projects")


async def _gcp_read(s, ctx):
    pid = s["project_id"]
    p = await _gcp("GET", f"https://cloudresourcemanager.googleapis.com/v3/projects/{pid}")
    try:
        b = await _gcp("GET", f"https://cloudbilling.googleapis.com/v1/projects/{pid}/billingInfo")
        ctx["billing"] = bool(b.get("billingEnabled"))
        billing = "linked" if ctx["billing"] else "not linked"
    except CloudError:
        ctx["billing"] = None
        billing = "unknown (Cloud Billing API not readable with these credentials)"
    ctx.update(project_number=p["name"].split("/")[1], parent=p.get("parent"))
    return result("done", f'Project is {p.get("state", "?")}. Billing: {billing}.', ctx,
                  [["Project number", ctx["project_number"]], ["State", p.get("state")], ["Created", p.get("createTime")],
                   ["Parent", p.get("parent") or "none (no organization)"], ["Billing", billing]],
                  rest=f"GET https://cloudresourcemanager.googleapis.com/v3/projects/{pid}")


async def _gcp_enable(pid: str, apis: list[str]) -> str | None:
    """Starts a batchEnable; returns the operation name, or None if already done."""
    op = await _gcp("POST", f"https://serviceusage.googleapis.com/v1/projects/{pid}/services:batchEnable", {"serviceIds": apis})
    return None if op.get("done") else op.get("name")


async def _gcp_apis(s, ctx):
    pid = s["project_id"]
    free = [a for a in s["apis"] if a not in BILLING_APIS]
    paid = [a for a in s["apis"] if a in BILLING_APIS]
    done: list[str] = list(ctx.get("apis_enabled") or [])
    failed: dict = dict(ctx.get("apis_failed") or {})
    pending = ctx.get("op") if ctx.get("op_step") == "apis" else None
    if pending:
        if not OP_NAME.match(pending):
            raise CloudError(500, "Unexpected operation name.")
        op = await _wait(lambda: _gcp("GET", f"https://serviceusage.googleapis.com/v1/{pending}"), _deadline())
        if op is None:
            return result("pending", "Still enabling APIs…", ctx)
        ctx.pop("op", None)
        if err := _op_error(op):
            for a in ctx.get("op_apis", []):
                failed[a] = err
        else:
            done += [a for a in ctx.get("op_apis", []) if a not in done]
    if not pending:
        # Skip APIs that are already on (for example switched on by hand in the console): no enable call,
        # so account-level checks such as the terms of service aren't triggered again.
        try:
            on = await _gcp("GET", f"https://serviceusage.googleapis.com/v1/projects/{pid}/services?filter=state:ENABLED&pageSize=200")
            names = {x.get("config", {}).get("name") for x in on.get("services", [])}
            done += [a for a in s["apis"] if a in names and a not in done]
            for a in names:
                failed.pop(a, None)
        except CloudError:
            pass  # fall back to enabling everything requested
    for group in (free, paid):
        todo = [a for a in group if a not in done and a not in failed]
        if not todo:
            continue
        try:
            name = await _gcp_enable(pid, todo)
        except CloudError as e:
            if e.reason == "SERVICE_DISABLED" or "has not been used" in str(e):
                ctx.update(apis_enabled=done, apis_failed=failed)
                return result("pending", "Waiting for the new project to accept API calls…", ctx)
            for a in todo:
                failed[a] = "needs a billing account" if a in BILLING_APIS else str(e)
            continue
        if name:
            op = await _wait(lambda: _gcp("GET", f"https://serviceusage.googleapis.com/v1/{name}"), _deadline())
            if op is None:
                ctx.update(op=name, op_step="apis", op_apis=todo, apis_enabled=done, apis_failed=failed)
                return result("pending", "Enabling APIs (this can take a minute)…", ctx)
            if err := _op_error(op):
                for a in todo:
                    failed[a] = "needs a billing account" if a in BILLING_APIS else err
                continue
        done += todo
    ctx.update(apis_enabled=done, apis_failed=failed, compute="compute.googleapis.com" in done)
    ctx.pop("op_apis", None)
    if any("terms of service" in str(v).lower() for v in failed.values()):
        # Account-level block: nothing else can be switched on until the person accepts Google Cloud's terms.
        ctx["apis_failed"] = {}
        return result("failed", "Your Google account hasn't accepted the Google Cloud Terms of Service. Open "
                                "https://console.developers.google.com/terms/cloud, accept them, then run Live again "
                                "with the same project ID: finished steps are reused.", ctx)
    st = "warn" if failed else "done"
    return result(st, f"{len(done)} API(s) enabled." + (f" {len(failed)} not enabled." if failed else ""), ctx,
                  [[a, "enabled"] for a in done] + [[a, f"not enabled: {r}"] for a, r in failed.items()],
                  rest=f"POST https://serviceusage.googleapis.com/v1/projects/{pid}/services:batchEnable")


async def _gcp_identity(s, ctx):
    pid, acct = s["project_id"], s["identity"]
    if why := (ctx.get("apis_failed") or {}).get("iam.googleapis.com"):
        return result("failed", f"The IAM API is not on for this project, so a service account can't be created ({why}).", ctx)
    email = f"{acct}@{pid}.iam.gserviceaccount.com"
    try:
        sa = await _gcp("POST", f"https://iam.googleapis.com/v1/projects/{pid}/serviceAccounts", {
            "accountId": acct, "serviceAccount": {"displayName": "R-Cloud-AI automation", "description": "No keys; grant roles as needed"}})
    except CloudError as e:
        if e.status == 409:
            sa = await _gcp("GET", f"https://iam.googleapis.com/v1/projects/{pid}/serviceAccounts/{email}")
        elif e.reason == "SERVICE_DISABLED" or "has not been used" in str(e) or "disabled" in str(e).lower():
            return result("pending", f"Waiting for the IAM API to switch on. Google says: {str(e)[:400]}", ctx)
        else:
            raise
    ctx.update(identity_email=sa.get("email", email), identity_id=sa.get("uniqueId"))
    return result("done", "Service account created with no keys and no roles.", ctx,
                  [["Email", ctx["identity_email"]], ["Unique ID", ctx["identity_id"]], ["Keys", "none"], ["Roles", "none yet"]],
                  rest=f"POST https://iam.googleapis.com/v1/projects/{pid}/serviceAccounts")


async def _gcp_network(s, ctx):
    if not ctx.get("compute"):
        return result("skipped", "Skipped: a VPC needs the Compute Engine API, which needs a billing account linked to the project. "
                                 "Link billing and run again to create it.", ctx)
    pid, n = s["project_id"], net_names(s)
    base = f"https://compute.googleapis.com/compute/v1/projects/{pid}"
    phase = ctx.get("net_phase", "network")
    if ctx.get("op_step") == "network" and ctx.get("op"):
        name = ctx["op"]
        if not OP_NAME.match(name):
            raise CloudError(500, "Unexpected operation name.")
        url = f"{base}/global/operations/{name}" if phase == "network" else f'{base}/regions/{s["region"]}/operations/{name}'
        op = await _wait(lambda: _gcp("GET", url), _deadline())
        if op is None:
            return result("pending", "Creating the network…", ctx)
        ctx.pop("op", None)
        if err := _op_error(op):
            raise CloudError(400, err)
        phase = "subnet" if phase == "network" else "done"
    if phase == "network":
        try:
            op = await _gcp("POST", f"{base}/global/networks", {"name": n["network"], "autoCreateSubnetworks": False,
                                                                "routingConfig": {"routingMode": "REGIONAL"}})
            op = await _wait(lambda: _gcp("GET", f'{base}/global/operations/{op["name"]}'), _deadline())
        except CloudError as e:
            if e.status != 409:
                raise
            op = {"status": "DONE"}
        if op is None:
            ctx.update(net_phase="network", op_step="network")
            return result("pending", "Creating the network…", ctx)
        if err := _op_error(op):
            raise CloudError(400, err)
        phase = "subnet"
    if phase == "subnet":
        try:
            op = await _gcp("POST", f'{base}/regions/{s["region"]}/subnetworks', {
                "name": n["subnet"], "network": f'projects/{pid}/global/networks/{n["network"]}',
                "ipCidrRange": s["cidr"], "privateIpGoogleAccess": True})
            op = await _wait(lambda: _gcp("GET", f'{base}/regions/{s["region"]}/operations/{op["name"]}'), _deadline())
        except CloudError as e:
            if e.status != 409:
                raise
            op = {"status": "DONE"}
        if op is None:
            ctx.update(net_phase="subnet", op_step="network")
            return result("pending", "Creating the subnet…", ctx)
        if err := _op_error(op):
            raise CloudError(400, err)
    ctx.pop("net_phase", None)
    ctx["net"] = {**n, "cidr": s["cidr"]}
    return result("done", "Custom-mode VPC created. No firewall rules, so all inbound traffic is denied.", ctx,
                  [["Network", n["network"]], ["Subnet", f'{n["subnet"]} {s["cidr"]} ({s["region"]})'], ["Private Google Access", "on"]])


def _sub() -> str:
    u = USER.get()
    if u.get("azure"):
        if not u.get("azure_sub"):
            raise CloudError(400, "Your Microsoft account has no enabled Azure subscription.")
        return u["azure_sub"]
    return os.environ["AZURE_SUBSCRIPTION_ID"]


_subs: dict[str, str | None] = {}


async def resolve_azure_sub() -> None:
    """With a signed-in Microsoft account, use its first enabled subscription."""
    u = USER.get()
    tok = u.get("azure")
    if not tok or u.get("azure_sub"):
        return
    key = tok[-32:]
    if key not in _subs:
        d = await _call("GET", "https://management.azure.com/subscriptions?api-version=2022-12-01", tok, None)
        subs = [x for x in d.get("value", []) if x.get("state") == "Enabled"]
        _subs[key] = subs[0]["subscriptionId"] if subs else None
        if len(_subs) > 200:
            _subs.clear()
    USER.set({**u, "azure_sub": _subs.get(key)})


async def _az_create(s, ctx):
    rg = s["project_id"]
    g = await _azure("PUT", f"/subscriptions/{_sub()}/resourcegroups/{rg}", {"location": s["region"], "tags": labels(s)})
    ctx.update(subscription=_sub(), created_at=int(time.time() * 1000), created=True)
    from .store import store
    await store.event("ok", f"Created Azure resource group {rg} in {s['region']} (live) by {USER.get().get('email') or 'unknown'}")
    return result("done", f"Resource group {rg} created in {s['region']}.", ctx,
                  [["Name", rg], ["Location", g.get("location")], ["State", g.get("properties", {}).get("provisioningState")]],
                  rest=f"PUT https://management.azure.com/subscriptions/…/resourcegroups/{rg}")


async def _az_read(s, ctx):
    rg = s["project_id"]
    g = await _azure("GET", f"/subscriptions/{_sub()}/resourcegroups/{rg}")
    sub = await _azure("GET", f"/subscriptions/{_sub()}", api="2022-12-01")
    res = await _azure("GET", f"/subscriptions/{_sub()}/resourceGroups/{rg}/resources")
    ctx["sub_name"] = sub.get("displayName")
    return result("done", f'Resource group is {g.get("properties", {}).get("provisioningState")} with {len(res.get("value", []))} resource(s).', ctx,
                  [["Location", g.get("location")], ["Subscription", f'{sub.get("displayName")} ({sub.get("state")})'],
                   ["Tags", ", ".join(f"{k}={v}" for k, v in (g.get("tags") or {}).items())], ["Resources", str(len(res.get("value", [])))]])


async def _az_apis(s, ctx):
    states = {}
    for ns in s["apis"]:
        p = await _azure("GET", f"/subscriptions/{_sub()}/providers/{ns}")
        if p.get("registrationState") not in ("Registered", "Registering"):
            p = await _azure("POST", f"/subscriptions/{_sub()}/providers/{ns}/register")
        states[ns] = p.get("registrationState", "?")
    ctx["apis_enabled"] = [k for k, v in states.items() if v in ("Registered", "Registering")]
    waiting = [k for k, v in states.items() if v == "Registering"]
    return result("done", f"{len(states)} provider(s) registered" + (f"; {len(waiting)} still finishing." if waiting else "."), ctx,
                  [[k, v] for k, v in states.items()])


async def _az_identity(s, ctx):
    rg, name = s["project_id"], s["identity"]
    try:
        i = await _azure("PUT", f"/subscriptions/{_sub()}/resourceGroups/{rg}/providers/Microsoft.ManagedIdentity/userAssignedIdentities/{name}",
                         {"location": s["region"], "tags": labels(s)}, api="2023-01-31")
    except CloudError as e:
        if "MissingSubscriptionRegistration" in (e.reason + str(e)):
            return result("pending", "Waiting for Microsoft.ManagedIdentity to finish registering…", ctx)
        raise
    pr = i.get("properties", {})
    ctx.update(principal_id=pr.get("principalId"), client_id=pr.get("clientId"))
    return result("done", "User-assigned managed identity created. No secrets and no role assignments.", ctx,
                  [["Name", name], ["Principal ID", pr.get("principalId")], ["Client ID", pr.get("clientId")], ["Role assignments", "none yet"]])


async def _az_network(s, ctx):
    rg, n = s["project_id"], net_names(s)
    try:
        v = await _azure("PUT", f"/subscriptions/{_sub()}/resourceGroups/{rg}/providers/Microsoft.Network/virtualNetworks/{n['network']}", {
            "location": s["region"], "tags": labels(s),
            "properties": {"addressSpace": {"addressPrefixes": [s["cidr"]]},
                           "subnets": [{"name": n["subnet"], "properties": {"addressPrefix": n["subnet_cidr"]}}]}}, api="2023-09-01")
    except CloudError as e:
        if "MissingSubscriptionRegistration" in (e.reason + str(e)):
            return result("pending", "Waiting for Microsoft.Network to finish registering…", ctx)
        raise
    ctx["net"] = {**n, "cidr": s["cidr"]}
    return result("done", "Virtual network created.", ctx,
                  [["VNet", f'{n["network"]} {s["cidr"]}'], ["Subnet", f'{n["subnet"]} {n["subnet_cidr"]}'],
                   ["State", v.get("properties", {}).get("provisioningState")]])


_dry = {
    "gcp": {"folders": _dry_gcp_folders, "create": _dry_gcp_create, "read": _dry_gcp_read, "apis": _dry_gcp_apis, "identity": _dry_gcp_identity, "network": _dry_gcp_network},
    "azure": {"folders": _dry_az_folders, "create": _dry_az_create, "read": _dry_az_read, "apis": _dry_az_apis, "identity": _dry_az_identity, "network": _dry_az_network},
}
_live = {
    "gcp": {"folders": _gcp_folders, "create": _gcp_create, "read": _gcp_read, "apis": _gcp_apis, "identity": _gcp_identity, "network": _gcp_network},
    "azure": {"folders": _az_folders, "create": _az_create, "read": _az_read, "apis": _az_apis, "identity": _az_identity, "network": _az_network},
}


async def delete(s: dict) -> str:
    if s["cloud"] == "gcp":
        await _gcp("DELETE", f'https://cloudresourcemanager.googleapis.com/v3/projects/{s["project_id"]}')
        msg = f'Project {s["project_id"]} is scheduled for deletion. Google keeps it restorable for 30 days.'
    else:
        await _azure("DELETE", f'/subscriptions/{_sub()}/resourcegroups/{s["project_id"]}')
        msg = f'Resource group {s["project_id"]} and everything in it is being deleted.'
    from .store import store
    await store.event("info", msg)
    return msg


def live_allowed(cloud: str, given: str | None) -> bool:
    """A person's own cloud sign-in is enough. Without it, the server's credentials need the passcode."""
    return bool(user_token(cloud)) or (check_token(given) and options()["server_live"][cloud])


def check_token(given: str | None) -> bool:
    want = os.getenv("MERIDIAN_OPERATOR_TOKEN") or ""
    return bool(want) and hmac.compare_digest(want.encode(), (given or "").encode())


# ---------------------------------------------------------------- terraform

def terraform(s: dict, ctx: dict) -> str:
    live = ctx.get("mode") == "live" and ctx.get("created")
    head = ("# Generated by R-Cloud-AI for review. It has NOT been applied.\n"
            "# Works with Terraform >= 1.6 or OpenTofu >= 1.6.\n")
    if live:
        head += "# The resources below already exist (R-Cloud-AI created them), so the import blocks adopt them into state.\n"
    return head + (_tf_gcp(s, ctx, live) if s["cloud"] == "gcp" else _tf_azure(s, ctx, live))


def _tf_gcp(s: dict, ctx: dict, live: bool) -> str:
    pid, n = s["project_id"], net_names(s)
    apis = [a for a in s["apis"] if a in (ctx.get("apis_enabled") or s["apis"]) or ctx.get("mode") != "live"]
    org = org_parent(s)
    parent = ctx.get("parent") or os.getenv("GCP_PARENT") or ""
    parent_line = ("  folder_id  = google_folder.app.folder_id\n" if org
                   else f'  org_id     = "{parent.split("/")[1]}"\n' if parent.startswith("organizations/")
                   else f'  folder_id  = "{parent.split("/")[1]}"\n' if parent.startswith("folders/") else "")
    folders = (f'''
# {path(s)}
resource "google_folder" "env" {{
  display_name = "{s["env"]}"
  parent       = "{org}"
}}

resource "google_folder" "app" {{
  display_name = "{s["app"]}"
  parent       = google_folder.env.name
}}
''' if org else f"\n# {path(s)}: no organization, so org, env and app are labels only.\n")
    lab = "\n".join(f'    {k:<10} = "{v}"' for k, v in labels(s).items())
    t = f'''
terraform {{
  required_version = ">= 1.6"
  required_providers {{
    google = {{ source = "hashicorp/google", version = "~> 6.0" }}
  }}
}}

provider "google" {{
  region = "{s["region"]}"
}}

locals {{
  labels = {{
{lab}
  }}
}}

{folders}
resource "google_project" "this" {{
  project_id = "{pid}"
  name       = "{s["display_name"]}"
{parent_line}  labels     = local.labels
  # billing_account is deliberately unset: with no billing account the project cannot be charged.
  # auto_create_network = false  # needs the Compute API; stops GCP adding the permissive "default" network
}}

resource "google_project_service" "apis" {{
  for_each           = toset({json.dumps(apis)})
  project            = google_project.this.project_id
  service            = each.value
  disable_on_destroy = false
}}

resource "google_service_account" "automation" {{
  project      = google_project.this.project_id
  account_id   = "{s["identity"]}"
  display_name = "R-Cloud-AI automation"
  description  = "No keys; grant roles as needed"
  depends_on   = [google_project_service.apis]
}}
'''
    if s["network"]:
        t += f'''
resource "google_compute_network" "main" {{
  project                 = google_project.this.project_id
  name                    = "{n["network"]}"
  auto_create_subnetworks = false
  routing_mode            = "REGIONAL"
  depends_on              = [google_project_service.apis]
}}

resource "google_compute_subnetwork" "main" {{
  project                  = google_project.this.project_id
  name                     = "{n["subnet"]}"
  region                   = "{s["region"]}"
  network                  = google_compute_network.main.id
  ip_cidr_range            = "{s["cidr"]}"
  private_ip_google_access = true
  # log_config {{ ... }}  # VPC flow logs are charged per GB; turn on when needed
}}
'''
    if live:
        t += f'''
import {{
  to = google_project.this
  id = "{pid}"
}}

import {{
  to = google_service_account.automation
  id = "projects/{pid}/serviceAccounts/{ctx.get("identity_email", "")}"
}}
'''
        for a in apis:
            t += f'\nimport {{\n  to = google_project_service.apis["{a}"]\n  id = "{pid}/{a}"\n}}\n'
        if ctx.get("net"):
            t += (f'\nimport {{\n  to = google_compute_network.main\n  id = "projects/{pid}/global/networks/{n["network"]}"\n}}\n'
                  f'\nimport {{\n  to = google_compute_subnetwork.main\n  id = "projects/{pid}/regions/{s["region"]}/subnetworks/{n["subnet"]}"\n}}\n')
    return t


def _tf_azure(s: dict, ctx: dict, live: bool) -> str:
    rg, n = s["project_id"], net_names(s)
    tags = "\n".join(f'    {json.dumps(k):<12} = "{v}"' for k, v in labels(s).items())
    t = f'''
terraform {{
  required_version = ">= 1.6"
  required_providers {{
    azurerm = {{ source = "hashicorp/azurerm", version = "~> 4.0" }}
  }}
}}

variable "subscription_id" {{
  type = string
}}

provider "azurerm" {{
  features {{}}
  subscription_id                 = var.subscription_id
  resource_provider_registrations = "none" # registrations are managed explicitly below
}}

locals {{
  tags = {{
{tags}
  }}
}}

resource "azurerm_resource_group" "this" {{
  name     = "{rg}"
  location = "{s["region"]}"
  tags     = local.tags
}}

resource "azurerm_resource_provider_registration" "providers" {{
  for_each = toset({json.dumps(s["apis"])})
  name     = each.value
}}

resource "azurerm_user_assigned_identity" "automation" {{
  name                = "{s["identity"]}"
  resource_group_name = azurerm_resource_group.this.name
  location            = azurerm_resource_group.this.location
  tags                = local.tags
}}
'''
    if s["network"]:
        t += f'''
resource "azurerm_virtual_network" "main" {{
  name                = "{n["network"]}"
  resource_group_name = azurerm_resource_group.this.name
  location            = azurerm_resource_group.this.location
  address_space       = ["{s["cidr"]}"]
  tags                = local.tags
}}

resource "azurerm_subnet" "default" {{
  name                 = "{n["subnet"]}"
  resource_group_name  = azurerm_resource_group.this.name
  virtual_network_name = azurerm_virtual_network.main.name
  address_prefixes     = ["{n["subnet_cidr"]}"]
}}
'''
    if live:
        sub = ctx.get("subscription", "SUBSCRIPTION_ID")
        base = f"/subscriptions/{sub}/resourceGroups/{rg}"
        t += f'\nimport {{\n  to = azurerm_resource_group.this\n  id = "{base}"\n}}\n'
        for a in s["apis"]:
            t += f'\nimport {{\n  to = azurerm_resource_provider_registration.providers["{a}"]\n  id = "/subscriptions/{sub}/providers/{a}"\n}}\n'
        t += f'\nimport {{\n  to = azurerm_user_assigned_identity.automation\n  id = "{base}/providers/Microsoft.ManagedIdentity/userAssignedIdentities/{s["identity"]}"\n}}\n'
        if ctx.get("net"):
            t += (f'\nimport {{\n  to = azurerm_virtual_network.main\n  id = "{base}/providers/Microsoft.Network/virtualNetworks/{n["network"]}"\n}}\n'
                  f'\nimport {{\n  to = azurerm_subnet.default\n  id = "{base}/providers/Microsoft.Network/virtualNetworks/{n["network"]}/subnets/{n["subnet"]}"\n}}\n')
    return t


# ---------------------------------------------------------------- cost

def cost(s: dict, ctx: dict) -> dict:
    if s["cloud"] == "gcp":
        items = [
            {"item": f'Project {s["project_id"]}', "monthly": 0, "note": "No billing account is linked."},
            {"item": f'{len(ctx.get("apis_enabled") or s["apis"])} enabled API(s)', "monthly": 0, "note": "Charges, if any, come from what you later run on these APIs."},
            {"item": f'Service account {s["identity"]}', "monthly": 0, "note": "No keys were created."},
        ]
        if ctx.get("net"):
            items.append({"item": f'VPC {ctx["net"]["network"]} and subnet', "monthly": 0, "note": "Charges would start with VMs, NAT, load balancers or egress."})
        later = ["Linking a billing account (needed for Compute Engine, Cloud Run or GKE)", "Any VM, GKE cluster, Cloud SQL or load balancer",
                 "Static external IPs, Cloud NAT, VPC flow logs", "Cloud Storage beyond the included allowance"]
    else:
        items = [
            {"item": f'Resource group {s["project_id"]}', "monthly": 0, "note": "Holds no resources yet."},
            {"item": f'{len(s["apis"])} provider registration(s)', "monthly": 0, "note": "Registration only; no resources are created."},
            {"item": f'Managed identity {s["identity"]}', "monthly": 0, "note": "Identity only; no secrets were created."},
        ]
        if ctx.get("net"):
            items.append({"item": f'VNet {ctx["net"]["network"]}', "monthly": 0, "note": "Charges would start with peering, gateways or public IPs."})
        later = ["Any VM, AKS node pool, App Service plan above F1 or SQL database", "Public IP addresses, NAT gateways, VPN gateways",
                 "VNet peering traffic and outbound data", "Log Analytics ingestion beyond the included allowance"]
    return {"items": items, "total": 0.0, "currency": "USD", "later": later,
            "basis": "Public list prices. The list shows what would start charges."}


# ---------------------------------------------------------------- SRE report and remediation

def findings(s: dict, ctx: dict) -> list[dict]:
    pid, f = s["project_id"], []

    def add(status: str, title: str, detail: str, fix: dict | None = None) -> None:
        f.append({"status": status, "title": title, "detail": detail, "fix": fix})

    if s["cloud"] == "gcp":
        email = ctx.get("identity_email", f'{s["identity"]}@{pid}.iam.gserviceaccount.com')
        if ctx.get("billing"):
            add("warn", "Billing is linked with no budget alert", "Charges are possible and nothing will warn you.",
                {"title": "Create a $1 budget alert", "cost": "$0", "why": "Emails you as soon as anything starts costing money.",
                 "cmd": f'gcloud billing budgets create --billing-account=BILLING_ACCOUNT_ID --display-name="{pid} guardrail" \\\n  --budget-amount=1USD --threshold-rule=percent=0.5 --threshold-rule=percent=1.0 \\\n  --filter-projects=projects/{pid}'})
        else:
            add("pass", "No billing account linked", "The project cannot incur charges. Billable APIs stay off until billing is linked.")
        if not ctx.get("parent"):
            add("warn", "Project is not inside an organization", "Organization policies (for example blocking service account keys or public IPs) cannot be applied.",
                {"title": "Put the project under an organization", "cost": "$0",
                 "why": "Cloud Identity Free gives you an organization; then you can move the project and set org policies.",
                 "cmd": f"gcloud beta projects move {pid} --organization=ORGANIZATION_ID\n"
                        f"gcloud resource-manager org-policies enable-enforce iam.disableServiceAccountKeyCreation --organization=ORGANIZATION_ID"})
        add("pass", "Service account has no keys", "No long-lived credentials exist that could leak.")
        add("info", "Service account has no roles", "It cannot do anything yet. Grant only what a job needs.",
            {"title": "Grant a least-privilege role when needed", "cost": "$0", "why": "Viewer is enough for read-only automation such as reports.",
             "cmd": f"gcloud projects add-iam-policy-binding {pid} \\\n  --member=serviceAccount:{email} --role=roles/viewer"})
        add("info", "CI should not use keys", "Use Workload Identity Federation so GitHub Actions or Azure DevOps can act as the service account without a key file.",
            {"title": "Set up Workload Identity Federation for CI", "cost": "$0", "why": "Short-lived tokens instead of a JSON key in your CI secrets.",
             "cmd": f"gcloud iam workload-identity-pools create ci --project={pid} --location=global\n"
                    f"gcloud iam workload-identity-pools providers create-oidc github --project={pid} --location=global \\\n"
                    f"  --workload-identity-pool=ci --issuer-uri=https://token.actions.githubusercontent.com \\\n"
                    f"  --attribute-mapping=google.subject=assertion.sub,attribute.repository=assertion.repository \\\n"
                    f"  --attribute-condition=\"assertion.repository=='OWNER/REPO'\""})
        if ctx.get("compute"):
            add("warn", "Compute Engine adds a permissive 'default' network", "Enabling Compute Engine creates a network named default with firewall rules open to the internet for SSH, RDP and ICMP.",
                {"title": "Remove the default network", "cost": "$0", "why": "Nothing should be reachable from the internet unless you add a rule on purpose.",
                 "cmd": f"gcloud compute firewall-rules delete default-allow-ssh default-allow-rdp default-allow-icmp default-allow-internal \\\n  --project={pid} --quiet\n"
                        f"gcloud compute networks delete default --project={pid} --quiet"})
        if ctx.get("net"):
            add("pass", "Custom VPC with no firewall rules", "All inbound traffic is denied by default; Private Google Access is on.")
            add("info", "VPC flow logs are off", "They help with incident forensics but are charged per GB.",
                {"title": "Turn on flow logs only when investigating", "cost": "Charged per GB of logs", "why": "Turn them on only while investigating.",
                 "cmd": f'gcloud compute networks subnets update {ctx["net"]["subnet"]} --project={pid} --region={s["region"]} \\\n  --enable-flow-logs --logging-flow-sampling=0.1'})
        add("pass", "Labels applied", "org, env, app, owner and managed-by labels make cost and ownership reports work.")
        add("info", "Admin Activity audit logs are on", "They are always on. Data Access logs are off, which is right for an empty project.")
        add("warn", "Nothing prevents accidental deletion", "Anyone with owner rights can delete the project in one command.",
            {"title": "Add a deletion lien", "cost": "$0", "why": "Deleting the project then needs a deliberate extra step.",
             "cmd": f'gcloud alpha resource-manager liens create --project={pid} \\\n  --restrictions=resourcemanager.projects.delete --reason="Protected by platform team"'})
    else:
        rg = pid
        sub = ctx.get("subscription", "SUBSCRIPTION_ID")
        scope = f"/subscriptions/{sub}/resourceGroups/{rg}"
        add("pass", "Tags applied", "org, env, app, owner and managed-by tags make cost and ownership reports work.")
        add("warn", "No budget alert", "If someone adds a VM later, nothing will warn you about the cost.",
            {"title": "Create a $1 monthly budget on the resource group", "cost": "$0", "why": "Cost Management budgets email you when spending starts.",
             "cmd": f"az consumption budget create --budget-name {rg}-guardrail --resource-group {rg} \\\n  --amount 1 --category cost --time-grain monthly \\\n  --start-date {time.strftime('%Y-%m-01')} --end-date {int(time.strftime('%Y')) + 1}-12-31"})
        add("warn", "No delete lock", "The resource group and everything in it can be deleted in one command.",
            {"title": "Add a CanNotDelete lock", "cost": "$0", "why": "Deletion then needs someone to remove the lock first.",
             "cmd": f"az lock create --name no-delete --lock-type CanNotDelete --resource-group {rg}"})
        add("pass", "Managed identity has no secrets", "Azure rotates its credentials; there is no client secret to leak.")
        add("info", "Managed identity has no role assignments", "It cannot do anything yet. Grant only what a job needs.",
            {"title": "Grant Reader on the resource group when needed", "cost": "$0", "why": "Enough for read-only automation such as reports.",
             "cmd": f"az role assignment create --assignee-object-id {ctx.get('principal_id', 'PRINCIPAL_ID')} \\\n  --assignee-principal-type ServicePrincipal --role Reader --scope {scope}"})
        add("info", "Provider registration is subscription-wide", "Registering a provider affects the whole subscription, not just this resource group. It is reversible.")
        add("warn", "No location policy", "Resources could be created in any region, which complicates data residency and cost control.",
            {"title": "Allow only your chosen region", "cost": "$0", "why": "The built-in 'Allowed locations' policy blocks resources anywhere else.",
             "cmd": f"az policy assignment create --name allowed-locations --scope {scope} \\\n"
                    f"  --policy e56962a6-4747-49cd-b67b-bf8b01975c4c \\\n"
                    f"  --params '{{\"listOfAllowedLocations\":{{\"value\":[\"{s['region']}\"]}}}}'"})
        if ctx.get("net"):
            n = ctx["net"]
            add("warn", "Subnet has no network security group", "Without an NSG there is no explicit rule set to review or log against.",
                {"title": "Attach an NSG to the subnet", "cost": "$0", "why": "The default rules deny inbound internet traffic.",
                 "cmd": f"az network nsg create --resource-group {rg} --name nsg-{n['subnet']} --location {s['region']}\n"
                        f"az network vnet subnet update --resource-group {rg} --vnet-name {n['network']} --name {n['subnet']} \\\n  --network-security-group nsg-{n['subnet']}"})
        add("info", "Activity log is on", "Azure keeps 90 days of control-plane activity.")
    return f


def build_report(s: dict, ctx: dict, summary: str | None) -> dict:
    fs = findings(s, ctx)
    passes = sum(1 for x in fs if x["status"] == "pass")
    warns = sum(1 for x in fs if x["status"] == "warn")
    tone = {"pass": "ok", "warn": "warn", "info": "info"}
    label = {"pass": "Pass", "warn": "Fix", "info": "Note"}
    where = "project" if s["cloud"] == "gcp" else "resource group"

    comps = [A.text("h", f'SRE report: {s["project_id"]}', "h3"),
             A.text("sum", summary or f"{passes} checks pass and {warns} need attention. Nothing has been changed.", "body"),
             A.badge("bp", f"{passes} pass", "ok"), A.badge("bw", f"{warns} to fix", "warn" if warns else "ok"),
             A.row("badges", ["bp", "bw"])]
    kids = ["h", "sum", "badges"]
    for i, x in enumerate(fs):
        comps += [A.badge(f"f{i}b", label[x["status"]], tone[x["status"]]), A.text(f"f{i}t", f'**{x["title"]}**', "body"),
                  A.row(f"f{i}h", [f"f{i}b", f"f{i}t"]), A.text(f"f{i}d", x["detail"], "caption"),
                  A.col(f"f{i}c", [f"f{i}h", f"f{i}d"]), A.card(f"f{i}", f"f{i}c")]
        kids.append(f"f{i}")
    comps.append(A.col("root", kids))
    report = [A.update("report", comps), A.begin("report")]

    fixes = [x["fix"] for x in fs if x.get("fix")]
    rc = [A.text("h", "Remediation plan", "h3"),
          A.text("sub", f"Not applied. Review each step and run it yourself in Cloud Shell when you are ready. The {where} stays as it is.", "body")]
    rk = ["h", "sub"]
    for i, fx in enumerate(fixes):
        charged = fx["cost"] != "$0"
        rc += [A.text(f"r{i}t", f'{i + 1}. {fx["title"]}', "h4"), A.text(f"r{i}w", fx["why"], "body"), A.code(f"r{i}k", fx["cmd"])]
        if charged:
            rc.append(A.badge(f"r{i}c", f'Cost: {fx["cost"]}', "warn"))
        rc += [A.col(f"r{i}col", [f"r{i}t", f"r{i}w"] + ([f"r{i}c"] if charged else []) + [f"r{i}k"]), A.card(f"r{i}", f"r{i}col")]
        rk.append(f"r{i}")
    rc += [A.badge("stop", "STOP. R-Cloud-AI applied nothing else: no Terraform apply, no VMs, no GKE or AKS.", "info")]
    rk.append("stop")
    rc.append(A.col("root", rk))
    remediation = [A.update("remediation", rc), A.begin("remediation")]
    return {"findings": fs, "report": report, "remediation": remediation, "passes": passes, "warns": warns}


# --------------------------------------------------------------------------- duplicate names
def _next_name(name: str, taken: set[str]) -> str:
    """payment-dev-001 -> payment-dev-002 (same digit width); a name without a number gets -002."""
    m = re.match(r"^(.*?)(\d+)$", name)
    base, width, n = (m.group(1), len(m.group(2)), int(m.group(2))) if m else (f"{name}-", 3, 1)
    while True:
        n += 1
        cand = f"{base}{n:0{width}d}"
        if cand.lower() not in taken:
            return cand


async def name_check(cloud: str, name: str) -> dict:
    """Is this project (or resource group) name already used? Checks R-Cloud-AI's own record of live
    projects that weren't deleted, and, with a Google sign-in, the projects that account can see."""
    from .store import store
    name = name.strip().lower()
    taken: set[str] = set()
    for p in await store.project_log():
        if p.get("cloud") == cloud and p.get("mode") == "live" and not p.get("deleted_at"):
            taken.add(str(p.get("name") or "").lower())
    checked_cloud = False
    if cloud == "gcp" and user_token("gcp"):
        m = re.match(r"^(.*?)(\d+)$", name)
        prefix = (m.group(1) if m else name) or name
        try:
            q = httpx.QueryParams({"query": f"displayName:{prefix}*", "pageSize": 300})
            d = await _gcp("GET", f"https://cloudresourcemanager.googleapis.com/v3/projects:search?{q}")
            for pr in d.get("projects") or []:
                if pr.get("state") in (None, "ACTIVE"):
                    taken.add(str(pr.get("displayName") or "").lower())
            checked_cloud = True
        except Exception:  # noqa: BLE001 - the R-Cloud-AI record still applies
            checked_cloud = False
    hit = name in taken
    return {"name": name, "taken": hit, "suggestion": _next_name(name, taken) if hit else None, "checked_cloud": checked_cloud}
