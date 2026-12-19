/* ULTIMATE QUANT AI — tableau de bord personnel (lecture seule).
   Aucune action de trading n'existe ici : seulement des GET vers /api/d/* et la connexion/déconnexion.
   Tout texte venant de la base passe par esc() avant d'être affiché. */
(() => {
'use strict';

/* ------------------------------------------------------------------ utilitaires */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const isNum = x => typeof x === 'number' && isFinite(x);
const nf = (d, min = d) => new Intl.NumberFormat('fr-FR', {minimumFractionDigits: min, maximumFractionDigits: d});
const eur = (x, d = 2) => isNum(x) ? new Intl.NumberFormat('fr-FR', {style: 'currency', currency: 'EUR', minimumFractionDigits: d, maximumFractionDigits: d}).format(x) : '—';
const eurS = (x, d = 2) => isNum(x) ? (x > 0 ? '+' : '') + eur(x, d) : '—';
const pct = (x, d = 2, sign = false) => isNum(x) ? (sign && x > 0 ? '+' : '') + nf(d).format(x) + ' %' : '—';
const num = (x, d = 2) => isNum(x) ? nf(d).format(x) : '—';
const price = x => !isNum(x) ? '—' : (Math.abs(x) >= 1000 ? nf(2).format(x) : Math.abs(x) >= 1 ? nf(4, 2).format(x) : Math.abs(x) >= 0.01 ? nf(5, 4).format(x) : nf(8, 6).format(x)) + ' €';
const sgn = x => isNum(x) ? (x > 0 ? 'pos' : x < 0 ? 'neg' : '') : '';
const dt = ts => ts ? new Date(ts).toLocaleString('fr-FR', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'}) : '—';
const dtl = ts => ts ? new Date(ts).toLocaleString('fr-FR', {day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'}) : '—';
const agoS = s => { if (!isNum(s)) return 'durée inconnue'; s = Math.max(0, Math.round(s)); return s < 90 ? s + ' s' : s < 5400 ? Math.round(s / 60) + ' min' : s < 172800 ? Math.round(s / 3600) + ' h' : Math.round(s / 86400) + ' jours'; };
const agoTs = ts => ts ? 'il y a ' + agoS((Date.now() - ts) / 1000) : '—';
const dur = s => !isNum(s) ? '—' : s < 3600 ? Math.round(s / 60) + ' min' : s < 172800 ? nf(1).format(s / 3600) + ' h' : nf(1).format(s / 86400) + ' j';

const ICONS = {
  home: '<path d="M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  chart: '<path d="M4 19V5M4 19h16M8 15l3-4 3 2 4-6"/>',
  brain: '<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V4a3 3 0 0 0-3 0zm6 0a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1"/>',
  wallet: '<path d="M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2zm13 6h3"/>',
  shield: '<path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z"/><path d="m9 12 2 2 4-4"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2-1.2L14 3h-4l-.6 2.7a7 7 0 0 0-2 1.2l-2.3-1-2 3.4 2 1.5A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 2 1.2L10 21h4l.6-2.7a7 7 0 0 0 2-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z"/>',
  bell: '<path d="M6 9a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6"/><path d="M10 19a2 2 0 0 0 4 0"/>',
  more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
};
const icon = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;

/* ------------------------------------------------------------------ pages */
const PAGES = [
  {id: 'vue', label: 'Vue générale', short: 'Vue', icon: 'home', ep: 'overview', render: pageOverview, every: 10},
  {id: 'marches', label: 'Marchés analysés', short: 'Marchés', icon: 'chart', ep: 'markets', render: pageMarkets, every: 15},
  {id: 'graphique', label: 'Graphique annoté', short: 'Graphique', icon: 'chart', ep: null, render: pageChart, every: 30},
  {id: 'decisions', label: 'Intelligence et décisions', short: 'Décisions', icon: 'brain', ep: null, render: pageDecisions, every: 0},
  {id: 'positions', label: 'Positions et transactions', short: 'Positions', icon: 'wallet', ep: 'positions', render: pagePositions, every: 15},
  {id: 'risque', label: 'Gestion du risque', short: 'Risque', icon: 'shield', ep: 'risk', render: pageRisk, every: 15},
  {id: 'journal', label: 'Journal du robot', short: 'Journal', icon: 'list', ep: null, render: pageJournal, every: 0},
  {id: 'notifications', label: 'Notifications', short: 'Alertes', icon: 'bell', ep: 'notifications', render: pageNotifications, every: 15},
  {id: 'parametres', label: 'Paramètres et connexions', short: 'Réglages', icon: 'gear', ep: 'settings', render: pageSettings, every: 30},
];
const MOBILE_MAIN = ['vue', 'graphique', 'decisions', 'positions'];

const S = {page: 'vue', lastOk: 0, fresh: null, meta: null, data: {}, got: {}, offline: false, env: null, ui: {
  ch: {symbol: 'BTC/EUR', tf: '15m', data: null, err: null}, mk: {q: '', st: 'all'}, dec: {symbol: '', action: '', items: [], next: null}, pos: {tab: 'trades', symbol: '', period: 'all', offset: 0}, jr: {q: '', kind: '', level: '', analysis: false, tech: false, items: [], next: null},
}};
let timer = null, ticker = null, loading = false;

/* ------------------------------------------------------------------ réseau */
async function api(path, opts = {}) {
  const r = await fetch(path, {credentials: 'same-origin', cache: 'no-store', ...opts});
  if (r.status === 401 && !path.startsWith('/auth/')) { showLogin(); throw new Error('auth'); }
  let j = null; try { j = await r.json(); } catch { /* corps vide */ }
  return {status: r.status, ok: r.ok, body: j};
}
const get = path => api('/api/d/' + path);

/* ------------------------------------------------------------------ fraîcheur */
function freshKind(meta) {
  if (S.offline) return 'down';
  if (!meta) return 'unknown';
  if (meta.freshness === 'live') return 'live';
  if (meta.freshness === 'stale') return 'stale';
  if (meta.freshness === 'unavailable') return 'down';
  return 'unknown';
}
function paintFresh() {
  const k = freshKind(S.meta), pill = $('#fresh'), ban = $('#banner'), main = $('#view');
  const sec = S.lastOk ? Math.round((Date.now() - S.lastOk) / 1000) : null;
  pill.className = 'pill ' + (k === 'live' ? 'live' : k === 'stale' ? 'stale' : 'down');
  pill.textContent = k === 'live' ? `En direct · reçu il y a ${agoS(sec)}` : k === 'stale' ? `Données anciennes · arrêté depuis ${agoS(S.meta?.age_s)}`
    : S.offline ? 'Connexion indisponible' : k === 'down' ? 'Base du robot indisponible' : 'Aucune donnée du robot';
  let b = '', bc = '';
  if (S.offline) { b = `Connexion au tableau de bord indisponible. ${S.lastOk ? 'Dernières données reçues à ' + new Date(S.lastOk).toLocaleTimeString('fr-FR') + ' : elles sont anciennes.' : ''}`; bc = 'down'; }
  else if (k === 'stale') { b = `Le robot est arrêté : son dernier signe de vie date d'il y a ${agoS(S.meta.age_s)}. Les valeurs ci-dessous sont celles de ce moment-là, pas la situation actuelle.`; bc = 'stale'; }
  else if (k === 'down') { b = `La base de données du robot est introuvable ou illisible${S.meta?.reason ? ' (' + S.meta.reason + ')' : ''}. Aucune valeur actuelle ne peut être affichée.`; bc = 'down'; }
  else if (k === 'unknown') { b = 'Le robot n\'a encore rien publié : il n\'a probablement jamais démarré.'; bc = 'stale'; }
  if (S.env && S.env.key === 'live') { b = 'ATTENTION — le robot est en TRADING RÉEL. ' + b; bc = 'real'; }
  ban.hidden = !b; ban.className = 'banner ' + bc; ban.textContent = b;
  main.classList.toggle('is-stale', k !== 'live');
}
function noteMeta(meta, ok = true) {
  if (meta) { S.meta = meta; if (ok) S.lastOk = Date.now(); }
  S.offline = !ok && !meta;
  paintFresh();
}

/* ------------------------------------------------------------------ navigation */
function buildNav() {
  $('#nav-side').innerHTML = PAGES.map(p => `<button class="nav-item" data-go="${p.id}">${icon(p.icon)}<span>${esc(p.label)}</span></button>`).join('');
  $('#nav-bottom').innerHTML = MOBILE_MAIN.map(id => { const p = PAGES.find(x => x.id === id); return `<button data-go="${id}">${icon(p.icon)}<span>${esc(p.short)}</span></button>`; }).join('')
    + `<button data-act="more">${icon('more')}<span>Plus</span></button>`;
}
function markNav() {
  $$('[data-go]').forEach(b => { if (b.dataset.go === S.page) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  const more = $('#nav-bottom [data-act=more]');
  if (more) { if (!MOBILE_MAIN.includes(S.page)) more.setAttribute('aria-current', 'page'); else more.removeAttribute('aria-current'); }
  $('#page-title').textContent = PAGES.find(p => p.id === S.page).label;
}
function openMore() {
  const rest = PAGES.filter(p => !MOBILE_MAIN.includes(p.id));
  $('#sheet-body').innerHTML = rest.map(p => `<button class="nav-item" data-go="${p.id}">${icon(p.icon)}<span>${esc(p.label)}</span></button>`).join('')
    + '<button class="nav-item" data-act="logout"><span>Se déconnecter</span></button>';
  $('#sheet').hidden = false;
}
function go(id) {
  if (!PAGES.some(p => p.id === id)) id = 'vue';
  S.page = id; $('#sheet').hidden = true; markNav();
  if (location.hash !== '#/' + id) history.replaceState(null, '', '#/' + id);
  load(true); schedule(); window.scrollTo(0, 0);
}
function schedule() {
  clearInterval(timer);
  const p = PAGES.find(x => x.id === S.page);
  if (p.every) timer = setInterval(() => { if (!document.hidden) load(false); }, p.every * 1000);
}

/* ------------------------------------------------------------------ chargement + rendu */
async function load(force) {
  if (loading) return; loading = true;
  const p = PAGES.find(x => x.id === S.page), view = $('#view');
  try {
    let res = null;
    if (p.ep) res = await get(p.ep);
    else res = await get('ping');
    if (!res.body) throw new Error('réponse vide');
    const meta = res.body.meta;
    noteMeta(meta, res.ok);
    if (res.ok) {
      S.offline = false;
      if (p.ep) { S.data[p.id] = res.body.data; S.got[p.id] = Date.now(); }
      if (p.id === 'vue') S.env = res.body.data.environment; else if (p.id === 'positions' || p.id === 'settings') S.env = res.body.data.environment || S.env;
      paintEnv();
      if (force || !userBusy()) await renderPage(p, force);
    } else if (!S.data[p.id] && p.ep) {
      view.innerHTML = `<div class="empty">Aucune donnée disponible : ${esc(meta?.reason || 'base du robot indisponible')}.</div>`;
    }
  } catch (e) {
    if (e.message === 'auth') return;
    S.offline = true; paintFresh();
    if (!S.data[p.id] && p.ep) view.innerHTML = '<div class="empty">Connexion indisponible. Aucune donnée n\'est affichée tant que le serveur ne répond pas.</div>';
  } finally { loading = false; }
}
function userBusy() {
  const a = document.activeElement;
  return (a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && $('#view').contains(a)) || $$('#view details[open]').length > 0;
}
async function renderPage(p, force) {
  const view = $('#view'), top = window.scrollY;
  await p.render(view, S.data[p.id], force);
  applyDyn(view);
  if (!force) window.scrollTo(0, top);
}
/* Largeurs dynamiques posées via le DOM (autorisé par la CSP) : aucun attribut style n'est généré. */
function applyDyn(root) { $$('[data-w]', root).forEach(e => { e.style.width = Math.max(0, Math.min(100, Number(e.dataset.w) || 0)) + '%'; }); }
function paintEnv() {
  const e = S.env; if (!e) return;
  const cls = e.key === 'live' ? 'red' : e.emulated_stops ? 'amber' : '';
  $('#env-top').className = 'badge ' + cls; $('#env-top').textContent = e.label + (e.simulated ? ' · simulation' : '');
  $('#env-side').innerHTML = `<b>${esc(e.label)}</b><br><span class="muted">${e.simulated ? 'Simulation : aucun argent réel' : 'ARGENT RÉEL'}</span>`;
}

/* ------------------------------------------------------------------ graphiques */
const CH = {};
function lineChart(id, pts, o = {}) {
  const W = 640, H = o.h || 190, pl = 6, pr = 6, pt = 10, pb = 10;
  if (!pts || pts.length < 2) return '<div class="empty">Pas assez de points pour tracer une courbe.</div>';
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  let lo = Math.min(...ys, o.base ?? Infinity), hi = Math.max(...ys, o.base ?? -Infinity);
  if (hi - lo < 1e-9) { const m = Math.abs(hi) * 0.01 || 1; lo -= m; hi += m; }
  const padv = (hi - lo) * 0.08; lo -= padv; hi += padv;
  const x0 = xs[0], x1 = xs[xs.length - 1] || x0 + 1;
  const X = x => pl + (x - x0) / ((x1 - x0) || 1) * (W - pl - pr), Y = y => pt + (1 - (y - lo) / (hi - lo)) * (H - pt - pb);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join('');
  const col = o.color || 'var(--blue)';
  const area = d + `L${X(x1).toFixed(1)} ${H - pb}L${X(x0).toFixed(1)} ${H - pb}Z`;
  const base = o.base != null ? `<line x1="${pl}" x2="${W - pr}" y1="${Y(o.base).toFixed(1)}" y2="${Y(o.base).toFixed(1)}" stroke="var(--faint)" stroke-dasharray="4 4" stroke-width="1"/>` : '';
  CH[id] = {pts, X, W, H, fmt: o.fmt || (v => num(v)), lab: o.lab || ''};
  return `<div class="chart" data-chart="${id}"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.aria || 'Graphique')}" preserveAspectRatio="none">
    <defs><linearGradient id="g-${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".28"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
    ${base}<path d="${area}" fill="url(#g-${id})"/><path d="${d}" fill="none" stroke="${col}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
    <line class="cur" x1="0" x2="0" y1="${pt}" y2="${H - pb}" stroke="var(--muted)" stroke-width="1" visibility="hidden"/></svg>
    <div class="axis"><span>${esc(dtl(x0))}</span><span class="muted">${esc(o.min != null ? '' : '')}</span><span>${esc(dtl(x1))}</span></div></div>`;
}
function spark(vals, up) {
  if (!vals || vals.length < 2) return '<svg class="spark" viewBox="0 0 100 40" aria-hidden="true"></svg>';
  const lo = Math.min(...vals), hi = Math.max(...vals), r = (hi - lo) || 1;
  const d = vals.map((v, i) => (i ? 'L' : 'M') + (i / (vals.length - 1) * 100).toFixed(1) + ' ' + (36 - (v - lo) / r * 32).toFixed(1)).join('');
  return `<svg class="spark" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" fill="none" stroke="${up ? 'var(--green)' : 'var(--red)'}" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}
function onChartMove(ev) {
  const el = ev.target.closest && ev.target.closest('.chart[data-chart]'); const tip = $('#tip');
  if (!el) { tip.hidden = true; $$('.chart .cur').forEach(l => l.setAttribute('visibility', 'hidden')); return; }
  const c = CH[el.dataset.chart]; if (!c) return;
  const svg = $('svg', el), r = svg.getBoundingClientRect(), fx = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)) * c.W;
  let best = 0, bd = Infinity; c.pts.forEach((p, i) => { const d = Math.abs(c.X(p[0]) - fx); if (d < bd) { bd = d; best = i; } });
  const p = c.pts[best], cur = $('.cur', el); cur.setAttribute('x1', c.X(p[0])); cur.setAttribute('x2', c.X(p[0])); cur.setAttribute('visibility', 'visible');
  tip.hidden = false; tip.innerHTML = `<b>${esc(c.fmt(p[1]))}</b><br><span class="muted">${esc(dt(p[0]))}</span>`;
  tip.style.left = Math.min(window.innerWidth - 150, ev.clientX + 12) + 'px'; tip.style.top = (ev.clientY - 54) + 'px';
}

/* ------------------------------------------------------------------ éléments communs */
const kpi = (l, v, s = '', c = '') => `<div class="card kpi"><div class="l">${esc(l)}</div><div class="v num ${c}">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
const STATE_DOT = {actif: 'green', attente: 'amber', erreur: 'red', arrete: 'red', urgence: 'red', inconnu: 'amber'};
const ACTION_BADGE = {NO_TRADE: 'grey', LONG: 'blue', SHORT: 'amber', CLOSE: 'green', REDUCE: 'amber', HOLD: 'grey'};
const STATUS_BADGE = {opportunite: ['Opportunité détectée', 'green'], surveille: ['Surveillé', ''], ignore: ['Ignoré', 'grey'], exclu: ['Exclu', 'red']};

function decisionCard(d) {
  const kv = d.indicators.map(i => `<div class="k">${esc(i.name)}</div><div>${esc(i.value)}</div>`).join('');
  const ok = d.ok.length ? `<ul class="clean ok">${d.ok.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="note">Aucune condition vérifiée n\'a été enregistrée.</p>';
  const ko = d.ko.length ? `<ul class="clean ko">${d.ko.map(x => `<li><span>${esc(x.fr)}${x.translated ? '' : '<span class="tag-en">texte technique d\'origine</span>'}</span></li>`).join('')}</ul>` : '<p class="note">Aucune condition bloquante n\'a été enregistrée.</p>';
  const raw = d.ko.filter(x => x.raw && x.raw !== x.fr).map(x => x.raw).join('\n');
  return `<details class="card dec"><summary><div class="h"><span class="t">${esc(d.title)}</span><span class="badge ${ACTION_BADGE[d.action] || ''}">${esc(d.final)}</span></div>
    <div class="when">${esc(dt(d.ts))} · ${esc(agoTs(d.ts))}${d.simulated ? ' · simulation' : ''}${d.strategy ? ' · ' + esc(d.strategy) : ''}</div><div class="sum">${esc(d.summary)}</div></summary>
    <div class="body"><div><h4>Indicateurs examinés</h4>${kv ? `<div class="kv">${kv}</div>` : '<p class="note">Aucun indicateur enregistré.</p>'}</div>
    <div><h4>Conditions remplies</h4>${ok}</div><div><h4>Conditions non remplies</h4>${ko}</div>
    <div><h4>Niveau de risque</h4><p>${esc(d.risk)}</p></div><div><h4>Décision finale</h4><p><b>${esc(d.final)}</b> — ${esc(d.justification.fr)}</p>${d.invalidation ? `<p class="note">Invalidation : ${esc(d.invalidation)}</p>` : ''}</div>
    <div><h4>Informations non disponibles</h4><ul class="clean">${d.missing.map(m => `<li>${esc(m)}</li>`).join('')}</ul></div>
    <details><summary class="tiny muted">Détails techniques</summary><div class="raw">${esc(JSON.stringify({id: d.id, raison_brute: d.justification.raw, refus_bruts: raw || undefined}, null, 1))}</div></details></div></details>`;
}

/* ------------------------------------------------------------------ page 1 : vue générale */
async function pageOverview(v, d) {
  if (!d) return;
  const c = d.capital, t = d.trades, dd = d.drawdown, st = d.state;
  const actLines = d.activity.lines.map(l => `<p>${esc(l)}</p>`).join('');
  v.innerHTML = `
  <div class="card hero"><span class="dot ${STATE_DOT[st.key] || ''}" aria-hidden="true"></span><div><div class="big">${esc(st.label)}</div><div class="muted small">${esc(st.reason || (st.key === 'actif' ? 'Le robot tourne normalement.' : ''))}${st.cycles != null ? ` · ${st.cycles} cycles d'analyse` : ''}</div></div>
    <div class="envbox"><span class="badge ${d.environment.key === 'live' ? 'red' : d.environment.emulated_stops ? 'amber' : ''}">${esc(d.environment.label)}</span><span class="tiny muted">${esc(d.mode_fr)}${d.environment.inferred ? ' · environnement déduit (ancienne version de la base)' : ''}</span></div></div>
  <div class="grid kpis mt14">
    ${kpi('Capital de départ', eur(c.start), 'simulé')}
    ${kpi('Valeur actuelle du portefeuille', eur(c.equity), c.certain === false ? 'état du compte incertain' : 'simulé')}
    ${kpi('Profit / perte total', `<span class="${sgn(c.pnl)}">${eurS(c.pnl)}</span>`, `<span class="${sgn(c.pnl_pct)}">${pct(c.pnl_pct, 2, true)}</span>`)}
    ${kpi('Positions ouvertes', num(d.positions_open, 0))}
    ${kpi('Transactions réalisées', num(t.n, 0), t.n ? `frais payés : ${eur(t.fees)}` : 'aucune position clôturée')}
    ${kpi('Taux de réussite', t.win_rate_pct == null ? '—' : pct(t.win_rate_pct, 1), t.n ? `${t.wins} gagnantes · ${t.losses} perdantes` : 'pas encore de trade clôturé')}
    ${kpi('Drawdown actuel', pct(dd.current_pct, 2), `maximal : ${pct(dd.max_pct, 2)}`, dd.current_pct > 0 ? 'neg' : '')}
    ${kpi('Dernière activité', d.last_activity_ts ? esc(agoTs(d.last_activity_ts)) : '—', d.last_activity_ts ? esc(dt(d.last_activity_ts)) : '')}
  </div>
  <div class="grid cols2 mt14">
    <div class="card"><h3>Évolution du capital <span class="tiny muted">${d.equity_series.length} point${d.equity_series.length > 1 ? 's' : ''}</span></h3>${lineChart('eq', d.equity_series, {base: c.start, fmt: eur, aria: 'Évolution du capital simulé'})}
      <p class="note">Ligne pointillée : capital de départ (${eur(c.start)}). Valeurs simulées, aucune performance réelle.</p></div>
    <div class="card explain"><h3>Ce que fait le robot actuellement</h3><div class="head">${esc(d.activity.headline)}</div>${actLines}
      <div class="basis">Construit à partir de : ${esc(d.activity.basis.join(', ') || 'aucune donnée publiée')}.</div></div>
  </div>
  ${d.notes.length ? `<div class="sec">À savoir</div>${d.notes.map(n => `<p class="note warn">${esc(n)}</p>`).join('')}` : ''}
  <div class="sec">Dernières décisions</div>
  ${d.decisions_recent.length ? d.decisions_recent.map(decisionCard).join('<div class="gap10"></div>') : '<div class="empty">Aucune décision enregistrée.</div>'}
  <p class="note"><a href="#/decisions">Voir toutes les décisions →</a></p>`;
}

/* ------------------------------------------------------------------ page 2 : marchés */
function marketList(d) {
  const q = S.ui.mk.q.trim().toLowerCase(), st = S.ui.mk.st;
  const items = d.items.filter(i => (st === 'all' || i.status === st) && (!q || (i.symbol + ' ' + i.name).toLowerCase().includes(q)));
  if (!items.length) return '<div class="empty">Aucun marché ne correspond à ce filtre.</div>';
  return `<div class="grid cols3">${items.map(i => {
    const [lab, col] = STATUS_BADGE[i.status] || [i.status, ''];
    const up = (i.change_pct ?? 0) >= 0;
    const sig = i.signal ? `<span class="${i.signal.accepted ? 'pos' : 'warn'}">${i.signal.accepted ? 'Signal retenu' : 'Signal détecté mais refusé'}</span>` : '<span class="muted">Aucun signal</span>';
    const why = i.signal && !i.signal.accepted ? i.signal.items.filter(x => x.rejects.length).map(x => `${esc(x.strategy)} : ${esc(x.rejects[0])}`).slice(0, 2).join('<br>') : '';
    return `<div class="card mk"><div class="top"><div><div class="sym">${esc(i.symbol)}</div><div class="nm">${esc(i.name)}</div></div>
      <div><div class="px num">${price(i.price)}</div><div class="tiny r ${sgn(i.change_pct)}">${i.change_pct == null ? 'évolution n.d.' : pct(i.change_pct, 2, true) + ' (' + esc(i.change_basis) + ')'}</div></div></div>
      ${i.spark && i.spark.length > 1 ? spark(i.spark, up) : ''}
      <div class="row"><span><span class="badge ${col}">${esc(lab)}</span></span><span>${sig}</span></div>
      <div class="row"><span>Dernière analyse : ${i.last_analysis_ts ? esc(agoTs(i.last_analysis_ts)) : 'aucune'}</span>${i.regime ? `<span>${esc(i.regime)}</span>` : ''}</div>
      ${i.price_source && i.price_source !== 'dernier cycle du robot' ? `<div class="tiny muted">Prix : ${esc(i.price_source)}${i.candle_age_s != null ? ' (il y a ' + esc(agoS(i.candle_age_s)) + ')' : ''}</div>` : ''}
      ${i.exclusion_reason ? `<div class="note warn">Raison : ${esc(i.exclusion_reason)}</div>` : ''}${why ? `<div class="tiny muted">${why}</div>` : ''}</div>`;
  }).join('')}</div>`;
}
async function pageMarkets(v, d) {
  if (!d) return;
  const ui = S.ui.mk, cnt = d.counts;
  const chip = (k, l, n) => `<button class="chip" data-mk="${k}" aria-pressed="${ui.st === k}">${esc(l)}${n != null ? ' · ' + n : ''}</button>`;
  v.innerHTML = `<div class="toolbar"><input type="search" id="mk-q" placeholder="Rechercher (BTC, Ethereum…)" value="${esc(ui.q)}" aria-label="Rechercher un marché">
    <div class="chips">${chip('all', 'Tous', d.items.length)}${chip('opportunite', 'Opportunité', cnt.opportunite || 0)}${chip('surveille', 'Surveillés', cnt.surveille || 0)}${chip('ignore', 'Ignorés', cnt.ignore || 0)}${chip('exclu', 'Exclus', cnt.exclu || 0)}</div></div>
    <div id="mk-list">${marketList(d)}</div><p class="note">${esc(d.note)} Prix : valeurs publiées par le robot, jamais complétées par des données externes.</p>`;
}

/* ------------------------------------------------------------------ page 3 : décisions */
async function pageDecisions(v, _d, force) {
  const ui = S.ui.dec;
  if (force || !ui.items.length) await loadDecisions(true);
  paintDecisions(v);
}
async function loadDecisions(reset) {
  const ui = S.ui.dec;
  const qs = new URLSearchParams({limit: '30'});
  if (ui.symbol) qs.set('symbol', ui.symbol); if (ui.action) qs.set('action', ui.action);
  if (!reset && ui.next) qs.set('before_id', ui.next);
  const r = await get('decisions?' + qs);
  if (!r.ok) { noteMeta(r.body?.meta, false); return; }
  noteMeta(r.body.meta, true);
  const dd = r.body.data;
  ui.items = reset ? dd.items : ui.items.concat(dd.items); ui.next = dd.next_before_id; ui.symbols = dd.symbols; ui.counts = dd.counts;
}
function paintDecisions(v) {
  const ui = S.ui.dec, acts = [['', 'Toutes'], ['NO_TRADE', 'Aucune transaction'], ['LONG', 'Achats'], ['CLOSE', 'Sorties'], ['HOLD', 'Maintiens'], ['REDUCE', 'Réductions']];
  v.innerHTML = `<p class="muted small">Chaque explication est construite à partir de la trace réellement enregistrée par le robot au moment de sa décision. Quand une information n'a pas été enregistrée, c'est indiqué.</p>
    <div class="toolbar"><select id="dec-sym" aria-label="Marché"><option value="">Tous les marchés</option>${(ui.symbols || []).map(s => `<option ${s === ui.symbol ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
    <select id="dec-act" aria-label="Type de décision">${acts.map(a => `<option value="${a[0]}" ${a[0] === ui.action ? 'selected' : ''}>${esc(a[1])}${ui.counts && a[0] && ui.counts[a[0]] ? ' (' + ui.counts[a[0]] + ')' : ''}</option>`).join('')}</select>
    <button class="btn small" data-act="dec-refresh">Actualiser</button></div>
    ${ui.items.length ? `<div class="grid">${ui.items.map(decisionCard).join('')}</div>` : '<div class="empty">Aucune décision enregistrée pour ce filtre.</div>'}
    ${ui.next ? '<p><button class="btn" data-act="dec-more">Voir les décisions plus anciennes</button></p>' : ''}`;
}

/* ------------------------------------------------------------------ graphique annoté (lecture seule : ce que le robot a vu et fait) */
const ZONE_FR = {ob_bull: 'Order block haussier', ob_bear: 'Order block baissier', fvg_bull: 'Fair value gap haussier', fvg_bear: 'Fair value gap baissier', demand: 'Zone de demande', supply: 'Zone d\'offre'};
async function pageChart(v, _d, force) {
  const ui = S.ui.ch;
  const r = await get('chart?' + new URLSearchParams({symbol: ui.symbol, tf: ui.tf}));
  if (!r.ok) { noteMeta(r.body?.meta, false); ui.err = 'Le graphique est indisponible.'; } else { noteMeta(r.body.meta, true); ui.data = r.body.data; ui.err = null; }
  paintChart(v);
}
function candleChart(d) {
  const C = d.candles; if (!C.length) return '<div class="empty">Aucune bougie enregistrée pour ce marché : le robot ne l\'analyse pas en profondeur pour le moment.</div>';
  const W = 900, H = 460, pl = 6, pr = 66, pt = 12, pb = 24, tfms = d.tf === '1h' ? 3600000 : 900000;
  const t0 = C[0][0], t1 = C[C.length - 1][0] + tfms, last = C[C.length - 1][4];
  let lo = Math.min(...C.map(c => c[3])), hi = Math.max(...C.map(c => c[2]));
  const near = y => isNum(y) && Math.abs(y - last) / last < 0.15;
  const lv = [];
  d.positions.forEach(p => { lv.push(p.entry, p.stop, ...(p.targets || [])); });
  d.trades.forEach(t => { lv.push(t.entry_px, t.exit_px, t.stop, t.target); });
  lv.filter(near).forEach(y => { lo = Math.min(lo, y); hi = Math.max(hi, y); });
  const padv = (hi - lo) * 0.06 || 1; lo -= padv; hi += padv;
  const X = t => pl + (t - t0) / (t1 - t0) * (W - pl - pr), Y = y => pt + (1 - (y - lo) / (hi - lo)) * (H - pt - pb);
  const vis = t => t >= t0 && t <= t1, cw = Math.max(1.5, (W - pl - pr) / C.length * 0.62), R = W - pr;
  let s = '';
  for (let i = 0; i <= 5; i++) { const y = lo + (hi - lo) * i / 5; s += `<line x1="${pl}" x2="${R}" y1="${Y(y).toFixed(1)}" y2="${Y(y).toFixed(1)}" stroke="var(--line)" stroke-width="1"/><text x="${R + 4}" y="${(Y(y) + 3).toFixed(1)}" class="ct">${esc(price(y).replace(' €', ''))}</text>`; }
  for (let i = 0; i <= 3; i++) { const t = t0 + (t1 - t0) * i / 3; s += `<text x="${X(t).toFixed(1)}" y="${H - 6}" class="ct" text-anchor="${i === 0 ? 'start' : i === 3 ? 'end' : 'middle'}">${esc(dt(t).slice(0, 11))}</text>`; }
  d.zones.forEach(z => {
    const bull = /bull|demand/.test(z.kind), col = bull ? 'var(--green)' : 'var(--red)', x = Math.max(pl, X(Math.max(z.formed_ts, t0))), fvg = z.kind.startsWith('fvg');
    s += `<g><title>${esc(ZONE_FR[z.kind] || z.kind)} (${esc(z.tf)}) : ${esc(price(z.lo))} – ${esc(price(z.hi))}</title><rect x="${x.toFixed(1)}" y="${Y(z.hi).toFixed(1)}" width="${(R - x).toFixed(1)}" height="${Math.max(2, Y(z.lo) - Y(z.hi)).toFixed(1)}" fill="${col}" fill-opacity="${fvg ? .07 : .14}" stroke="${col}" stroke-opacity=".5" stroke-dasharray="${fvg ? '4 3' : '0'}"/>
      <text x="${(x + 3).toFixed(1)}" y="${(Y(z.hi) + 10).toFixed(1)}" class="ct" fill="${col}">${esc(z.kind.replace('_bull', ' ↑').replace('_bear', ' ↓').toUpperCase())}</text></g>`;
  });
  C.forEach(c => { const x = X(c[0] + tfms / 2), up = c[4] >= c[1], col = up ? 'var(--green)' : 'var(--red)';
    s += `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${Y(c[2]).toFixed(1)}" y2="${Y(c[3]).toFixed(1)}" stroke="${col}" stroke-width="1"/><rect x="${(x - cw / 2).toFixed(1)}" y="${Y(Math.max(c[1], c[4])).toFixed(1)}" width="${cw.toFixed(1)}" height="${Math.max(1, Math.abs(Y(c[1]) - Y(c[4]))).toFixed(1)}" fill="${col}"/>`; });
  [['ema20', 'var(--blue)'], ['ema50', 'var(--amber)']].forEach(([k, col]) => { let p = ''; d[k].forEach((v, i) => { if (v != null) p += (p ? 'L' : 'M') + X(C[i][0] + tfms / 2).toFixed(1) + ' ' + Y(v).toFixed(1); }); if (p) s += `<path d="${p}" fill="none" stroke="${col}" stroke-width="1.4" opacity=".9"/>`; });
  d.ideas.filter(i => !i.taken && vis(i.ts) && isNum(i.entry)).forEach(i => {
    const col = i.judged ? (i.r_net > 0 ? 'var(--green)' : 'var(--red)') : 'var(--faint)', x = X(i.ts), y = Y(i.entry);
    const res = i.judged ? `${i.r_net > 0 ? 'aurait gagné' : 'aurait perdu'} ${num(Math.abs(i.r_net), 2)} R après frais` : 'pas encore jugée';
    s += `<g><title>Idée refusée (${esc(i.strategy)}, ${i.side === 'long' ? 'achat' : 'vente'}) : ${esc(i.category)} — ${esc(res)}</title><path d="M${x.toFixed(1)} ${(y - 5).toFixed(1)}l5 5-5 5-5-5z" fill="none" stroke="${col}" stroke-width="1.6"/></g>`; });
  d.trades.forEach(t => {
    if (!isNum(t.entry_px) || !isNum(t.exit_px)) return;
    const win = (t.pnl || 0) >= 0, col = win ? 'var(--green)' : 'var(--red)', long = t.side === 'long', xe = X(Math.max(t.entry_ts, t0)), xx = X(Math.min(t.exit_ts, t1));
    const tip = `${long ? 'Achat' : 'Vente'} ${t.strategy} : entrée ${price(t.entry_px)}, sortie ${price(t.exit_px)} (${t.exit_reason}), ${isNum(t.r_mult) ? (t.r_mult > 0 ? '+' : '') + num(t.r_mult, 2) + ' R, ' : ''}${eurS(t.pnl)}`;
    [[t.stop, 'var(--red)'], [t.target, 'var(--green)']].forEach(([lvl, c]) => { if (isNum(lvl)) s += `<line x1="${xe.toFixed(1)}" x2="${xx.toFixed(1)}" y1="${Y(lvl).toFixed(1)}" y2="${Y(lvl).toFixed(1)}" stroke="${c}" stroke-width="1" stroke-dasharray="3 3" opacity=".8"/>`; });
    s += `<g><title>${esc(tip)}</title><line x1="${xe.toFixed(1)}" y1="${Y(t.entry_px).toFixed(1)}" x2="${xx.toFixed(1)}" y2="${Y(t.exit_px).toFixed(1)}" stroke="${col}" stroke-width="1.6" stroke-dasharray="5 3"/>
      <path d="${long ? `M${xe.toFixed(1)} ${(Y(t.entry_px) - 9).toFixed(1)}l6 10h-12z` : `M${xe.toFixed(1)} ${(Y(t.entry_px) + 9).toFixed(1)}l6-10h-12z`}" fill="var(--blue)"/>
      <circle cx="${xx.toFixed(1)}" cy="${Y(t.exit_px).toFixed(1)}" r="4.5" fill="${col}" stroke="var(--bg)" stroke-width="1.2"/>
      ${isNum(t.r_mult) ? `<text x="${(xx + 6).toFixed(1)}" y="${(Y(t.exit_px) - 6).toFixed(1)}" class="ct" fill="${col}">${t.r_mult > 0 ? '+' : ''}${num(t.r_mult, 1)} R</text>` : ''}</g>`; });
  d.positions.forEach(p => {
    const x = Math.max(pl, vis(p.opened_ts) ? X(p.opened_ts) : pl);
    const line = (lvl, c, lab, dash) => isNum(lvl) ? `<line x1="${x.toFixed(1)}" x2="${R}" y1="${Y(lvl).toFixed(1)}" y2="${Y(lvl).toFixed(1)}" stroke="${c}" stroke-width="1.4" ${dash ? 'stroke-dasharray="6 3"' : ''}/><text x="${R - 4}" y="${(Y(lvl) - 3).toFixed(1)}" class="ct" text-anchor="end" fill="${c}">${esc(lab)}</text>` : '';
    s += `<g><title>Position ouverte (${esc(p.strategy)}) : entrée ${esc(price(p.entry))}, stop ${esc(price(p.stop))}</title>${line(p.entry, 'var(--blue)', 'ENTRÉE', false)}${line(p.stop, 'var(--red)', 'STOP émulé', true)}${(p.targets || []).map((t, i) => line(t, 'var(--green)', 'OBJECTIF ' + (i + 1), true)).join('')}</g>`; });
  s += `<line x1="${pl}" x2="${R}" y1="${Y(last).toFixed(1)}" y2="${Y(last).toFixed(1)}" stroke="var(--muted)" stroke-width="1" stroke-dasharray="1 3"/><text x="${R + 4}" y="${(Y(last) + 3).toFixed(1)}" class="ct" fill="var(--text)">${esc(price(last).replace(' €', ''))}</text>`;
  return `<div class="chart chart-scroll"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Bougies de ${esc(d.symbol)} avec les positions, stops, objectifs et zones du robot">${s}</svg></div>`;
}
function paintChart(v) {
  const ui = S.ui.ch, d = ui.data;
  const syms = d?.symbols?.length ? d.symbols : [ui.symbol];
  let h = `<div class="toolbar"><select id="ch-sym" aria-label="Marché">${syms.map(s => `<option ${s === ui.symbol ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
    <select id="ch-tf" aria-label="Horizon"><option value="15m" ${ui.tf === '15m' ? 'selected' : ''}>Bougies de 15 minutes</option><option value="1h" ${ui.tf === '1h' ? 'selected' : ''}>Bougies de 1 heure</option></select></div>`;
  if (ui.err) h += `<p class="err">${esc(ui.err)}</p>`;
  if (d) {
    const refused = d.ideas.filter(i => !i.taken), judged = refused.filter(i => i.judged), won = judged.filter(i => i.r_net > 0).length;
    h += `<div class="card"><h3>${esc(d.symbol)} <span class="tiny muted">${esc(d.tf === '1h' ? '1 heure' : '15 minutes')} · ${d.candles.length} bougies</span></h3>${candleChart(d)}
      <p class="small">▲/▼ entrée du robot · ● sortie (vert = gain, rouge = perte, avec le résultat en R) · lignes pointillées rouge/verte = stop et objectif · ◇ idée refusée (vert/rouge = ce qu'elle aurait donné après frais, gris = pas encore jugée) · rectangles = zones détenues par l'analyse · bleu/orange = moyennes mobiles 20 et 50.</p></div>
      <div class="grid cols2"><div class="card"><h3>Ce qu'il a fait ici</h3><div class="fields"><div class="f"><div class="l">Positions ouvertes</div><div class="v num">${d.positions.length}</div></div><div class="f"><div class="l">Trades clôturés affichés</div><div class="v num">${d.trades.length}</div></div></div></div>
      <div class="card"><h3>Ce qu'il a refusé</h3><div class="fields"><div class="f"><div class="l">Idées refusées</div><div class="v num">${refused.length}</div></div><div class="f"><div class="l">Déjà jugées</div><div class="v num">${judged.length}</div></div>
      <div class="f"><div class="l">Auraient gagné / perdu</div><div class="v num">${won} / ${judged.length - won}</div></div></div></div></div>
      <p class="note">${esc(d.note || '')}</p>`;
  } else h += '<div class="empty">Chargement du graphique…</div>';
  v.innerHTML = h;
}

/* ------------------------------------------------------------------ page 4 : positions et transactions */
const PERIODS = [['all', 'Tout'], ['1d', '24 h'], ['7d', '7 jours'], ['30d', '30 jours']];
async function pagePositions(v, d) {
  if (!d) return;
  const ui = S.ui.pos, e = d.environment;
  const banner = `<div class="stopbar ${e.key === 'live' ? 'real' : e.emulated_stops ? '' : 'sim'}">${esc(d.stop_banner)}</div>`;
  const open = d.open.length ? `<div class="grid cols2">${d.open.map(p => `<div class="card pos-card"><h3><span>${esc(p.symbol)} <span class="badge">${esc(p.side)}</span></span><span class="${sgn(p.pnl)} num">${eurS(p.pnl)}</span></h3>
    <div class="fields"><div class="f"><div class="l">Prix d'entrée</div><div class="v num">${price(p.entry)}</div></div><div class="f"><div class="l">Prix actuel</div><div class="v num">${price(p.mark)}</div></div>
    <div class="f"><div class="l">Quantité</div><div class="v num">${num(p.qty, 6)}</div></div><div class="f"><div class="l">Montant engagé</div><div class="v num">${eur(p.notional)}</div></div>
    <div class="f"><div class="l">Frais</div><div class="v num">${eur(p.fees)}</div></div><div class="f"><div class="l">Durée de détention</div><div class="v">${dur(p.held_s)}</div></div>
    <div class="f"><div class="l">Stop</div><div class="v num">${p.stop.price != null ? price(p.stop.price) : '—'}</div></div><div class="f"><div class="l">Statut</div><div class="v">${esc(p.status)}</div></div>
    <div class="f"><div class="l">Stratégie</div><div class="v">${esc(p.strategy)}</div></div></div>
    <div class="stoptag ${p.stop.kind === 'SIMULE' ? 'sim' : ''}">${esc(p.stop.label)}</div></div>`).join('')}</div>` : '<div class="empty">Aucune position ouverte.</div>';
  v.innerHTML = `${banner}<div class="sec mt0">Positions ouvertes (${d.open.length})</div>${open}
    <div class="sec">Historique</div>
    <div class="toolbar"><div class="chips"><button class="chip" data-ptab="trades" aria-pressed="${ui.tab === 'trades'}">Positions clôturées</button><button class="chip" data-ptab="fills" aria-pressed="${ui.tab === 'fills'}">Exécutions (transactions)</button></div>
    <select id="h-sym" aria-label="Actif"><option value="">Tous les actifs</option></select>
    <select id="h-per" aria-label="Période">${PERIODS.map(p => `<option value="${p[0]}" ${p[0] === ui.period ? 'selected' : ''}>${esc(p[1])}</option>`).join('')}</select></div>
    <div id="hist"><div class="empty">Chargement…</div></div>`;
  await loadHistory();
}
async function loadHistory() {
  const ui = S.ui.pos, box = $('#hist'); if (!box) return;
  const qs = new URLSearchParams({kind: ui.tab, limit: '50', offset: String(ui.offset)});
  if (ui.symbol) qs.set('symbol', ui.symbol);
  const days = {'1d': 1, '7d': 7, '30d': 30}[ui.period]; if (days) qs.set('from_ts', String(Date.now() - days * 86400000));
  const r = await get('history?' + qs);
  if (!r.ok) { box.innerHTML = '<div class="empty">Historique indisponible.</div>'; return; }
  noteMeta(r.body.meta, true);
  const dd = r.body.data, sel = $('#h-sym');
  if (sel) sel.innerHTML = '<option value="">Tous les actifs</option>' + dd.symbols.map(s => `<option ${s === ui.symbol ? 'selected' : ''}>${esc(s)}</option>`).join('');
  if (!dd.items.length) { box.innerHTML = `<div class="empty">Aucune ${ui.tab === 'trades' ? 'position clôturée' : 'exécution'} sur cette sélection.</div>`; return; }
  let h = '';
  if (ui.tab === 'trades') {
    const s = dd.stats;
    h += `<div class="grid kpis mb12">${kpi('Positions clôturées', num(s.n, 0), 'sur cette sélection')}${kpi('Résultat net', `<span class="${sgn(s.pnl_net)}">${eurS(s.pnl_net)}</span>`, 'frais compris')}
      ${kpi('Taux de réussite', s.win_rate_pct == null ? '—' : pct(s.win_rate_pct, 1))}${kpi('Facteur de profit', s.profit_factor == null ? '—' : num(s.profit_factor, 2), 'gains ÷ pertes')}</div>`;
    h += `<div class="card scroll"><table class="tbl stack"><thead><tr><th>Actif</th><th>Entrée</th><th>Sortie</th><th class="r">Prix d'entrée</th><th class="r">Prix de sortie</th><th class="r">Quantité</th><th class="r">Engagé</th><th class="r">Frais</th><th class="r">Résultat net</th><th>Durée</th><th>Motif de sortie</th><th>Stop</th></tr></thead><tbody>`
      + dd.items.map(t => `<tr><td data-l="Actif"><b>${esc(t.symbol)}</b> <span class="badge grey">${esc(t.side)}</span></td><td data-l="Entrée">${esc(dt(t.entry_ts))}</td><td data-l="Sortie">${esc(dt(t.exit_ts))}</td>
      <td class="r num" data-l="Prix d'entrée">${price(t.entry_px)}</td><td class="r num" data-l="Prix de sortie">${price(t.exit_px)}</td><td class="r num" data-l="Quantité">${num(t.qty, 6)}</td><td class="r num" data-l="Engagé">${eur(t.invested)}</td>
      <td class="r num" data-l="Frais">${eur(t.fees)}</td><td class="r num ${sgn(t.pnl)}" data-l="Résultat net">${eurS(t.pnl)}</td><td data-l="Durée">${dur(t.held_s)}</td>
      <td data-l="Motif">${esc(t.exit_reason.fr)}${t.simulated ? '' : ' <span class="badge red">réel</span>'}</td><td data-l="Stop" class="tiny muted">${esc(t.stop_type)}</td></tr>`).join('') + '</tbody></table></div>';
  } else {
    h += `<div class="card scroll"><table class="tbl stack"><thead><tr><th>Date</th><th>Actif</th><th>Sens</th><th class="r">Quantité</th><th class="r">Prix</th><th class="r">Valeur</th><th class="r">Frais</th></tr></thead><tbody>`
      + dd.items.map(f => `<tr><td data-l="Date">${esc(dt(f.ts))}</td><td data-l="Actif"><b>${esc(f.symbol)}</b></td><td data-l="Sens">${esc(f.side)}</td><td class="r num" data-l="Quantité">${num(f.qty, 6)}</td>
      <td class="r num" data-l="Prix">${price(f.price)}</td><td class="r num" data-l="Valeur">${eur(f.value)}</td><td class="r num" data-l="Frais">${eur(f.fee)}</td></tr>`).join('') + '</tbody></table></div>';
  }
  h += `<p class="note">${dd.total} élément(s) au total${dd.total > ui.offset + dd.items.length ? '' : ''}. Mode : simulation tant que la colonne « réel » n'apparaît pas.</p>`;
  if (dd.total > ui.offset + dd.items.length) h += '<p><button class="btn small" data-act="hist-more">Page suivante</button></p>';
  if (ui.offset > 0) h += '<p><button class="btn small ghost" data-act="hist-prev">Page précédente</button></p>';
  box.innerHTML = h;
}

/* ------------------------------------------------------------------ page 5 : risque */
function gaugeHtml(g) {
  const r = g.ratio, w = r == null ? 0 : Math.min(100, r * 100), c = r == null ? '' : r >= 0.85 ? 'high' : r >= 0.6 ? 'mid' : '';
  return `<div class="gauge"><div class="top"><span><b>${esc(g.label)}</b></span><span class="num">${g.value == null ? 'n.d.' : num(g.value, 2)} / ${num(g.limit, 2)} <span class="muted">${esc(g.unit)}</span></span></div>
    <div class="bar" role="progressbar" aria-valuenow="${Math.round(w)}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(g.label)}"><i class="${c}" data-w="${w}"></i></div><div class="tiny muted">${esc(g.hint)}</div></div>`;
}
async function pageRisk(v, d) {
  if (!d) return;
  const dq = d.data_quality, ks = d.kill_switch, ws = dq.websocket;
  const mism = d.limits_match_bot === false ? '<p class="note warn">Attention : les limites de ce tableau de bord ne correspondent pas à celles du robot en cours d\'exécution (empreintes différentes). Les limites affichées peuvent ne pas être celles appliquées.</p>' : (d.limits_match_bot === null ? '<p class="note">Empreinte des limites du robot indisponible : impossible de confirmer que ces limites sont celles appliquées.</p>' : '');
  v.innerHTML = `
  <div class="grid cols2"><div class="card"><h3>Limites et utilisation</h3><div class="grid">${d.gauges.map(gaugeHtml).join('')}</div>${mism}</div>
  <div class="grid"><div class="card"><h3>Sécurité</h3>
    <p>Mode de risque : <b>${esc(d.risk_mode || 'non enregistré')}</b>${d.adaptive ? ` · mode adaptatif : <b>${esc(d.adaptive.mode)}</b>` : ''}</p>
    <p>Arrêt d'urgence : ${ks || d.kill_file_present ? `<b class="neg">ACTIVÉ</b> ${ks ? '— ' + esc(ks.reason || '') : ''}` : '<b class="pos">non activé</b>'}</p>
    <p class="note">Le tableau de bord ne peut ni déclencher ni lever l'arrêt d'urgence, ni modifier ces limites.</p></div>
  <div class="card"><h3>Surveillance des stops <span class="badge ${d.stops.watching ? 'green' : 'red'}">${d.stops.watching ? 'surveillés' : 'NON surveillés'}</span></h3><p>${esc(d.stops.text)}</p>
    ${d.stops.blind && d.stops.blind.length ? `<p class="neg"><b>Robot aveugle sur :</b> ${d.stops.blind.map(esc).join(', ')}</p>` : ''}<p class="tiny muted">${d.stops.n_stops} stop(s) enregistré(s). Un stop simulé ou émulé n'est pas une protection garantie.</p></div></div></div>
  <div class="sec">Risque par position</div>
  ${d.per_position.length ? `<div class="card scroll"><table class="tbl stack"><thead><tr><th>Actif</th><th class="r">Perte possible jusqu'au stop</th><th class="r">En % du capital</th><th class="r">Plafond par trade</th></tr></thead><tbody>${d.per_position.map(p => `<tr><td data-l="Actif"><b>${esc(p.symbol)}</b></td><td class="r num" data-l="Perte possible">${eur(p.risk_amount)}</td><td class="r num" data-l="% du capital">${pct(p.risk_pct, 3)}</td><td class="r num" data-l="Plafond">${pct(p.limit_pct, 2)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Aucune position ouverte : aucun risque en cours.</div>'}
  <div class="grid cols2 mt14"><div class="card"><h3>Qualité et fraîcheur des données</h3>
    ${dq.markets.length ? `<table class="tbl"><thead><tr><th>Marché</th><th>Données</th><th class="r">Spread</th></tr></thead><tbody>${dq.markets.map(m => `<tr><td><b>${esc(m.symbol)}</b></td><td>${m.data_ok ? '<span class="pos">correctes</span>' : '<span class="neg">bloquent les entrées</span>'} <span class="muted">(${m.score == null ? 'n.d.' : Math.round(m.score * 100) + ' %'})</span>${m.warnings.length ? `<div class="tiny warn">${m.warnings.map(esc).join('<br>')}</div>` : ''}${m.news_blocked ? '<div class="tiny warn">bloqué par une annonce</div>' : ''}</td><td class="r num">${pct(m.spread_pct, 3)}</td></tr>`).join('')}</tbody></table>` : '<p class="note">Aucun marché analysé publié.</p>'}
    <p class="note">Les entrées sont refusées si les données ont plus de ${num(dq.max_data_age_s, 0)} s.</p>
    ${ws ? `<p class="small">Flux en direct : <b class="${ws.connected ? 'pos' : 'neg'}">${ws.connected ? 'connecté' : 'déconnecté'}</b> · dernier message il y a ${num(ws.last_message_age_s, 1)} s · ${ws.reconnects} reconnexion(s)${ws.last_error ? `<br><span class="tiny muted">dernière erreur : ${esc(ws.last_error)}</span>` : ''}</p>` : ''}
    ${Object.keys(dq.feed_errors).length ? `<p class="neg small">Erreurs de flux : ${Object.keys(dq.feed_errors).map(esc).join(', ')}</p>` : ''}</div>
  <div class="card"><h3>Pourquoi le robot refuse d'entrer <span class="tiny muted">${esc(d.refusals_basis)}</span></h3>
    ${d.top_refusals.length ? d.top_refusals.map(r => `<div class="hbar"><span>${esc(r.fr)}${r.translated ? '' : '<span class="tag-en">texte technique d\'origine</span>'}</span><b class="num">${r.count}</b><div class="b"><i data-w="${Math.round(r.count / d.top_refusals[0].count * 100)}"></i></div></div>`).join('') : '<p class="note">Aucun refus enregistré dans cette période.</p>'}</div></div>
  <div class="sec">Alertes et événements de sécurité</div>
  <div class="card">${d.alerts.length || d.events.length || d.mode_changes.length ? `<div class="tl">${d.alerts.map(a => evHtml({ts: a.ts, level: a.level, title: a.fr, detail: '', kind: 'alerte', translated: a.translated})).join('')}${d.events.map(e => evHtml({ts: e.ts, level: e.level, title: 'Événement de risque : ' + e.kind, detail: typeof e.detail === 'string' ? e.detail : JSON.stringify(e.detail), kind: 'securite'})).join('')}${d.mode_changes.map(m => evHtml({ts: m.ts, level: 'info', title: `Changement de mode (${m.kind}) : ${m.old} → ${m.new}`, detail: m.reason || '', kind: 'mode'})).join('')}</div>` : '<p class="note">Aucune alerte ni événement de sécurité enregistré.</p>'}</div>`;
}

/* ------------------------------------------------------------------ page 6 : journal */
const LVL = {info: 'blue', warn: 'amber', error: 'red', critical: 'red'};
const KIND_FR = {demarrage: 'Démarrage', arret: 'Arrêt', analyse: 'Analyse', decision: 'Décision', entree: 'Entrée simulée', sortie: 'Sortie simulée', stop: 'Stop', rejet: 'Rejet d\'ordre', connexion: 'Connexion', donnees: 'Données périmées', securite: 'Sécurité', mode: 'Changement de mode', alerte: 'Alerte', erreur: 'Erreur', ordre: 'Ordre', autre: 'Autre'};
function evHtml(e, tech) {
  return `<div class="ev"><div class="rail"><span class="dot ${LVL[e.level] || 'blue'}"></span></div><div><div class="t">${esc(e.title)} <span class="badge grey">${esc(KIND_FR[e.kind] || e.kind)}</span>${e.translated === false ? '<span class="tag-en">texte technique d\'origine</span>' : ''}</div>
    <div class="w">${esc(dt(e.ts))} · ${esc(agoTs(e.ts))}</div>${e.detail ? `<div class="d">${esc(e.detail)}</div>` : ''}${tech && e.technical ? `<div class="raw">${esc(JSON.stringify(e.technical, null, 1))}</div>` : ''}</div></div>`;
}
async function pageJournal(v, _d, force) {
  const ui = S.ui.jr;
  if (force || !ui.items.length) await loadJournal(true);
  paintJournal(v);
}
async function loadJournal(reset) {
  const ui = S.ui.jr, qs = new URLSearchParams({limit: '60'});
  if (ui.q) qs.set('q', ui.q); if (ui.kind) qs.set('kinds', ui.kind); if (ui.level) qs.set('level', ui.level); if (ui.analysis) qs.set('analysis', 'true');
  if (!reset && ui.next) qs.set('before_ts', ui.next);
  const r = await get('journal?' + qs);
  if (!r.ok) { noteMeta(r.body?.meta, false); return; }
  noteMeta(r.body.meta, true);
  const dd = r.body.data; ui.items = reset ? dd.items : ui.items.concat(dd.items); ui.next = dd.next_before_ts; ui.kinds = dd.kinds; ui.note = dd.limits_note;
}
function paintJournal(v) {
  const ui = S.ui.jr;
  v.innerHTML = `<div class="toolbar"><input type="search" id="jr-q" placeholder="Rechercher dans le journal" value="${esc(ui.q)}" aria-label="Rechercher dans le journal">
    <select id="jr-kind" aria-label="Type d'événement"><option value="">Tous les types</option>${(ui.kinds || []).map(k => `<option value="${k}" ${k === ui.kind ? 'selected' : ''}>${esc(KIND_FR[k] || k)}</option>`).join('')}</select>
    <select id="jr-lvl" aria-label="Gravité"><option value="">Toutes gravités</option>${[['info', 'Information'], ['warn', 'Avertissement'], ['error', 'Erreur'], ['critical', 'Critique']].map(l => `<option value="${l[0]}" ${l[0] === ui.level ? 'selected' : ''}>${l[1]}</option>`).join('')}</select>
    <label class="switch"><input type="checkbox" id="jr-an" ${ui.analysis ? 'checked' : ''}> Inclure les analyses « aucune transaction »</label>
    <label class="switch"><input type="checkbox" id="jr-tech" ${ui.tech ? 'checked' : ''}> Détails techniques</label></div>
    <div class="card">${ui.items.length ? `<div class="tl">${ui.items.map(e => evHtml(e, ui.tech)).join('')}</div>` : '<div class="empty">Aucun événement pour ce filtre.</div>'}</div>
    ${ui.next ? '<p><button class="btn" data-act="jr-more">Événements plus anciens</button></p>' : ''}<p class="note">${esc(ui.note || '')}</p>`;
}

/* ------------------------------------------------------------------ page 7 : paramètres */
async function pageSettings(v, d) {
  if (!d) return;
  v.innerHTML = `
  <div class="grid kpis">${kpi('Mode actuel', esc(d.mode_fr))}${kpi('Venue', esc(d.environment.label), d.environment.emulated_stops ? 'stops émulés' : d.environment.simulated ? 'stops simulés' : '')}${kpi('Capital simulé', eur(d.capital_sim))}
    ${kpi('Version du robot', esc(d.version))}${kpi('Dernier démarrage', d.last_start_ts ? esc(agoTs(d.last_start_ts)) : '—', d.last_start_ts ? esc(dt(d.last_start_ts)) : 'non enregistré')}${kpi('Dernière synchronisation', d.last_sync_ts ? esc(agoTs(d.last_sync_ts)) : '—', d.last_sync_ts ? esc(dt(d.last_sync_ts)) : '')}</div>
  <div class="grid cols2 mt14"><div class="card"><h3>État des connexions</h3><div class="grid">${d.connections.map(c => `<div class="rowd"><span class="dot mt6 ${c.ok ? 'green' : 'red'}"></span><div><b>${esc(c.name)}</b><div class="small muted">${esc(c.detail)}</div></div></div>`).join('')}</div></div>
    <div class="card"><h3>Modes de fonctionnement du robot</h3><div class="grid">${d.adaptive_modes.map(m => `<div class="rowd"><span class="dot mt6 ${m.current ? 'blue' : ''}"></span><div><b>${esc(m.label)}</b> ${m.current ? '<span class="badge">mode actuel</span>' : ''}<div class="small muted">${esc(m.description)}</div></div></div>`).join('')}</div>
    <p class="note">Le robot change de mode seul, selon des critères mesurables ; chaque changement est enregistré (voir le journal). Aucun mode ne se règle depuis ici.</p></div></div>
  <div class="sec">Stratégies</div>
  <div class="card scroll"><table class="tbl stack"><thead><tr><th>Stratégie</th><th>État</th><th>Raison</th></tr></thead><tbody>${d.strategies.length ? d.strategies.map(s => `<tr><td data-l="Stratégie"><b>${esc(s.name)}</b></td><td data-l="État">${esc(s.state)}</td><td data-l="Raison" class="small muted">${esc(s.reason || (s.missing_data && s.missing_data.length ? 'données manquantes : ' + s.missing_data.join(', ') : ''))}</td></tr>`).join('') : '<tr><td colspan="3" class="muted">Aucune stratégie publiée.</td></tr>'}</tbody></table></div>
  <p class="note">${esc(d.strategies_note)}</p>
  <div class="sec">Marchés suivis (${d.symbols.length})</div><div class="card"><div class="chips">${d.symbols.map(s => `<span class="badge grey">${esc(s)}</span>`).join('') || '<span class="muted">aucun</span>'}</div></div>
  <div class="sec">Sécurité et lecture seule</div>
  <div class="card"><p>${esc(d.readonly_note)}</p><p><b>${esc(d.live_notice)}</b></p><p class="note">Empreinte des limites de risque (fichier de configuration lu par ce tableau de bord) : <span class="raw">${esc(d.risk_fingerprint)}</span></p>
    <p class="note">Les connexions et lectures sensibles à ce tableau de bord sont journalisées dans <code>dashboard_access.log</code>.</p><p><button class="btn" data-act="logout">Se déconnecter</button></p></div>
  <div class="sec">Installer sur le téléphone</div><div class="card"><p class="small">Dans le navigateur du téléphone : menu ⋮ (Android) ou bouton Partager (iPhone) → « Ajouter à l'écran d'accueil ». L'application ne conserve aucune donnée de trading hors connexion : sans réseau, elle affiche « Connexion indisponible ».</p></div>`;
}

/* ------------------------------------------------------------------ notifications (écriture limitée : préférences + demande de test, via le serveur) */
const N_STATUS_CLS = {sent: 'green', pending: 'amber', sending: 'amber', dead: 'red', expired: 'red', uncertain: 'red', suppressed: 'grey'};
async function post(path, body) {
  return api(path, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-UQAI-Action': '1'}, body: JSON.stringify(body || {})});
}
async function pageNotifications(v, d) {
  if (!d) return;
  if (!d.available) {
    v.innerHTML = `<div class="notice warn">Notifications non initialisées : ${esc(d.reason || 'base absente')}.</div>
      <div class="card"><p>Pour les activer, sur la machine du robot : <code>uqai notify setup</code> puis <code>uqai notify run</code>. Guide pas à pas : <code>docs/NOTIFICATIONS.md</code>.</p></div>`;
    return;
  }
  const ch = d.channel || {}, nt = d.notifier || {};
  const chOk = !!ch.connected, ntOk = !!nt.alive;
  const groups = {};
  d.categories.forEach(c => { (groups[c.group_label] = groups[c.group_label] || []).push(c); });
  const hist = d.history.map(h => `<tr><td data-l="Heure" class="num">${esc(dt(h.created_ts))}</td><td data-l="Catégorie">${esc(h.category_label)}</td>
    <td data-l="Nature"><span class="badge ${h.kind === 'confirme' ? '' : 'amber'}">${esc(h.kind_label)}</span></td>
    <td data-l="Message"><details><summary>${esc(h.title)}</summary><div class="small raw">${esc(h.body).replace(/\n/g, '<br>')}</div></details></td>
    <td data-l="État"><span class="badge ${N_STATUS_CLS[h.status] || 'grey'}">${esc(h.status_label)}</span>${h.attempts > 1 ? ` <span class="muted small">${h.attempts} essais</span>` : ''}${h.ambiguous ? ' <span class="badge amber">doublon possible</span>' : ''}
      ${h.last_error && h.status !== 'sent' ? `<div class="small muted">${esc(h.last_error)}</div>` : ''}</td></tr>`).join('');
  const t = d.last_test;
  v.innerHTML = `
  ${d.problems > 0 ? `<div class="notice bad">${d.problems} notification(s) NON envoyée(s) ou incertaine(s) ces 7 derniers jours : voir l'historique ci-dessous.</div>` : ''}
  <div class="grid cols2">
    <div class="card"><h3>Telegram</h3><div class="rowd"><span class="dot mt6 ${chOk ? 'green' : 'red'}"></span><div><b>${chOk ? 'Connecté' : 'Non connecté'}</b>
      <div class="small muted">${esc(ch.detail || 'état inconnu')}${ch.bot_username ? ' · bot @' + esc(ch.bot_username) : ''}${ch.recipient ? ' · destinataire ' + esc(ch.recipient) : ''}</div></div></div>
      <div class="rowd"><span class="dot mt6 ${ntOk ? 'green' : 'red'}"></span><div><b>Processus d'envoi (uqai notify) : ${ntOk ? 'actif' : 'ARRÊTÉ ou injoignable'}</b>
      <div class="small muted">${nt.age_s != null ? 'dernière activité il y a ' + esc(agoS(nt.age_s)) : 'jamais lancé'}${nt.paused ? ' · envois en pause (configuration Telegram à corriger)' : ''}${nt.last_error ? ' · erreur : ' + esc(nt.last_error) : ''}</div></div></div>
      <p class="small">Seul le processus <code>uqai notify</code> parle à Telegram : ce tableau de bord ne voit jamais le jeton et n'envoie rien lui-même.</p></div>
    <div class="card"><h3>Tester l'envoi</h3><p class="small">Demande l'envoi d'un message de test. Il n'est prouvé que lorsque vous l'avez <b>reçu sur votre téléphone</b>.</p>
      <p><button class="btn primary" data-act="notif-test" ${ntOk ? '' : 'disabled'}>Envoyer un message de test</button></p>
      <p id="notif-msg" class="small" role="status">${t ? `Dernier test : ${esc(dt(t.created_ts))} — ${esc(({pending: 'en attente du processus d\'envoi', queued: 'confié à Telegram, voir l\'historique', failed: 'échec'})[t.status] || t.status)}${t.note ? ' (' + esc(t.note) + ')' : ''}` : ''}</p></div>
  </div>
  <div class="sec">Catégories</div>
  ${Object.entries(groups).map(([g, cs]) => `<div class="card"><h3>${esc(g)}</h3>${cs.map(c => `<label class="nrow"><input type="checkbox" data-pref="${esc(c.id)}" data-critical="${c.critical ? 1 : 0}" ${c.enabled ? 'checked' : ''}>
    <span><b>${esc(c.label)}</b>${c.critical ? ' <span class="badge red">sécurité</span>' : ''}<span class="small muted nd">${esc(c.description)}</span></span></label>`).join('')}</div>`).join('')}
  <p class="note">Une catégorie désactivée n'est pas envoyée, mais l'événement reste visible dans l'historique (« catégorie désactivée »).</p>
  <div class="sec">Historique (100 derniers)</div>
  <div class="card scroll"><table class="tbl stack"><thead><tr><th>Heure</th><th>Catégorie</th><th>Nature</th><th>Message</th><th>État</th></tr></thead><tbody>${hist || '<tr><td colspan="5" class="muted">Aucune notification pour l\'instant.</td></tr>'}</tbody></table></div>
  <p class="note"><b>Confirmé</b> : écrit par le robot dans sa base (fill, trade, alerte). <b>Déduit</b> : conclusion tirée de l'état publié (battement de cœur figé, données inutilisables) — pas un événement confirmé.</p>`;
}

/* ------------------------------------------------------------------ événements */
document.addEventListener('click', async ev => {
  const t = ev.target.closest('[data-go],[data-act],[data-mk],[data-ptab]'); if (!t) return;
  if (t.dataset.go) return go(t.dataset.go);
  if (t.dataset.mk) { S.ui.mk.st = t.dataset.mk; $$('[data-mk]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mk === S.ui.mk.st)); $('#mk-list').innerHTML = marketList(S.data.marches); return; }
  if (t.dataset.ptab) { S.ui.pos.tab = t.dataset.ptab; S.ui.pos.offset = 0; $$('[data-ptab]').forEach(b => b.setAttribute('aria-pressed', b.dataset.ptab === S.ui.pos.tab)); return loadHistory(); }
  const a = t.dataset.act;
  if (a === 'logout') { await api('/auth/logout', {method: 'POST'}); showLogin(); }
  else if (a === 'more') openMore();
  else if (a === 'dec-more') { await loadDecisions(false); paintDecisions($('#view')); }
  else if (a === 'dec-refresh') { await loadDecisions(true); paintDecisions($('#view')); }
  else if (a === 'jr-more') { await loadJournal(false); paintJournal($('#view')); }
  else if (a === 'hist-more') { S.ui.pos.offset += 50; loadHistory(); }
  else if (a === 'hist-prev') { S.ui.pos.offset = Math.max(0, S.ui.pos.offset - 50); loadHistory(); }
  else if (a === 'notif-test') {
    t.disabled = true;
    const r = await post('/api/d/notifications/test');
    const m = $('#notif-msg');
    if (m) m.textContent = r.ok ? 'Demande enregistrée : le message arrive dans quelques secondes. Vérifiez votre téléphone.' : ('Refusé : ' + (r.body?.detail || r.status));
    setTimeout(() => load(true), 4000);
  }
});
document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.id === 'mk-q') { S.ui.mk.q = t.value; $('#mk-list').innerHTML = marketList(S.data.marches); }
  else if (t.id === 'jr-q') { S.ui.jr.q = t.value; clearTimeout(jrT); jrT = setTimeout(async () => { await loadJournal(true); const pos = t.selectionStart; paintJournal($('#view')); const i = $('#jr-q'); i.focus(); i.setSelectionRange(pos, pos); }, 350); }
});
let jrT = 0;
document.addEventListener('change', async ev => {
  const t = ev.target;
  if (t.id === 'ch-sym') { S.ui.ch.symbol = t.value; await pageChart($('#view')); }
  else if (t.id === 'ch-tf') { S.ui.ch.tf = t.value; await pageChart($('#view')); }
  else if (t.id === 'dec-sym') { S.ui.dec.symbol = t.value; await loadDecisions(true); paintDecisions($('#view')); }
  else if (t.id === 'dec-act') { S.ui.dec.action = t.value; await loadDecisions(true); paintDecisions($('#view')); }
  else if (t.id === 'h-sym') { S.ui.pos.symbol = t.value; S.ui.pos.offset = 0; loadHistory(); }
  else if (t.id === 'h-per') { S.ui.pos.period = t.value; S.ui.pos.offset = 0; loadHistory(); }
  else if (t.id === 'jr-kind') { S.ui.jr.kind = t.value; await loadJournal(true); paintJournal($('#view')); }
  else if (t.id === 'jr-lvl') { S.ui.jr.level = t.value; await loadJournal(true); paintJournal($('#view')); }
  else if (t.id === 'jr-an') { S.ui.jr.analysis = t.checked; await loadJournal(true); paintJournal($('#view')); }
  else if (t.id === 'jr-tech') { S.ui.jr.tech = t.checked; paintJournal($('#view')); }
  else if (t.dataset && t.dataset.pref) {
    if (!t.checked && t.dataset.critical === '1' && !confirm('Désactiver une alerte de sécurité ? Vous ne serez plus prévenu de cet incident.')) { t.checked = true; return; }
    const r = await post('/api/d/notifications/prefs', {category: t.dataset.pref, enabled: t.checked});
    if (!r.ok) { t.checked = !t.checked; alert('Modification refusée : ' + (r.body?.detail || r.status)); }
    else load(true);
  }
});
document.addEventListener('pointermove', onChartMove);
document.addEventListener('pointerleave', () => { $('#tip').hidden = true; });
$('#sheet').addEventListener('click', e => { if (e.target === $('#sheet')) $('#sheet').hidden = true; });
window.addEventListener('hashchange', () => { const id = location.hash.replace('#/', ''); if (id !== S.page && PAGES.some(p => p.id === id)) go(id); });
window.addEventListener('online', () => load(false));
window.addEventListener('offline', () => { S.offline = true; paintFresh(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(false); });

/* ------------------------------------------------------------------ connexion */
function showLogin() {
  clearInterval(timer); clearInterval(ticker);
  $('#app').hidden = true; $('#login').hidden = false; $('#token').value = '';
  S.data = {}; S.ui.dec.items = []; S.ui.jr.items = [];
}
async function showApp() {
  $('#login').hidden = true; $('#app').hidden = false;
  buildNav(); const id = location.hash.replace('#/', ''); S.page = PAGES.some(p => p.id === id) ? id : 'vue'; markNav();
  await load(true); schedule();
  clearInterval(ticker); ticker = setInterval(paintFresh, 1000);
}
$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const err = $('#login-error'); err.hidden = true;
  const r = await api('/auth/login', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({token: $('#token').value.trim()})}).catch(() => null);
  if (r && r.ok) return showApp();
  err.hidden = false; err.textContent = !r ? 'Serveur injoignable.' : r.status === 429 ? 'Trop d\'essais : attendez une minute.' : r.status === 503 ? 'Aucun jeton n\'est configuré côté serveur (commande « uqai token »).' : 'Jeton invalide.';
});
(async () => {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  const me = await api('/auth/me').catch(() => null);
  if (me && me.body && me.body.authenticated) showApp(); else showLogin();
})();
})();
