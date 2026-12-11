"""Cloud catalog: regions, resource kinds, sizes, approximate prices, quotas, validation.

Prices are approximate on-demand list prices in USD per month (730 h), rounded.
Each size maps to (vCPU per unit, USD per month per unit).
"""
from __future__ import annotations

import re
from typing import Any

CLOUDS: dict[str, dict[str, Any]] = {
    "gcp": {"label": "Google Cloud", "scope_label": "Project",
            "regions": ["us-central1", "us-east1", "europe-west1", "asia-south1"]},
    "azure": {"label": "Azure", "scope_label": "Resource group",
              "regions": ["eastus", "westus2", "westeurope", "centralindia"]},
}

KINDS: dict[str, dict[str, dict[str, Any]]] = {
    "gcp": {
        "vm": {"label": "Compute Engine VM", "sizes": {"e2-micro": (2, 7), "e2-small": (2, 13), "e2-medium": (2, 25), "e2-standard-2": (2, 49), "e2-standard-4": (4, 98), "n2-standard-8": (8, 283)}, "count": (1, 10)},
        "k8s": {"label": "GKE cluster", "sizes": {"e2-standard-2": (2, 49), "e2-standard-4": (4, 98), "n2-standard-8": (8, 283)}, "count": (1, 12), "fixed": 73},
        "sql": {"label": "Cloud SQL (PostgreSQL)", "sizes": {"db-f1-micro": (0, 9), "db-custom-1-3840": (0, 50), "db-custom-2-7680": (0, 100), "db-custom-4-15360": (0, 200)}},
        "storage": {"label": "Cloud Storage bucket", "sizes": {"100 GB": (0, 2), "1 TB": (0, 20), "5 TB": (0, 100)}},
        "serverless": {"label": "Cloud Run service", "sizes": {"1 vCPU / 512 MiB": (0, 45), "2 vCPU / 1 GiB": (0, 90)}, "count": (0, 10), "per_count": True},
        "network": {"label": "VPC network", "sizes": {"custom subnets": (0, 0)}},
    },
    "azure": {
        "vm": {"label": "Virtual machine", "sizes": {"B1s": (1, 8), "B2s": (2, 30), "D2s_v5": (2, 70), "D4s_v5": (4, 140), "D8s_v5": (8, 280)}, "count": (1, 10)},
        "k8s": {"label": "AKS cluster", "sizes": {"D2s_v5": (2, 70), "D4s_v5": (4, 140), "D8s_v5": (8, 280)}, "count": (1, 12), "fixed": 0},
        "sql": {"label": "Azure SQL Database", "sizes": {"Basic": (0, 5), "S1": (0, 30), "S3": (0, 150), "GP_Gen5_2": (0, 370)}},
        "storage": {"label": "Storage account", "sizes": {"Standard_LRS 1 TB": (0, 19), "Standard_LRS 5 TB": (0, 95), "Standard_GRS 1 TB": (0, 38)}},
        "serverless": {"label": "App Service", "sizes": {"B1": (0, 13), "P1v3": (0, 124), "P2v3": (0, 248)}, "count": (1, 10), "per_count": True},
        "network": {"label": "Virtual network", "sizes": {"10.20.0.0/16": (0, 0)}},
    },
}

# Regional vCPU quota, set to what new pay-as-you-go accounts usually start with.
QUOTA: dict[str, dict[str, int]] = {
    "gcp": {"us-central1": 24, "us-east1": 24, "europe-west1": 24, "asia-south1": 8},
    "azure": {"eastus": 10, "westus2": 4, "westeurope": 10, "centralindia": 4},
}

ENVS = ("prod", "staging", "dev")


def kind_spec(r: dict) -> dict | None:
    return KINDS.get(r.get("cloud", ""), {}).get(r.get("kind", ""))


def vcpu(r: dict) -> int:
    k = kind_spec(r)
    if not k or r.get("size") not in k["sizes"]:
        return 0
    per = k["sizes"][r["size"]][0]
    return per * (int(r.get("count") or 1) if "count" in k else 1)


