"""Scripted runbooks. Commands are real gcloud / az / kubectl; outputs are the scripted
results the sandbox shows. Each step: title, text, cmd(r, choice), out(r, choice),
optional finding(r), choices(r), verify."""
from __future__ import annotations

from typing import Any, Callable

from .catalog import CLOUDS, QUOTA, quota_use, vcpu

AZ_RG = "rg-r-cloud-ai"
GCP_P = "$PROJECT_ID"
Fn = Callable[..., str]


def z(r: dict) -> str:
    return r["region"] + "-a"


def creds(r: dict) -> str:
    return (f"gcloud container clusters get-credentials {r['name']} --region={r['region']}" if r["cloud"] == "gcp"
            else f"az aks get-credentials -g {AZ_RG} -n {r['name']}")


def headroom(r: dict, resources: list[dict]) -> list[dict]:
    others = [x for x in resources if x["id"] != r["id"]]
    return [{"region": g, **quota_use(others, r["cloud"], g)} for g in CLOUDS[r["cloud"]]["regions"]]


def best_region(r: dict, resources: list[dict]) -> dict | None:
    need = (r.get("incident") or {}).get("need") or vcpu(r)
    fits = [h for h in headroom(r, resources) if h["region"] != r["region"] and h["limit"] - h["used"] >= need]
    return max(fits, key=lambda h: h["limit"] - h["used"], default=None)


def step(title: str, cmd: Fn, out: Fn, text: str = "", finding: Any = None, verify: bool = False) -> dict:
    return {"title": title, "text": text, "cmd": cmd, "out": out, "finding": finding, "verify": verify}


def fix(value: str, label: str, cmd: str, out: str) -> dict:
    return {"value": value, "label": label, "cmd": cmd, "out": out}


