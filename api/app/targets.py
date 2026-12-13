"""Target projects for "Add a resource": the sample estate, or a real Google Cloud
project / Azure resource group.

For a real target nothing is created. The plan becomes readiness checks (does the
project exist, is billing linked, are the needed APIs / providers on), Terraform
and CLI aimed at that project, and a cost estimate. Then it stops.

Checks are live only when the server has credentials and the operator passcode was
given; otherwise each check is "not checked" with the command to check it yourself.
"""
from __future__ import annotations

import re
from typing import Any

from . import projects as P
from .catalog import KINDS, api_label, cost, normalize
from .iac import cli, terraform

# APIs / resource providers each kind needs.
NEEDS = {
    "gcp": {
        "vm": ["compute.googleapis.com"],
        "k8s": ["container.googleapis.com", "compute.googleapis.com"],
        "sql": ["sqladmin.googleapis.com"],
        "storage": ["storage.googleapis.com"],
        "serverless": ["run.googleapis.com"],
        "network": ["compute.googleapis.com"],
    },
    "azure": {
        "vm": ["Microsoft.Compute", "Microsoft.Network"],
        "k8s": ["Microsoft.ContainerService"],
        "sql": ["Microsoft.Sql"],
        "storage": ["Microsoft.Storage"],
        "serverless": ["Microsoft.Web"],
        "network": ["Microsoft.Network"],
    },
}

ID_RE = {"gcp": P.GCP_ID, "azure": P.AZ_RG}


class TargetError(ValueError):
    pass


def parse(raw: Any) -> dict | None:
    """None means the sample estate. Otherwise {"cloud", "id"} with a valid id."""
    if not raw or not isinstance(raw, dict) or raw.get("cloud") in (None, "", "demo"):
        return None
    cloud, tid = raw.get("cloud"), str(raw.get("id", "")).strip()
    if cloud not in ID_RE:
        raise TargetError("Target cloud must be gcp or azure.")
    if not ID_RE[cloud].match(tid):
        raise TargetError("That is not a valid Google Cloud project ID." if cloud == "gcp" else "That is not a valid Azure resource group name.")
    return {"cloud": cloud, "id": tid}


async def list_targets(allowed: dict[str, bool]) -> dict:
    """Real projects and resource groups the signed-in account (or the server's credentials) can see."""
    live, opts = any(allowed.values()), allowed
    out: list[dict] = []
    errors: dict[str, str] = {}
    if live and opts["gcp"]:
        try:
            r = await P._gcp("GET", "https://cloudresourcemanager.googleapis.com/v3/projects:search?pageSize=100")
            for p in r.get("projects", []):
                if p.get("state") == "ACTIVE":
                    out.append({"cloud": "gcp", "id": p["projectId"], "label": p.get("displayName") or p["projectId"],
                                "detail": f'Project {p["projectId"]}', "managed": (p.get("labels") or {}).get("managed-by") == "r-cloud-ai"})
        except P.CloudError as e:
            errors["gcp"] = str(e)
    if live and opts["azure"]:
        try:
            r = await P._azure("GET", f"/subscriptions/{P._sub()}/resourcegroups")
            for g in r.get("value", []):
                out.append({"cloud": "azure", "id": g["name"], "label": g["name"], "detail": f'Resource group in {g.get("location")}',
                            "managed": (g.get("tags") or {}).get("managed-by") == "r-cloud-ai"})
        except P.CloudError as e:
            errors["azure"] = str(e)
    out.sort(key=lambda t: (not t["managed"], t["cloud"], t["id"]))
    return {"targets": out, "errors": errors, "can_list": opts}


def _check(label: str, status: str, detail: str, fix: str = "") -> dict:
    return {"label": label, "status": status, "detail": detail, "fix": fix}


