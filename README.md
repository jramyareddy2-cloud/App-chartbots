# Meridian: cloud operations on Google Cloud and Azure, with A2UI

Meridian is a web console for provisioning and troubleshooting cloud infrastructure on Google Cloud and Azure.

- **Provision (live).** You describe what you need. A Claude agent, run through Google ADK, replies with an editable plan in [A2UI](https://a2ui.org) v0.8. The plan's cost and quota figures update as you edit it. Pressing Provision runs a six-stage pipeline, which includes a regional vCPU quota check.
- **Troubleshoot (scripted).** Nine runbooks run the same checks in the same order every time. Each one is a LangGraph state machine. You choose the fix, the runbook verifies it, then it closes the incident and drafts a postmortem. "Ask Claude to look" gets a second opinion from Claude.
- **Estate and Activity.** The estate shows 14 sample resources across both clouds, with SLOs, cost, fault injection, and the CLI and Terraform for each resource. Activity is a log of every change.

The console runs on a **sandbox estate**: the resources are simulated and nothing is created in your cloud accounts. To put real resources in new accounts, use [`infra/`](infra/) or [`scripts/`](scripts/) (see below).

## Stack

| Layer | What |
|---|---|
| Frontend | Next.js 15, React 19, TypeScript, Tailwind CSS v4, shadcn/ui (Base UI) — [`web/`](web/) |
| UI protocol | A2UI v0.8. The renderer is [`web/components/a2ui/`](web/components/a2ui/) and the builders are [`api/app/a2ui.py`](api/app/a2ui.py) |
| AI | Claude API (`claude-opus-5-5`) through **Google ADK** for the provisioning agent and the SRE reviewer, and **LangGraph** for the runbooks |
| Backend | FastAPI (Python 3.12) — [`api/`](api/) |
| Infra as code | Terraform and OpenTofu — [`infra/gcp`](infra/gcp), [`infra/azure`](infra/azure) |
| Hosting | Vercel (two projects: `web` and `api`) |

A plain-JavaScript prototype that runs inside claude.ai is in [`artifact/`](artifact/).

## Run it locally

You need Node 20+ and Python 3.12.

```bash
# 1. API
cd api
python -m venv .venv
.venv/Scripts/activate            # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env              # then fill it in, see below
uvicorn app.main:app --port 8000

# 2. Web, in a second terminal
cd web
npm install
npm run dev                       # http://localhost:3000; /api/* is proxied to :8000
```

### Turn on Claude

Without credentials, everything still works: a local rule-based planner builds the same A2UI plans. To use Claude, sign in on the machine that runs the API:

```bash
ant auth login        # or set ANTHROPIC_API_KEY in api/.env
```

Put the key in `api/.env` or in your host's environment settings, never in the code or the repo. `GET /api/health` reports `"claude": true` once it is picked up.

If you use Claude Code on the same machine: when Claude Code warns that its own `/login` is expiring or has ended, run `/login` before going on. Otherwise Claude Code can switch to this sign-in without asking, which sends the conversation so far to the Console organization and bills it there.

### Environment variables (api)

| Variable | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Claude API key. Leave unset to use the local planner. |
| `MERIDIAN_MODEL` | Defaults to `claude-opus-5-5`. |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Upstash Redis (the Vercel KV integration). This keeps the estate between serverless invocations. Without it the store is in memory. |
| `CORS_ORIGINS` | Comma-separated origins, if the web app calls the API cross-origin. |

The web app needs one variable, `API_URL`: the API's base URL. It defaults to `http://127.0.0.1:8000`.

## Deploy to Vercel

1. Push this repo to GitHub.
2. Create a Vercel project with **root directory `api`**. Vercel uses [`api/vercel.json`](api/vercel.json) and [`api/index.py`](api/index.py). Add `ANTHROPIC_API_KEY`, then add the Upstash Redis integration from the Vercel Marketplace, which sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
3. Create a second Vercel project with **root directory `web`**. Set `API_URL` to the first project's URL, for example `https://meridian-api.vercel.app`.
4. Open the web URL. The header should read "Claude live" and "Saved in Redis".

Functions are capped at 60 seconds (`maxDuration`). That is enough for the simulated pipeline. Real provisioning jobs run longer, so for those, host the API on Cloud Run or Azure Container Apps.

## Put real resources in new accounts

Both options create a small, mostly free-tier estate and tear it down again.

```bash
# OpenTofu (or terraform)
cd infra/gcp   && tofu init && tofu apply -var project_id=YOUR_PROJECT
cd infra/azure && tofu init && tofu apply -var subscription_id=YOUR_SUBSCRIPTION
tofu destroy                     # in each folder, to remove everything

# or in each cloud's browser shell
bash scripts/seed-gcp.sh up      # down to remove
bash scripts/seed-azure.sh up    # down to remove
```

To let the API act on real accounts later, give it a GCP service account and an Azure service principal with the narrowest roles that will do. Do not reuse your own login.

## API

| Route | |
|---|---|
| `GET /api/health` | Shows whether Claude is configured, the model, and the store type |
| `GET /api/estate` | Resources with cost, plus the activity log |
| `POST /api/agent/turn` | One turn of the provisioning agent; returns A2UI messages |
| `POST /api/agent/estimate` | Cost, quota, CLI and Terraform for a spec |
| `POST /api/provision` | Streams the pipeline stages as NDJSON |
| `POST /api/runbooks/start`, `/act`, `/diagnose` | Run a runbook: LangGraph steps, plus Claude's second opinion |
| `POST /api/resources/{id}/inject`, `DELETE /api/resources/{id}` | Inject a fault into a resource, or decommission it |
| `POST /api/estate/reset` | Restore the starting sandbox |
