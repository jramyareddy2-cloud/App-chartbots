"""A2UI v0.8 message builders (standard catalog + R-Cloud-AI's Code, Badge, Meter)."""
from __future__ import annotations

from typing import Any

from .catalog import APIS, CLOUDS, KINDS, api_label, cost, normalize, quota_use, vcpu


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
    if s["kind"] == "apis":
        n = len([a for a in s["size"].split(", ") if a])
        what = "API" if s["cloud"] == "gcp" else "provider"
        verb = "turn on" if s["cloud"] == "gcp" else "register"
        return {"est": f'{n} {what}{"" if n == 1 else "s"} to {verb}' if n else f"Name the {what}s to {verb}",
                "quota": f'Plan only for {target["id"]}: nothing changes' if target else "Pick a real project as the target",
                "tone": "info" if n else "warn"}
    if not k or s["size"] not in k["sizes"]:
        return {"est": "Pick a size", "quota": "", "tone": "info"}
    price = f"About ${cost(s):,} a month" if cost(s) else "Usage-based pricing"
    if target:
        return {"est": f"{price} if applied" if cost(s) else price, "quota": f'Plan only for {target["id"]}: nothing is created', "tone": "info"}
    q = quota_use(resources, s["cloud"], s["region"], vcpu(s))
    tone = "bad" if q["after"] > q["limit"] else "warn" if q["after"] > q["limit"] * 0.8 else "ok"
    quota = f'{q["after"]} of {q["limit"]} vCPU in {s["region"]} after this' if vcpu(s) else "No vCPU quota used"
    return {"est": price, "quota": quota, "tone": tone}


def api_list_surface(cloud: str, target: dict | None = None, sid: str = "provision") -> list[dict]:
    """The APIs (Google Cloud) or resource providers (Azure) the planner can turn on, each with an Enable button."""
    gcp = cloud == "gcp"
    what = "APIs" if gcp else "resource providers"
    where = f' for {target["id"]}' if target else ""
    rows: list[str] = []
    comps: list = [icon("ic", "bolt"), text("title", f'{len(APIS[cloud])} {what} you can {"turn on" if gcp else "register"}{where}', "h3"),
                   row("head", ["ic", "title"]),
                   text("why", ("Pick one to draft an Enable APIs plan, or type several, for example: enable BigQuery and Pub/Sub. "
                                "Any other Google API works too if you type its full ID, such as dataproc.googleapis.com.") if gcp else
                        ("Pick one to draft a plan, or type several, for example: register Storage and Key Vault. "
                         "Providers are registered for the whole subscription."), "caption")]
    for i, (name, label, _) in enumerate(APIS[cloud]):
        verb = "Enable" if gcp else "Register"
        comps += [text(f"c{i}", f"**{label}**  `{name}`"),
                  button(f"e{i}", verb, "ask", {"question": f'{verb} the {label} {"API" if gcp else "provider"}'})]
        comps.append(row(f"r{i}", [f"c{i}", f"e{i}"], distribution="spaceBetween"))
        rows.append(f"r{i}")
        if i < len(APIS[cloud]) - 1:
            comps.append(divider(f"v{i}"))
            rows.append(f"v{i}")
    comps += [col("list", rows), card("listcard", "list")]
    kids = ["head", "why", "listcard"]
    if target:
        check = (f"gcloud services list --enabled --project={target['id']}" if gcp
                 else "az provider list --query \"[?registrationState=='Registered'].namespace\" -o tsv")
        comps += [text("chk_t", f'To see which are already on{where}, run:', "caption"), code("chk", check)]
        kids += ["chk_t", "chk"]
    else:
        comps.append(text("tip", "Pick a real project as the Target project to plan the change for it.", "caption"))
        kids.append("tip")
    comps.append(col("root", kids))
    return [update(sid, comps), data(sid, {}), begin(sid)]


def plan_surface(spec: dict, why: str, suggestions: list[str], resources: list[dict], sid: str = "provision",
                 target: dict | None = None) -> list[dict]:
    """The editable provisioning plan: fields bound to /spec, Provision and Discard buttons."""
    s = normalize(spec)
    k = KINDS[s["cloud"]][s["kind"]]
    e = estimate(s, resources, target)
    where = f' in {target["id"]}' if target else ''
    if s["kind"] == "apis":
        gcp = s["cloud"] == "gcp"
        known = ", ".join(l for _, l, _ in APIS[s["cloud"]][:10])
        comps = [
            icon("ic", "bolt"), text("title", f'{k["label"]} on {CLOUDS[s["cloud"]]["label"]}{where}', "h3"), row("head", ["ic", "title"]),
            text("why", {"path": "/why"}, "caption"),
            field("f_apis", "APIs to turn on" if gcp else "Resource providers to register", "/spec/size", "longText"),
            text("f_help", f"Separate with commas. Names or full IDs, for example {known}.", "caption"),
            field("f_name", "Change name", "/spec/name"),
            col("form", ["f_apis", "f_help", "f_name"]), card("formcard", "form"),
            {"id": "b_est", "component": {"Badge": {"text": {"path": "/est"}, "tone": {"path": "/tone"}}}},
            {"id": "b_quota", "component": {"Badge": {"text": {"path": "/quota"}, "tone": {"literalString": "info"}}}},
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
