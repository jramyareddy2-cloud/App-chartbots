"""Live provisioning agent: Google ADK LlmAgent running Claude through the Anthropic API.

Claude answers each turn in A2UI. For provisioning it calls `show_plan`, which
validates the spec and builds the editable plan surface with server-side code, so
the form is always well-formed. For anything else (questions, comparisons, fixes)
it writes its own A2UI messages.
"""
from __future__ import annotations

import json
import os
import re
import uuid
from typing import Any

from google.adk.agents import LlmAgent
from google.adk.models.anthropic_llm import AnthropicGenerateContentConfig, AnthropicLlm
from google.adk.runners import InMemoryRunner
from google.genai import types

from . import a2ui as A
from .catalog import CLOUDS, QUOTA, catalog_json, cost, normalize, quota_use, validate, vcpu

MODEL = os.getenv("MERIDIAN_MODEL", "claude-opus-5-5")
APP = "r-cloud-ai"


class AgentError(Exception):
    pass


def configured() -> bool:
    return bool(os.getenv("ANTHROPIC_API_KEY") or os.getenv("ANTHROPIC_AUTH_TOKEN") or os.getenv("MERIDIAN_USE_ANT_PROFILE"))


def _llm() -> AnthropicLlm:
    return AnthropicLlm(model=MODEL, max_tokens=16000)


A2UI_SPEC = """A2UI v0.8 messages (each an object with exactly one key), always for surfaceId "provision":
- {"surfaceUpdate":{"surfaceId":"provision","components":[{"id":"root","component":{"Column":{"children":{"explicitList":["a","b"]}}}}, ...]}}  flat list; children referenced by id
- {"dataModelUpdate":{"surfaceId":"provision","path":"/","contents":[{"key":"k","valueString":"v"}]}}
- {"beginRendering":{"surfaceId":"provision","root":"root"}}  send last
Bound value BV: {"literalString":"..."} | {"literalNumber":n} | {"path":"/x"}
Components: Column/Row {children:{explicitList:[ids]}}; Card {child}; Divider {}; Text {text:BV, usageHint:"h3"|"h4"|"body"|"caption"} (supports **bold** and `code`); Icon {name:BV cloud|server|database|storage|network|bolt|money|shield|check|warning|error|info}; Button {child:<Text id>, primary:bool, action:{name, context:[{key, value:BV}]}}; custom: Code {text:BV} for commands; Badge {text:BV, tone:BV ok|warn|bad|info}; Meter {label:BV, value:BV 0-100}.
Suggestion buttons use action {"name":"ask","context":[{"key":"question","value":{"literalString":"<follow-up request>"}}]}."""


def _instruction(resources: list[dict], target: dict | None = None) -> str:
    rows = "\n".join(f'{r["cloud"]} | {r["kind"]} | {r["name"]} | {r["region"]} | {r["size"]} | {r["count"]} | {r["env"]} | {r["status"]}'
                     for r in resources)
    quota = "; ".join(f"{c} {g}: {quota_use(resources, c, g)['used']}/{lim}" for c in QUOTA for g, lim in QUOTA[c].items())
    return f"""You are R-Cloud-AI, the provisioning agent in a cloud operations console for Google Cloud and Azure. The user sees only the UI you produce.

For a provisioning request:
1. Choose cloud, kind (vm|k8s|sql|storage|serverless|network), name, region, size, count and env from the catalog that fit the stated purpose. Prefer the cheaper option when unsure; if no cloud is named, pick the better fit.
2. Call `show_plan` with those values, a one-sentence `why`, and up to 3 short follow-up suggestions. If it returns errors (bad name, quota, unknown size), fix the values and call it again.
3. Then reply with ONE short sentence for the chat log, nothing else. Never claim anything was created: the user edits the plan and presses Provision.
Several resources requested: plan the first; offer the rest as suggestions.

For anything else (costs, comparisons, what exists, how to fix something): do not call show_plan. Reply with ONE JSON object only:
{{"say":"<one sentence>","messages":[<A2UI messages>]}}
Use real gcloud / az commands in Code components and add suggestion buttons.

{A2UI_SPEC}

Names: lowercase letters, digits and hyphens, starting with a letter, 3-63 chars; Azure storage accounts 3-24 lowercase letters and digits. Never reuse a name in the estate.
To turn on APIs (Google Cloud) or register resource providers (Azure), call show_plan with kind "apis", a short name such as "enable-bigquery", any enabled region, and size = the comma-separated service names (e.g. "bigquery.googleapis.com, pubsub.googleapis.com" or "Microsoft.Storage, Microsoft.KeyVault"). This only works with a real target project.

Catalog (sizes are [vCPU per unit, USD per month per unit]; total = price x count + fixedMonthly):
{json.dumps(catalog_json(), separators=(",", ":"))}

Current estate (cloud | kind | name | region | size | count | env | status):
{rows}

Regional vCPU used/limit: {quota}""" + (_target_note(target) if target else "")


