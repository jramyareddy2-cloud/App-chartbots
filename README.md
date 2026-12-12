# R-Cloud-AI: cloud operations on Google Cloud and Azure, with A2UI

R-Cloud-AI is a web console for provisioning and troubleshooting cloud infrastructure on Google Cloud and Azure.

- **Provision (live).** You describe what you need. A Claude agent, run through Google ADK, replies with an editable plan in [A2UI](https://a2ui.org) v0.8. The plan's cost and quota figures update as you edit it. Pressing Provision runs a six-stage pipeline, which includes a regional vCPU quota check.
- **Add a resource to a real project (plan only).** On Provision → Add a resource, pick a **target project**: the sample estate, one of your real GCP projects or Azure resource groups (listed when the server has credentials and you enter the passcode), or one you type in. For a real target Claude plans only on that cloud, and the button becomes **Write Terraform**: readiness checks (project exists, billing linked, required APIs or providers on), Terraform and CLI aimed at that project, a cost estimate, then STOP. Nothing is created.
- **Troubleshoot (scripted).** Nine runbooks run the same checks in the same order every time. Each one is a LangGraph state machine. You choose the fix, the runbook verifies it, then it closes the incident and drafts a postmortem. "Ask Claude to look" gets a second opinion from Claude.
- **New project (zero cost).** Creates a blank Google Cloud project or Azure resource group, then reads its details, enables APIs or registers resource providers, and adds a service account or managed identity. A network is optional. It then writes Terraform, a $0 cost estimate, an SRE report and a remediation plan, and **stops**: it never applies Terraform and never creates VMs, GKE or AKS. Dry run is the default; live mode needs credentials and a passcode (see below).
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

## Sign-in

Every page and every `/api` call needs a signed-in user; without one you get the login page.
Signing in to R-Cloud-AI is separate from your cloud accounts: Google Cloud and Azure are
connected later, when you run New project in Live mode.

Add a user (run it in your own terminal; it asks for the password with typing hidden):

```bash
cd web
npm run create-user -- you@example.com
```

It writes to `web/.env.local` (ignored by git) and adds the matching `API_SHARED_KEY` to `api/.env`:

| Setting | What it is |
|---|---|
| `AUTH_USERS` | `email:scrypt:<salt>:<hash>`, comma-separated. Only password hashes are stored. |
| `AUTH_SECRET` | Signs the session cookie (HttpOnly, 12 hours). Changing it signs everyone out. |
| `API_SHARED_KEY` | The website sends it on every API call; the API refuses calls without it, so it can't be used directly. Same value in both projects. |

Run the command again with the same email to change a password. On Vercel, copy the three values
into the web project's environment, and `API_SHARED_KEY` into the API project's.

Failed sign-ins are slowed down (5 per address per 10 minutes). That counter lives in memory, so on
serverless hosting it is per instance: it slows guessing, it does not stop a determined attacker.
Signing out deletes the cookie; a copied cookie stays valid until it expires.

## Deploy to Vercel

1. Push this repo to GitHub.
2. Create a Vercel project with **root directory `api`**. Vercel uses [`api/vercel.json`](api/vercel.json) and [`api/index.py`](api/index.py). Add `ANTHROPIC_API_KEY`, then add the Upstash Redis integration from the Vercel Marketplace, which sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
3. Create a second Vercel project with **root directory `web`**. Set `API_URL` to the first project's URL, for example `https://r-cloud-ai-api.vercel.app`.
4. Open the web URL. The header should read "Claude live" and "Saved in Redis".

Functions are capped at 60 seconds (`maxDuration`). That is enough for the simulated pipeline. Real provisioning jobs run longer, so for those, host the API on Cloud Run or Azure Container Apps.

## New project page: turn on live mode

Dry runs need nothing: every step is simulated and the page shows the exact `gcloud` or `az` command for each one, so you can paste them into Cloud Shell yourself.

Live mode makes the real API calls. Everything it does is free:

| Google Cloud | Azure |
|---|---|
| A project with **no billing account** linked | A resource group |
| APIs that don't need billing | Resource provider registrations (these apply to the whole subscription) |
| A service account with no keys and no roles | A user-assigned managed identity with no role assignments |
| A VPC only if billing is linked (the VPC itself is free). Otherwise the step is skipped. | An optional VNet and subnet |

### Live with your own sign-in (recommended)

Choosing **Live** opens a Google or Microsoft sign-in window. The run then uses the signed-in person's own account and permissions, so nobody can act in your clouds without your password. The access token lasts about an hour, is kept only in an encrypted, httpOnly cookie in that browser (never on the server), and **Sign out of Google / Microsoft** removes it. Set these on the **web** project (`web/.env.local` locally, or Vercel settings):

| Setting | Where to get it |
|---|---|
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | Google Cloud console → APIs & Services → **OAuth consent screen**: External, Testing, add yourself as a test user. Then **Credentials → Create credentials → OAuth client ID → Web application**, with redirect URIs `http://localhost:3000/auth/cloud/gcp/callback` and `https://<your-site>/auth/cloud/gcp/callback`. Enable the Cloud Resource Manager API in that project. |
| `AZURE_OAUTH_CLIENT_ID`, `AZURE_OAUTH_CLIENT_SECRET`, `AZURE_OAUTH_TENANT` | Azure portal → Microsoft Entra ID → **App registrations → New registration**, platform **Web**, redirect URIs `http://localhost:3000/auth/cloud/azure/callback` and `https://<your-site>/auth/cloud/azure/callback`. **API permissions → Add → Azure Service Management → user_impersonation**. **Certificates & secrets → New client secret**. `AZURE_OAUTH_TENANT` is your Directory (tenant) ID; it is required for personal Microsoft accounts. |

While the Google app is in "Testing", Google shows an "unverified app" warning and only the test users you list can sign in. That is fine for a demo.

### Live with the server's own credentials

The older route: live mode also switches on when the API has **both** cloud credentials **and** `MERIDIAN_OPERATOR_TOKEN`, and the passcode is typed into the page. Without that, anyone who finds your public site could create projects in your accounts. Set all of these as environment variables on the API: in `api/.env` locally, or in the Vercel project settings. Never put them in the repo or in chat.

```bash
# Passcode: any long random string
python -c "import secrets; print(secrets.token_urlsafe(24))"     # -> MERIDIAN_OPERATOR_TOKEN

# Google Cloud. A brand-new personal account has no organization, and service accounts can't
# create projects outside one. So use your own user credentials:
gcloud auth application-default login
#   then copy the contents of the file it prints into GCP_CREDENTIALS_JSON
#   (Windows: %APPDATA%\gcloud\application_default_credentials.json).
#   This file is your personal refresh token: keep it secret, revoke it with
#   `gcloud auth application-default revoke`.
# With an organization, use a service account that has roles/resourcemanager.projectCreator
# on the org or a folder instead, and set GCP_PARENT=organizations/ID or folders/ID.

# Azure: a service principal scoped to your subscription
az ad sp create-for-rbac --name r-cloud-ai-demo --role Contributor --scopes /subscriptions/SUBSCRIPTION_ID
#   appId -> AZURE_CLIENT_ID, password -> AZURE_CLIENT_SECRET, tenant -> AZURE_TENANT_ID,
#   plus AZURE_SUBSCRIPTION_ID
```

After a live run, the page offers a Delete button. Google keeps a deleted project restorable for 30 days; Azure deletes the resource group and everything in it.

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
| `GET /api/projects/options`, `POST /api/projects/step`, `/report`, `/delete` | The zero-cost new-project workflow, one step per request |
| `GET /api/targets`, `POST /api/targets/plan` | Real target projects for Add a resource; readiness checks and Terraform, never applied |

## TODO

- Test the 3-minute idle sign-out end to end in a browser: the warning at 2:30, sign-out at 3:00 with the "inactivity" notice on the login page, and activity in one tab keeping other tabs signed in. The server-side check (a stale activity stamp signs the session out) is already tested.
