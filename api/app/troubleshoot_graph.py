"""Scripted troubleshooting as a LangGraph state machine.

Each HTTP request carries the runbook state and one user action. The graph routes
the action to a node (run / next / apply / verify), the node updates the state and
the estate, and the render node turns the state into A2UI messages. The state goes
back to the browser, so the graph needs no server-side checkpointer and runs on
stateless serverless functions.
"""
from __future__ import annotations

import time
from typing import Any, TypedDict

from langgraph.graph import END, START, StateGraph

from . import a2ui as A
from .runbooks import DEFS, best_region, choices_for, headroom, raise_quota
from .store import store

SID = "runbook"


class RBState(TypedDict, total=False):
    rb: str
    res_id: str
    i: int
    ran: bool
    choice: str
    done: bool
    started: int
    log: list[dict]
    action: dict
    error: str
    messages: list[dict]


def _now() -> int:
    return int(time.time() * 1000)


def _note(state: RBState, text: str) -> list[dict]:
    return (state.get("log") or []) + [{"ts": _now(), "text": text}]


def route(state: RBState) -> str:
    name = (state.get("action") or {}).get("name", "start")
    return name if name in ("run", "next", "apply", "verify") else "render"


async def run_check(state: RBState) -> RBState:
    st = DEFS[state["rb"]]["steps"][state["i"]]
    return {"ran": True, "log": _note(state, f"Ran: {st['title']}")}


async def next_step(state: RBState) -> RBState:
    return {"i": min(state["i"] + 1, len(DEFS[state["rb"]]["steps"]) - 1), "ran": False}


async def apply_fix(state: RBState) -> RBState:
    r = await store.get(state["res_id"])
    res = await store.resources()
    st = DEFS[state["rb"]]["steps"][state["i"]]
    picked = str((state.get("action") or {}).get("context", {}).get("choice") or "")
    ch = next((c for c in choices_for(state["rb"], st, r, res) if c["value"] == picked), None)
    if not ch:
        return {"error": "Pick a remediation first."}
    await store.event("info", f'Runbook "{DEFS[state["rb"]]["title"]}" on {r["name"]}: applied "{ch["label"]}"', res=r["id"])
    return {"choice": picked, "ran": True, "error": "", "log": _note(state, f"Applied fix: {ch['label']}")}


async def verify(state: RBState) -> RBState:
    r = await store.get(state["res_id"])
    fields: dict[str, Any] = {"status": "healthy", "incident": None}
    c = state.get("choice") or ""
    if c.startswith("move:"):
        fields["region"] = c[5:]
    if state["rb"] == "quota" and c == "raise":
        raise_quota(r)
    opened = (r.get("incident") or {}).get("opened") or state.get("started") or _now()
    mins = max(1, round((_now() - opened) / 60000))
    await store.patch(r["id"], fields)
    await store.event("ok", f'Resolved "{DEFS[state["rb"]]["title"]}" on {r["name"]} in {mins} min', res=r["id"], mttr=mins)
    return {"ran": True, "done": True, "log": _note(state, "Verification passed")}


def _postmortem(d: dict, r: dict, log: list[dict]) -> str:
    lines = "\n".join(f"- {time.strftime('%H:%M', time.gmtime(e['ts'] / 1000))} UTC  {e['text']}" for e in log)
    return (f"# {d['title']}: {r['name']}\nSeverity: {d['sev']}\n\n## Impact\n{d['symptom'](r)}\n\n## Timeline\n{lines}\n\n"
            "## Follow-ups\n- Alert before this symptom reaches users\n- Record the fix in the service runbook\n- Review the change that triggered it")


