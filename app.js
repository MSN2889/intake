const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fmt = v => (+v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2)).toLocaleString();
const amount = (v, u) => `${fmt(v)} ${fmt(v) === '1' ? u.replace(/(piece|serving|cup)s$/, '$1') : u}`;
const pad = n => String(n).padStart(2, '0');
const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const monthKey = d => dayKey(d).slice(0, 7);
const startOf = (d, p) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); if (p === 'week') x.setDate(x.getDate() - (x.getDay() + 6) % 7); if (p === 'month') x.setDate(1); return x; };
const step = (d, p, n) => { const x = new Date(d); if (p === 'month') x.setMonth(x.getMonth() + n); else x.setDate(x.getDate() + n * (p === 'week' ? 7 : 1)); return x; };
const perDays = (p, d) => p === 'day' ? 1 : p === 'week' ? 7 : new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();

// Units that convert into each other (factor to a base unit)
const FAMILIES = [{ g: 1, kg: 1000, oz: 28.3495, lb: 453.592 }, { ml: 1, L: 1000, 'fl oz': 29.5735, cups: 236.588, tbsp: 14.7868, tsp: 4.92892 }];
const family = u => FAMILIES.find(f => Object.hasOwn(f, u));

let foods = {}, months = {};
let tab = 'today', shown = 100, editing = null;
let range = 'days', look = 'plain';
try { range = localStorage.range || range; look = localStorage.look || look; } catch {}

const foodList = () => Object.entries(foods).map(([id, f]) => ({ id, ...f })).sort((a, b) => a.created - b.created);
const entries = () => Object.entries(months).flatMap(([m, doc]) => Object.entries(doc.e || {}).filter(([, v]) => v).map(([id, v]) => ({ id, m, ...v })));
const total = (all, fid, from, to) => all.reduce((s, e) => s + (e.f === fid && e.t >= from && e.t < to ? e.q : 0), 0);

const KEY = 'intake-v1';
function load() {
  const raw = localStorage.getItem(KEY);
  if (!raw) return;
  const d = JSON.parse(raw);
  foods = d.foods || {}; months = d.months || {};
}
// Apply a change to the latest stored copy, so two open windows do not overwrite each other
function change(fn) {
  try {
    load(); fn();
    localStorage.setItem(KEY, JSON.stringify({ version: 1, foods, months }));
    navigator.storage?.persist?.();
  } catch (err) { fail(err); return false; }
  render(); return true;
}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const putEntry = (id, f, q, t) => { ((months[monthKey(new Date(t))] ||= { e: {} }).e)[id] = { f, q, t }; };

function fail(err) {
  $('#note').hidden = false;
  $('#note').textContent = 'That did not save (' + (err?.name || 'unknown error') + '). Phone storage may be full or blocked.';
}

function addEntry(f, q, t) {
  const d = new Date(t), m = monthKey(d), id = newId();
  if (!change(() => putEntry(id, f.id, q, t))) return;
  toast(`Logged ${amount(q, f.unit)} ${f.name}${dayKey(d) === dayKey(new Date()) ? '' : ' on ' + d.toLocaleDateString()}`, () => removeEntry(m, id));
}
const removeEntry = (m, id) => change(() => { delete months[m]?.e[id]; });

let toastTimer;
function toast(msg, undo) {
  const t = $('#toast'); t.style.display = 'flex'; t.querySelector('span').textContent = msg;
  t.querySelector('button').hidden = !undo;
  t.querySelector('button').onclick = () => { undo(); t.style.display = 'none'; };
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.style.display = 'none', 6000);
}

