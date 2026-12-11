/* A2UI v0.8 client renderer.
   Renders the A2UI standard component catalog from the agent's JSON messages
   (surfaceUpdate, dataModelUpdate, beginRendering, deleteSurface), keeps a
   two-way bound data model per surface, and emits userAction events.
   Custom catalog for this app: Code, Badge, Meter. */
(function () {
  'use strict';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

  function getPath(obj, path) {
    if (!path || path === '/') return obj;
    let cur = obj;
    for (const p of path.split('/').filter(Boolean)) { if (cur == null) return undefined; cur = cur[p]; }
    return cur;
  }
  function setPath(obj, path, val) {
    const parts = path.split('/').filter(Boolean);
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      if (typeof cur[parts[i]] !== 'object' || cur[parts[i]] === null) cur[parts[i]] = {};
      cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = val;
  }
  function fromContents(contents) {
    const out = {};
    for (const e of contents || []) {
      if (!e || typeof e.key !== 'string') continue;
      if ('valueString' in e) out[e.key] = String(e.valueString);
      else if ('valueNumber' in e) out[e.key] = Number(e.valueNumber);
      else if ('valueBoolean' in e) out[e.key] = !!e.valueBoolean;
      else if ('valueMap' in e) out[e.key] = fromContents(e.valueMap);
      else if ('valueArray' in e) out[e.key] = e.valueArray;
      else if ('value' in e) out[e.key] = e.value;
    }
    return out;
  }
  function toContents(obj) {
    return Object.entries(obj).map(([key, v]) =>
      typeof v === 'number' ? { key, valueNumber: v }
        : typeof v === 'boolean' ? { key, valueBoolean: v }
          : v && typeof v === 'object' && !Array.isArray(v) ? { key, valueMap: toContents(v) }
            : Array.isArray(v) ? { key, valueArray: v }
              : { key, valueString: String(v ?? '') });
  }
  const literal = bv => bv.literalString ?? bv.literalNumber ?? bv.literalBoolean ?? bv.literalArray;

  const ICONS = {
    check: 'M5 12l5 5L20 7', warning: 'M12 3l10 18H2zM12 10v5M12 18v.5', error: 'M12 3a9 9 0 100 18 9 9 0 000-18zM9 9l6 6M15 9l-6 6',
    info: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v6M12 7.5v.5', cloud: 'M7 18h10a4 4 0 000-8 6 6 0 00-11.5 1.5A3.3 3.3 0 007 18z',
    bolt: 'M13 2L4 14h7l-1 8 9-12h-7z', money: 'M3 6h18v12H3zM12 9a3 3 0 100 6 3 3 0 000-6z', shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
    add: 'M12 5v14M5 12h14', refresh: 'M20 11a8 8 0 10-2.3 5.7M20 4v7h-7', play: 'M7 4l13 8-13 8z', search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5',
    server: 'M4 4h16v6H4zM4 14h16v6H4zM8 7h.5M8 17h.5', database: 'M4 6c0-2 16-2 16 0v12c0 2-16 2-16 0zM4 6c0 2 16 2 16 0M4 12c0 2 16 2 16 0',
    storage: 'M3 7l9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4', network: 'M12 3v6M5 15v-3h14v3M3 15h4v5H3zM10 15h4v5h-4zM17 15h4v5h-4zM9 3h6v6H9z', close: 'M6 6l12 12M18 6L6 18'
  };
  const icon = name => `<svg class="a2-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name] || ICONS.info}"/></svg>`;

  class Surface {
    constructor(id, host, opts) {
      this.id = id; this.opts = opts; this.comps = new Map(); this.data = {}; this.root = null; this.watch = [];
      this.el = document.createElement('div');
      this.el.className = 'a2-surface';
      this.el.dataset.surface = id;
      host.append(this.el);
    }
    abs(path, ctx) { return String(path).startsWith('/') ? path : (ctx || '') + '/' + path; }
    resolve(bv, ctx) {
      if (bv == null) return undefined;
      if (typeof bv !== 'object') return bv;
      if (typeof bv.path === 'string') {
        const p = this.abs(bv.path, ctx);
        let v = getPath(this.data, p);
        const lit = literal(bv);
        if (v === undefined && lit !== undefined) { setPath(this.data, p, lit); v = lit; }
        return v;
      }
      return literal(bv);
    }
    set(path, v, from) {
      setPath(this.data, path, v);
      this.notify(path, from);
      this.opts.onData && this.opts.onData(this, path, v);
    }
    notify(path, from) {
      for (const w of this.watch) if (w.el !== from && (w.path.startsWith(path) || path.startsWith(w.path))) w.update();
    }
    bind(bv, ctx, el, update) {
      if (bv && typeof bv === 'object' && typeof bv.path === 'string') this.watch.push({ path: this.abs(bv.path, ctx), el, update });
      update();
    }
    render() {
      this.watch = [];
      this.el.replaceChildren();
      if (!this.root) return;
      const node = this.build(this.root, '', 0);
      if (node) this.el.append(node);
    }
    kids(ch, ctx, depth) {
      if (!ch) return [];
      if (Array.isArray(ch)) ch = { explicitList: ch };
      if (ch.explicitList) return ch.explicitList.map(id => this.build(id, ctx, depth + 1)).filter(Boolean);
      if (ch.template) {
        const base = this.abs(ch.template.dataBinding, ctx);
        const arr = getPath(this.data, base);
        if (!arr || typeof arr !== 'object') return [];
        return Object.keys(arr).map(k => this.build(ch.template.componentId, base + '/' + k, depth + 1)).filter(Boolean);
      }
      return [];
    }
    act(action, compId, ctx) {
      if (!action || !action.name) return;
      const context = {};
      if (Array.isArray(action.context)) for (const c of action.context) context[c.key] = clone(this.resolve(c.value, ctx));
      else if (action.context && typeof action.context === 'object') for (const [k, v] of Object.entries(action.context)) context[k] = clone(this.resolve(v, ctx));
      this.opts.onAction({ userAction: { name: String(action.name), surfaceId: this.id, sourceComponentId: compId, timestamp: new Date().toISOString(), context } });
    }
    build(id, ctx, depth) {
      if (depth > 40) return null;
      const c = this.comps.get(id);
      const el = document.createElement('div');
      if (!c) { el.className = 'a2-missing'; el.textContent = 'Missing component: ' + id; return el; }
      const type = Object.keys(c.component)[0];
      const p = c.component[type] || {};
      el.dataset.id = id;
      el.className = 'a2-' + type.toLowerCase();
      if (c.weight) el.style.flex = String(c.weight);
      const R = bv => this.resolve(bv, ctx);
      const label = (bv, cls) => { const l = document.createElement('span'); l.className = cls || 'a2-label'; l.textContent = R(bv) ?? ''; return l; };
      switch (type) {
        case 'Column': case 'Row': case 'List': {
          const dir = type === 'List' ? (p.direction === 'horizontal' ? 'row' : 'column') : type.toLowerCase();
          el.classList.add('a2-flex', 'a2-' + dir);
          if (p.alignment) el.dataset.align = p.alignment;
          if (p.distribution) el.dataset.dist = p.distribution;
          el.append(...this.kids(p.children, ctx, depth));
          break;
        }
        case 'Card': { const k = p.child ? this.build(p.child, ctx, depth + 1) : null; if (k) el.append(k); el.append(...this.kids(p.children, ctx, depth)); break; }
        case 'Divider': el.setAttribute('role', 'separator'); if (p.axis === 'vertical') el.classList.add('v'); break;
        case 'Text': {
          el.classList.add('a2-' + (p.usageHint || 'body'));
          this.bind(p.text, ctx, el, () => { el.innerHTML = md(R(p.text) ?? ''); });
          break;
        }
        case 'Icon': { const n = typeof p.name === 'string' ? p.name : R(p.name); el.innerHTML = icon(n); break; }
        case 'Image': { const u = String(R(p.url) || ''); if (u.startsWith('data:image/')) { const img = new Image(); img.src = u; img.alt = ''; el.append(img); } break; }
        case 'Button': {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'a2-btn' + (p.primary ? ' primary' : '');
          const k = p.child ? this.build(p.child, ctx, depth + 1) : null;
          if (k) b.append(k); else b.textContent = R(p.label) || 'OK';
          b.addEventListener('click', () => this.act(p.action, id, ctx));
          el.append(b);
          break;
        }
        case 'TextField': {
          const t = p.textFieldType || 'shortText';
          const f = document.createElement(t === 'longText' ? 'textarea' : 'input');
          if (t !== 'longText') f.type = { number: 'number', date: 'date', obscured: 'password' }[t] || 'text';
          f.id = 'a2-' + this.id + '-' + id + (ctx ? ctx.replace(/\W/g, '-') : '');
          const lab = document.createElement('label'); lab.htmlFor = f.id; lab.append(label(p.label));
          const path = p.text && typeof p.text.path === 'string' ? this.abs(p.text.path, ctx) : null;
          this.bind(p.text, ctx, f, () => { if (document.activeElement !== f) f.value = R(p.text) ?? ''; });
          const re = p.validationRegexp ? new RegExp(p.validationRegexp) : null;
          f.addEventListener('input', () => {
            if (path) this.set(path, t === 'number' ? (f.value === '' ? '' : Number(f.value)) : f.value, f);
            f.toggleAttribute('aria-invalid', !!(re && f.value && !re.test(f.value)));
          });
          el.append(lab, f);
          break;
        }
        case 'DateTimeInput': {
          const f = document.createElement('input');
          f.type = p.enableDate && p.enableTime ? 'datetime-local' : p.enableTime ? 'time' : 'date';
          f.id = 'a2-' + this.id + '-' + id;
          const path = p.value && p.value.path ? this.abs(p.value.path, ctx) : null;
          this.bind(p.value, ctx, f, () => { if (document.activeElement !== f) f.value = R(p.value) ?? ''; });
          f.addEventListener('change', () => path && this.set(path, f.value, f));
          el.append(f);
          break;
        }
        case 'CheckBox': {
          const lab = document.createElement('label');
          const f = document.createElement('input'); f.type = 'checkbox';
          const path = p.value && p.value.path ? this.abs(p.value.path, ctx) : null;
          this.bind(p.value, ctx, f, () => { f.checked = !!R(p.value); });
          f.addEventListener('change', () => path && this.set(path, f.checked, f));
          lab.append(f, label(p.label));
          el.append(lab);
          break;
        }
        case 'Slider': {
          const f = document.createElement('input'); f.type = 'range';
          f.min = p.minValue ?? 0; f.max = p.maxValue ?? 100; f.step = p.step ?? 1;
          f.id = 'a2-' + this.id + '-' + id;
          const out = document.createElement('output');
          const path = p.value && p.value.path ? this.abs(p.value.path, ctx) : null;
          this.bind(p.value, ctx, f, () => { const v = R(p.value) ?? f.min; f.value = v; out.textContent = v; });
          f.addEventListener('input', () => { out.textContent = f.value; if (path) this.set(path, Number(f.value), f); });
          if (p.label) { const lab = document.createElement('label'); lab.htmlFor = f.id; lab.append(label(p.label)); el.append(lab); }
          const wrap = document.createElement('div'); wrap.className = 'a2-range'; wrap.append(f, out);
          el.append(wrap);
          break;
        }
        case 'MultipleChoice': {
          const opts = (p.options || []).map(o => ({ label: R(o.label) ?? o.value, value: String(o.value) }));
          const max = p.maxAllowedSelections ?? 1;
          const path = p.selections && p.selections.path ? this.abs(p.selections.path, ctx) : null;
          const cur = () => { const v = R(p.selections); return Array.isArray(v) ? v.map(String) : v == null || v === '' ? [] : [String(v)]; };
          if (p.label) el.append(label(p.label));
          if (max === 1 && opts.length > 6) {
            const s = document.createElement('select');
            s.id = 'a2-' + this.id + '-' + id;
            s.innerHTML = opts.map(o => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('');
            this.bind(p.selections, ctx, s, () => { s.value = cur()[0] ?? ''; });
            s.addEventListener('change', () => path && this.set(path, Array.isArray(R(p.selections)) ? [s.value] : s.value, s));
            el.append(s);
            break;
          }
          const g = document.createElement('div');
          g.className = 'a2-chips';
          g.setAttribute('role', max === 1 ? 'radiogroup' : 'group');
          for (const o of opts) {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'a2-chip'; b.textContent = o.label; b.dataset.v = o.value;
            b.addEventListener('click', () => {
              if (!path) return;
              const was = Array.isArray(R(p.selections));
              let sel = cur();
              if (max === 1) sel = [o.value];
              else sel = sel.includes(o.value) ? sel.filter(x => x !== o.value) : sel.concat(o.value).slice(-max);
              this.set(path, max === 1 && !was ? sel[0] : sel);
            });
            g.append(b);
          }
          this.bind(p.selections, ctx, g, () => { const s = cur(); for (const b of g.children) b.setAttribute('aria-pressed', s.includes(b.dataset.v)); });
          el.append(g);
          break;
        }
        case 'Tabs': {
          const bar = document.createElement('div'); bar.className = 'a2-tabbar'; bar.setAttribute('role', 'tablist');
          const panes = (p.tabItems || []).map((t, i) => {
            const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'tab'); b.textContent = R(t.title) ?? 'Tab ' + (i + 1);
            const pane = document.createElement('div'); pane.className = 'a2-pane'; const k = this.build(t.child, ctx, depth + 1); if (k) pane.append(k);
            b.addEventListener('click', () => panes.forEach(([bb, pp], j) => { bb.setAttribute('aria-selected', i === j); pp.hidden = i !== j; }));
            bar.append(b);
            return [b, pane];
          });
          el.append(bar, ...panes.map(x => x[1]));
          panes.forEach(([b, pane], j) => { b.setAttribute('aria-selected', j === 0); pane.hidden = j !== 0; });
          break;
        }
        case 'Modal': {
          const d = document.createElement('dialog'); d.className = 'a2-dialog';
          const k = this.build(p.contentChild, ctx, depth + 1); if (k) d.append(k);
          const x = document.createElement('button'); x.type = 'button'; x.className = 'a2-btn'; x.textContent = 'Close'; x.onclick = () => d.close(); d.append(x);
          const entry = this.build(p.entryPointChild, ctx, depth + 1);
          if (entry) { entry.addEventListener('click', () => d.showModal()); el.append(entry); }
          el.append(d);
          break;
        }
        case 'Code': {
          const pre = document.createElement('pre'); const code = document.createElement('code'); pre.append(code);
          this.bind(p.text, ctx, code, () => { code.textContent = R(p.text) ?? ''; });
          const cp = document.createElement('button'); cp.type = 'button'; cp.className = 'a2-copy'; cp.textContent = 'Copy';
          cp.addEventListener('click', async () => { try { await navigator.clipboard.writeText(code.textContent); cp.textContent = 'Copied'; } catch { cp.textContent = 'Select and copy'; } setTimeout(() => { cp.textContent = 'Copy'; }, 1600); });
          el.append(cp, pre);
          break;
        }
        case 'Badge': { el.dataset.tone = String(R(p.tone) || 'info'); this.bind(p.text, ctx, el, () => { el.textContent = R(p.text) ?? ''; }); break; }
        case 'Meter': {
          el.innerHTML = '<span class="a2-label"></span><span class="a2-track"><i></i></span><span class="a2-num"></span>';
          this.bind(p.value, ctx, el, () => {
            const v = Math.max(0, Math.min(100, Number(R(p.value)) || 0));
            el.children[0].textContent = R(p.label) ?? '';
            el.querySelector('i').style.width = v + '%';
            el.children[2].textContent = Math.round(v) + '%';
            el.dataset.tone = v >= 90 ? 'bad' : v >= 75 ? 'warn' : 'ok';
          });
          break;
        }
        default: el.className = 'a2-missing'; el.textContent = 'Unsupported component: ' + type;
      }
      return el;
    }
  }

  function createRenderer(host, opts = {}) {
    const surfaces = new Map();
    const api = {
      surfaces,
      get: sid => surfaces.get(sid),
      process(msg) {
        if (typeof msg === 'string') msg = JSON.parse(msg);
        if (!msg || typeof msg !== 'object') throw new Error('A2UI message must be an object');
        const kind = ['surfaceUpdate', 'dataModelUpdate', 'beginRendering', 'deleteSurface'].find(k => k in msg);
        if (!kind) throw new Error('Unknown A2UI message: ' + Object.keys(msg).join(','));
        opts.onMessage && opts.onMessage(msg);
        const b = msg[kind] || {};
        const sid = String(b.surfaceId || 'main');
        let s = surfaces.get(sid);
        if (kind === 'deleteSurface') { if (s) s.el.remove(); surfaces.delete(sid); return; }
        if (!s) { s = new Surface(sid, host, opts); surfaces.set(sid, s); }
        if (kind === 'surfaceUpdate') {
          for (const c of b.components || []) if (c && c.id && c.component && typeof c.component === 'object') s.comps.set(String(c.id), c);
          if (s.root) s.render();
        } else if (kind === 'dataModelUpdate') {
          const obj = fromContents(b.contents);
          const path = b.path || '/';
          const prev = getPath(s.data, path);
          const merged = prev && typeof prev === 'object' ? Object.assign(prev, obj) : obj;
          if (path === '/') s.data = merged; else setPath(s.data, path, merged);
          if (s.root) { if (s.el.contains(document.activeElement)) s.notify(path); else s.render(); }
        } else if (kind === 'beginRendering') {
          s.root = String(b.root || 'root');
          s.render();
        }
      },
      processAll(list) {
        const errors = [];
        for (const m of list || []) { try { api.process(m); } catch (e) { errors.push(e.message); } }
        for (const s of surfaces.values()) if (!s.root && s.comps.has('root')) { s.root = 'root'; s.render(); }
        return errors;
      },
      busy(sid, on) {
        const s = surfaces.get(sid);
        if (!s) return;
        s.el.classList.toggle('busy', on);
        for (const b of s.el.querySelectorAll('button,input,select,textarea')) b.disabled = on;
      },
      clear() { for (const s of surfaces.values()) s.el.remove(); surfaces.clear(); }
    };
    return api;
  }

  /* Small builder used by scripted runbooks and the local planner. */
  const L = v => (v && typeof v === 'object' ? v : { literalString: String(v) });
  const B = {
    text: (id, text, hint) => ({ id, component: { Text: { text: L(text), usageHint: hint || 'body' } } }),
    col: (id, kids, extra) => ({ id, component: { Column: Object.assign({ children: { explicitList: kids } }, extra) } }),
    row: (id, kids, extra) => ({ id, component: { Row: Object.assign({ children: { explicitList: kids }, alignment: 'center' }, extra) } }),
    card: (id, child) => ({ id, component: { Card: { child } } }),
    divider: id => ({ id, component: { Divider: {} } }),
    icon: (id, name) => ({ id, component: { Icon: { name: { literalString: name } } } }),
    code: (id, text) => ({ id, component: { Code: { text: L(text) } } }),
    badge: (id, text, tone) => ({ id, component: { Badge: { text: L(text), tone: { literalString: tone } } } }),
    meter: (id, label, value) => ({ id, component: { Meter: { label: L(label), value: typeof value === 'number' ? { literalNumber: value } : value } } }),
    button: (id, label, name, context, primary) => [
      { id: id + '_t', component: { Text: { text: L(label) } } },
      { id, component: { Button: { child: id + '_t', primary: !!primary, action: { name, context: Object.entries(context || {}).map(([key, value]) => ({ key, value: typeof value === 'object' && value !== null ? value : { literalString: String(value) } })) } } } }
    ],
    field: (id, label, path, type) => ({ id, component: { TextField: { label: L(label), text: { path }, textFieldType: type || 'shortText' } } }),
    choice: (id, label, path, options, max) => ({ id, component: { MultipleChoice: { label: L(label), selections: { path }, options: options.map(o => ({ label: L(o.label), value: o.value })), maxAllowedSelections: max || 1 } } }),
    slider: (id, label, path, min, max) => ({ id, component: { Slider: { label: L(label), value: { path }, minValue: min, maxValue: max } } }),
    check: (id, label, path) => ({ id, component: { CheckBox: { label: L(label), value: { path } } } })
  };
  const msg = {
    update: (surfaceId, components) => ({ surfaceUpdate: { surfaceId, components: components.flat() } }),
    data: (surfaceId, obj, path) => ({ dataModelUpdate: { surfaceId, path: path || '/', contents: toContents(obj) } }),
    begin: (surfaceId, root) => ({ beginRendering: { surfaceId, root: root || 'root' } }),
    remove: surfaceId => ({ deleteSurface: { surfaceId } })
  };

  window.A2UI = { createRenderer, B, msg, toContents, fromContents, getPath, setPath, esc, md, icon };
})();
