/* Cloud model: catalog, prices, quotas, the sample estate, the persistent store,
   the provisioning executor and the gcloud / az command generator. */
(function () {
  'use strict';

  const CLOUDS = {
    gcp: { label: 'Google Cloud', scope: 'lumen-retail-prod', scopeLabel: 'Project', regions: ['us-central1', 'us-east1', 'europe-west1', 'asia-south1'] },
    azure: { label: 'Azure', scope: 'rg-lumen-prod', scopeLabel: 'Resource group', regions: ['eastus', 'westus2', 'westeurope', 'centralindia'] }
  };

  /* Monthly on-demand prices are approximate list prices (USD, 730 h), rounded. */
  const KINDS = {
    gcp: {
      vm: { label: 'Compute Engine VM', icon: 'server', sizes: { 'e2-micro': [2, 7], 'e2-small': [2, 13], 'e2-medium': [2, 25], 'e2-standard-2': [2, 49], 'e2-standard-4': [4, 98], 'n2-standard-8': [8, 283] }, count: [1, 10] },
      k8s: { label: 'GKE cluster', icon: 'network', sizes: { 'e2-standard-2': [2, 49], 'e2-standard-4': [4, 98], 'n2-standard-8': [8, 283] }, count: [1, 12], fixed: 73 },
      sql: { label: 'Cloud SQL (PostgreSQL)', icon: 'database', sizes: { 'db-f1-micro': [0, 9], 'db-custom-1-3840': [0, 50], 'db-custom-2-7680': [0, 100], 'db-custom-4-15360': [0, 200] } },
      storage: { label: 'Cloud Storage bucket', icon: 'storage', sizes: { '100 GB': [0, 2], '1 TB': [0, 20], '5 TB': [0, 100] } },
      serverless: { label: 'Cloud Run service', icon: 'bolt', sizes: { '1 vCPU / 512 MiB': [0, 45], '2 vCPU / 1 GiB': [0, 90] }, count: [0, 10], perCount: true },
      network: { label: 'VPC network', icon: 'network', sizes: { 'custom subnets': [0, 0] } }
    },
    azure: {
      vm: { label: 'Virtual machine', icon: 'server', sizes: { 'B1s': [1, 8], 'B2s': [2, 30], 'D2s_v5': [2, 70], 'D4s_v5': [4, 140], 'D8s_v5': [8, 280] }, count: [1, 10] },
      k8s: { label: 'AKS cluster', icon: 'network', sizes: { 'D2s_v5': [2, 70], 'D4s_v5': [4, 140], 'D8s_v5': [8, 280] }, count: [1, 12], fixed: 0 },
      sql: { label: 'Azure SQL Database', icon: 'database', sizes: { 'Basic': [0, 5], 'S1': [0, 30], 'S3': [0, 150], 'GP_Gen5_2': [0, 370] } },
      storage: { label: 'Storage account', icon: 'storage', sizes: { 'Standard_LRS 1 TB': [0, 19], 'Standard_LRS 5 TB': [0, 95], 'Standard_GRS 1 TB': [0, 38] } },
      serverless: { label: 'App Service', icon: 'bolt', sizes: { 'B1': [0, 13], 'P1v3': [0, 124], 'P2v3': [0, 248] }, count: [1, 10], perCount: true },
      network: { label: 'Virtual network', icon: 'network', sizes: { '10.20.0.0/16': [0, 0] } }
    }
  };

  /* Regional vCPU quota, set to what new pay-as-you-go accounts usually start with. */
  const QUOTA = { gcp: { 'us-central1': 24, 'us-east1': 24, 'europe-west1': 24, 'asia-south1': 8 }, azure: { eastus: 10, westus2: 4, westeurope: 10, centralindia: 4 } };

  const H = 3600e3, D = 24 * H;
  const SEED = [
    { id: 'g-web-1', cloud: 'gcp', kind: 'vm', name: 'web-frontend-1', region: 'us-central1', size: 'e2-standard-4', count: 1, env: 'prod', status: 'healthy', age: 41 * D },
    { id: 'g-batch-1', cloud: 'gcp', kind: 'vm', name: 'batch-worker-1', region: 'us-central1', size: 'e2-standard-2', count: 1, env: 'prod', status: 'degraded', age: 33 * D, incident: { rb: 'disk-full', opened: 2.2 * H } },
    { id: 'g-gke-1', cloud: 'gcp', kind: 'k8s', name: 'gke-prod', region: 'us-central1', size: 'e2-standard-4', count: 3, env: 'prod', status: 'failing', age: 58 * D, incident: { rb: 'crashloop', opened: 0.6 * H } },
    { id: 'g-sql-1', cloud: 'gcp', kind: 'sql', name: 'orders-db', region: 'us-central1', size: 'db-custom-2-7680', count: 1, env: 'prod', status: 'degraded', age: 58 * D, incident: { rb: 'sql-conn', opened: 1.4 * H } },
    { id: 'g-bkt-1', cloud: 'gcp', kind: 'storage', name: 'lumen-assets-prod', region: 'us-central1', size: '1 TB', count: 1, env: 'prod', status: 'healthy', age: 90 * D },
    { id: 'g-run-1', cloud: 'gcp', kind: 'serverless', name: 'pricing-api', region: 'europe-west1', size: '1 vCPU / 512 MiB', count: 1, env: 'prod', status: 'healthy', age: 21 * D },
    { id: 'g-vpc-1', cloud: 'gcp', kind: 'network', name: 'prod-vpc', region: 'us-central1', size: 'custom subnets', count: 1, env: 'prod', status: 'healthy', age: 120 * D },
    { id: 'a-jump-1', cloud: 'azure', kind: 'vm', name: 'jumpbox-01', region: 'eastus', size: 'B2s', count: 1, env: 'prod', status: 'failing', age: 64 * D, incident: { rb: 'nsg-ssh', opened: 0.3 * H } },
    { id: 'a-aks-1', cloud: 'azure', kind: 'k8s', name: 'aks-analytics', region: 'westeurope', size: 'D2s_v5', count: 3, env: 'prod', status: 'healthy', age: 47 * D },
    { id: 'a-sql-1', cloud: 'azure', kind: 'sql', name: 'reporting-sqldb', region: 'eastus', size: 'S3', count: 1, env: 'prod', status: 'healthy', age: 75 * D },
    { id: 'a-st-1', cloud: 'azure', kind: 'storage', name: 'lumenlogs01', region: 'eastus', size: 'Standard_LRS 5 TB', count: 1, env: 'prod', status: 'healthy', age: 75 * D },
    { id: 'a-app-1', cloud: 'azure', kind: 'serverless', name: 'storefront-web', region: 'eastus', size: 'P1v3', count: 2, env: 'prod', status: 'failing', age: 30 * D, incident: { rb: 'app-502', opened: 0.9 * H } },
    { id: 'a-vnet-1', cloud: 'azure', kind: 'network', name: 'vnet-prod', region: 'eastus', size: '10.20.0.0/16', count: 1, env: 'prod', status: 'healthy', age: 120 * D },
    { id: 'a-build-1', cloud: 'azure', kind: 'vm', name: 'build-agent-02', region: 'westeurope', size: 'D2s_v5', count: 1, env: 'dev', status: 'healthy', age: 12 * D }
  ];
  function seedNow() {
    const now = Date.now();
    return SEED.map(s => {
      const r = Object.assign({}, s, { created: now - s.age });
      delete r.age;
      if (s.incident) r.incident = { rb: s.incident.rb, opened: now - s.incident.opened };
      return r;
    });
  }

  const spec = (r) => KINDS[r.cloud] && KINDS[r.cloud][r.kind];
  function vcpu(r) { const k = spec(r); const s = k && k.sizes[r.size]; return s ? s[0] * (k.count ? r.count || 1 : 1) : 0; }
  function cost(r) {
    const k = spec(r); const s = k && k.sizes[r.size];
    if (!s) return 0;
    const n = k.count ? Math.max(k.perCount ? 0 : 1, Number(r.count) || 0) : 1;
    return Math.round(s[1] * (k.count ? n : 1) + (k.fixed || 0));
  }
  function quotaUse(list, cloud, region, extra) {
    const used = list.filter(r => r.cloud === cloud && r.region === region && r.status !== 'failed').reduce((a, r) => a + vcpu(r), 0);
    return { used, limit: (QUOTA[cloud] || {})[region] || 0, after: used + (extra || 0) };
  }

  /* ---------- store: artifact db when available, memory otherwise ---------- */
  const listeners = new Set();
  const Store = {
    mode: 'local', res: new Map(), log: [], db: null, note: '', empty: false,
    list() { return [...this.res.values()].sort((a, b) => a.cloud.localeCompare(b.cloud) || a.region.localeCompare(b.region) || a.name.localeCompare(b.name)); },
    get(id) { return this.res.get(id); },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    emit() { for (const fn of listeners) fn(); },
    loadSeed() { this.res = new Map(seedNow().map(r => [r.id, r])); this.log = [{ id: 'l0', ts: Date.now() - 5 * 60e3, kind: 'info', text: 'Sample estate loaded: 14 resources across Google Cloud and Azure' }]; this.empty = false; },
    async put(r) {
      this.res.set(r.id, r); this.emit();
      if (this.db) await this.db.doc('res/' + r.id).set(JSON.parse(JSON.stringify(r)));
    },
    async patch(id, fields) {
      const r = Object.assign({}, this.res.get(id), fields);
      for (const k of Object.keys(fields)) if (fields[k] === null) delete r[k];
      return this.put(r);
    },
    async remove(id) { this.res.delete(id); this.emit(); if (this.db) await this.db.doc('res/' + id).delete(); },
    async event(kind, text, extra) {
      const e = Object.assign({ id: 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ts: Date.now(), kind, text }, extra || {});
      this.log = [e].concat(this.log).slice(0, 80); this.emit();
      if (this.db) {
        await this.db.doc('log/' + e.id).set(e);
        const old = this.log.slice(60);
        for (const o of old) await this.db.doc('log/' + o.id).delete().catch(() => {});
      }
    },
    async seedDb() {
      if (!this.db) { this.loadSeed(); this.emit(); return; }
      for (const r of seedNow()) await this.db.doc('res/' + r.id).set(r);
      await this.event('info', 'Sample estate loaded: 14 resources across Google Cloud and Azure');
    },
    async reset() {
      if (this.db) { for (const id of [...this.res.keys()]) await this.db.doc('res/' + id).delete(); await this.seedDb(); }
      else { this.loadSeed(); this.emit(); }
    },
    async connect() {
      const use = window.claude && window.claude.use;
      if (!use) { this.note = 'Saved for this visit only'; this.emit(); return; }
      let db = null;
      try { db = await window.claude.use('db'); } catch { db = null; }
      if (!db) { this.note = 'Saved for this visit only'; this.emit(); return; }
      this.db = db; this.mode = 'db'; this.note = 'Connecting to storage…'; this.emit();
      let first = true;
      const timer = setTimeout(() => { this.note = 'Storage not reachable yet; showing the last copy'; this.emit(); }, 10000);
      db.collection('res').onSnapshot(snap => {
        if (!snap.metadata.fromCache) { clearTimeout(timer); this.note = 'Synced'; }
        if (snap.empty && snap.metadata.fromCache) return;
        this.res = new Map(snap.docs.map(d => [d.id, Object.assign({ id: d.id }, d.data())]));
        this.empty = snap.empty && !snap.metadata.fromCache;
        if (first && !snap.metadata.fromCache) first = false;
        this.emit();
      }, err => { clearTimeout(timer); this.note = 'Storage unavailable (' + err.code + '); changes stay in this visit'; this.db = null; this.mode = 'local'; this.emit(); });
      db.collection('log').orderBy('ts', 'desc').limit(60).onSnapshot(snap => {
        if (snap.empty && snap.metadata.fromCache) return;
        this.log = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
        this.emit();
      }, () => {});
    }
  };

  /* ---------- validation, provisioning pipeline ---------- */
  function normalize(s) {
    const o = Object.assign({}, s || {});
    o.cloud = /azure|microsoft/i.test(o.cloud) ? 'azure' : /gcp|google/i.test(o.cloud) ? 'gcp' : String(o.cloud || '').toLowerCase();
    const k = String(o.kind || '').toLowerCase();
    o.kind = KINDS.gcp[k] ? k : /gke|aks|kube|k8s|cluster/.test(k) ? 'k8s' : /sql|db|data/.test(k) ? 'sql' : /bucket|stor|blob/.test(k) ? 'storage' : /run|app|serverless|web/.test(k) ? 'serverless' : /vpc|vnet|net/.test(k) ? 'network' : /vm|instance|machine|compute/.test(k) ? 'vm' : k;
    o.name = String(o.name || '').trim();
    o.region = String(o.region || '').trim();
    o.size = String(o.size || '').trim();
    o.count = Number(o.count) || (KINDS[o.cloud] && KINDS[o.cloud][o.kind] && KINDS[o.cloud][o.kind].count ? 1 : 1);
    o.env = ['prod', 'staging', 'dev'].includes(o.env) ? o.env : 'dev';
    return o;
  }
  function validate(s, list) {
    const errs = [];
    if (!CLOUDS[s.cloud]) errs.push('Cloud must be gcp or azure.');
    const k = KINDS[s.cloud] && KINDS[s.cloud][s.kind];
    if (!k) errs.push('Unknown resource type "' + s.kind + '".');
    if (CLOUDS[s.cloud] && !CLOUDS[s.cloud].regions.includes(s.region)) errs.push('Region "' + s.region + '" is not enabled here; use ' + CLOUDS[s.cloud].regions.join(', ') + '.');
    if (k && !k.sizes[s.size]) errs.push('Size "' + s.size + '" is not offered for ' + k.label + '.');
    if (k && k.count && (s.count < k.count[0] || s.count > k.count[1])) errs.push('Count must be between ' + k.count[0] + ' and ' + k.count[1] + '.');
    const nameRe = s.cloud === 'azure' && s.kind === 'storage' ? /^[a-z0-9]{3,24}$/ : /^[a-z][a-z0-9-]{1,61}[a-z0-9]$/;
    if (!nameRe.test(s.name)) errs.push(s.cloud === 'azure' && s.kind === 'storage' ? 'Storage account names are 3 to 24 lowercase letters and digits.' : 'Names start with a letter and use lowercase letters, digits and hyphens (3 to 63).');
    if (list.some(r => r.cloud === s.cloud && r.name === s.name)) errs.push('A resource called "' + s.name + '" already exists in ' + CLOUDS[s.cloud].label + '.');
    return errs;
  }
  const STAGES = ['Validate request', 'Check regional quota', 'Plan changes', 'Create resource', 'Configure network and tags', 'Health check'];
  const wait = ms => new Promise(r => setTimeout(r, ms));

  async function provision(raw, onStage) {
    const s = normalize(raw);
    const list = Store.list();
    const st = (i, state, detail) => onStage && onStage(i, state, detail);
    st(0, 'run'); await wait(500);
    const errs = validate(s, list);
    if (errs.length) { st(0, 'fail', errs.join(' ')); return { ok: false, errors: errs, spec: s }; }
    st(0, 'done', 'Name, region, size and count are valid');
    st(1, 'run'); await wait(600);
    const need = vcpu(s);
    const q = quotaUse(list, s.cloud, s.region, need);
    const id = (s.cloud === 'gcp' ? 'g-' : 'a-') + s.name + '-' + Date.now().toString(36).slice(-4);
    if (need && q.after > q.limit) {
      const msg = `Needs ${need} vCPU; ${q.used} of ${q.limit} already used in ${s.region}.`;
      st(1, 'fail', msg);
      const r = Object.assign(s, { id, status: 'failed', created: Date.now(), incident: { rb: 'quota', opened: Date.now(), need, used: q.used, limit: q.limit } });
      await Store.put(r);
      await Store.event('fail', `Provisioning ${s.name} failed: regional vCPU quota exceeded in ${s.region}`, { res: id });
      return { ok: false, errors: [msg], quota: true, res: r, spec: s };
    }
    st(1, 'done', need ? `${need} vCPU requested; ${q.after} of ${q.limit} in use afterwards` : 'No vCPU quota needed');
    st(2, 'run'); await wait(500);
    st(2, 'done', `1 to add, 0 to change, 0 to destroy`);
    st(3, 'run');
    const r = Object.assign(s, { id, status: 'provisioning', created: Date.now() });
    await Store.put(r);
    await Store.event('info', `Provisioning ${KINDS[s.cloud][s.kind].label} ${s.name} in ${s.region}`, { res: id });
    await wait(s.kind === 'k8s' ? 1600 : 1000);
    st(3, 'done', `${KINDS[s.cloud][s.kind].label} created`);
    st(4, 'run'); await wait(500);
    st(4, 'done', `Tagged env=${s.env}, managed-by=r-cloud-ai`);
    st(5, 'run'); await wait(700);
    await Store.patch(id, { status: 'healthy' });
    st(5, 'done', 'Endpoint answered; status healthy');
    await Store.event('ok', `${s.name} is live in ${s.region} (about $${cost(s)} a month)`, { res: id });
    return { ok: true, res: Store.get(id), spec: s };
  }

  /* ---------- real commands for the user's own accounts ---------- */
  function cli(r) {
    const s = normalize(r);
    const P = CLOUDS.gcp.scope, G = CLOUDS.azure.scope;
    if (s.cloud === 'gcp') {
      const z = s.region + '-a';
      const head = `gcloud config set project ${P}\n`;
      return head + ({
        vm: `gcloud compute instances create ${s.name} \\\n  --zone=${z} --machine-type=${s.size} \\\n  --image-family=debian-12 --image-project=debian-cloud \\\n  --labels=env=${s.env},managed-by=r-cloud-ai`,
        k8s: `gcloud container clusters create ${s.name} \\\n  --region=${s.region} --num-nodes=${Math.max(1, Math.ceil(s.count / 3))} \\\n  --machine-type=${s.size} --release-channel=regular \\\n  --enable-autoscaling --min-nodes=1 --max-nodes=${s.count} \\\n  --labels=env=${s.env},managed-by=r-cloud-ai\n# --num-nodes is per zone; a regional cluster spans 3 zones`,
        sql: `gcloud sql instances create ${s.name} \\\n  --database-version=POSTGRES_16 --tier=${s.size} \\\n  --region=${s.region} --availability-type=${s.env === 'prod' ? 'REGIONAL' : 'ZONAL'} \\\n  --storage-auto-increase --backup-start-time=03:00`,
        storage: `gcloud storage buckets create gs://${s.name} \\\n  --location=${s.region} --uniform-bucket-level-access \\\n  --public-access-prevention`,
        serverless: `gcloud run deploy ${s.name} \\\n  --image=us-docker.pkg.dev/cloudrun/container/hello \\\n  --region=${s.region} --cpu=${s.size.startsWith('2') ? 2 : 1} --memory=${s.size.startsWith('2') ? '1Gi' : '512Mi'} \\\n  --min-instances=${s.count} --labels=env=${s.env}`,
        network: `gcloud compute networks create ${s.name} --subnet-mode=custom\ngcloud compute networks subnets create ${s.name}-${s.region} \\\n  --network=${s.name} --region=${s.region} --range=10.10.0.0/20`
      }[s.kind] || '# unsupported resource type');
    }
    const size = 'Standard_' + s.size;
    const head = `az group create -n ${G} -l ${s.region} --output none\n`;
    return head + ({
      vm: `az vm create -g ${G} -n ${s.name} -l ${s.region} \\\n  --image Ubuntu2204 --size ${size} \\\n  --admin-username azureuser --generate-ssh-keys \\\n  --tags env=${s.env} managed-by=r-cloud-ai`,
      k8s: `az aks create -g ${G} -n ${s.name} -l ${s.region} \\\n  --node-count ${s.count} --node-vm-size ${size} \\\n  --enable-cluster-autoscaler --min-count 1 --max-count ${s.count * 2} \\\n  --generate-ssh-keys --tags env=${s.env}`,
      sql: `az sql server create -g ${G} -n ${s.name}-srv -l ${s.region} \\\n  --admin-user sqladmin --admin-password "<choose-a-strong-password>"\naz sql db create -g ${G} -s ${s.name}-srv -n ${s.name} \\\n  --service-objective ${s.size}`,
      storage: `az storage account create -n ${s.name} -g ${G} -l ${s.region} \\\n  --sku ${s.size.split(' ')[0]} --kind StorageV2 \\\n  --min-tls-version TLS1_2 --allow-blob-public-access false`,
      serverless: `az appservice plan create -g ${G} -n ${s.name}-plan -l ${s.region} \\\n  --sku ${s.size} --is-linux --number-of-workers ${s.count}\naz webapp create -g ${G} -p ${s.name}-plan -n ${s.name} \\\n  --runtime "NODE:20-lts"`,
      network: `az network vnet create -g ${G} -n ${s.name} -l ${s.region} \\\n  --address-prefix ${s.size} \\\n  --subnet-name default --subnet-prefix 10.20.1.0/24`
    }[s.kind] || '# unsupported resource type');
  }

  /* deterministic metric series for charts */
  function series(r, n, base, spread) {
    let seed = [...r.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 2147483647, 7) || 7;
    const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const out = [];
    for (let i = 0; i < n; i++) {
      let v = base + (rnd() - 0.5) * spread;
      if (r.status === 'failing' && i > n * 0.75) v += spread * 3 * ((i - n * 0.75) / (n * 0.25));
      if (r.status === 'degraded' && i > n * 0.6) v += spread * 1.2 * ((i - n * 0.6) / (n * 0.4));
      if (r.status === 'failed') v = 0;
      out.push(Math.max(0, v));
    }
    return out;
  }
  function slo(r) {
    const target = r.env === 'prod' ? 99.9 : 99.5;
    const avail = { healthy: 99.97, degraded: 99.82, failing: 99.41, provisioning: 100, failed: 0 }[r.status] ?? 99.9;
    const budget = 100 - target;
    const used = Math.min(1, Math.max(0, (100 - avail) / budget));
    const p95 = Math.round(series(r, 1, { vm: 120, k8s: 180, sql: 12, storage: 60, serverless: 140, network: 2 }[r.kind] || 100, 30)[0] * (r.status === 'failing' ? 4.2 : r.status === 'degraded' ? 1.9 : 1));
    return { target, avail, used, p95 };
  }

  window.Cloud = { CLOUDS, KINDS, QUOTA, Store, normalize, validate, provision, STAGES, cli, cost, vcpu, quotaUse, series, slo, seedNow };
})();