/* ---------- Log tab ---------- */
function statusOf(f, sum) {
  const left = f.goal - sum;
  if (f.dir === 'max') return left >= 0 ? ['', `${amount(left, f.unit)} left before your limit`] : ['over', `▲ ${amount(-left, f.unit)} over your limit`];
  return left > 1e-9 ? ['', `${amount(left, f.unit)} to go`] : ['met', '✓ Goal met'];
}
const cardNodes = {};
function renderToday() {
  const box = $('#cards'), list = foodList(), all = entries(), now = new Date();
  if (!list.length) {
    if (!box.querySelector('.empty')) {
      const b = el('button', { className: 'primary', textContent: 'Add dates, water and fish', onclick: () => {
        b.disabled = true;
        [['Dates', 'pieces', 2, 'day', 1], ['Water', 'fl oz', 120, 'day', 8], ['Fish', 'g', 100, 'week', 50]].forEach(([name, unit, goal, per, quick], i) =>
          change(() => { foods[name.toLowerCase()] = { name, unit, goal, per, quick, dir: 'min', created: Date.now() + i }; }));
      } });
      box.replaceChildren(el('div', { className: 'card empty' }, el('h2', { textContent: 'No foods yet' }),
        el('p', { textContent: 'Start with 2 dates a day, 120 fl oz of water a day and 100 g of fish a week, or create your own under Foods & goals.' }), b));
      for (const k in cardNodes) delete cardNodes[k];
    }
    return;
  }
  box.querySelector('.empty')?.remove();
  for (const id in cardNodes) if (!foods[id]) { cardNodes[id].root.remove(); delete cardNodes[id]; }
  for (const f of list) {
    let c = cardNodes[f.id];
    const units = family(f.unit) ? Object.keys(family(f.unit)) : [f.unit];
    const sig = [f.name, f.unit, f.quick].join('|');
    if (!c || c.sig !== sig) {
      const big = el('div', { className: 'big' }), bar = el('i'), barBox = el('div', { className: 'bar' }, bar), st = el('div');
      const qty = el('input', { type: 'number', min: 0, step: 'any', placeholder: 'Amount', ariaLabel: `Amount of ${f.name}` });
      const unit = el('select', { ariaLabel: 'Unit' }, ...units.map(u => el('option', { textContent: u })));
      unit.value = f.unit;
      const go = q => { const w = $('#when').value; addEntry(f, q, w ? new Date(w).getTime() : Date.now()); };
      const unitName = amount(f.quick, f.unit).slice(fmt(f.quick).length + 1);
      const quick = el('button', { type: 'button', className: 'primary quick', ariaLabel: `Log ${amount(f.quick, f.unit)} of ${f.name}`, onclick: () => go(f.quick) }, el('b', { textContent: `+${fmt(f.quick)}` }), el('span', { textContent: unitName }));
      const form = el('form', { className: 'row addline' }, qty, unit, el('button', { textContent: 'Log' }));
      form.onsubmit = e => {
        e.preventDefault(); const v = parseFloat(qty.value); if (!(v > 0)) { qty.focus(); return; }
        const fam = family(f.unit); go(fam ? v * fam[unit.value] / fam[f.unit] : v); qty.value = '';
      };
      const root = el('div', { className: 'card food-row' }, el('div', { className: 'top' }, el('div', {}, el('h2', { textContent: f.name }), big), quick), barBox, st, form);
      if (c) c.root.replaceWith(root); else box.append(root);
      c = cardNodes[f.id] = { root, sig, big, bar, barBox, st };
    }
    const from = startOf(now, f.per), sum = total(all, f.id, +from, +step(from, f.per, 1));
    const [cls, text] = statusOf(f, sum);
    c.big.replaceChildren(fmt(sum), el('small', { textContent: ` / ${fmt(f.goal)} ${f.unit} ${f.per === 'day' ? 'today' : 'this ' + f.per}` }));
    c.barBox.className = 'bar ' + cls; c.bar.style.width = Math.min(100, f.goal ? sum / f.goal * 100 : sum ? 100 : 0) + '%';
    c.st.className = 'status ' + cls; c.st.textContent = text;
  }
}