DEFS: dict[str, dict] = {
    "disk-full": {
        "cloud": "gcp", "kinds": ["vm"], "sev": "SEV2", "status": "degraded", "title": "Boot disk almost full",
        "symptom": lambda r: f"Boot disk on {r['name']} is at 97%; the batch job is failing writes.",
        "steps": [
            step("Confirm the symptom", lambda r, c=None: f'gcloud compute ssh {r["name"]} --zone={z(r)} \\\n  --command="df -h / /var"',
                 lambda r, c=None: "Filesystem      Size  Used Avail Use% Mounted on\n/dev/sda1        20G   19G  612M  97% /",
                 "Check free space on the root and /var filesystems."),
            step("Find what grew", lambda r, c=None: "sudo du -xh /var --max-depth=2 | sort -rh | head -5",
                 lambda r, c=None: "14G   /var/log\n13G   /var/log/batch\n1.1G  /var/lib/docker\n420M  /var/cache/apt",
                 "List the largest directories under /var.", "Logs in /var/log/batch are never rotated: 13 GB in 9 days."),
            {"title": "Choose a fix", "choices": lambda r, res=None: [
                fix("rotate", "Rotate and compress logs, add a logrotate policy (no downtime)",
                    "sudo tee /etc/logrotate.d/batch <<'EOF'\n/var/log/batch/*.log {\n  daily\n  rotate 7\n  compress\n  copytruncate\n}\nEOF\nsudo logrotate -f /etc/logrotate.d/batch",
                    "rotating pattern: /var/log/batch/*.log  forced from command line (7 rotations)\nfreed 12.4G"),
                fix("resize", "Grow the boot disk from 20 GB to 50 GB (online)",
                    f'gcloud compute disks resize {r["name"]} --size=50GB --zone={z(r)} --quiet\ngcloud compute ssh {r["name"]} --zone={z(r)} \\\n  --command="sudo growpart /dev/sda 1 && sudo resize2fs /dev/sda1"',
                    "The filesystem on /dev/sda1 is now 13074427 (4k) blocks long.")]},
            step("Verify", lambda r, c=None: "df -h / && systemctl is-active batch-worker",
                 lambda r, c=None: "/dev/sda1   50G   19G   31G  38% /\nactive" if c == "resize" else "/dev/sda1   20G  6.8G   13G  35% /\nactive", verify=True),
        ]},
    "crashloop": {
        "cloud": "any", "kinds": ["k8s"], "sev": "SEV1", "status": "failing", "title": "Pods in CrashLoopBackOff",
        "symptom": lambda r: "checkout-api pods restart every few minutes; 18% of checkout requests return 5xx.",
        "steps": [
            step("Find the failing pods", lambda r, c=None: f"{creds(r)}\nkubectl get pods -n shop | grep -v Running",
                 lambda r, c=None: "NAME                           READY  STATUS            RESTARTS\ncheckout-api-7d9f8c6b5-2kq4x   0/1    CrashLoopBackOff  16\ncheckout-api-7d9f8c6b5-wq2n9   0/1    OOMKilled         16"),
            step("Read the last termination", lambda r, c=None: 'kubectl describe pod checkout-api-7d9f8c6b5-wq2n9 -n shop | grep -A5 "Last State"\nkubectl rollout history deploy/checkout-api -n shop | tail -3',
                 lambda r, c=None: "    Last State:  Terminated\n      Reason:    OOMKilled\n      Exit Code: 137\n    Limits:\n      memory:    256Mi\nREVISION  CHANGE-CAUSE\n11        image v2.13.0\n12        image v2.14.0",
                 finding="Revision 12 (v2.14.0) shipped 34 minutes ago and its pods exceed the 256 MiB memory limit."),
            {"title": "Choose a fix", "choices": lambda r, res=None: [
                fix("rollback", "Roll back to revision 11, the last good build (fastest)",
                    "kubectl rollout undo deploy/checkout-api -n shop --to-revision=11\nkubectl rollout status deploy/checkout-api -n shop",
                    'deployment "checkout-api" successfully rolled out'),
                fix("raise", "Keep v2.14.0 and raise the memory limit to 512 MiB",
                    "kubectl set resources deploy/checkout-api -n shop --requests=memory=384Mi --limits=memory=512Mi",
                    "deployment.apps/checkout-api resource requirements updated")]},
            step("Verify", lambda r, c=None: "kubectl get pods -n shop -l app=checkout-api",
                 lambda r, c=None: "checkout-api-5b7c9d8f4-h2x8l   1/1  Running  0\ncheckout-api-5b7c9d8f4-m9q3t   1/1  Running  0\ncheckout-api-5b7c9d8f4-t7v1c   1/1  Running  0", verify=True),
        ]},
    "sql-conn": {
        "cloud": "gcp", "kinds": ["sql"], "sev": "SEV2", "status": "degraded", "title": "Database connections exhausted",
        "symptom": lambda r: f"{r['name']} is at 98 of 100 connections; API calls time out waiting for one.",
        "steps": [
            step("Count connections by state", lambda r, c=None: f"gcloud sql connect {r['name']} --user=postgres --quiet\nSELECT count(*), state FROM pg_stat_activity GROUP BY state;",
                 lambda r, c=None: " count |        state\n    71 | idle\n    19 | idle in transaction\n     8 | active"),
            step("Find who holds them", lambda r, c=None: "SELECT application_name, count(*) FROM pg_stat_activity GROUP BY 1 ORDER BY 2 DESC LIMIT 4;",
                 lambda r, c=None: " orders-svc    | 84\n reporting-etl |  9\n psql          |  3",
                 finding="orders-svc runs 12 pods with a pool of 7 each, and 19 sessions sit idle inside open transactions."),
            {"title": "Choose a fix", "choices": lambda r, res=None: [
                fix("flags", "Raise max_connections to 200 and time out idle transactions after 60 s",
                    f"gcloud sql instances patch {r['name']} \\\n  --database-flags=max_connections=200,idle_in_transaction_session_timeout=60000",
                    "Patching Cloud SQL instance...done."),
                fix("pool", "Put PgBouncer in front of the database (transaction pooling)",
                    "kubectl apply -n shop -f pgbouncer.yaml\nkubectl set env deploy/orders-svc -n shop DB_HOST=pgbouncer DB_POOL_SIZE=4",
                    "deployment.apps/pgbouncer created")]},
            step("Verify", lambda r, c=None: "SELECT count(*) FROM pg_stat_activity;",
                 lambda r, c=None: " count\n    23" if c == "pool" else " count\n    61   (limit 200)", verify=True),
        ]},
    "run-latency": {
        "cloud": "gcp", "kinds": ["serverless"], "sev": "SEV3", "status": "degraded", "title": "Slow cold starts",
        "symptom": lambda r: f"{r['name']} p95 latency is 3.8 s; every scale-up starts a cold container.",
        "steps": [
            step("Check scaling settings", lambda r, c=None: f'gcloud run services describe {r["name"]} --region={r["region"]} \\\n  --format="value(spec.template.metadata.annotations)"',
                 lambda r, c=None: "autoscaling.knative.dev/minScale=0;run.googleapis.com/startup-cpu-boost=false"),
            step("Measure start-up time", lambda r, c=None: f'gcloud logging read \'resource.labels.service_name="{r["name"]}" AND textPayload:"started"\' --freshness=1h --limit=3',
                 lambda r, c=None: "Container started in 3.4s\nContainer started in 3.1s\nContainer started in 3.6s",
                 finding="With minScale 0, traffic after a quiet minute waits about 3.3 s for a container."),
            {"title": "Choose a fix", "choices": lambda r, res=None: [
                fix("min", "Keep 2 instances warm (about $90 a month)", f"gcloud run services update {r['name']} --region={r['region']} --min-instances=2", "Routing traffic...done"),
                fix("boost", "Turn on start-up CPU boost (no fixed cost)", f"gcloud run services update {r['name']} --region={r['region']} --cpu-boost", "Routing traffic...done")]},
            step("Verify", lambda r, c=None: "gcloud monitoring time-series list --filter='metric.type=\"run.googleapis.com/request_latencies\"'",
                 lambda r, c=None: "p95 = 410 ms over the last 10 minutes" if c == "min" else "p95 = 1.2 s over the last 10 minutes", verify=True),
        ]},
    "nsg-ssh": {
        "cloud": "azure", "kinds": ["vm"], "sev": "SEV2", "status": "failing", "title": "SSH blocked by network rules",
        "symptom": lambda r: f"SSH to {r['name']} times out since this afternoon's network change.",
        "steps": [
            step("Test the network path", lambda r, c=None: f"az network watcher test-ip-flow -g {AZ_RG} --vm {r['name']} \\\n  --direction Inbound --protocol TCP --local 10.20.1.4:22 --remote 203.0.113.10:50000",
                 lambda r, c=None: '{\n  "access": "Deny",\n  "ruleName": "securityRules/DenyAllInBound"\n}'),
            step("Find the change", lambda r, c=None: f"az network nsg rule list -g {AZ_RG} --nsg-name {r['name']}-nsg -o table\naz monitor activity-log list -g {AZ_RG} --offset 6h -o table",
                 lambda r, c=None: "AllowHTTPS     300   Allow  443\nDenyAllInBound 4096  Deny   *\n2026-12-10T14:05:32Z  securityRules/delete  pipeline-netops",
                 finding="The AllowSSH rule was deleted by the netops pipeline at 14:05."),
            {"title": "Choose a fix", "choices": lambda r, res=None: [
                fix("rule", "Restore SSH from the office range only (203.0.113.0/24)",
                    f"az network nsg rule create -g {AZ_RG} --nsg-name {r['name']}-nsg -n AllowSSHOffice \\\n  --priority 1000 --access Allow --protocol Tcp \\\n  --source-address-prefixes 203.0.113.0/24 --destination-port-ranges 22",
                    '"provisioningState": "Succeeded"'),
                fix("bastion", "Keep port 22 closed and connect through Azure Bastion",
                    f"az network bastion ssh -n bastion-prod -g {AZ_RG} \\\n  --target-resource-id $(az vm show -g {AZ_RG} -n {r['name']} --query id -o tsv) \\\n  --auth-type ssh-key --username azureuser --ssh-key ~/.ssh/id_rsa",
                    f"azureuser@{r['name']}:~$")]},
            step("Verify", lambda r, c=None: f"az network watcher test-ip-flow -g {AZ_RG} --vm {r['name']} --direction Inbound --protocol TCP --local 10.20.1.4:22 --remote 203.0.113.10:50000",
                 lambda r, c=None: "Direct SSH stays closed by design; Bastion session succeeded." if c == "bastion" else '{ "access": "Allow", "ruleName": "securityRules/AllowSSHOffice" }', verify=True),
        ]},
    "aks-node": {
        "cloud": "azure", "kinds": ["k8s"], "sev": "SEV2", "status": "degraded", "title": "Node NotReady",
        "symptom": lambda r: f"1 of {r['count']} nodes in {r['name']} is NotReady; 9 pods are Pending.",
        "steps": [
            step("List node health", lambda r, c=None: f"{creds(r)}\nkubectl get nodes",
                 lambda r, c=None: "aks-nodepool1-31842667-vmss000000   Ready\naks-nodepool1-31842667-vmss000001   Ready\naks-nodepool1-31842667-vmss000002   NotReady"),
            step("Read node conditions", lambda r, c=None: "kubectl describe node aks-nodepool1-31842667-vmss000002 | grep -A6 Conditions",
                 lambda r, c=None: "DiskPressure    True     KubeletHasDiskPressure\nReady           Unknown  Kubelet stopped posting node status.",
                 finding="The kubelet on vmss000002 ran out of disk and stopped reporting 22 minutes ago."),
            {"title": "Choose a fix", "choices": lambda r, res=None: [
                fix("reimage", "Cordon, drain and reimage the node",
                    f"kubectl cordon aks-nodepool1-31842667-vmss000002\nkubectl drain aks-nodepool1-31842667-vmss000002 --ignore-daemonsets --delete-emptydir-data\naz vmss reimage -g MC_{AZ_RG}_{r['name']}_{r['region']} -n aks-nodepool1-31842667-vmss --instance-ids 2",
                    '{ "status": "Succeeded" }'),
                fix("scale", "Add a node, then remove the bad one",
                    f"az aks nodepool scale -g {AZ_RG} --cluster-name {r['name']} -n nodepool1 --node-count {int(r['count']) + 1}\nkubectl delete node aks-nodepool1-31842667-vmss000002",
                    'node "aks-nodepool1-31842667-vmss000002" deleted')]},
            step("Verify", lambda r, c=None: "kubectl get nodes && kubectl get pods -A --field-selector=status.phase=Pending",
                 lambda r, c=None: "3 nodes Ready\nNo resources found", verify=True),
        ]},
    "app-502": {
        "cloud": "azure", "kinds": ["serverless"], "sev": "SEV1", "status": "failing", "title": "HTTP 502 after deploy",
        "symptom": lambda r: f"{r['name']} returns HTTP 502 on 31% of requests since the 13:40 deploy.",
        "steps": [
            step("Tail the platform log", lambda r, c=None: f"az webapp log tail -g {AZ_RG} -n {r['name']}",
                 lambda r, c=None: f"Container {r['name']}_0 didn't respond to HTTP pings on port: 8080, failing site start"),
            step("Compare the port settings", lambda r, c=None: f"az webapp config appsettings list -g {AZ_RG} -n {r['name']} --query \"[?name=='WEBSITES_PORT'].value\" -o tsv\naz webapp deployment slot list -g {AZ_RG} -n {r['name']} --query \"[].name\" -o tsv",
                 lambda r, c=None: "8080\nstaging",
                 finding="The new build listens on port 3000 but WEBSITES_PORT is still 8080. The staging slot holds the last good build."),
            {"title": "Choose a fix", "choices": lambda r, res=None: [
                fix("swap", "Swap back to the last good build in the staging slot", f"az webapp deployment slot swap -g {AZ_RG} -n {r['name']} --slot staging --target-slot production", "Swap completed successfully."),
                fix("port", "Set WEBSITES_PORT to 3000 and restart", f"az webapp config appsettings set -g {AZ_RG} -n {r['name']} --settings WEBSITES_PORT=3000\naz webapp restart -g {AZ_RG} -n {r['name']}", '[{ "name": "WEBSITES_PORT", "value": "3000" }]')]},
            step("Verify", lambda r, c=None: f'for i in $(seq 20); do curl -s -o /dev/null -w "%{{http_code}} " https://{r["name"]}.azurewebsites.net/healthz; done',
                 lambda r, c=None: " ".join(["200"] * 20), verify=True),
        ]},
    "storage-403": {
        "cloud": "azure", "kinds": ["storage"], "sev": "SEV3", "status": "degraded", "title": "Writes denied (403)",
        "symptom": lambda r: f"Log shippers get 403 AuthorizationFailure writing to {r['name']}.",
        "steps": [
            step("Read the firewall settings", lambda r, c=None: f"az storage account show -n {r['name']} --query networkRuleSet",
                 lambda r, c=None: '{ "defaultAction": "Deny", "ipRules": [], "virtualNetworkRules": [] }'),
            step("Find the change", lambda r, c=None: f"az monitor activity-log list -g {AZ_RG} --offset 6h -o table",
                 lambda r, c=None: "2026-12-10T12:18:44Z  Create/Update Storage Account",
                 finding="A hardening change set defaultAction to Deny without allowing the app subnet."),
            {"title": "Choose a fix", "choices": lambda r, res=None: [
                fix("subnet", "Allow the vnet-prod/default subnet through the firewall",
                    f"az network vnet subnet update -g {AZ_RG} --vnet-name vnet-prod -n default --service-endpoints Microsoft.Storage\naz storage account network-rule add -g {AZ_RG} --account-name {r['name']} --vnet-name vnet-prod --subnet default",
                    '{ "action": "Allow", "state": "Succeeded" }'),
                fix("pe", "Add a private endpoint for blob storage",
                    f"az network private-endpoint create -g {AZ_RG} -n pe-{r['name']}-blob --vnet-name vnet-prod --subnet default \\\n  --private-connection-resource-id $(az storage account show -n {r['name']} --query id -o tsv) --group-id blob --connection-name {r['name']}-blob",
                    '"provisioningState": "Succeeded"')]},
            step("Verify", lambda r, c=None: f"az storage blob upload --account-name {r['name']} -c probe -n probe.txt --data ok --auth-mode login --overwrite",
                 lambda r, c=None: '{ "lastModified": "2026-12-10T15:02:09+00:00" }', verify=True),
        ]},
    "quota": {
        "cloud": "any", "kinds": ["vm", "k8s"], "sev": "SEV4", "status": "failed", "title": "Regional vCPU quota exceeded", "no_inject": True,
        "symptom": lambda r: (lambda i: f"Provisioning {r['name']} failed: it needs {i['need']} vCPU and {i['used']} of {i['limit']} are already used in {r['region']}." if i.get("need") else f"Provisioning {r['name']} hit the regional vCPU quota in {r['region']}.")(r.get("incident") or {}),
        "steps": [
            step("Read regional usage",
                 lambda r, c=None: f'gcloud compute regions describe {r["region"]} --format="table(quotas.metric,quotas.usage,quotas.limit)" | grep -E "^CPUS "' if r["cloud"] == "gcp" else f'az vm list-usage -l {r["region"]} -o table | grep "Total Regional vCPUs"',
                 lambda r, c=None: (lambda i: f"CPUS   {i.get('used')}   {i.get('limit')}")(r.get("incident") or {})),
            step("Find headroom", lambda r, c=None: "Compare free vCPU across the enabled regions",
                 lambda r, c=None: "See the region table", finding="The fix step lists the region with the most free vCPU."),
            {"title": "Choose a fix", "choices": None},  # built dynamically in quota_choices
            step("Retry provisioning", lambda r, c=None: "Re-run the provisioning plan with the chosen fix",
                 lambda r, c=None: f"{r['name']} created and passing health checks" + (f" in {c[5:]}" if c and c.startswith("move:") else "") + ".", verify=True),
        ]},
}


