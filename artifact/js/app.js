/* R-Cloud-AI app shell: views, estate board, provisioning (live A2UI agent) and
   troubleshooting (scripted A2UI runbooks). */
{
  const { esc } = window.A2UI;
  const { CLOUDS, KINDS, Store, cost, slo, series, cli, STAGES } = window.Cloud;
  const $ = s => document.querySelector(s);
  const money = n => '$' + Math.round(n).toLocaleString('en-US');
  const ago = ts => { const m = Math.round((Date.now() - ts) / 60e3); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
  const clock = ts => new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const STATUS = { healthy: 'Healthy', degraded: 'Degraded', failing: 'Failing', provisioning: 'Provisioning', failed: 'Failed' };

  /* ---------- routing ---------- */
  const VIEWS = ['estate', 'provision', 'troubleshoot', 'activity'];
  function route() {
    const v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'estate';
    for (const n of VIEWS) $('#v-' + n).hidden = n !== v;
    for (const a of document.querySelectorAll('.nav a')) a.setAttribute('aria-current', a.getAttribute('href') === '#' + v ? 'page' : 'false');
  }
  addEventListener('hashchange', route);
  const go = v => { if (location.hash !== '#' + v) location.hash = v; else route(); window.scrollTo(0, 0); };

  /* ---------- estate ---------- */
  function renderEstate() {
    const list = Store.list();
    const live = list.filter(r => r.status !== 'failed');
    const inc = list.filter(r => r.incident);
    const byCloud = c => inc.filter(r => r.cloud === c).length;
    const healthy = live.filter(r => r.status === 'healthy').length;
    const run = live.reduce((a, r) => a + cost(r), 0);
    $('#headline').textContent = list.length === 0 ? 'No resources yet'
      : inc.length === 0 ? `All ${live.length} resources are healthy across Google Cloud and Azure`
        : `${inc.length} open incident${inc.length > 1 ? 's' : ''}: ${byCloud('gcp')} on Google Cloud, ${byCloud('azure')} on Azure`;
    $('#subline').textContent = list.length ? `${healthy} of ${live.length} resources healthy. Click any tile for metrics, commands and actions.` : 'Load the sample estate or provision your first resource.';
    const sv = live.filter(r => r.env === 'prod' && r.status !== 'provisioning').map(slo);
    const budget = sv.length ? sv.reduce((a, s) => a + s.used, 0) / sv.length : 0;
    const mt = Store.log.filter(l => l.mttr).map(l => l.mttr);
    const figs = [
      ['Resources', live.length, `${live.filter(r => r.cloud === 'gcp').length} Google Cloud, ${live.filter(r => r.cloud === 'azure').length} Azure`],
      ['Monthly run-rate', money(run), 'list prices, on demand'],
      ['Error budget used', Math.round(budget * 100) + '%', '28-day window, production'],
      ['Open incidents', inc.length, mt.length ? `median time to resolve ${mt.sort((a, b) => a - b)[Math.floor(mt.length / 2)]} min` : 'none resolved yet']
    ];
    $('#figs').innerHTML = figs.map(([l, v, s], i) => `<div class="fig-n${i === 3 && inc.length ? ' hot' : ''}"><span>${l}</span><b>${esc(v)}</b><small>${esc(s)}</small></div>`).join('');

    $('#empty').hidden = list.length > 0;
    $('#board').hidden = list.length === 0;
    $('#board').innerHTML = Object.keys(CLOUDS).map(c => {
      const rs = list.filter(r => r.cloud === c);
      const regions = [...new Set(rs.map(r => r.region))];
      return `<section class="cloud" aria-label="${CLOUDS[c].label}">
        <header><h3>${CLOUDS[c].label}</h3><span>${CLOUDS[c].scopeLabel} ${CLOUDS[c].scope}</span><b>${money(rs.filter(r => r.status !== 'failed').reduce((a, r) => a + cost(r), 0))}/mo</b></header>
        ${regions.map(reg => `<div class="region"><h4>${esc(reg)}</h4><div class="tiles">${rs.filter(r => r.region === reg).map(tile).join('')}</div></div>`).join('') || '<p class="muted">Nothing here yet.</p>'}
      </section>`;
    }).join('');

    const prod = live.filter(r => r.env === 'prod' && r.kind !== 'network' && r.status !== 'provisioning');
    $('#slo tbody').innerHTML = prod.map(r => { const s = slo(r); return `<tr data-id="${esc(r.id)}">
      <td><button class="link" data-open="${esc(r.id)}">${esc(r.name)}</button></td><td>${CLOUDS[r.cloud].label}</td><td class="num">${s.target}%</td>
      <td class="num">${s.avail.toFixed(2)}%</td><td><span class="bar ${s.used > .75 ? 'bad' : s.used > .4 ? 'warn' : ''}"><i style="width:${Math.max(2, s.used * 100)}%"></i></span><span class="num">${Math.round((1 - s.used) * 100)}% left</span></td>
      <td class="num">${s.p95} ms</td></tr>`; }).join('');

    const groups = {};
    for (const r of live) { const k = KINDS[r.cloud][r.kind].label; groups[k] = (groups[k] || 0) + cost(r); }
    const top = Object.entries(groups).sort((a, b) => b[1] - a[1]);
    const max = top.length ? top[0][1] : 1;
    $('#costs').innerHTML = top.map(([k, v]) => `<div class="crow"><span>${esc(k)}</span><span class="cbar"><i style="width:${(v / max) * 100}%"></i></span><b class="num">${money(v)}</b></div>`).join('');
  }
  function tile(r) {
    const k = KINDS[r.cloud][r.kind];
    return `<button class="tile s-${esc(r.status)}" data-open="${esc(r.id)}">
      <span class="k">${esc(k.label)}</span><strong>${esc(r.name)}</strong>
      <span class="m">${esc(r.size)}${k.count ? ' × ' + esc(r.count) : ''}</span>
      <span class="f"><em class="dot"></em>${STATUS[r.status] || esc(r.status)}<span class="num">${money(cost(r))}</span></span>
    </button>`;
  }

  /* ---------- resource drawer ---------- */
  let openId = null;
  function openRes(id) { openId = id; renderDrawer(); const d = $('#drawer'); if (!d.open) d.showModal(); }
  function renderDrawer() {
    const r = Store.get(openId);
    const d = $('#drawer');
    if (!r) { if (d.open) d.close(); return; }
    const k = KINDS[r.cloud][r.kind], s = slo(r);
    const rb = r.incident && window.Runbooks.DEFS[r.incident.rb];
    const inj = window.Runbooks.forResource(r);
    $('#dr-body').innerHTML = `
      <p class="eyebrow">${CLOUDS[r.cloud].label} ${esc(k.label)}</p>
      <h2>${esc(r.name)}</h2>
      <p class="stat s-${esc(r.status)}"><em class="dot"></em>${STATUS[r.status] || esc(r.status)}${rb ? ': ' + esc(rb.title) + ' (' + rb.sev + ', opened ' + ago(r.incident.opened) + ')' : ''}</p>
      <dl class="kv"><dt>Region</dt><dd>${esc(r.region)}</dd><dt>Size</dt><dd>${esc(r.size)}${k.count ? ' × ' + esc(r.count) : ''}</dd><dt>Environment</dt><dd>${esc(r.env)}</dd>
      <dt>Cost</dt><dd>${money(cost(r))} a month</dd><dt>Availability</dt><dd>${r.status === 'failed' ? 'n/a' : s.avail.toFixed(2) + '% of ' + s.target + '%'}</dd><dt>Created</dt><dd>${clock(r.created)}</dd></dl>
      <h3>Latency, last 6 hours</h3><div class="fig spark"><svg id="sp" role="img" aria-label="Latency trend"></svg></div>
      <div class="acts">
        ${rb ? `<button class="btn primary" data-act="trouble">Troubleshoot with runbook</button>` : ''}
        ${!r.incident && inj.length ? `<label class="inj">Inject a fault <select id="injsel">${inj.map(i => `<option value="${i.id}">${esc(i.title)} (${i.sev})</option>`).join('')}</select></label><button class="btn" data-act="inject">Inject</button>` : ''}
        <button class="btn ghost" data-act="delete">Decommission</button>
      </div>
      <h3>Recreate in your own account</h3><div class="codebox"><button class="copy" data-copy>Copy</button><pre><code>${esc(cli(r))}</code></pre></div>`;
    const svg = $('#sp');
    const pts = series(r, 36, s.p95 / (r.status === 'failing' ? 4.2 : r.status === 'degraded' ? 1.9 : 1), 40);
    const draw = () => {
      const W = svg.clientWidth, H = svg.clientHeight; if (!W) return;
      const m = Math.max(...pts, 1) * 1.15, x = i => 8 + (i / (pts.length - 1)) * (W - 70), y = v => H - 22 - (v / m) * (H - 34);
      const line = pts.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join('');
      const last = pts[pts.length - 1];
      svg.innerHTML = `<line x1="8" x2="${W - 62}" y1="${H - 22}" y2="${H - 22}" class="ax"/>
        <path d="${line} L${x(pts.length - 1)} ${H - 22} L8 ${H - 22}Z" class="area"/><path d="${line}" class="ln"/>
        <circle cx="${x(pts.length - 1)}" cy="${y(last)}" r="4" class="pt"/><text x="${x(pts.length - 1) + 8}" y="${y(last) + 4}">${Math.round(last)} ms</text>
        <text x="8" y="${H - 4}" class="t">6 h ago</text><text x="${W - 62}" y="${H - 4}" text-anchor="end" class="t">now</text>`;
    };
    draw();
    new ResizeObserver(draw).observe(svg);
  }
  $('#drawer').addEventListener('click', async e => {
    const r = Store.get(openId);
    if (e.target === $('#drawer') || e.target.closest('[data-close]')) return $('#drawer').close();
    const b = e.target.closest('[data-act],[data-copy]');
    if (!b || !r) return;
    if (b.dataset.copy !== undefined) return copy(b, b.nextElementSibling.textContent);
    if (b.dataset.act === 'trouble') { $('#drawer').close(); startRunbook(r.id); }
    if (b.dataset.act === 'inject') { await window.Runbooks.inject(r, $('#injsel').value); renderDrawer(); toast(`Fault injected on ${r.name}`); }
    if (b.dataset.act === 'delete') {
      if (b.dataset.sure) { $('#drawer').close(); await Store.remove(r.id); await Store.event('info', `Decommissioned ${r.name} (${CLOUDS[r.cloud].label})`); toast(`${r.name} decommissioned`); }
      else { b.dataset.sure = '1'; b.textContent = 'Press again to decommission'; b.classList.add('danger'); }
    }
  });

  /* ---------- provisioning (live A2UI agent) ---------- */
  const transcript = [];
  let liveMode = null, ctl = null, lastSpec = null;
  const pRender = window.A2UI.createRenderer($('#p-surface'), {
    onAction: a => onProvisionAction(a.userAction),
    onMessage: m => logA2(m, 'agent'),
    onData: (s, path) => {
      if (s.id !== 'provision' || !path.startsWith('/spec')) return;
      const e = window.Agent.estimate(s.data.spec || {});
      s.set('/est', e.est); s.set('/quota', e.quota); s.set('/tone', e.tone);
      lastSpec = s.data.spec;
      $('#p-cli code').textContent = cli(s.data.spec || {});
    }
  });
  function logA2(m, who) {
    const pre = who === 'agent' ? 'agent → page' : 'page → agent';
    const box = $('#a2log');
    const line = document.createElement('div');
    line.className = 'l ' + (who === 'agent' ? 'in' : 'out');
    line.textContent = pre + '  ' + JSON.stringify(m);
    box.prepend(line);
    while (box.children.length > 60) box.lastChild.remove();
    $('#a2count').textContent = String(Number($('#a2count').textContent) + 1);
  }
  function say(who, text) {
    transcript.push({ who, text, ts: Date.now() });
    $('#chat').innerHTML = transcript.slice(-12).map(t => `<div class="msg ${t.who}"><b>${t.who === 'you' ? 'You' : 'R-Cloud-AI'}</b><p>${esc(t.text)}</p></div>`).join('');
    $('#chat').scrollTop = 1e6;
  }
  function busy(on, label) {
    $('#p-busy').hidden = !on;
    $('#p-busy span').textContent = label || 'Claude is designing the interface';
    $('#p-send').disabled = on;
    pRender.busy('provision', on);
  }
  const ERR = { not_granted: 'Claude was not allowed for this page, so the local planner answered.', rate_limited: 'Claude is rate limited right now; try again in a minute.', session_expired: 'Your Claude session expired; sign in again.', invalid_json: 'Claude replied in a shape the page could not read. Try again or rephrase.', refused: 'Claude declined that request. Try rephrasing.', sampling_disabled: 'Claude is not available on this account, so the local planner answered.' };
  async function ask(text, isAction) {
    if (!text.trim()) return;
    if (!isAction) say('you', text);
    $('#p-input').value = '';
    const useLive = liveMode !== false && $('#mode-live').checked;
    if (useLive) {
      ctl = new AbortController();
      busy(true);
      try {
        const res = await window.Agent.live(text, { signal: ctl.signal, onProgress: n => { $('#p-busy span').textContent = `Claude is writing A2UI (${n.toLocaleString()} characters)`; } });
        pRender.clear();
        const errs = pRender.processAll(res.messages);
        say('agent', res.say || 'Plan ready.');
        if (errs.length) toast('Some A2UI messages were skipped: ' + errs[0]);
        syncCli();
        busy(false);
        return;
      } catch (e) {
        busy(false);
        if (e && e.code === 'cancelled') { say('agent', 'Stopped.'); return; }
        const code = e && e.code;
        if (code === 'not_granted' || code === 'sampling_disabled' || code === 'capability_disabled') { liveMode = false; setMode(); }
        say('agent', ERR[code] || 'Claude could not answer (' + (code || e.message) + '). The local planner answered instead.');
        if (code === 'rate_limited' || code === 'session_expired' || code === 'refused') return;
      }
    }
    const p = window.Agent.localPlan(text);
    pRender.clear();
    pRender.processAll(window.Agent.planMessages(p.spec, p.why, p.sugg));
    say('agent', `Plan for ${p.spec.name} is ready. Edit anything, then press Provision.`);
    syncCli();
  }
  function syncCli() { const s = pRender.get('provision'); lastSpec = s && s.data.spec; $('#p-cli').hidden = !lastSpec; if (lastSpec) $('#p-cli code').textContent = cli(lastSpec); }
  async function onProvisionAction(a) {
    logA2({ userAction: a }, 'page');
    if (a.name === 'cancel') { pRender.clear(); $('#p-cli').hidden = true; $('#pipe').hidden = true; say('agent', 'Plan discarded. What should we build next?'); return; }
    if (a.name === 'ask') return ask(String(a.context.question || ''));
    if (a.name === 'troubleshoot') { go('troubleshoot'); return startRunbook(String(a.context.resId)); }
    if (a.name === 'provision') {
      const spec = a.context.spec || lastSpec || {};
      pRender.busy('provision', true);
      $('#pipe').hidden = false;
      $('#pipe ol').innerHTML = STAGES.map(s => `<li><em></em><span>${s}</span><small></small></li>`).join('');
      const res = await window.Cloud.provision(spec, (i, state, detail) => {
        const li = $('#pipe ol').children[i];
        li.className = state;
        if (detail) li.querySelector('small').textContent = detail;
      });
      if (!res.ok && !res.quota) { pRender.busy('provision', false); say('agent', 'Validation failed: ' + res.errors.join(' ') + ' Edit the plan and press Provision again.'); return; }
      pRender.clear();
      pRender.processAll(window.Agent.resultMessages(res));
      say('agent', res.ok ? `${res.res.name} is live in ${res.res.region}.` : res.errors[0]);
      return;
    }
    /* any other action goes back to the live agent, as A2UI intends */
    ask('USER_ACTION ' + JSON.stringify(a), true);
  }
  $('#p-form').addEventListener('submit', e => { e.preventDefault(); ask($('#p-input').value); });
  $('#p-stop').addEventListener('click', () => ctl && ctl.abort());
  $('#presets').addEventListener('click', e => { const b = e.target.closest('button'); if (b) ask(b.textContent); });
  function setMode() {
    const ok = liveMode !== false;
    $('#mode-live').disabled = !ok;
    if (!ok) $('#mode-live').checked = false;
    $('#agent-pill').textContent = ok && $('#mode-live').checked ? 'Claude live' : 'Local planner';
    $('#agent-pill').dataset.on = ok && $('#mode-live').checked ? '1' : '0';
  }
  $('#mode-live').addEventListener('change', setMode);

  /* ---------- troubleshooting (scripted A2UI runbooks) ---------- */
  let session = null;
  const tRender = window.A2UI.createRenderer($('#t-surface'), { onAction: a => onRunbookAction(a.userAction), onMessage: m => logA2(m, 'agent') });
  function startRunbook(id) {
    const r = Store.get(id);
    if (!r || !r.incident) return toast('That resource has no open incident.');
    session = window.Runbooks.start(r);
    if (!session) return toast('No runbook for this incident.');
    go('troubleshoot');
    tRender.clear();
    tRender.processAll(window.Runbooks.view(session));
    renderSteps();
    renderIncidents();
  }
  async function onRunbookAction(a) {
    logA2({ userAction: a }, 'page');
    if (a.name === 'dismiss') { const d = tRender.get('diagnose'); if (d) tRender.process({ deleteSurface: { surfaceId: 'diagnose' } }); return; }
    if (!session) return;
    if (a.name === 'escalate') return escalate();
    tRender.busy('runbook', true);
    const out = await window.Runbooks.handle(session, a);
    tRender.busy('runbook', false);
    if (out.error) return toast(out.error);
    if (out.close) { session = null; tRender.clear(); renderSteps(); renderIncidents(); return; }
    tRender.processAll(out.messages);
    renderSteps();
  }
  async function escalate() {
    const r = Store.get(session.resId);
    const d = session.def;
    const ctx = { resource: r, incident: d.title, severity: d.sev, symptom: d.symptom(r), stepsRun: d.steps.slice(0, session.i + (session.ran ? 1 : 0)).map(s => ({ step: s.title, command: typeof s.cmd === 'function' ? s.cmd(r, session.choice) : '', output: typeof s.out === 'function' ? s.out(r, session.choice) : '' })), choice: session.choice };
    $('#t-busy').hidden = false;
    try {
      const res = await window.Agent.diagnose(ctx, { onProgress: n => { $('#t-busy span').textContent = `Claude is reviewing (${n.toLocaleString()} characters)`; } });
      const errs = tRender.processAll(res.messages);
      if (errs.length) toast('Some A2UI messages were skipped: ' + errs[0]);
    } catch (e) {
      toast(ERR[e && e.code] || 'Claude could not review this incident right now.');
    } finally { $('#t-busy').hidden = true; $('#t-busy span').textContent = 'Claude is reviewing the incident'; }
  }
  function renderSteps() {
    const el = $('#steps');
    if (!session) { el.innerHTML = ''; $('#t-empty').hidden = false; return; }
    $('#t-empty').hidden = true;
    el.innerHTML = session.def.steps.map((s, i) => `<li class="${session.done || i < session.i || (i === session.i && session.ran) ? 'done' : i === session.i ? 'run' : ''}"><em></em><span>${esc(s.title)}</span></li>`).join('');
  }
  function renderIncidents() {
    const list = Store.list().filter(r => r.incident);
    $('#incidents').innerHTML = list.length ? list.map(r => { const d = window.Runbooks.DEFS[r.incident.rb]; return `<li><button class="inc${session && session.resId === r.id ? ' cur' : ''}" data-rb="${esc(r.id)}">
      <span class="sev ${d ? d.sev : ''}">${d ? d.sev : '?'}</span><span><strong>${esc(d ? d.title : r.incident.rb)}</strong><small>${esc(r.name)} · ${CLOUDS[r.cloud].label} · ${ago(r.incident.opened)}</small></span></button></li>`; }).join('')
      : '<li class="muted">No open incidents. Inject a fault from any resource on the estate board to rehearse a runbook.</li>';
    $('#library').innerHTML = Object.entries(window.Runbooks.DEFS).map(([id, d]) => `<li><b>${esc(d.title)}</b><span>${d.cloud === 'any' ? 'Google Cloud and Azure' : CLOUDS[d.cloud].label}, ${d.kinds.map(k => KINDS.gcp[k].label.split(' ').slice(-1)[0]).join(', ')}, ${d.steps.length} steps</span></li>`).join('');
  }
  $('#incidents').addEventListener('click', e => { const b = e.target.closest('[data-rb]'); if (b) startRunbook(b.dataset.rb); });

  /* ---------- activity ---------- */
  function renderActivity() {
    $('#log tbody').innerHTML = Store.log.slice(0, 60).map(l => `<tr class="k-${esc(l.kind)}"><td class="num">${clock(l.ts)}</td><td><em class="dot"></em>${esc({ ok: 'Success', fail: 'Problem', info: 'Change' }[l.kind] || l.kind)}</td><td>${esc(l.text)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">No activity yet.</td></tr>';
  }

  /* ---------- shared ---------- */
  async function copy(btn, text) {
    try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; } catch { btn.textContent = 'Select and copy'; }
    setTimeout(() => { btn.textContent = 'Copy'; }, 1600);
  }
  let tt;
  function toast(t) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(tt); tt = setTimeout(() => { el.hidden = true; }, 3600); }
  document.addEventListener('click', e => {
    const o = e.target.closest('[data-open]');
    if (o) return openRes(o.dataset.open);
    const c = e.target.closest('.codebox [data-copy]');
    if (c && !c.closest('#drawer')) copy(c, c.nextElementSibling.textContent);
  });
  $('#seed').addEventListener('click', async e => { e.target.disabled = true; await Store.seedDb(); e.target.disabled = false; });
  $('#reset').addEventListener('click', async e => {
    const b = e.target;
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Press again to reset the sample estate'; return; }
    delete b.dataset.sure; b.disabled = true; await Store.reset(); b.disabled = false; b.textContent = 'Reset sample estate'; toast('Sample estate restored');
  });

  function renderAll() {
    renderEstate(); renderIncidents(); renderActivity();
    if ($('#drawer').open) renderDrawer();
    $('#store-pill').textContent = Store.note || (Store.mode === 'db' ? 'Synced' : 'Saved for this visit only');
  }
  let raf = 0;
  Store.on(() => { clearTimeout(raf); raf = setTimeout(renderAll, 16); });

  /* real-account scripts */
  for (const [sel, file] of [['#seed-gcp', 'scripts/seed-gcp.sh'], ['#seed-az', 'scripts/seed-azure.sh']]) {
    fetch(file).then(r => r.ok ? r.text() : Promise.reject()).then(t => { $(sel).textContent = t; }).catch(() => { $(sel).textContent = '# Script not found next to this page: ' + file; });
  }

  Store.loadSeed();
  route();
  renderAll();
  setMode();
  Store.connect();
  window.Agent.getSample().then(s => { if (!s) { liveMode = false; setMode(); } else { liveMode = true; setMode(); } });
  window.R-Cloud-AI = { ask, startRunbook, onProvisionAction, onRunbookAction, renderAll };
}
