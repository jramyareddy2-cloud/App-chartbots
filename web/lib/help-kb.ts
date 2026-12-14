/* The help bot's built-in answers. Shared by the chat window (instant answers) and the help-AI route
   (as background facts for Gemini). */

export type Ctx = { resources: number; incidents: number; runRate: string; first: string; admin: boolean };
export type Entry = { id: string; q: string; keys: string[]; a: (c: Ctx) => string; link?: [string, string]; action?: "tour" | "clear" };

export const KB: Entry[] = [
  { id: "about", q: "What is R-Cloud-AI?", keys: ["about r-cloud-ai", "what is r-cloud-ai", "r-cloud-ai", "rcloud", "this app", "this site", "this console", "overview", "purpose"],
    a: () => "R-Cloud-AI is one console for Google Cloud and Azure. It creates projects with the same reviewable steps every time, plans changes to existing projects, and fixes incidents with scripted runbooks. A person stays in control at every real change.",
    link: ["/welcome", "Read the introduction"] },
  { id: "new-project", q: "How do I create a new project?", keys: ["create project", "new project", "make project", "create a project", "provision project", "landing zone", "resource group", "provision"],
    a: () => "Go to Provision → New project. Pick Google Cloud or Azure, the organization, environment and application, accept the suggested name, then run. Dry run shows every step and creates nothing; Live creates it for real.",
    link: ["/provision?mode=project", "Open New project"] },
  { id: "live", q: "What is the difference between Dry run and Live?", keys: ["dry run", "dryrun", "live", "difference", "simulate", "rehearse", "real cloud", "mode"],
    a: () => "Dry run is a fire drill: it walks through all 10 steps and shows what would happen, but creates nothing. Live makes the real changes with a Google or Microsoft sign-in, in a full-window screen with a red LIVE badge." },
  { id: "live-controls", q: "Can I pause a live run?", keys: ["pause", "continue", "stop", "retry", "failed step", "step by step", "cancel"],
    a: () => "Yes. Tick \"Pause after each step\" and the live run waits after every step: press Continue or Stop here. If a step fails, press Retry from that step; finished steps are kept. Closing the window doesn't stop a run: a bar lets you reopen it." },
  { id: "project-id", q: "How is the project ID made?", keys: ["project id", "id generated", "random", "suffix", "unique id", "project name", "duplicate", "name taken", "already exists"],
    a: () => "You choose the name, for example payment-dev-021; the site suggests the next free number and refuses names already used. When it runs, 4 random characters are added to make the Google Cloud project ID, such as payment-dev-021-rpu4." },
  { id: "org", q: "Why can't I see my organization?", keys: ["organization", "org", "organisation", "org id", "dropdown", "drop down", "drop-down"],
    a: () => "The Organization list comes from Google Cloud, so a Google account must be connected: yours, or the shared connection an administrator set up. Only organizations that account belongs to appear. If you have none, choose \"No organization\"." },
  { id: "folders", q: "How are folders organised?", keys: ["folder", "folders", "structure", "hierarchy", "env", "environment", "app folder", "path", "tree"],
    a: () => "Every project goes to organization → environment → application, like library → floor → shelf. Google Cloud keeps these as folders; under No organization, and on Azure, the same path is saved as labels or tags. Provision shows them in the Project folders tree." },
  { id: "signin-cloud", q: "How do I sign in to Google Cloud or Azure?", keys: ["sign in google", "google sign", "microsoft", "azure sign", "popup", "pop-up", "oauth", "login google", "connect", "connection", "shared connection"],
    a: () => "Choose Live on the Review step of New project. If an administrator has connected a shared Google account, Live uses it and you don't need to sign in. Otherwise a Google or Microsoft window opens: pick your account and allow access. Your browser must allow pop-ups for this site." },
  { id: "apis", q: "How do I turn on an API?", keys: ["api", "apis", "enable api", "turn on", "bigquery", "pub sub", "pubsub", "provider", "providers", "register", "googleapis"],
    a: () => "Open Provision → Maintenance request, pick your project, keep the Built-in planner and type \"what APIs are available?\". Press Enable on one (or type \"enable BigQuery and Pub/Sub\"), then Write Terraform. It writes the change and stops: nothing is switched on until a person applies it.",
    link: ["/provision?mode=resource", "Open Maintenance request"] },
  { id: "terms", q: "Enable APIs failed with a terms of service error", keys: ["terms", "terms of service", "tos", "enable apis failed", "accept terms"],
    a: () => "That Google account hasn't accepted the Google Cloud Terms of Service yet. Open console.cloud.google.com signed in as the same account, accept the terms, then run again with the same project name." },
  { id: "permission", q: "Create folders failed with permission denied", keys: ["permission denied", "denied", "403", "folders list", "folder admin", "project creator", "iam"],
    a: () => "The Google account needs the Folder Admin and Project Creator roles on the organization. In the Google Cloud console open IAM & Admin → IAM with the organization selected, grant both roles, wait a minute and run again." },
  { id: "service-account", q: "What service account is created?", keys: ["service account", "identity", "managed identity", "robot"],
    a: () => "Each project gets one service account named after it, such as payment-dev-021-sa, with no keys and no roles: a key card for programs, not people. On Azure it is a managed identity." },
  { id: "owner", q: "What is the owner label?", keys: ["owner", "label", "labels", "tags", "owner label"],
    a: () => "Every project is labelled with the site administrator as owner, plus org, env, app and managed-by labels. The person who actually ran it is recorded on the Activity page." },
  { id: "maintenance", q: "How do I change an existing project?", keys: ["maintenance", "change", "existing project", "add resource", "vm", "database", "cluster", "modify", "terraform", "bucket", "storage"],
    a: () => "Use Provision → Maintenance request. Pick the target project, describe the change in plain words, and the Built-in planner drafts an editable plan instantly. For a real project it writes Terraform and readiness checks, then stops: nothing is applied.",
    link: ["/provision?mode=resource", "Open Maintenance request"] },
  { id: "delete", q: "How do I delete a project?", keys: ["delete", "remove", "deletion", "destroy", "tear down", "cleanup", "clean up"],
    a: () => "Open Provision → Maintenance request, pick the project and click \"Request deletion\". An administrator approves it on the Approvals page, like a second signature on a cheque. Google keeps a deleted project restorable for 30 days.",
    link: ["/provision?mode=resource", "Open Maintenance request"] },
  { id: "approvals", q: "Who approves deletions?", keys: ["approve", "approval", "approvals", "admin", "administrator", "pending", "badge"],
    a: (c) => c.admin
      ? "You do: you're an administrator. Approvals counts waiting deletions, Users counts new accounts and Entitlements counts access requests. The counts refresh by themselves."
      : "Administrators approve deletions on the Approvals page, and new accounts on the Users page. You'll see the result in Activity." },
  { id: "account", q: "How do new people get access?", keys: ["account", "sign up", "signup", "register account", "create account", "new user", "invite", "join"],
    a: () => "On the sign-in page, choose \"Create an account\". The account waits until an administrator approves it on the Users page; after that the person can sign in." },
  { id: "entitlements", q: "Why can't I create a Live project?", keys: ["entitlement", "entitlements", "not allowed", "can't create", "cannot create", "no access", "dry run only", "request access", "access request", "key card"],
    a: (c) => c.admin
      ? "Live runs need an entitlement for where the project goes. As an administrator, set them on the Entitlements page; people who press Request access appear at the top under Waiting for access."
      : "Live runs need an entitlement for where the project goes: an organization, No organization, or Azure. Press Request access on the last step of New project and an administrator will see it. Until then you can still use Dry run.",
    link: ["/provision?mode=project", "Open New project"] },
  { id: "password", q: "I forgot my password", keys: ["password", "forgot", "reset", "locked", "can't sign in", "cannot login", "change password"],
    a: () => "To change your password, click your round initials at the bottom of the menu and choose Change password. If you've forgotten it, use \"Forgot password\" on the sign-in page or ask an administrator.",
    link: ["/profile?tab=password", "Change password"] },
  { id: "idle", q: "Why was I signed out?", keys: ["signed out", "logged out", "kicked out", "inactive", "inactivity", "idle", "timeout", "session expired"],
    a: () => "For safety, the site signs you out after 3 minutes without activity, like a door that locks behind you. Just sign in again; nothing you finished is lost." },
  { id: "network", q: "The page opens but sign-in fails at work", keys: ["work laptop", "office", "company network", "corporate", "vpn", "proxy", "sign-in failed", "blocked", "firewall"],
    a: () => "That usually means your company network is checking or blocking the sign-in, not a wrong password. Ask your IT team to allow rcloud-ai.one. Until then, use another device. Please don't try to get around your company's network rules." },
  { id: "profile", q: "Where is my profile?", keys: ["profile", "my account", "my details", "change name", "initials", "avatar", "rename"],
    a: () => "Click your round initials at the bottom of the menu (top right on phones). It has My profile, Change password, Cloud connections, My activity, Help and Sign out.",
    link: ["/profile", "Open My profile"] },
  { id: "troubleshoot", q: "How do I fix an incident?", keys: ["incident", "incidents", "fix", "troubleshoot", "runbook", "outage", "error", "alert", "broken", "down"],
    a: (c) => `Open Troubleshoot and pick an incident. Step through the runbook: look, collect clues, choose a fix (a person decides), then check. There ${c.incidents === 1 ? "is 1 open incident" : `are ${c.incidents} open incidents`} right now.`,
    link: ["/troubleshoot", "Open Troubleshoot"] },
  { id: "pulse", q: "How healthy is the estate?", keys: ["health", "healthy", "status", "pulse", "cloud pulse", "estate", "how many", "resources", "dashboard"],
    a: (c) => `The sample estate has ${c.resources} resources and ${c.incidents} open incident${c.incidents === 1 ? "" : "s"}, with a monthly run-rate of ${c.runRate}. Cloud Pulse shows health, cost and service levels for both clouds.`,
    link: ["/", "Open Cloud Pulse"] },
  { id: "cost", q: "What does it cost?", keys: ["cost", "price", "billing", "bill", "spend", "money", "budget", "charges", "estimate"],
    a: (c) => `New project doesn't link a billing account, and its Cost estimate step shows the figure before anything runs. Maintenance plans show a price or "usage-based pricing" before you approve. The sample estate's monthly run-rate is ${c.runRate}.` },
  { id: "activity", q: "Where can I see who did what?", keys: ["activity", "history", "audit", "log", "who created", "who did", "logbook"],
    a: () => "The Activity page lists every change, failure and fix, including who created each project, its ID, where it went and which cloud account was used.",
    link: ["/activity", "Open Activity"] },
  { id: "ai", q: "What does the Advanced planner do?", keys: ["ai", "claude", "agent", "advanced planner", "a2ui", "llm", "model", "gpt", "chatgpt"],
    a: () => "The Advanced planner is the optional AI that drafts detailed plans and second opinions, only when someone chooses it. It never applies a change by itself. I answer common questions instantly from a built-in list, and use AI only for questions outside it." },
  { id: "azure", q: "Does it work with Azure?", keys: ["azure", "subscription", "microsoft cloud"],
    a: () => "Yes. On Azure, New project creates a resource group with org, env and app tags, registers resource providers and creates a managed identity. Dry run works today; Live on Azure needs Microsoft sign-in set up by an administrator." },
  { id: "tour", q: "Show me around", keys: ["tour", "show me around", "walkthrough", "guide me", "getting started", "get started", "new here", "first time"],
    a: () => "Sure! I'll start the short tour. It points out what's where; press Next to move on.", action: "tour" },
  { id: "signout", q: "How do I sign out?", keys: ["sign out", "log out", "logout", "signout"],
    a: () => "Click your round initials at the bottom of the menu and choose Sign out (top right on phones)." },
];
export const byId = (id: string) => KB.find((e) => e.id === id)!;

/** The built-in answers as plain facts, for the AI's brief. */
export function kbFacts(): string {
  const c: Ctx = { resources: 14, incidents: 5, runRate: "$1,482", first: "the user", admin: false };
  return KB.filter((e) => !e.action).map((e) => `Q: ${e.q}\nA: ${e.a(c)}${e.link ? ` (page: ${e.link[0]})` : ""}`).join("\n\n");
}