def quota_choices(r: dict, resources: list[dict]) -> list[dict]:
    from .iac import cli
    i = r.get("incident") or {}
    target = max(i.get("limit", 0) * 2, i.get("used", 0) + i.get("need", 0))
    out = []
    b = best_region(r, resources)
    if b:
        out.append(fix("move:" + b["region"], f"Provision in {b['region']} instead ({b['limit'] - b['used']} vCPU free)", cli({**r, "region": b["region"]}), f"Created {r['name']} in {b['region']}."))
    cmd = (f"gcloud alpha quotas preferences create --service=compute.googleapis.com \\\n  --quota-id=CPUS-per-project-region --preferred-value={target} --dimensions=region={r['region']} --project={GCP_P}"
           if r["cloud"] == "gcp" else
           f"az quota update --resource-name cores \\\n  --scope /subscriptions/$SUBSCRIPTION_ID/providers/Microsoft.Compute/locations/{r['region']} \\\n  --limit-object value={target} --resource-type dedicated")
    out.append(fix("raise", f"Request a quota increase to {target} vCPU in {r['region']}", cmd,
                   "Quota request submitted. Sandbox approval is instant; real requests take minutes to two business days."))
    return out


def choices_for(rb: str, step_def: dict, r: dict, resources: list[dict]) -> list[dict]:
    if rb == "quota":
        return quota_choices(r, resources)
    return step_def["choices"](r, resources)


def injectable(r: dict) -> list[dict]:
    return [{"id": k, "title": d["title"], "sev": d["sev"]} for k, d in DEFS.items()
            if not d.get("no_inject") and d["cloud"] in ("any", r["cloud"]) and r["kind"] in d["kinds"]]


def raise_quota(r: dict) -> None:
    i = r.get("incident") or {}
    QUOTA[r["cloud"]][r["region"]] = max(i.get("limit", 0) * 2, i.get("used", 0) + i.get("need", 0))
