/* Live provisioning agent. Claude (through the viewer's own Claude session) answers
   every turn with A2UI messages; the page renders them and sends userActions back.
   A deterministic local planner produces the same A2UI when Claude is not connected. */
(function () {
  'use strict';
  const { B, msg } = window.A2UI;
  const { CLOUDS, KINDS, QUOTA, Store, cost, vcpu, quotaUse, normalize } = window.Cloud;
  const SID = 'provision';

  let samplePromise = null;
  function getSample() {
    if (!samplePromise) samplePromise = (async () => {
      try { return window.claude && window.claude.use ? await window.claude.use('sample') : null; } catch { return null; }
    })();
    return samplePromise;
  }

  /* ---------- the plan surface (used by the local planner, and shown to Claude as the example) ---------- */
  const kindInfo = s => KINDS[s.cloud] && KINDS[s.cloud][s.kind];
  function estimate(s) {
    const n = normalize(s); const k = kindInfo(n);
    if (!k || !k.sizes[n.size]) return { est: 'Pick a size', quota: '', tone: 'info' };
    const q = quotaUse(Store.list(), n.cloud, n.region, vcpu(n));
    const quota = vcpu(n) ? `${q.after} of ${q.limit} vCPU in ${n.region} after this` : 'No vCPU quota used';
    return { est: `About $${cost(n).toLocaleString()} a month`, quota, tone: q.after > q.limit ? 'bad' : q.after > q.limit * 0.8 ? 'warn' : 'ok' };
  }
  function planMessages(spec, why, suggestions) {
    const s = normalize(spec), k = kindInfo(s);
    const e = estimate(s);
    const comps = [
      B.icon('ic', k ? k.icon : 'cloud'),
      B.text('title', `${k ? k.label : s.kind} on ${CLOUDS[s.cloud] ? CLOUDS[s.cloud].label : s.cloud}`, 'h3'),
      B.row('head', ['ic', 'title']),
      B.text('why', { path: '/why' }, 'caption'),
      B.field('f_name', 'Name', '/spec/name'),
      B.choice('f_region', 'Region', '/spec/region', CLOUDS[s.cloud].regions.map(r => ({ label: r, value: r }))),
      B.choice('f_size', s.kind === 'storage' ? 'Capacity' : 'Size', '/spec/size', Object.keys(k.sizes).map(z => ({ label: z, value: z })))
    ];
    const fields = ['f_name', 'f_region', 'f_size'];
    if (k.count) { comps.push(B.slider('f_count', s.kind === 'k8s' ? 'Nodes' : s.kind === 'serverless' ? (s.cloud === 'gcp' ? 'Warm instances' : 'Workers') : 'Instances', '/spec/count', k.count[0], k.count[1])); fields.push('f_count'); }
    comps.push(B.choice('f_env', 'Environment', '/spec/env', [{ label: 'Production', value: 'prod' }, { label: 'Staging', value: 'staging' }, { label: 'Development', value: 'dev' }]));
    fields.push('f_env');
    comps.push(B.col('form', fields), B.card('formcard', 'form'));
    comps.push({ id: 'b_est', component: { Badge: { text: { path: '/est' }, tone: { literalString: 'info' } } } });
    comps.push({ id: 'b_quota', component: { Badge: { text: { path: '/quota' }, tone: { path: '/tone' } } } });
    comps.push(B.row('badges', ['b_est', 'b_quota']));
    comps.push(B.button('go', 'Provision', 'provision', { spec: { path: '/spec' } }, true));
    comps.push(B.button('cancel', 'Discard plan', 'cancel', {}));
    const btns = ['go', 'cancel'];
    (suggestions || []).slice(0, 3).forEach((q, i) => { comps.push(B.button('sg' + i, q, 'ask', { question: q })); btns.push('sg' + i); });
    comps.push(B.row('actions', btns, { distribution: 'start' }));
    comps.push(B.col('root', ['head', 'why', 'formcard', 'badges', 'actions']));
    return [
      msg.update(SID, comps),
      msg.data(SID, { spec: { cloud: s.cloud, kind: s.kind, name: s.name, region: s.region, size: s.size, count: s.count, env: s.env }, why: why || '', est: e.est, quota: e.quota, tone: e.tone }),
      msg.begin(SID, 'root')
    ];
  }

  function uniqueName(base, cloud) {
    const used = new Set(Store.list().filter(r => r.cloud === cloud).map(r => r.name));
    let n = base, i = 2;
    while (used.has(n)) n = base.replace(/\d*$/, '') + (cloud === 'azure' && /^[a-z0-9]+$/.test(base) ? '' : '-') + i++;
    return n;
  }

  function localPlan(text) {
    const t = ' ' + text.toLowerCase() + ' ';
    const cloud = /azure|microsoft|\baks\b|app service|vnet|storage account/.test(t) ? 'azure' : 'gcp';
    const kind = /gke|\baks\b|kubernetes|k8s|cluster/.test(t) ? 'k8s' : /sql|database|postgres|\bdb\b/.test(t) ? 'sql' : /bucket|storage|blob|static site|backup/.test(t) ? 'storage'
      : /cloud run|app service|web ?app|serverless|\bapi\b|container service/.test(t) ? 'serverless' : /vpc|vnet|network/.test(t) ? 'network' : 'vm';
    const env = /prod/.test(t) ? 'prod' : /stag/.test(t) ? 'staging' : 'dev';
    const regs = CLOUDS[cloud].regions;
    let region = regs.find(r => t.includes(r)) ||
      (/europe|\beu\b|london|paris|frankfurt|amsterdam/.test(t) ? regs[2] : /india|asia|mumbai|bangalore|hyderabad|chennai/.test(t) ? regs[3] : /west/.test(t) && cloud === 'azure' ? regs[1] : /east/.test(t) ? (cloud === 'gcp' ? regs[1] : regs[0]) : regs[0]);
    const k = KINDS[cloud][kind];
    const sizes = Object.keys(k.sizes);
    let size = /small|cheap|tiny|micro|minimal|low cost/.test(t) ? sizes[0] : /large|big|heavy|high/.test(t) ? sizes[sizes.length - 1] : sizes[Math.min(sizes.length - 1, env === 'prod' ? Math.ceil(sizes.length / 2) : env === 'staging' ? 1 : 0)];
    const m = t.match(/(\d+)\s*(nodes?|instances?|vms?|replicas?|workers?|servers?|machines?)/);
    let count = m ? Number(m[1]) : k.count ? (kind === 'k8s' ? 3 : kind === 'serverless' ? (env === 'prod' ? 2 : cloud === 'gcp' ? 0 : 1) : 1) : 1;
    if (k.count) count = Math.max(k.count[0], Math.min(k.count[1], count));
    const short = { vm: 'vm', k8s: cloud === 'gcp' ? 'gke' : 'aks', sql: 'db', storage: 'store', serverless: cloud === 'gcp' ? 'run' : 'web', network: cloud === 'gcp' ? 'vpc' : 'vnet' }[kind];
    let name = cloud === 'azure' && kind === 'storage' ? 'lumen' + env + 'store' : `${env}-${short}`;
    name = uniqueName(name, cloud);
    const spec = { cloud, kind, name, region, size, count, env };
    let why = `Read from your request: ${k.label}, ${env}, ${region}.`;
    const need = vcpu(spec), q = quotaUse(Store.list(), cloud, region, need);
    if (need && q.after > q.limit) {
      const alt = regs.map(r => ({ r, q: quotaUse(Store.list(), cloud, r, need) })).filter(x => x.q.after <= x.q.limit).sort((a, b) => a.q.after - b.q.after)[0];
      if (alt) { spec.region = alt.r; why += ` ${region} has only ${q.limit - q.used} vCPU free, so the plan uses ${alt.r}.`; }
      else why += ` No region has ${need} vCPU free; provisioning will fail on quota.`;
    }
    const sugg = [];
    if (env !== 'prod') sugg.push(`Same ${kind === 'k8s' ? 'cluster' : 'resource'} sized for production`);
    if (sizes.indexOf(size) > 0) sugg.push('Make it cheaper');
    sugg.push(`Show the ${cloud === 'gcp' ? 'Azure' : 'Google Cloud'} equivalent`);
    return { spec, why, sugg };
  }

  /* ---------- prompt for Claude ---------- */
  function catalogText() {
    const out = {};
    for (const c of Object.keys(KINDS)) {
      out[c] = { regions: CLOUDS[c].regions, kinds: {} };
      for (const [k, v] of Object.entries(KINDS[c])) out[c].kinds[k] = { label: v.label, sizes: v.sizes, count: v.count || null, fixedMonthly: v.fixed || 0 };
    }
    return JSON.stringify(out);
  }
  function estateText() {
    const rows = Store.list().map(r => [r.cloud, r.kind, r.name, r.region, r.size, r.count, r.env, r.status, r.incident ? r.incident.rb : ''].join(' | '));
    const q = [];
    for (const c of Object.keys(QUOTA)) for (const reg of Object.keys(QUOTA[c])) { const u = quotaUse(Store.list(), c, reg, 0); q.push(`${c} ${reg}: ${u.used}/${u.limit}`); }
    return 'cloud | kind | name | region | size | count | env | status | open incident\n' + rows.join('\n') + '\n\nRegional vCPU used/limit: ' + q.join('; ');
  }
  function rules() {
    const ex = localPlan('a small dev VM on Google Cloud');
    const example = { say: 'Here is a plan for a small development VM. Edit anything, then press Provision.', messages: planMessages(ex.spec, 'Cheapest general-purpose machine; dev workloads rarely need more.', ['Make it production-ready', 'Show the Azure equivalent']) };
    return `You are R-Cloud-AI, the provisioning agent inside a cloud operations console for Google Cloud and Azure. You talk to the user only through A2UI v0.8 messages, which the page renders as interactive UI.

Reply with ONE JSON object and nothing else:
{"say": "<one short sentence for the chat log>", "messages": [ <A2UI messages> ]}

A2UI v0.8 messages (each an object with exactly one key), always for surfaceId "provision":
- {"surfaceUpdate":{"surfaceId":"provision","components":[{"id":"root","component":{"Column":{"children":{"explicitList":["a","b"]}}}}, ...]}}  flat list of components, children referenced by id
- {"dataModelUpdate":{"surfaceId":"provision","path":"/","contents":[{"key":"spec","valueMap":[{"key":"name","valueString":"web-1"},{"key":"count","valueNumber":3}]}]}}
- {"beginRendering":{"surfaceId":"provision","root":"root"}}  send last
Bound value (BV): {"literalString":"..."} | {"literalNumber":n} | {"literalBoolean":b} | {"path":"/spec/name"}
Components: Column, Row {children:{explicitList:[ids]}, distribution?, alignment?}; Card {child}; Divider {}; Text {text:BV, usageHint:"h3"|"h4"|"body"|"caption"} (supports **bold** and \`code\`); Icon {name:BV one of cloud, server, database, storage, network, bolt, money, shield, check, warning, error, info}; Button {child:<id of a Text>, primary:bool, action:{name, context:[{key, value:BV}]}}; TextField {label:BV, text:{path}, textFieldType:"shortText"|"number"}; MultipleChoice {label:BV, selections:{path}, options:[{label:BV, value:"x"}], maxAllowedSelections:1} (with 1 the path holds a string); Slider {label:BV, value:{path}, minValue, maxValue}; CheckBox {label:BV, value:{path}}. Custom catalog: Code {text:BV} for commands; Badge {text:BV, tone:BV "ok"|"warn"|"bad"|"info"}; Meter {label:BV, value:BV 0-100}.

How to answer a provisioning request:
- Build an editable plan. Put it in the data model at /spec with exactly: cloud ("gcp"|"azure"), kind (vm|k8s|sql|storage|serverless|network), name, region, size, count (number), env ("prod"|"staging"|"dev"). Also set /why (one sentence on your choices), /est and /quota (strings; the page recomputes them live), /tone ("info").
- Fields: TextField for /spec/name; MultipleChoice for /spec/region (that cloud's regions), /spec/size (that kind's sizes) and /spec/env; Slider for /spec/count only when the kind has a count range. Show Badges bound to /est and /quota.
- Buttons: primary {"name":"provision","context":[{"key":"spec","value":{"path":"/spec"}}]}, plus {"name":"cancel"}. Up to 3 suggestion buttons {"name":"ask","context":[{"key":"question","value":{"literalString":"<follow-up request>"}}]}.
- Choose sizes and counts that fit the stated purpose and environment; prefer the cheaper option when unsure. If the user did not name a cloud, pick the better fit and say why in /why.
- Respect regional vCPU quota below. If the request would exceed it, choose a region with headroom and say so, or warn with a Badge.
- Names: lowercase letters, digits and hyphens, starting with a letter, 3-63 chars; Azure storage accounts are 3-24 lowercase letters and digits. Never reuse a name in the estate.
- Several resources requested: plan the first and offer the rest as suggestion buttons.
- Questions that are not provisioning (costs, comparisons, what exists, how to fix something): answer in the same surface with Text, Badge, Meter or Code (real gcloud / az commands), plus suggestion buttons. Start with a Column whose id is "root".
- USER_ACTION and PROVISION_RESULT messages come from the page; answer them the same way.
- Never claim anything was created. Only the page creates resources, after the user presses Provision.

Catalog (sizes are [vCPU per unit, USD per month per unit]; total = price x count + fixedMonthly):
${catalogText()}

Current estate (sample data in this console):
${estateText()}

Example reply for "a small dev VM on Google Cloud":
${JSON.stringify(example)}`;
  }

  const turns = [];
  function fixSurface(list, sid) {
    if (!Array.isArray(list)) throw new Error('The reply had no "messages" array.');
    return list.map(m => {
      if (!m || typeof m !== 'object') return m;
      for (const k of Object.keys(m)) if (m[k] && typeof m[k] === 'object') m[k].surfaceId = sid;
      return m;
    });
  }

  async function live(content, { signal, onProgress } = {}) {
    const sample = await getSample();
    if (!sample) { const e = new Error('Claude is not connected in this view'); e.code = 'not_granted'; throw e; }
    turns.push({ role: 'user', content });
    while (turns.length > 10) turns.shift();
    while (turns.length && turns[0].role !== 'user') turns.shift();
    const input = [{ role: 'user', content: rules() }].concat(turns);
    const val = await sample.json(input, { cache: false, signal, onText: ({ text }) => onProgress && onProgress(text.length) });
    if (!val || typeof val !== 'object') throw Object.assign(new Error('Reply was not an object'), { code: 'invalid_json' });
    turns.push({ role: 'assistant', content: JSON.stringify(val) });
    return { say: String(val.say || ''), messages: fixSurface(val.messages, SID) };
  }

  async function diagnose(ctx, { signal, onProgress } = {}) {
    const sample = await getSample();
    if (!sample) { const e = new Error('Claude is not connected in this view'); e.code = 'not_granted'; throw e; }
    const prompt = `You are a senior SRE reviewing a live incident in a Google Cloud / Azure estate. Reply with ONE JSON object only:
{"say":"<one sentence>","messages":[<A2UI v0.8 messages for surfaceId "diagnose">]}
Use only these components: Column, Row {children:{explicitList:[ids]}}, Card {child}, Text {text:{"literalString":"..."}, usageHint:"h4"|"body"|"caption"}, Badge {text:BV, tone:{"literalString":"ok"|"warn"|"bad"|"info"}}, Code {text:{"literalString":"<real gcloud/az/kubectl commands>"}}, Divider {}, and one Button {child:<Text id>, action:{"name":"dismiss"}}. Send surfaceUpdate (root id "root"), then {"beginRendering":{"surfaceId":"diagnose","root":"root"}}.
Give: the most likely root cause, how confident you are and why, one or two checks the runbook did not cover (with commands), and how to stop it happening again. Be specific and brief.

Incident context:
${JSON.stringify(ctx)}`;
    const val = await sample.json(prompt, { cache: false, signal, onText: ({ text }) => onProgress && onProgress(text.length) });
    return { say: String((val && val.say) || ''), messages: fixSurface(val && val.messages, 'diagnose') };
  }

  function resultMessages(res) {
    const comps = [];
    const kids = [];
    if (res.ok) {
      const r = res.res;
      comps.push(B.icon('ic', 'check'), B.text('t', `${r.name} is live`, 'h3'), B.row('h', ['ic', 't']));
      comps.push(B.text('s', `${KINDS[r.cloud][r.kind].label} in ${r.region}, ${r.size}${KINDS[r.cloud][r.kind].count ? ' × ' + r.count : ''}. About $${cost(r)} a month. It now appears on the estate board.`));
      comps.push(B.text('ch', 'Run the same change in your own account', 'h4'), B.code('cli', window.Cloud.cli(r)));
      comps.push(...B.button('again', 'Plan another resource', 'cancel', {}, true));
      kids.push('h', 's', 'ch', 'cli', 'again');
    } else if (res.quota) {
      comps.push(B.icon('ic', 'error'), B.text('t', 'Provisioning stopped on quota', 'h3'), B.row('h', ['ic', 't']));
      comps.push(B.badge('b', res.errors[0], 'bad'));
      comps.push(B.text('s', 'An incident was opened for this. The scripted runbook finds a region with headroom or files a quota request.'));
      comps.push(...B.button('tb', 'Open the quota runbook', 'troubleshoot', { resId: res.res.id }, true), ...B.button('again', 'Discard', 'cancel', {}));
      comps.push(B.row('btns', ['tb', 'again']));
      kids.push('h', 'b', 's', 'btns');
    }
    comps.push(B.col('root', kids));
    return [msg.update(SID, comps.flat()), msg.begin(SID, 'root')];
  }

  window.Agent = { SID, getSample, live, diagnose, localPlan, planMessages, resultMessages, estimate, rules };
})();