async def readiness(s: dict, t: dict, live: bool) -> list[dict]:
    apis = s["kind"] == "apis"
    pid = t["id"]
    needs = [a for a in s["size"].split(", ") if a] if apis else NEEDS[t["cloud"]].get(s["kind"], [])
    checks: list[dict] = []
    if apis:
        return await _api_readiness(s, t, live, needs)
    if t["cloud"] == "gcp":
        if not live:
            checks.append(_check("Project exists", "unknown", "Not checked: live mode is off.", f"gcloud projects describe {pid}"))
            checks.append(_check("Billing account linked", "unknown", f'{KINDS["gcp"][s["kind"]]["label"]} needs billing.',
                                 f"gcloud billing projects describe {pid} --format='value(billingEnabled)'"))
            for a in needs:
                checks.append(_check(f"{a} enabled", "unknown", "Not checked.", f"gcloud services list --enabled --project={pid} --filter=config.name={a}"))
            return checks
        try:
            p = await P._gcp("GET", f"https://cloudresourcemanager.googleapis.com/v3/projects/{pid}")
            checks.append(_check("Project exists", "pass" if p.get("state") == "ACTIVE" else "fail", f'State {p.get("state")}.'))
        except P.CloudError as e:
            checks.append(_check("Project exists", "fail", f"{e} (HTTP {e.status})", f"gcloud projects describe {pid}"))
            return checks
        try:
            b = await P._gcp("GET", f"https://cloudbilling.googleapis.com/v1/projects/{pid}/billingInfo")
            on = bool(b.get("billingEnabled"))
            checks.append(_check("Billing account linked", "pass" if on else "fail",
                                 "Billing is linked; applying this would be charged." if on else "No billing account: this resource cannot be created until one is linked.",
                                 "" if on else f"gcloud billing projects link {pid} --billing-account=BILLING_ACCOUNT_ID"))
        except P.CloudError:
            checks.append(_check("Billing account linked", "unknown", "Could not read billing with these credentials.",
                                 f"gcloud billing projects describe {pid}"))
        for a in needs:
            try:
                sv = await P._gcp("GET", f"https://serviceusage.googleapis.com/v1/projects/{pid}/services/{a}")
                on = sv.get("state") == "ENABLED"
                checks.append(_check(f"{a} enabled", "pass" if on else "fail", "Enabled." if on else "Not enabled.",
                                     "" if on else f"gcloud services enable {a} --project={pid}"))
            except P.CloudError as e:
                checks.append(_check(f"{a} enabled", "unknown", str(e), f"gcloud services enable {a} --project={pid}"))
        return checks

    if not live:
        checks.append(_check("Resource group exists", "unknown", "Not checked: live mode is off.", f"az group show --name {pid}"))
        for ns in needs:
            checks.append(_check(f"{ns} registered", "unknown", "Not checked.", f"az provider show --namespace {ns} --query registrationState"))
        return checks
    try:
        g = await P._azure("GET", f"/subscriptions/{P._sub()}/resourcegroups/{pid}")
        checks.append(_check("Resource group exists", "pass", f'In {g.get("location")}.'))
    except P.CloudError as e:
        checks.append(_check("Resource group exists", "fail", f"{e} (HTTP {e.status})", f"az group show --name {pid}"))
        return checks
    for ns in needs:
        try:
            pr = await P._azure("GET", f"/subscriptions/{P._sub()}/providers/{ns}")
            on = pr.get("registrationState") == "Registered"
            checks.append(_check(f"{ns} registered", "pass" if on else "fail", pr.get("registrationState", "?"),
                                 "" if on else f"az provider register --namespace {ns}"))
        except P.CloudError as e:
            checks.append(_check(f"{ns} registered", "unknown", str(e), f"az provider register --namespace {ns}"))
    return checks


async def _api_readiness(s: dict, t: dict, live: bool, apis: list[str]) -> list[dict]:
    """For an "Enable APIs" plan: does the project exist, and which of the APIs are already on.
    An API that is off is not a blocker: turning it on is what the plan does."""
    pid, gcp = t["id"], t["cloud"] == "gcp"
    checks: list[dict] = []
    if gcp:
        try:
            p = await P._gcp("GET", f"https://cloudresourcemanager.googleapis.com/v3/projects/{pid}") if live else None
            checks.append(_check("Project exists", "pass" if p and p.get("state") == "ACTIVE" else "unknown" if not live else "fail",
                                 f'State {p.get("state")}.' if p else "Not checked: live mode is off.", "" if p else f"gcloud projects describe {pid}"))
        except P.CloudError as e:
            return [_check("Project exists", "fail", f"{e} (HTTP {e.status})", f"gcloud projects describe {pid}")]
    else:
        try:
            g = await P._azure("GET", f"/subscriptions/{P._sub()}/resourcegroups/{pid}") if live else None
            checks.append(_check("Resource group exists", "pass" if g else "unknown",
                                 f'In {g.get("location")}.' if g else "Not checked: live mode is off.", "" if g else f"az group show --name {pid}"))
        except P.CloudError as e:
            return [_check("Resource group exists", "fail", f"{e} (HTTP {e.status})", f"az group show --name {pid}")]
    for a in apis:
        label = f"{api_label(t['cloud'], a)} ({a})"
        fix = f"gcloud services enable {a} --project={pid}" if gcp else f"az provider register --namespace {a}"
        if not live:
            checks.append(_check(label, "unknown", "Not checked: this plan turns it on.", fix))
            continue
        try:
            if gcp:
                sv = await P._gcp("GET", f"https://serviceusage.googleapis.com/v1/projects/{pid}/services/{a}")
                on = sv.get("state") == "ENABLED"
            else:
                pr = await P._azure("GET", f"/subscriptions/{P._sub()}/providers/{a}")
                on = pr.get("registrationState") == "Registered"
            checks.append(_check(label, "pass" if on else "unknown", "Already on: nothing to do." if on else "Off now: this plan turns it on.", "" if on else fix))
        except P.CloudError as e:
            checks.append(_check(label, "fail", f"{e} (HTTP {e.status})", fix))
    return checks


async def plan(spec: dict, t: dict, live: bool) -> dict:
    s = normalize(spec)
    if s["cloud"] != t["cloud"]:
        raise TargetError(f'The plan is for {describe_cloud(s["cloud"])} but the target is {describe(t)}.')
    checks = await readiness(s, t, live)
    blockers = [c for c in checks if c["status"] == "fail"]
    return {
        "target": t, "spec": s, "live": live, "checks": checks,
        "ready": not blockers and all(c["status"] == "pass" for c in checks),
        "blockers": len(blockers),
        "monthly": cost(s),
        "cli": cli(s, t), "terraform": terraform(s, t),
        "stop": ("Plan only. No API was switched on and Terraform was not applied. Review it and apply it, or run the command, to turn them on."
                 if s["kind"] == "apis" else
                 "Plan only. Nothing was created and Terraform was not applied. Review it and apply it yourself if you want this resource."),
    }


def describe(t: dict | None) -> str:
    if not t:
        return "the sample estate"
    return f'Google Cloud project {t["id"]}' if t["cloud"] == "gcp" else f'Azure resource group {t["id"]}'


def safe_id(t: dict | None) -> str:
    return re.sub(r"[^A-Za-z0-9._()-]", "", t["id"]) if t else ""


def describe_cloud(c: str) -> str:
    return "Google Cloud" if c == "gcp" else "Azure"
