"""A2UI v0.8 message builders (standard catalog + R-Cloud-AI's Code, Badge, Meter)."""
from __future__ import annotations

from typing import Any

from .catalog import CLOUDS, KINDS, cost, normalize, quota_use, vcpu


def lit(v: Any) -> dict:
    return v if isinstance(v, dict) else {"literalString": str(v)}


def text(id: str, t: Any, hint: str = "body") -> dict:
    return {"id": id, "component": {"Text": {"text": lit(t), "usageHint": hint}}}


def col(id: str, kids: list[str], **extra: Any) -> dict:
    return {"id": id, "component": {"Column": {"children": {"explicitList": kids}, **extra}}}


def row(id: str, kids: list[str], **extra: Any) -> dict:
    return {"id": id, "component": {"Row": {"children": {"explicitList": kids}, "alignment": "center", **extra}}}


def card(id: str, child: str) -> dict:
    return {"id": id, "component": {"Card": {"child": child}}}


def divider(id: str) -> dict:
    return {"id": id, "component": {"Divider": {}}}


def icon(id: str, name: str) -> dict:
    return {"id": id, "component": {"Icon": {"name": {"literalString": name}}}}


def code(id: str, t: Any) -> dict:
    return {"id": id, "component": {"Code": {"text": lit(t)}}}


def badge(id: str, t: Any, tone: Any) -> dict:
    return {"id": id, "component": {"Badge": {"text": lit(t), "tone": lit(tone)}}}


def button(id: str, label: str, name: str, context: dict | None = None, primary: bool = False) -> list[dict]:
    ctx = [{"key": k, "value": v if isinstance(v, dict) else {"literalString": str(v)}} for k, v in (context or {}).items()]
    return [text(id + "_t", label),
            {"id": id, "component": {"Button": {"child": id + "_t", "primary": primary, "action": {"name": name, "context": ctx}}}}]


def field(id: str, label: str, path: str, kind: str = "shortText") -> dict:
    return {"id": id, "component": {"TextField": {"label": lit(label), "text": {"path": path}, "textFieldType": kind}}}


def choice(id: str, label: str, path: str, options: list[tuple[str, str]]) -> dict:
    return {"id": id, "component": {"MultipleChoice": {"label": lit(label), "selections": {"path": path},
                                                       "options": [{"label": lit(l), "value": v} for l, v in options],
                                                       "maxAllowedSelections": 1}}}


def slider(id: str, label: str, path: str, lo: int, hi: int) -> dict:
    return {"id": id, "component": {"Slider": {"label": lit(label), "value": {"path": path}, "minValue": lo, "maxValue": hi}}}


def to_contents(obj: dict) -> list[dict]:
    out = []
    for k, v in obj.items():
        if isinstance(v, bool):
            out.append({"key": k, "valueBoolean": v})
        elif isinstance(v, (int, float)):
            out.append({"key": k, "valueNumber": v})
        elif isinstance(v, dict):
            out.append({"key": k, "valueMap": to_contents(v)})
        else:
            out.append({"key": k, "valueString": "" if v is None else str(v)})
    return out


def update(sid: str, comps: list) -> dict:
    flat: list[dict] = []
    for c in comps:
        flat.extend(c if isinstance(c, list) else [c])
    return {"surfaceUpdate": {"surfaceId": sid, "components": flat}}


def data(sid: str, obj: dict, path: str = "/") -> dict:
    return {"dataModelUpdate": {"surfaceId": sid, "path": path, "contents": to_contents(obj)}}


def begin(sid: str, root: str = "root") -> dict:
    return {"beginRendering": {"surfaceId": sid, "root": root}}


def estimate(spec: dict, resources: list[dict], target: dict | None = None) -> dict:
    s = normalize(spec)
    k = KINDS.get(s["cloud"], {}).get(s["kind"])
    if not k or s["size"] not in k["sizes"]:
        return {"est": "Pick a size", "quota": "", "tone": "info"}
    if target:
        return {"est": f"About ${cost(s):,} a month if applied", "quota": f'Plan only for {target["id"]}: nothing is created', "tone": "info"}
    q = quota_use(resources, s["cloud"], s["region"], vcpu(s))
    tone = "bad" if q["after"] > q["limit"] else "warn" if q["after"] > q["limit"] * 0.8 else "ok"
    quota = f'{q["after"]} of {q["limit"]} vCPU in {s["region"]} after this' if vcpu(s) else "No vCPU quota used"
    return {"est": f"About ${cost(s):,} a month", "quota": quota, "tone": tone}


def plan_surface(spec: dict, why: str, suggestions: list[str], resources: list[dict], sid: str = "provision",
                 target: dict | None = None) -> list[dict]:
    """The editable provisioning plan: fields bound to /spec, Provision and Discard buttons."""
    s = normalize(spec)
    k = KINDS[s["cloud"]][s["kind"]]
    e = estimate(s, resources, target)
    where = f' in {target["id"]}' if target else ''
    comps: list = [
        icon("ic", {"vm": "server", "k8s": "network", "sql": "database", "storage": "storage", "serverless": "bolt", "network": "network"}[s["kind"]]),
        text("title", f'{k["label"]} on {CLOUDS[s["cloud"]]["label"]}{where}', "h3"), row("head", ["ic", "title"]),
        text("why", {"path": "/why"}, "caption"),
        field("f_name", "Name", "/spec/name"),
        choice("f_region", "Region", "/spec/region", [(r, r) for r in CLOUDS[s["cloud"]]["regions"]]),
        choice("f_size", "Capacity" if s["kind"] == "storage" else "Size", "/spec/size", [(z, z) for z in k["sizes"]]),
    ]
    fields = ["f_name", "f_region", "f_size"]
    if "count" in k:
        label = {"k8s": "Nodes", "serverless": "Warm instances" if s["cloud"] == "gcp" else "Workers"}.get(s["kind"], "Instances")
        comps.append(slider("f_count", label, "/spec/count", *k["count"]))
        fields.append("f_count")
    comps.append(choice("f_env", "Environment", "/spec/env", [("Production", "prod"), ("Staging", "staging"), ("Development", "dev")]))
    fields.append("f_env")
    comps += [col("form", fields), card("formcard", "form"),
              {"id": "b_est", "component": {"Badge": {"text": {"path": "/est"}, "tone": {"literalString": "info"}}}},
              {"id": "b_quota", "component": {"Badge": {"text": {"path": "/quota"}, "tone": {"path": "/tone"}}}},
              row("badges", ["b_est", "b_quota"]),
              button("go", "Write Terraform" if target else "Provision", "provision", {"spec": {"path": "/spec"}}, primary=True),
              button("cancel", "Discard plan", "cancel")]
    btns = ["go", "cancel"]
    for i, q in enumerate(suggestions[:3]):
        comps.append(button(f"sg{i}", q, "ask", {"question": q}))
        btns.append(f"sg{i}")
    comps += [row("actions", btns, distribution="start"), col("root", ["head", "why", "formcard", "badges", "actions"])]
    model = {"spec": {f: s[f] for f in ("cloud", "kind", "name", "region", "size", "count", "env")}, "why": why, **e}
    return [update(sid, comps), data(sid, model), begin(sid)]