def _target_note(t: dict) -> str:
    cloud = "Google Cloud" if t["cloud"] == "gcp" else "Azure"
    scope = "project" if t["cloud"] == "gcp" else "resource group"
    return f"""

TARGET: the user is planning for their REAL {cloud} {scope} "{t["id"]}", not the sample estate above.
- Only plan resources on {t["cloud"]}; show_plan rejects any other cloud. If they ask for the other cloud, say this target is {cloud} and suggest switching target.
- The sample estate's names and vCPU quota do not apply here.
- Nothing is created: the plan's button is labelled "Write Terraform" (not Provision); it writes Terraform and readiness checks, then stops. Say "press Write Terraform" in your sentence. Prefer the smallest size that fits; real money is involved if they apply it."""


def _history_text(history: list[dict]) -> str:
    if not history:
        return ""
    lines = [f'{h["role"]}: {h["content"][:600]}' for h in history[-8:]]
    return "Earlier in this conversation:\n" + "\n".join(lines) + "\n\nNew message:\n"


def _parse_json(text: str) -> Any:
    text = text.strip()
    m = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if m:
        text = m.group(1)
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end < start:
        raise ValueError("no JSON object")
    return json.loads(text[start:end + 1])


def _force_surface(messages: list, sid: str) -> list[dict]:
    out = []
    for m in messages:
        if isinstance(m, dict) and len(m) == 1:
            body = next(iter(m.values()))
            if isinstance(body, dict):
                body["surfaceId"] = sid
            out.append(m)
    if not out:
        raise ValueError("no A2UI messages")
    return out


async def _run(agent: LlmAgent, prompt: str) -> str:
    runner = InMemoryRunner(agent=agent, app_name=APP)
    sid, uid = uuid.uuid4().hex, "web"
    await runner.session_service.create_session(app_name=APP, user_id=uid, session_id=sid)
    final = ""
    async for event in runner.run_async(user_id=uid, session_id=sid,
                                        new_message=types.Content(role="user", parts=[types.Part(text=prompt)])):
        if event.error_message:
            raise AgentError(event.error_message)
        if event.is_final_response() and event.content and event.content.parts:
            final = "".join(p.text or "" for p in event.content.parts if not p.thought)
    return final