async def render(state: RBState) -> RBState:
    r = await store.get(state["res_id"]) or {"name": "(removed)", "region": "", "cloud": "gcp", "id": ""}
    res = await store.resources()
    d = DEFS[state["rb"]]
    st = d["steps"][state["i"]]
    c = state.get("choice") or ""
    comps: list = [A.badge("sev", d["sev"], "bad" if d["sev"] == "SEV1" else "info" if d["sev"] == "SEV4" else "warn"),
                   A.text("ttl", f"{d['title']} on {r['name']}", "h3"), A.row("hdr", ["sev", "ttl"]),
                   A.text("sym", d["symptom"](r), "caption"), A.divider("div1")]
    kids = ["hdr", "sym", "div1"]
    if state.get("done"):
        comps += [A.icon("okic", "check"), A.text("okt", "Incident resolved", "h3"), A.row("okrow", ["okic", "okt"]),
                  A.text("oks", f"{r['name']} is healthy again. Every command and the fix are in the activity log."),
                  A.text("pmh", "Postmortem draft", "h4"), A.code("pm", _postmortem(d, r, state.get("log") or [])),
                  A.button("closebtn", "Close runbook", "close", primary=True)]
        kids += ["okrow", "oks", "pmh", "pm", "closebtn"]
    else:
        comps.append(A.text("stp", f"Step {state['i'] + 1} of {len(d['steps'])}: {st['title']}", "h4"))
        kids.append("stp")
        if st.get("text"):
            comps.append(A.text("stx", st["text"]))
            kids.append("stx")
        if "choices" in st:
            chs = choices_for(state["rb"], st, r, res)
            comps.append(A.choice("pick", "Pick a remediation", "/choice", [(x["label"], x["value"]) for x in chs]))
            kids.append("pick")
            sel = next((x for x in chs if x["value"] == c), None)
            if state.get("ran") and sel:
                comps += [A.code("cmd", sel["cmd"]), A.text("olab", "Output", "caption"), A.code("out", sel["out"])]
                kids += ["cmd", "olab", "out"]
        else:
            comps.append(A.code("cmd", st["cmd"](r, c)))
            kids.append("cmd")
            if state.get("ran"):
                out, finding = st["out"](r, c), st.get("finding")
                if state["rb"] == "quota" and state["i"] == 1:
                    out = "\n".join(f"{h['region']:<14} {h['used']:>3} / {h['limit']}   free {h['limit'] - h['used']}" for h in headroom(r, res))
                    b = best_region(r, res)
                    finding = f"{b['region']} has {b['limit'] - b['used']} vCPU free, enough for {r['name']}." if b else "No region has enough free vCPU; request an increase."
                comps += [A.text("olab", "Output", "caption"), A.code("out", out)]
                kids += ["olab", "out"]
                if finding:
                    comps.append(A.badge("fnd", finding, "info"))
                    kids.append("fnd")
        btns = []
        if not state.get("ran"):
            label, name = (("Apply selected fix", "apply") if "choices" in st else ("Verify and close incident", "verify") if st.get("verify") else ("Run check", "run"))
            comps.append(A.button("go", label, name, {"choice": {"path": "/choice"}} if name == "apply" else None, primary=True))
            btns.append("go")
        elif not st.get("verify"):
            comps.append(A.button("go", "Next step", "next", primary=True))
            btns.append("go")
        comps.append(A.button("esc", "Ask the Advanced AI to look", "escalate"))
        btns.append("esc")
        comps.append(A.row("btns", btns))
        kids.append("btns")
    comps.append(A.col("root", kids))
    return {"messages": [A.update(SID, comps), A.data(SID, {"choice": c}), A.begin(SID)]}


def build_graph():
    g = StateGraph(RBState)
    for name, fn in (("run", run_check), ("next", next_step), ("apply", apply_fix), ("verify", verify), ("render", render)):
        g.add_node(name, fn)
    g.add_conditional_edges(START, route, {"run": "run", "next": "next", "apply": "apply", "verify": "verify", "render": "render"})
    for name in ("run", "next", "apply", "verify"):
        g.add_edge(name, "render")
    g.add_edge("render", END)
    return g.compile()


graph = build_graph()


async def start(res_id: str) -> RBState | None:
    r = await store.get(res_id)
    if not r or not r.get("incident") or r["incident"].get("rb") not in DEFS:
        return None
    state: RBState = {"rb": r["incident"]["rb"], "res_id": res_id, "i": 0, "ran": False, "choice": "", "done": False,
                      "started": _now(), "log": [], "action": {"name": "start"}}
    return await graph.ainvoke(state)


async def act(state: RBState, action: dict) -> RBState:
    state = {**state, "action": action, "error": ""}
    return await graph.ainvoke(state)


def public(state: RBState) -> dict:
    """State the browser keeps and sends back (no messages, no action)."""
    return {k: v for k, v in state.items() if k not in ("messages", "action")}