/* ---------- Progress tab ---------- */
function series(f, all) {
  const now = new Date(), mine = all.filter(e => e.f === f.id);
  const first = mine.length ? Math.min(...mine.map(e => e.t)) : Infinity;
  if (range === 'hours') {
    const d = new Date(($('#day').value || dayKey(now)) + 'T00:00'), today = dayKey(d) === dayKey(now);
    let run = 0;
    const pts = Array.from({ length: 24 }, (_, h) => {
      const a = new Date(d).setHours(h), add = total(mine, f.id, a, new Date(d).setHours(h + 1));
      run += add;
      return { x: h % 6 ? '' : `${pad(h)}:00`, label: `By ${pad(h)}:59`, v: today && h > now.getHours() ? null : run, extra: add ? `+${fmt(add)}` : '' };
    });
    return { pts, goal: f.goal / perDays(f.per, d), goalName: f.per === 'day' ? 'daily goal' : 'daily pace' };
  }
  const p = range.slice(0, -1), n = { day: 30, week: 12, month: 12 }[p], cur = startOf(now, p);
  const pts = Array.from({ length: n }, (_, i) => {
    const a = step(cur, p, i - n + 1), b = step(a, p, 1);
    const short = p === 'month' ? a.toLocaleDateString([], { month: 'short' }) : a.toLocaleDateString([], { month: 'short', day: 'numeric' });
    return { short, label: (p === 'week' ? 'Week of ' : '') + (p === 'month' ? a.toLocaleDateString([], { month: 'long', year: 'numeric' }) : short),
      v: +b <= first ? null : total(mine, f.id, +a, +b), partial: i === n - 1,
      goal: f.goal * (p === 'month' ? perDays('month', a) : p === 'week' ? 7 : 1) / (f.per === 'month' ? perDays('month', a) : perDays(f.per, a)) };
  });
  return { pts, goalName: p === f.per ? `${p}ly goal`.replace('dayly', 'daily') : `goal per ${p} (pro-rated)` };
}

// Charts are drawn at their real pixel width, so height and text stay the same on any screen
function chartWidth() {
  const w = $('#charts').clientWidth || 347, cols = Math.max(1, Math.floor((w + 10) / 390));
  return Math.floor((w - 10 * (cols - 1)) / cols) - 30;
}