def cost(r: dict) -> int:
    k = kind_spec(r)
    if not k or r.get("size") not in k["sizes"]:
        return 0
    price = k["sizes"][r["size"]][1]
    if "count" in k:
        n = max(0 if k.get("per_count") else 1, int(r.get("count") or 0))
        return round(price * n + k.get("fixed", 0))
    return round(price + k.get("fixed", 0))


_QUOTA_DEFAULT = {c: dict(v) for c, v in QUOTA.items()}


def reset_quota() -> None:
    """Undo quota increases granted by the quota runbook (sandbox reset)."""
    for c, v in _QUOTA_DEFAULT.items():
        QUOTA[c].clear()
        QUOTA[c].update(v)


def quota_use(resources: list[dict], cloud: str, region: str, extra: int = 0) -> dict:
    used = sum(vcpu(r) for r in resources if r["cloud"] == cloud and r["region"] == region and r.get("status") != "failed")
    return {"used": used, "limit": QUOTA.get(cloud, {}).get(region, 0), "after": used + extra}


def normalize(spec: dict) -> dict:
    s = dict(spec or {})
    c = str(s.get("cloud", "")).lower()
    s["cloud"] = "azure" if re.search(r"azure|microsoft", c) else "gcp" if re.search(r"gcp|google", c) else c
    k = str(s.get("kind", "")).lower()
    if k not in KINDS["gcp"]:
        k = ("k8s" if re.search(r"gke|aks|kube|k8s|cluster", k) else "sql" if re.search(r"sql|db|data", k)
             else "storage" if re.search(r"bucket|stor|blob", k) else "serverless" if re.search(r"run|app|serverless|web", k)
             else "network" if re.search(r"vpc|vnet|net", k) else "vm" if re.search(r"vm|instance|machine|compute", k) else k)
    s["kind"] = k
    for f in ("name", "region", "size"):
        s[f] = str(s.get(f, "")).strip()
    try:
        s["count"] = int(s.get("count") if s.get("count") not in (None, "") else 1)
    except (TypeError, ValueError):
        s["count"] = 1
    s["env"] = s.get("env") if s.get("env") in ENVS else "dev"
    return s


def validate(s: dict, resources: list[dict]) -> list[str]:
    errs: list[str] = []
    if s["cloud"] not in CLOUDS:
        return ["Cloud must be gcp or azure."]
    k = kind_spec(s)
    if not k:
        errs.append(f'Unknown resource type "{s["kind"]}".')
    regions = CLOUDS[s["cloud"]]["regions"]
    if s["region"] not in regions:
        errs.append(f'Region "{s["region"]}" is not enabled; use one of {", ".join(regions)}.')
    if k and s["size"] not in k["sizes"]:
        errs.append(f'Size "{s["size"]}" is not offered for {k["label"]}.')
    if k and "count" in k:
        lo, hi = k["count"]
        if not lo <= s["count"] <= hi:
            errs.append(f"Count must be between {lo} and {hi}.")
    storage_acct = s["cloud"] == "azure" and s["kind"] == "storage"
    pattern = r"^[a-z0-9]{3,24}$" if storage_acct else r"^[a-z][a-z0-9-]{1,61}[a-z0-9]$"
    if not re.match(pattern, s["name"]):
        errs.append("Storage account names are 3 to 24 lowercase letters and digits." if storage_acct
                    else "Names start with a letter and use lowercase letters, digits and hyphens (3 to 63).")
    if any(r["cloud"] == s["cloud"] and r["name"] == s["name"] for r in resources):
        errs.append(f'A resource called "{s["name"]}" already exists in {CLOUDS[s["cloud"]]["label"]}.')
    return errs


def catalog_json() -> dict:
    """Compact catalog for prompts and the frontend."""
    return {c: {"label": CLOUDS[c]["label"], "regions": CLOUDS[c]["regions"], "quota": QUOTA[c],
                "kinds": {k: {"label": v["label"], "sizes": {n: list(p) for n, p in v["sizes"].items()},
                              "count": list(v["count"]) if "count" in v else None, "fixedMonthly": v.get("fixed", 0)}
                          for k, v in KINDS[c].items()}}
            for c in CLOUDS}