async def turn(message: str, history: list[dict], resources: list[dict], target: dict | None = None) -> dict:
    captured: dict[str, Any] = {}

    def show_plan(cloud: str, kind: str, name: str, region: str, size: str, count: int, env: str,
                  why: str, suggestions: list[str]) -> dict:
        """Validate a provisioning plan and show it to the user as an editable A2UI form.

        Args:
          cloud: "gcp" or "azure".
          kind: one of vm, k8s, sql, storage, serverless, network.
          name: resource name, unique in the estate.
          region: a region enabled for that cloud.
          size: a size from the catalog for that cloud and kind.
          count: nodes / instances / workers (1 when the kind has no count).
          env: "prod", "staging" or "dev".
          why: one sentence explaining the choices.
          suggestions: up to 3 short follow-up requests the user might want next.

        Returns:
          {"ok": true, "monthly_cost_usd": n, "quota": "..."} when shown, or {"ok": false, "errors": [...]} to fix.
        """
        s = normalize({"cloud": cloud, "kind": kind, "name": name, "region": region, "size": size, "count": count, "env": env})
        pool = [] if target else resources
        errs = validate(s, pool)
        if target and s["cloud"] != target["cloud"]:
            errs.append(f'The target is a {target["cloud"]} project; plan on {target["cloud"]}.')
        need, q = vcpu(s), quota_use(pool, s["cloud"], s["region"], vcpu(s)) if s["cloud"] in CLOUDS else {"after": 0, "limit": 0, "used": 0}
        if not target and need and q["after"] > q["limit"]:
            errs.append(f'{s["region"]} has {q["limit"] - q["used"]} vCPU free but this needs {need}; choose another region or a smaller size.')
        if errs:
            return {"ok": False, "errors": errs}
        captured["messages"] = A.plan_surface(s, why, [str(x) for x in (suggestions or [])][:3], pool, target=target)
        return {"ok": True, "monthly_cost_usd": cost(s), "quota": f'{q["after"]} of {q["limit"]} vCPU in {s["region"]}'}

    text = _instruction(resources, target)
    # A callable instruction stops ADK from treating {braces} in the A2UI examples as state variables.
    agent = LlmAgent(name="provisioner", model=_llm(), instruction=lambda _ctx: text, tools=[show_plan],
                     generate_content_config=AnthropicGenerateContentConfig(effort="medium"))
    reply = await _run(agent, _history_text(history) + message)
    if "messages" in captured:
        say = reply.strip().splitlines()[0] if reply.strip() else "Plan ready. Edit anything, then press Provision."
        return {"say": say[:300], "messages": captured["messages"]}
    try:
        val = _parse_json(reply)
        return {"say": str(val.get("say", ""))[:300], "messages": _force_surface(val.get("messages") or [], "provision")}
    except (ValueError, json.JSONDecodeError, AttributeError):
        if not reply.strip():
            raise AgentError("empty reply")
        return {"say": "Here is what I found.", "messages": [A.update("provision", [A.text("t", reply.strip()), A.col("root", ["t"])]), A.begin("provision")]}


async def diagnose(ctx: dict) -> dict:
    prompt = f"""You are a senior SRE reviewing a live incident in a Google Cloud / Azure estate. Reply with ONE JSON object only:
{{"say":"<one sentence>","messages":[<A2UI v0.8 messages for surfaceId "diagnose">]}}
Use only: Column, Row, Card, Text (usageHint h4|body|caption), Badge (tone ok|warn|bad|info), Code (real gcloud/az/kubectl commands), Divider, and one Button whose action is {{"name":"dismiss"}}. Send surfaceUpdate with a Column whose id is "root", then {{"beginRendering":{{"surfaceId":"diagnose","root":"root"}}}}.
Give the most likely root cause and how sure you are, one or two checks the runbook did not cover (with commands), and how to stop it recurring. Be specific and brief.

Incident:
{json.dumps(ctx)}"""
    agent = LlmAgent(name="sre_reviewer", model=_llm(), instruction="You are a precise, calm site reliability engineer.",
                     generate_content_config=AnthropicGenerateContentConfig(effort="medium"))
    reply = await _run(agent, prompt)
    try:
        val = _parse_json(reply)
        return {"say": str(val.get("say", ""))[:300], "messages": _force_surface(val.get("messages") or [], "diagnose")}
    except (ValueError, json.JSONDecodeError, AttributeError):
        return {"say": "Review ready.", "messages": [A.update("diagnose", [A.text("t", reply.strip() or "No answer."), A.col("root", ["t"])]), A.begin("diagnose")]}


async def summarize_report(spec: dict, findings: list[dict]) -> str:
    """Two or three plain sentences summarizing a blank-project SRE report."""
    prompt = (f"Summarize this SRE review of a new, empty {'Google Cloud project' if spec['cloud'] == 'gcp' else 'Azure resource group'} "
              f"in two or three plain sentences for an engineer: overall posture, and the single most important fix. "
              f"No headings, no lists, no markdown.\n\n{json.dumps({'spec': spec, 'findings': [{k: f[k] for k in ('status', 'title', 'detail')} for f in findings]})}")
    agent = LlmAgent(name="sre_summary", model=_llm(), instruction="You are a precise, calm site reliability engineer.",
                     generate_content_config=AnthropicGenerateContentConfig(effort="low"))
    return (await _run(agent, prompt)).strip()[:700]