function chart(f, data) {
  const W = chartWidth(), H = 140, T = 20, B = 22, bottom = H - B;
  const { pts } = data, goals = pts.map(p => p.goal ?? data.goal);
  const hi = Math.max(1, ...pts.map(p => p.v || 0), ...goals) * 1.05;
  const slot = W / pts.length, bar = Math.min(18, slot * .62);
  const X = i => (i + .5) * slot;
  const Y = v => bottom - v / hi * (bottom - T);
  let s = '';
  pts.forEach((p, i) => {
    const height = p.v > 0 ? Math.max(3, bottom - Y(p.v)) : 3, r = Math.min(bar / 2, 5, height);
    const x = X(i) - bar / 2, y = bottom - height;
    s += `<path d="M${x} ${bottom}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + bar - r}Q${x + bar} ${y} ${x + bar} ${y + r}V${bottom}Z" fill="var(${p.v > 0 ? '--accent' : '--grid'})"${p.v > 0 && p.partial ? ' opacity=".6"' : ''}/>`;
  });
  if (f.goal > 0) {
    s += `<path d="${goals.map((g, i) => `${i ? 'L' : 'M'}${i === 0 ? 0 : i === pts.length - 1 ? W : X(i)} ${Y(g)}`).join('')}" fill="none" stroke="var(--ink2)" stroke-width="1" stroke-dasharray="3 4"/>`;
    s += `<text x="${W}" y="${Y(goals[goals.length - 1]) - 6}" text-anchor="end">${fmt(goals[goals.length - 1])}</text>`;
  }
  const ticks = range === 'hours' ? pts.map((p, i) => i).filter(i => pts[i].x) : [0, pts.length - 1];
  s += ticks.map(i => {
    const hours = range === 'hours';
    return `<text x="${hours ? X(i) - bar / 2 : i ? W : 0}" y="${H - 5}" text-anchor="${!hours && i ? 'end' : 'start'}">${esc(hours ? pts[i].x : pts[i].short)}</text>`;
  }).join('');
  pts.forEach((p, i) => {
    const tip = `${p.label}: ${p.v == null ? 'no data' : amount(p.v, f.unit)}${p.extra ? ` (${p.extra})` : ''}\nGoal: ${fmt(goals[i])}${p.partial ? '\nIn progress' : ''}`;
    s += `<rect x="${X(i) - slot / 2}" y="0" width="${slot}" height="${bottom}" fill="transparent" data-tip="${esc(tip)}"/>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(f.name)} over time">${s}</svg>`;
}

// One number above each chart: the average of finished periods, or the current total if there are none
function headline(f, data) {
  if (range === 'hours') {
    const last = data.pts.filter(p => p.v != null).pop();
    return [amount(last ? last.v : 0, f.unit), 'total for the day'];
  }
  const p = range.slice(0, -1), done = data.pts.filter(x => x.v != null && !x.partial);
  if (!done.length) return [amount(data.pts[data.pts.length - 1].v || 0, f.unit), p === 'day' ? 'today' : 'this ' + p];
  return [amount(done.reduce((s, x) => s + x.v, 0) / done.length, f.unit), 'average per ' + p];
}

function renderProgress() {
  for (const [id, v] of [['#range', range], ['#look', look]]) for (const b of $(id).children) b.setAttribute('aria-pressed', b.dataset.v === v);
  $('#day').hidden = range !== 'hours'; if (!$('#day').value) $('#day').value = dayKey(new Date());
  const all = entries(), list = foodList();
  $('#charts').innerHTML = list.map(f => {
    const data = series(f, all);
    const table = data.pts.filter(p => p.v != null).map(p => `<tr><td>${esc(p.label)}</td><td>${fmt(p.v)}</td><td>${fmt(p.goal ?? data.goal)}</td></tr>`).join('');
    const [value, note] = headline(f, data);
    return `<div class="card${look === 'watch' ? ' watch' : ''}"><h2>${esc(f.name)}</h2><div class="head">${esc(value)} <small>${note}</small></div>${chart(f, data)}
      <details data-id="${esc(f.id)}"><summary class="muted"></summary><table><tr><th>Period</th><th>${esc(f.unit)}</th><th>Goal</th></tr>${table}</table></details></div>`;
  }).join('') || '<p class="muted">Add a food to see charts.</p>';
}

/* ---------- History ---------- */
function renderHistory() {
  const all = entries().sort((a, b) => b.t - a.t);
  $('#rows').replaceChildren(...all.slice(0, shown).map(e => {
    const f = foods[e.f];
    return el('tr', {}, el('td', { textContent: new Date(e.t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) }),
      el('td', { textContent: f ? f.name : '(deleted food)' }), el('td', { textContent: f ? amount(e.q, f.unit) : fmt(e.q) }),
      el('td', {}, el('button', { className: 'link', textContent: 'Delete', onclick: () => {
        if (removeEntry(e.m, e.id)) toast('Entry deleted', () => change(() => putEntry(e.id, e.f, e.q, e.t)));
      } })));
  }));
  if (!all.length) $('#rows').append(el('tr', {}, el('td', { colSpan: 4, className: 'muted', textContent: 'Nothing logged yet.' })));
  $('#more').hidden = all.length <= shown;
}

/* ---------- Foods & goals ---------- */
function stopEdit() { editing = null; $('#fform').reset(); $('#ftitle').textContent = 'Add a food'; $('#fsave').textContent = 'Add food'; $('#fcancel').hidden = true; $('#funit').readOnly = false; }
function renderFoods() {
  $('#flist').replaceChildren(...foodList().map(f => el('div', { className: 'card' },
    el('h2', { textContent: f.name }),
    el('div', { className: 'muted', textContent: `${f.dir === 'max' ? 'At most' : 'At least'} ${amount(f.goal, f.unit)} per ${f.per}` }),
    el('div', { className: 'muted', textContent: `One tap adds ${amount(f.quick, f.unit)}` }),
    el('div', { className: 'row' },
      el('button', { className: 'link', textContent: 'Edit', onclick: () => {
        editing = f.id; $('#fname').value = f.name; $('#funit').value = f.unit; $('#fdir').value = f.dir; $('#fgoal').value = f.goal; $('#fper').value = f.per; $('#fquick').value = f.quick;
        $('#funit').readOnly = entries().some(e => e.f === f.id);
        $('#ftitle').textContent = 'Edit ' + f.name; $('#fsave').textContent = 'Save food'; $('#fcancel').hidden = false; scrollTo({ top: 0 });
      } }),
      el('button', { className: 'link', textContent: 'Delete', onclick: ev => {
        const b = ev.target;
        if (b.textContent === 'Delete') { b.textContent = 'Tap again to delete'; setTimeout(() => b.textContent = 'Delete', 3000); return; }
        if (editing === f.id) stopEdit();
        change(() => { delete foods[f.id]; });
      } })))));
}
$('#fform').onsubmit = e => {
  e.preventDefault();
  const name = $('#fname').value.trim(), unit = $('#funit').value.trim(), goal = +$('#fgoal').value, quick = +$('#fquick').value;
  if (!name || !unit || !(quick > 0)) { toast('Give a name, a unit and a one-tap amount above 0'); return; }
  const id = editing || newId();
  const doc = { name, unit, goal, quick, dir: $('#fdir').value, per: $('#fper').value, created: foods[editing]?.created || Date.now() };
  if (change(() => { foods[id] = doc; })) { toast('Saved ' + name); stopEdit(); }
};
$('#fcancel').onclick = stopEdit;

/* ---------- wiring ---------- */
function render() {
  if (tab === 'today') renderToday();
  if (tab === 'progress') {
    const open = new Set([...document.querySelectorAll('#charts details[open]')].map(d => d.dataset.id));
    renderProgress();
    document.querySelectorAll('#charts details').forEach(d => d.open = open.has(d.dataset.id));
  }
  if (tab === 'history') renderHistory();
  if (tab === 'foods') renderFoods();
  if (tab === 'backup') { const t = +localStorage.getItem(KEY + '-backup'); $('#last').textContent = t ? 'Last backup: ' + new Date(t).toLocaleString() : 'No backup saved yet.'; }
}
$('#tabs').onclick = e => {
  const t = e.target.dataset.tab; if (!t) return; tab = t;
  for (const b of $('#tabs').children) b.setAttribute('aria-pressed', b.dataset.tab === t);
  for (const s of document.querySelectorAll('main>section')) s.hidden = s.id !== t;
  render();
};
$('#range').onclick = e => { if (e.target.dataset.v) { range = e.target.dataset.v; try { localStorage.range = range; } catch {} render(); } };
$('#look').onclick = e => { if (e.target.dataset.v) { look = e.target.dataset.v; try { localStorage.look = look; } catch {} render(); } };
$('#day').onchange = render;
addEventListener('resize', () => { if (tab === 'progress') render(); });
const showWhen = on => { $('#earlier').hidden = on; $('#whenbox').hidden = $('#usenow').hidden = !on; if (!on) $('#when').value = ''; };
$('#earlier').onclick = () => { showWhen(true); $('#when').focus(); };
$('#usenow').onclick = () => showWhen(false);
$('#more').onclick = () => { shown += 200; render(); };
$('#csv').onclick = () => {
  const q = s => '"' + String(s).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""') + '"';
  const rows = entries().sort((a, b) => a.t - b.t).map(e => [new Date(e.t).toISOString(), q(foods[e.f]?.name || 'deleted'), e.q, q(foods[e.f]?.unit || '')].join(','));
  navigator.clipboard.writeText(['time,food,amount,unit', ...rows].join('\n')).then(() => toast(`Copied ${rows.length} entries`), () => toast('Copying was blocked'));
};
const showTip = e => {
  const t = e.target.dataset?.tip, tip = $('#tip');
  if (!t) { tip.style.display = 'none'; return; }
  tip.textContent = t; tip.style.display = 'block';
  tip.style.left = Math.max(4, Math.min(e.clientX - tip.offsetWidth / 2, innerWidth - tip.offsetWidth - 4)) + 'px';
  tip.style.top = Math.max(4, e.clientY - 40) + 'px';
};
addEventListener('pointermove', showTip);
addEventListener('pointerdown', showTip);
addEventListener('scroll', () => $('#tip').style.display = 'none');
setInterval(() => { if (tab === 'today') render(); }, 60000);   // roll over at midnight

/* ---------- backup and import ---------- */
$('#export').onclick = async () => {
  const name = `intake-backup-${dayKey(new Date())}.json`;
  const file = new File([JSON.stringify({ version: 1, foods, months })], name, { type: 'application/json' });
  try {
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else { const url = URL.createObjectURL(file); el('a', { href: url, download: name }).click(); setTimeout(() => URL.revokeObjectURL(url), 10000); }
    localStorage.setItem(KEY + '-backup', Date.now()); render();
  } catch (err) { if (err.name !== 'AbortError') toast('The backup was not saved'); }
};

function parseCSV(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const validFood = f => f && typeof f.name === 'string' && typeof f.unit === 'string' && ['day', 'week', 'month'].includes(f.per) && ['min', 'max'].includes(f.dir) && [f.goal, f.quick, f.created].every(Number.isFinite);
const validEntry = e => e && typeof e.f === 'string' && Number.isFinite(e.q) && e.q > 0 && Number.isFinite(e.t);

function importText(text) {
  text = text.trim();
  const incoming = [], newFoods = {};
  try {
    if (text.startsWith('{')) {
      const d = JSON.parse(text);
      if (d.version !== 1) throw Error('not a backup');
      for (const [id, f] of Object.entries(d.foods)) if (validFood(f)) newFoods[id] = f;
      for (const m of Object.values(d.months)) for (const [id, e] of Object.entries(m.e)) if (validEntry(e)) incoming.push({ id, ...e });
    } else {
      const [header, ...rows] = parseCSV(text);
      if (header?.join(',').toLowerCase() !== 'time,food,amount,unit') throw Error('unknown header');
      const all = { ...foods };
      for (const [time, rawName, amount, rawUnit] of rows) {
        const name = (rawName || '').replace(/^'(?=[=+\-@])/, ''), unit = (rawUnit || '').replace(/^'(?=[=+\-@])/, ''), t = Date.parse(time);
        let q = +amount;
        if (!name || !(q > 0) || !Number.isFinite(t)) continue;
        let id = Object.keys(all).find(k => all[k].name.toLowerCase() === name.toLowerCase());
        if (!id) { id = newId(); all[id] = newFoods[id] = { name, unit, goal: 0, quick: 1, per: 'day', dir: 'min', created: Date.now() }; }
        const want = all[id].unit, fam = family(want);
        if (unit && unit !== want) { if (!fam || !Object.hasOwn(fam, unit)) continue; q = q * fam[unit] / fam[want]; }
        incoming.push({ id: newId(), f: id, q, t });
      }
    }
  } catch { toast('That is not a backup file or CSV from this app'); return; }
  let added = 0;
  const ok = change(() => {
    for (const [id, f] of Object.entries(newFoods)) foods[id] ||= f;
    const key = e => [e.f, e.t, +e.q.toFixed(4)].join('|'), have = new Set(entries().map(key));
    for (const e of incoming) if (!have.has(key(e))) { putEntry(e.id, e.f, e.q, e.t); have.add(key(e)); added++; }
  });
  if (ok) toast(`Imported ${added} entries`);
}
$('#file').onchange = async e => { const f = e.target.files[0]; if (f) importText(await f.text()); e.target.value = ''; };
$('#import').onclick = () => importText($('#paste').value);

/* ---------- start ---------- */
$('#note').hidden = true;
try { load(); } catch (err) { fail(err); }
render();
addEventListener('storage', () => { load(); render(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
