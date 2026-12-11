/* Scripted troubleshooting: each runbook is a fixed sequence of A2UI surfaces.
   Nothing here calls a model; the same inputs always produce the same UI. */
(function () {
  'use strict';
  const { B, msg } = window.A2UI;
  const { CLOUDS, QUOTA, Store, quotaUse, vcpu, KINDS } = window.Cloud;
  const RG = CLOUDS.azure.scope, PROJ = CLOUDS.gcp.scope;
  const z = r => r.region + '-a';
  const creds = r => r.cloud === 'gcp' ? `gcloud container clusters get-credentials ${r.name} --region=${r.region}` : `az aks get-credentials -g ${RG} -n ${r.name}`;

  const DEFS = {
    'disk-full': {
      cloud: 'gcp', kinds: ['vm'], sev: 'SEV2', status: 'degraded', title: 'Boot disk almost full',
      symptom: r => `Boot disk on ${r.name} is at 97%; the batch job is failing writes.`,
      steps: [
        { title: 'Confirm the symptom', text: 'Check free space on the root and /var filesystems.', cmd: r => `gcloud compute ssh ${r.name} --zone=${z(r)} \\\n  --command="df -h / /var"`, out: () => 'Filesystem      Size  Used Avail Use% Mounted on\n/dev/sda1        20G   19G  612M  97% /' },
        { title: 'Find what grew', text: 'List the largest directories under /var.', cmd: () => 'sudo du -xh /var --max-depth=2 | sort -rh | head -5', out: () => '14G   /var/log\n13G   /var/log/batch\n1.1G  /var/lib/docker\n420M  /var/cache/apt\n96M   /var/lib/apt', finding: 'Logs in /var/log/batch are never rotated: 13 GB written in 9 days.' },
        { title: 'Choose a fix', choices: r => [
          { value: 'rotate', label: 'Rotate and compress logs, add a logrotate policy (no downtime)', cmd: "sudo tee /etc/logrotate.d/batch <<'EOF'\n/var/log/batch/*.log {\n  daily\n  rotate 7\n  compress\n  missingok\n  copytruncate\n}\nEOF\nsudo logrotate -f /etc/logrotate.d/batch", out: 'rotating pattern: /var/log/batch/*.log  forced from command line (7 rotations)\ncompressing log with: /bin/gzip\nfreed 12.4G' },
          { value: 'resize', label: 'Grow the boot disk from 20 GB to 50 GB (online)', cmd: `gcloud compute disks resize ${r.name} --size=50GB --zone=${z(r)} --quiet\ngcloud compute ssh ${r.name} --zone=${z(r)} \\\n  --command="sudo growpart /dev/sda 1 && sudo resize2fs /dev/sda1"`, out: `Updated [https://www.googleapis.com/compute/v1/projects/${PROJ}/zones/${z(r)}/disks/${r.name}].\nCHANGED: partition=1 start=262144 old: size=41680863 new: size=104595423\nThe filesystem on /dev/sda1 is now 13074427 (4k) blocks long.` }] },
        { title: 'Verify', verify: true, cmd: () => 'df -h / && systemctl is-active batch-worker', out: (r, c) => c === 'resize' ? '/dev/sda1   50G   19G   31G  38% /\nactive' : '/dev/sda1   20G  6.8G   13G  35% /\nactive' }
      ]
    },
    'crashloop': {
      cloud: 'any', kinds: ['k8s'], sev: 'SEV1', status: 'failing', title: 'Pods in CrashLoopBackOff',
      symptom: () => 'checkout-api pods restart every few minutes; 18% of checkout requests return 5xx.',
      steps: [
        { title: 'Find the failing pods', text: 'Get cluster credentials and list pods that are not running.', cmd: r => `${creds(r)}\nkubectl get pods -n shop | grep -v Running`, out: () => 'NAME                           READY  STATUS            RESTARTS      AGE\ncheckout-api-7d9f8c6b5-2kq4x   0/1    CrashLoopBackOff  16 (40s ago)  31m\ncheckout-api-7d9f8c6b5-8mz7p   0/1    CrashLoopBackOff  15 (1m ago)   31m\ncheckout-api-7d9f8c6b5-wq2n9   0/1    OOMKilled         16 (12s ago)  31m' },
        { title: 'Read the last termination', text: 'See why the container exited, and what changed recently.', cmd: () => 'kubectl describe pod checkout-api-7d9f8c6b5-wq2n9 -n shop | grep -A5 "Last State"\nkubectl rollout history deploy/checkout-api -n shop | tail -3', out: () => '    Last State:  Terminated\n      Reason:    OOMKilled\n      Exit Code: 137\n    Limits:\n      memory:    256Mi\nREVISION  CHANGE-CAUSE\n11        image v2.13.0\n12        image v2.14.0', finding: 'Revision 12 (v2.14.0) shipped 34 minutes ago and its pods exceed the 256 MiB memory limit.' },
        { title: 'Choose a fix', choices: () => [
          { value: 'rollback', label: 'Roll back to revision 11, the last good build (fastest)', cmd: 'kubectl rollout undo deploy/checkout-api -n shop --to-revision=11\nkubectl rollout status deploy/checkout-api -n shop', out: 'deployment.apps/checkout-api rolled back\nWaiting for deployment "checkout-api" rollout to finish: 2 of 3 updated replicas are available...\ndeployment "checkout-api" successfully rolled out' },
          { value: 'raise', label: 'Keep v2.14.0 and raise the memory limit to 512 MiB', cmd: 'kubectl set resources deploy/checkout-api -n shop \\\n  --requests=memory=384Mi --limits=memory=512Mi\nkubectl rollout status deploy/checkout-api -n shop', out: 'deployment.apps/checkout-api resource requirements updated\ndeployment "checkout-api" successfully rolled out' }] },
        { title: 'Verify', verify: true, cmd: () => 'kubectl get pods -n shop -l app=checkout-api', out: () => 'NAME                           READY  STATUS   RESTARTS  AGE\ncheckout-api-5b7c9d8f4-h2x8l   1/1    Running  0         2m\ncheckout-api-5b7c9d8f4-m9q3t   1/1    Running  0         2m\ncheckout-api-5b7c9d8f4-t7v1c   1/1    Running  0         1m' }
      ]
    },
    'sql-conn': {
      cloud: 'gcp', kinds: ['sql'], sev: 'SEV2', status: 'degraded', title: 'Database connections exhausted',
      symptom: r => `${r.name} is at 98 of 100 connections; API calls time out waiting for one.`,
      steps: [
        { title: 'Count connections by state', text: 'Connect through the Cloud SQL proxy and group sessions by state.', cmd: r => `gcloud sql connect ${r.name} --user=postgres --quiet\nSELECT count(*), state FROM pg_stat_activity GROUP BY state;`, out: () => ' count |        state\n-------+---------------------\n    71 | idle\n    19 | idle in transaction\n     8 | active' },
        { title: 'Find who holds them', text: 'Group sessions by application.', cmd: () => 'SELECT application_name, count(*)\n  FROM pg_stat_activity GROUP BY 1 ORDER BY 2 DESC LIMIT 4;', out: () => ' application_name | count\n------------------+-------\n orders-svc       |    84\n reporting-etl    |     9\n psql             |     3\n cloudsqladmin    |     2', finding: 'orders-svc runs 12 pods with a pool of 7 each, and 19 sessions sit idle inside open transactions.' },
        { title: 'Choose a fix', choices: r => [
          { value: 'flags', label: 'Raise max_connections to 200 and time out idle transactions after 60 s', cmd: `gcloud sql instances patch ${r.name} \\\n  --database-flags=max_connections=200,idle_in_transaction_session_timeout=60000`, out: `Patching Cloud SQL instance...done.\nUpdated [https://sqladmin.googleapis.com/sql/v1beta4/projects/${PROJ}/instances/${r.name}].` },
          { value: 'pool', label: 'Put PgBouncer in front of the database (transaction pooling)', cmd: 'kubectl apply -n shop -f pgbouncer.yaml\nkubectl set env deploy/orders-svc -n shop DB_HOST=pgbouncer DB_POOL_SIZE=4', out: 'deployment.apps/pgbouncer created\nservice/pgbouncer created\ndeployment.apps/orders-svc env updated' }] },
        { title: 'Verify', verify: true, cmd: () => 'SELECT count(*) FROM pg_stat_activity;', out: (r, c) => c === 'pool' ? ' count\n-------\n    23' : ' count\n-------\n    61   (limit 200)' }
      ]
    },
    'run-latency': {
      cloud: 'gcp', kinds: ['serverless'], sev: 'SEV3', status: 'degraded', title: 'Slow cold starts',
      symptom: r => `${r.name} p95 latency is 3.8 s; every scale-up starts a cold container.`,
      steps: [
        { title: 'Check scaling settings', text: 'Read the minimum instance count on the live revision.', cmd: r => `gcloud run services describe ${r.name} --region=${r.region} \\\n  --format="value(spec.template.metadata.annotations)"`, out: () => "autoscaling.knative.dev/maxScale=100;autoscaling.knative.dev/minScale=0;run.googleapis.com/startup-cpu-boost=false" },
        { title: 'Measure start-up time', text: 'Read recent container start events.', cmd: r => `gcloud logging read 'resource.type="cloud_run_revision"\n  AND resource.labels.service_name="${r.name}"\n  AND textPayload:"started"' --freshness=1h --limit=4 \\\n  --format="value(timestamp,textPayload)"`, out: () => '2026-12-10T14:02:11Z  Container started in 3.4s\n2026-12-10T13:57:40Z  Container started in 3.1s\n2026-12-10T13:51:02Z  Container started in 3.6s\n2026-12-10T13:44:19Z  Container started in 3.2s', finding: 'With minScale 0, traffic after a quiet minute waits about 3.3 s for a container.' },
        { title: 'Choose a fix', choices: r => [
          { value: 'min', label: 'Keep 2 instances warm (about $90 a month)', cmd: `gcloud run services update ${r.name} --region=${r.region} --min-instances=2`, out: 'Deploying...\n  Creating Revision...done\n  Routing traffic...done\nService [' + r.name + '] revision [' + r.name + '-00019-kap] has been deployed.' },
          { value: 'boost', label: 'Turn on start-up CPU boost (no fixed cost)', cmd: `gcloud run services update ${r.name} --region=${r.region} --cpu-boost`, out: 'Deploying...\n  Creating Revision...done\n  Routing traffic...done' }] },
        { title: 'Verify', verify: true, cmd: r => `gcloud monitoring time-series list --filter='metric.type="run.googleapis.com/request_latencies"\n  AND resource.labels.service_name="${r.name}"' --format="value(points[0].value)"`, out: (r, c) => c === 'min' ? 'p95 = 410 ms over the last 10 minutes' : 'p95 = 1.2 s over the last 10 minutes' }
      ]
    },
    'nsg-ssh': {
      cloud: 'azure', kinds: ['vm'], sev: 'SEV2', status: 'failing', title: 'SSH blocked by network rules',
      symptom: r => `SSH to ${r.name} times out since this afternoon's network change.`,
      steps: [
        { title: 'Test the network path', text: 'Confirm the VM runs, then ask Network Watcher whether port 22 is allowed.', cmd: r => `az vm get-instance-view -g ${RG} -n ${r.name} \\\n  --query "instanceView.statuses[1].displayStatus" -o tsv\naz network watcher test-ip-flow -g ${RG} --vm ${r.name} \\\n  --direction Inbound --protocol TCP \\\n  --local 10.20.1.4:22 --remote 203.0.113.10:50000`, out: () => 'VM running\n{\n  "access": "Deny",\n  "ruleName": "securityRules/DenyAllInBound"\n}' },
        { title: 'Find the change', text: 'List the rules and the recent deletions in the activity log.', cmd: r => `az network nsg rule list -g ${RG} --nsg-name ${r.name}-nsg -o table\naz monitor activity-log list -g ${RG} --offset 6h \\\n  --query "[?contains(operationName.value,'securityRules/delete')].{when:eventTimestamp,who:caller}" -o table`, out: () => 'Name           Priority  Access  Port\n-------------  --------  ------  ----\nAllowHTTPS     300       Allow   443\nDenyAllInBound 4096      Deny    *\n\nWhen                  Who\n--------------------  --------------------\n2026-12-10T14:05:32Z  pipeline-netops (service principal)', finding: 'The AllowSSH rule was deleted by the netops pipeline at 14:05.' },
        { title: 'Choose a fix', choices: r => [
          { value: 'rule', label: 'Restore SSH from the office range only (203.0.113.0/24)', cmd: `az network nsg rule create -g ${RG} --nsg-name ${r.name}-nsg \\\n  -n AllowSSHOffice --priority 1000 --access Allow --protocol Tcp \\\n  --source-address-prefixes 203.0.113.0/24 --destination-port-ranges 22`, out: '{\n  "access": "Allow",\n  "name": "AllowSSHOffice",\n  "priority": 1000,\n  "provisioningState": "Succeeded"\n}' },
          { value: 'bastion', label: 'Keep port 22 closed and connect through Azure Bastion', cmd: `az network bastion ssh -n bastion-prod -g ${RG} \\\n  --target-resource-id $(az vm show -g ${RG} -n ${r.name} --query id -o tsv) \\\n  --auth-type ssh-key --username azureuser --ssh-key ~/.ssh/id_rsa`, out: 'Opening tunnel through bastion-prod...\nazureuser@' + r.name + ':~$' }] },
        { title: 'Verify', verify: true, cmd: r => `az network watcher test-ip-flow -g ${RG} --vm ${r.name} \\\n  --direction Inbound --protocol TCP \\\n  --local 10.20.1.4:22 --remote 203.0.113.10:50000`, out: (r, c) => c === 'bastion' ? '{\n  "access": "Deny",\n  "ruleName": "securityRules/DenyAllInBound"\n}\nDirect SSH stays closed by design; Bastion session succeeded.' : '{\n  "access": "Allow",\n  "ruleName": "securityRules/AllowSSHOffice"\n}' }
      ]
    },
    'aks-node': {
      cloud: 'azure', kinds: ['k8s'], sev: 'SEV2', status: 'degraded', title: 'Node NotReady',
      symptom: r => `1 of ${r.count} nodes in ${r.name} is NotReady; 9 pods are Pending.`,
      steps: [
        { title: 'List node health', text: 'Get credentials and list nodes.', cmd: r => `${creds(r)}\nkubectl get nodes`, out: () => 'NAME                                STATUS     AGE\naks-nodepool1-31842667-vmss000000   Ready      47d\naks-nodepool1-31842667-vmss000001   Ready      47d\naks-nodepool1-31842667-vmss000002   NotReady   47d' },
        { title: 'Read node conditions', text: 'Describe the bad node.', cmd: () => 'kubectl describe node aks-nodepool1-31842667-vmss000002 | grep -A6 Conditions', out: () => 'Conditions:\n  Type            Status   Reason\n  MemoryPressure  Unknown  NodeStatusUnknown\n  DiskPressure    True     KubeletHasDiskPressure\n  Ready           Unknown  Kubelet stopped posting node status.', finding: 'The kubelet on vmss000002 ran out of disk and stopped reporting 22 minutes ago.' },
        { title: 'Choose a fix', choices: r => [
          { value: 'reimage', label: 'Cordon, drain and reimage the node', cmd: `kubectl cordon aks-nodepool1-31842667-vmss000002\nkubectl drain aks-nodepool1-31842667-vmss000002 --ignore-daemonsets --delete-emptydir-data\naz vmss reimage -g MC_${RG}_${r.name}_${r.region} \\\n  -n aks-nodepool1-31842667-vmss --instance-ids 2`, out: 'node/aks-nodepool1-31842667-vmss000002 cordoned\nnode/aks-nodepool1-31842667-vmss000002 drained\n{ "status": "Succeeded" }' },
          { value: 'scale', label: 'Add a node, then remove the bad one', cmd: `az aks nodepool scale -g ${RG} --cluster-name ${r.name} -n nodepool1 --node-count ${Number(r.count) + 1}\nkubectl delete node aks-nodepool1-31842667-vmss000002`, out: '"provisioningState": "Succeeded"\nnode "aks-nodepool1-31842667-vmss000002" deleted' }] },
        { title: 'Verify', verify: true, cmd: () => 'kubectl get nodes && kubectl get pods -A --field-selector=status.phase=Pending', out: () => 'aks-nodepool1-31842667-vmss000000   Ready   47d\naks-nodepool1-31842667-vmss000001   Ready   47d\naks-nodepool1-31842667-vmss000003   Ready   3m\nNo resources found' }
      ]
    },
    'app-502': {
      cloud: 'azure', kinds: ['serverless'], sev: 'SEV1', status: 'failing', title: 'HTTP 502 after deploy',
      symptom: r => `${r.name} returns HTTP 502 on 31% of requests since the 13:40 deploy.`,
      steps: [
        { title: 'Tail the platform log', text: 'Stream the container start-up log.', cmd: r => `az webapp log tail -g ${RG} -n ${r.name}`, out: r => `2026-12-10T13:41:07  Container ${r.name}_0 started\n2026-12-10T13:41:37  Container ${r.name}_0 didn't respond to HTTP pings on port: 8080, failing site start\n2026-12-10T13:41:37  Stopping site ${r.name} because it failed during startup.` },
        { title: 'Compare the port settings', text: 'Read the configured port and the deployment slots.', cmd: r => `az webapp config appsettings list -g ${RG} -n ${r.name} \\\n  --query "[?name=='WEBSITES_PORT'].value" -o tsv\naz webapp deployment slot list -g ${RG} -n ${r.name} --query "[].name" -o tsv`, out: () => '8080\nstaging', finding: 'The new build listens on port 3000 but WEBSITES_PORT is still 8080. The staging slot holds the last good build.' },
        { title: 'Choose a fix', choices: r => [
          { value: 'swap', label: 'Swap back to the last good build in the staging slot', cmd: `az webapp deployment slot swap -g ${RG} -n ${r.name} \\\n  --slot staging --target-slot production`, out: 'Swapping slot staging into production...\nSwap completed successfully.' },
          { value: 'port', label: 'Set WEBSITES_PORT to 3000 and restart', cmd: `az webapp config appsettings set -g ${RG} -n ${r.name} --settings WEBSITES_PORT=3000\naz webapp restart -g ${RG} -n ${r.name}`, out: '[\n  { "name": "WEBSITES_PORT", "value": "3000" }\n]' }] },
        { title: 'Verify', verify: true, cmd: r => `for i in $(seq 20); do\n  curl -s -o /dev/null -w "%{http_code} " https://${r.name}.azurewebsites.net/healthz\ndone`, out: () => '200 200 200 200 200 200 200 200 200 200 200 200 200 200 200 200 200 200 200 200' }
      ]
    },
    'storage-403': {
      cloud: 'azure', kinds: ['storage'], sev: 'SEV3', status: 'degraded', title: 'Writes denied (403)',
      symptom: r => `Log shippers get 403 AuthorizationFailure writing to ${r.name}.`,
      steps: [
        { title: 'Read the firewall settings', text: 'Show the account network rules.', cmd: r => `az storage account show -n ${r.name} --query networkRuleSet`, out: () => '{\n  "bypass": "AzureServices",\n  "defaultAction": "Deny",\n  "ipRules": [],\n  "virtualNetworkRules": []\n}' },
        { title: 'Find the change', text: 'Look for recent account updates.', cmd: r => `az monitor activity-log list -g ${RG} --offset 6h \\\n  --query "[?contains(resourceId,'${r.name}')].{when:eventTimestamp,op:operationName.localizedValue}" -o table`, out: () => 'When                  Op\n--------------------  ----------------------------\n2026-12-10T12:18:44Z  Create/Update Storage Account', finding: 'A hardening change set defaultAction to Deny without allowing the app subnet.' },
        { title: 'Choose a fix', choices: r => [
          { value: 'subnet', label: 'Allow the vnet-prod/default subnet through the firewall', cmd: `az network vnet subnet update -g ${RG} --vnet-name vnet-prod -n default \\\n  --service-endpoints Microsoft.Storage\naz storage account network-rule add -g ${RG} --account-name ${r.name} \\\n  --vnet-name vnet-prod --subnet default`, out: '"provisioningState": "Succeeded"\n{ "action": "Allow", "state": "Succeeded" }' },
          { value: 'pe', label: 'Add a private endpoint for blob storage', cmd: `az network private-endpoint create -g ${RG} -n pe-${r.name}-blob \\\n  --vnet-name vnet-prod --subnet default \\\n  --private-connection-resource-id $(az storage account show -n ${r.name} --query id -o tsv) \\\n  --group-id blob --connection-name ${r.name}-blob`, out: '"provisioningState": "Succeeded"' }] },
        { title: 'Verify', verify: true, cmd: r => `az storage blob upload --account-name ${r.name} -c probe -n probe.txt \\\n  --data ok --auth-mode login --overwrite`, out: () => '{ "etag": "\\"0x8DD1A7C3F2B4E21\\"", "lastModified": "2026-12-10T15:02:09+00:00" }' }
      ]
    },
    'quota': {
      cloud: 'any', kinds: ['vm', 'k8s'], sev: 'SEV4', status: 'failed', title: 'Regional vCPU quota exceeded', noInject: true,
      symptom: r => { const i = r.incident || {}; return `Provisioning ${r.name} failed: it needs ${i.need} vCPU and ${i.used} of ${i.limit} are already used in ${r.region}.`; },
      steps: [
        { title: 'Read regional usage', text: 'Show vCPU usage against the limit.', cmd: r => r.cloud === 'gcp' ? `gcloud compute regions describe ${r.region} \\\n  --format="table(quotas.metric,quotas.usage,quotas.limit)" | grep -E "^CPUS "` : `az vm list-usage -l ${r.region} -o table | grep "Total Regional vCPUs"`, out: r => { const i = r.incident || {}; return r.cloud === 'gcp' ? `CPUS   ${i.used}.0   ${i.limit}.0` : `Total Regional vCPUs   ${i.used}   ${i.limit}`; } },
        { title: 'Find headroom', text: 'Compare free vCPU in the other enabled regions.', cmd: r => r.cloud === 'gcp' ? `for r in ${CLOUDS.gcp.regions.join(' ')}; do\n  gcloud compute regions describe $r --format="value(name,quotas[0].usage,quotas[0].limit)"\ndone` : `for r in ${CLOUDS.azure.regions.join(' ')}; do\n  az vm list-usage -l $r --query "[?name.value=='cores'].[currentValue,limit]" -o tsv\ndone`, out: r => headroom(r).map(h => `${h.region.padEnd(14)} ${String(h.used).padStart(3)} / ${h.limit}   free ${h.limit - h.used}`).join('\n'), finding: r => { const b = best(r); return b ? `${b.region} has ${b.limit - b.used} vCPU free, enough for ${r.name}.` : 'No region has enough free vCPU; request an increase.'; } },
        { title: 'Choose a fix', choices: r => {
          const b = best(r), i = r.incident || {};
          const list = [];
          if (b) list.push({ value: 'move:' + b.region, label: `Provision in ${b.region} instead (${b.limit - b.used} vCPU free)`, cmd: window.Cloud.cli(Object.assign({}, r, { region: b.region })), out: `Created ${r.name} in ${b.region}.` });
          list.push({ value: 'raise', label: `Request a quota increase to ${Math.max(i.limit * 2, i.used + i.need)} vCPU in ${r.region}`, cmd: r.cloud === 'gcp' ? `gcloud alpha quotas preferences create \\\n  --service=compute.googleapis.com --quota-id=CPUS-per-project-region \\\n  --preferred-value=${Math.max(i.limit * 2, i.used + i.need)} --dimensions=region=${r.region} --project=${PROJ}` : `az quota update --resource-name cores \\\n  --scope /subscriptions/<subscription-id>/providers/Microsoft.Compute/locations/${r.region} \\\n  --limit-object value=${Math.max(i.limit * 2, i.used + i.need)} --resource-type dedicated`, out: 'Quota request submitted. Sandbox approval is instant; real requests take minutes to two business days.' });
          return list;
        } },
        { title: 'Retry provisioning', verify: true, cmd: r => 'Re-run the provisioning plan with the chosen fix', out: (r, c) => `${r.name} created and passing health checks${c && c.startsWith('move:') ? ' in ' + c.slice(5) : ''}.` }
      ]
    }
  };

  function headroom(r) {
    const list = Store.list().filter(x => x.id !== r.id);
    return CLOUDS[r.cloud].regions.map(region => { const q = quotaUse(list, r.cloud, region, 0); return { region, used: q.used, limit: q.limit }; });
  }
  function best(r) {
    const need = (r.incident && r.incident.need) || vcpu(r);
    return headroom(r).filter(h => h.region !== r.region && h.limit - h.used >= need).sort((a, b) => (b.limit - b.used) - (a.limit - a.used))[0];
  }
  const val = (f, r, c) => (typeof f === 'function' ? f(r, c) : f);

  function forResource(r) {
    return Object.entries(DEFS).filter(([, d]) => !d.noInject && (d.cloud === 'any' || d.cloud === r.cloud) && d.kinds.includes(r.kind)).map(([id, d]) => ({ id, title: d.title, sev: d.sev }));
  }

  function start(res) {
    const id = res.incident && res.incident.rb;
    if (!DEFS[id]) return null;
    return { rb: id, def: DEFS[id], resId: res.id, i: 0, ran: false, choice: null, log: [], startedAt: Date.now(), done: false };
  }

  const SID = 'runbook';
  function view(s) {
    const r = Store.get(s.resId) || { name: '(removed)', region: '', cloud: 'gcp' };
    const d = s.def, st = d.steps[s.i];
    const comps = [], kids = [];
    const add = (...c) => { for (const x of c.flat()) comps.push(x); };
    add(B.badge('sev', d.sev, d.sev === 'SEV1' ? 'bad' : d.sev === 'SEV4' ? 'info' : 'warn'), B.text('ttl', d.title + ' on ' + r.name, 'h3'), B.row('hdr', ['sev', 'ttl']));
    add(B.text('sym', d.symptom(r), 'caption'), B.divider('div1'));
    kids.push('hdr', 'sym', 'div1');
    if (s.done) {
      const mins = Math.max(1, Math.round((Date.now() - ((r.incident && r.incident.opened) || s.startedAt)) / 60e3));
      add(B.icon('okic', 'check'), B.text('okt', 'Incident resolved', 'h3'), B.row('okrow', ['okic', 'okt']));
      add(B.text('oks', `${r.name} is healthy again. The fix and every command run are in the activity log.`));
      add(B.text('pmh', 'Postmortem draft', 'h4'), B.code('pm', postmortem(s, r, mins)));
      add(B.button('closebtn', 'Close runbook', 'close', {}, true));
      kids.push('okrow', 'oks', 'pmh', 'pm', 'closebtn');
    } else {
      add(B.text('stp', `Step ${s.i + 1} of ${d.steps.length}: ${st.title}`, 'h4'));
      kids.push('stp');
      if (st.text) { add(B.text('stx', st.text)); kids.push('stx'); }
      if (st.choices) {
        const ch = st.choices(r);
        add(B.choice('pick', 'Pick a remediation', '/choice', ch.map(c => ({ label: c.label, value: c.value }))));
        kids.push('pick');
        const sel = ch.find(c => c.value === s.choice);
        if (s.ran && sel) { add(B.code('cmd', sel.cmd), B.text('olab', 'Output', 'caption'), B.code('out', sel.out)); kids.push('cmd', 'olab', 'out'); }
      } else {
        add(B.code('cmd', val(st.cmd, r, s.choice))); kids.push('cmd');
        if (s.ran) {
          add(B.text('olab', 'Output', 'caption'), B.code('out', val(st.out, r, s.choice))); kids.push('olab', 'out');
          if (st.finding) { add(B.badge('fnd', val(st.finding, r), 'info')); kids.push('fnd'); }
        }
      }
      const btns = [];
      if (!s.ran) {
        if (st.choices) add(B.button('go', 'Apply selected fix', 'apply', { choice: { path: '/choice' } }, true));
        else if (st.verify) add(B.button('go', 'Verify and close incident', 'verify', {}, true));
        else add(B.button('go', 'Run check', 'run', {}, true));
        btns.push('go');
      } else if (!st.verify) { add(B.button('go', 'Next step', 'next', {}, true)); btns.push('go'); }
      add(B.button('esc', 'Ask Claude to look', 'escalate', {}));
      btns.push('esc');
      add(B.row('btns', btns));
      kids.push('btns');
    }
    add(B.col('root', kids));
    const data = { choice: s.choice || '' };
    return [msg.update(SID, comps), msg.data(SID, data), msg.begin(SID, 'root')];
  }

  function postmortem(s, r, mins) {
    const L = s.log.map(l => `- ${new Date(l.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}  ${l.text}`).join('\n');
    return `# ${s.def.title}: ${r.name}\nSeverity: ${s.def.sev}    Time to resolve: ${mins} min\n\n## Impact\n${s.def.symptom(r)}\n\n## Timeline\n${L}\n\n## Follow-ups\n- Add an alert that fires before this symptom reaches users\n- Record the fix in the service runbook\n- Review the change that triggered it`;
  }

  async function handle(s, action) {
    const r = Store.get(s.resId);
    if (!r) return { close: true };
    const st = s.def.steps[s.i];
    const n = action.name;
    const note = text => s.log.push({ ts: Date.now(), text });
    if (n === 'run') { s.ran = true; note(`Ran: ${st.title}`); }
    else if (n === 'next') { s.i = Math.min(s.i + 1, s.def.steps.length - 1); s.ran = false; }
    else if (n === 'apply') {
      const c = String((action.context && action.context.choice) || '');
      const ch = st.choices(r).find(x => x.value === c);
      if (!ch) return { error: 'Pick a remediation first.' };
      s.choice = c; s.ran = true;
      note(`Applied fix: ${ch.label}`);
      await Store.event('info', `Runbook "${s.def.title}" on ${r.name}: applied "${ch.label}"`, { res: r.id });
    } else if (n === 'verify') {
      s.ran = true;
      note('Verification passed');
      const fields = { status: 'healthy', incident: null };
      if (s.choice && s.choice.startsWith('move:')) fields.region = s.choice.slice(5);
      if (s.rb === 'quota' && s.choice === 'raise') { const i = r.incident || {}; QUOTA[r.cloud][r.region] = Math.max(i.limit * 2, i.used + i.need); }
      const mins = Math.max(1, Math.round((Date.now() - ((r.incident && r.incident.opened) || s.startedAt)) / 60e3));
      s.done = true;
      await Store.patch(r.id, fields);
      await Store.event('ok', `Resolved "${s.def.title}" on ${r.name} in ${mins} min`, { res: r.id, mttr: mins });
    } else if (n === 'close') return { close: true };
    return { messages: view(s) };
  }

  async function inject(r, rbId) {
    const d = DEFS[rbId];
    await Store.patch(r.id, { status: d.status, incident: { rb: rbId, opened: Date.now() } });
    await Store.event('fail', `Fault injected on ${r.name}: ${d.title} (${d.sev})`, { res: r.id });
  }

  window.Runbooks = { DEFS, SID, forResource, start, view, handle, inject, KINDS };
})();
