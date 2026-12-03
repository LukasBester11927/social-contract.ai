// social-contract.ai · Municipal Intelligence Terminal · City of Johannesburg
// Reads the API (local server) or, in the hosted copy, the same data files answered in the browser by core.js.
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brand = t => String(t ?? '').replace(/^\*/, '').replace(/\bSCI\b/g, 'social-contract.ai');
const fy = y => y ? `${y - 1}/${String(y).slice(2)}` : '';
const fmt = (v, d = 2) => v == null || v === '' ? '\u2014' : typeof v === 'number' ? (Math.abs(v) >= 1000 ? v.toLocaleString('en-ZA', { maximumFractionDigits: 0 }) : String(+v.toFixed(d))) : String(v);
const r1 = v => Math.round(Math.round(v * 10) / 10);                     // platform rounding: one decimal, then whole number
const cls = s => s == null ? 's-na' : s >= 7 ? 's-hi' : s >= 5 ? 's-mid' : 's-lo';
const LABELS = ['Critical', 'Very Poor', 'Poor', 'Very Weak', 'Weak', 'Moderately Weak', 'Moderate', 'Moderately Strong', 'Strong', 'Very Strong', 'Excellent'];
const band = s => LABELS[Math.min(10, Math.max(0, Math.floor(s + 0.5)))];
const BASIS = { sourced: 'Published figure', assessed: 'Document check' };
const basis = c => `<span class="basis ${c}">${BASIS[c]}</span>`;
const cite = c => !c ? '' : `${c.url && /^https:\/\//.test(c.url) ? `<a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${esc(c.title || c.sourceId)}</a>` : esc(c.title || c.sourceId)}${c.locator ? ` · ${esc(c.locator)}` : ''}`;
const tip = $('#tip');

// ---------- data access ----------
const cache = new Map();
let local = null;
async function localApi() {
  local ??= (async () => {
    const core = await import('./core.e6771420.js');
    const d = {}; await Promise.all(core.DATA_FILES.map(async n => { d[n] = await (await fetch(`data/${n}.json`)).json(); }));
    core.prepare(d); return { core, d, table: core.routes(d), release: d.manifest.release, index: core.buildIndex(d) };
  })(); return local;
}
let MODE = null; // 'server' | 'static'
async function api(path) {
  if (cache.has(path)) return cache.get(path);
  if (MODE === null && document.querySelector('meta[name=scai-static]')) MODE = 'static';
  if (MODE === null) { try { const r = await fetch('health', { cache: 'no-store' }); MODE = r.ok && (r.headers.get('content-type') || '').includes('json') ? 'server' : 'static'; } catch { MODE = 'static'; } }
  let body;
  if (MODE === 'static') { const { core, table, release } = await localApi(); const [st, b] = core.answer(table, release, path); if (st !== 200) throw new Error(b.error); body = b; }
  else { const r = await fetch(path.replace(/^\//, ''), { credentials: 'same-origin' }); if (r.status === 401) throw new Error('Access token required: open the page once with ?token=\u2026'); if (!r.ok) throw new Error(`${path}: ${r.status}`); body = await r.json(); }
  cache.set(path, body); return body;
}

// ---------- chart ----------
function lineChart(el, { labels, series, min, max, step, h = 190, unit = '' }) {
  const W = el.clientWidth || 640, H = h, p = { l: 36, r: 26, t: 12, b: 22 }, n = labels.length;
  const x = i => p.l + (W - p.l - p.r) * i / Math.max(1, n - 1), y = v => p.t + (H - p.t - p.b) * (1 - (v - min) / (max - min));
  let g = ''; for (let k = min; k <= max + 1e-9; k += step) g += `<line x1="${p.l}" x2="${W - p.r}" y1="${y(k)}" y2="${y(k)}" stroke="#EEF1F5"/><text x="${p.l - 6}" y="${y(k) + 3}" text-anchor="end">${+k.toFixed(1)}${unit}</text>`;
  let lab = ''; labels.forEach((t, i) => { if (W > 520 ? (i % 2 === 1 || i === n - 1) : (i === 0 || i === n - 1)) lab += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${esc(t)}</text>`; });
  let paths = '';
  for (const s of series) {
    let d = '', pen = false; s.values.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i)},${y(v)} `; pen = true; });
    if (series.length === 1 && !s.dash) { const pts = s.values.map((v, i) => v == null ? null : [x(i), y(v)]).filter(Boolean);
      paths += `<defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.color}" stop-opacity=".16"/><stop offset="1" stop-color="${s.color}" stop-opacity="0"/></linearGradient></defs><path d="M${pts[0][0]},${H - p.b} ${pts.map(q => `L${q[0]},${q[1]}`).join(' ')} L${pts.at(-1)[0]},${H - p.b} Z" fill="url(#ga)"/>`; }
    paths += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.w || 2}" stroke-linejoin="round" stroke-linecap="round" ${s.dash ? 'stroke-dasharray="5 4"' : ''}/>`;
    if (s.dots) s.values.forEach((v, i) => { if (v != null) paths += `<circle cx="${x(i)}" cy="${y(v)}" r="${i === n - 1 ? 5 : 3}" fill="${i === n - 1 ? s.color : '#ffffff'}" stroke="${i === n - 1 ? '#ffffff' : s.color}" stroke-width="2"/>`; });
  }
  let hit = ''; labels.forEach((_, i) => hit += `<rect x="${x(i) - 12}" y="${p.t}" width="24" height="${H - p.t - p.b}" fill="transparent" data-i="${i}"/>`);
  el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="${esc(series.map(s => s.name).join(', '))}">${g}${paths}${lab}${hit}</svg>`;
  el.querySelectorAll('rect[data-i]').forEach(r => {
    r.onmousemove = e => { const i = +r.dataset.i; tip.style.display = 'block'; tip.style.left = e.clientX + 12 + 'px'; tip.style.top = e.clientY - 10 + 'px';
      tip.textContent = `${labels[i]} · ` + series.map(s => `${s.name} ${s.values[i] == null ? '\u2014' : fmt(s.values[i], 1)}${unit}`).join(' · '); };
    r.onmouseleave = () => tip.style.display = 'none';
  });
}
const legend = items => `<div class="legend">${items.map(([n, c, dash]) => `<span><i style="border-color:${c};${dash ? 'border-top-style:dashed' : ''}"></i>${esc(n)}</span>`).join('')}</div>`;

// ---------- state ----------
const S = { view: 'overview', pillar: null, month: null, sector: 'water', dec: null, done: new Set(), proj: { q: '', fy: '', measure: '', offset: 0 } };
const draws = [];

// ---------- OVERVIEW ----------
const MSHORT = m => { const d = new Date(m + '-01'); return d.toLocaleString('en-GB', { month: 'short' }) + ' ' + String(d.getFullYear()).slice(2); };
const MLONG = m => { const d = new Date(m + '-01'); return d.toLocaleString('en-GB', { month: 'long', year: 'numeric' }); };
const srcLinks = (ids, S0) => (ids || []).map(id => { const x = S0.get(id); return !x ? '' : x.linkStatus === 'private' || !x.url ? `${esc(x.title)} <span class="src" title="${esc(x.linkNote || '')}">(our copy; City link offline)</span>` : cite({ title: x.title, url: x.url }); }).filter(Boolean).join('<br>');

// "What the data shows": each card is computed from cited records, never typed
function insights(ev, aud, cap, metric) {
  const V = (ent, ser, st = /actual/) => ev.filter(x => x.entityId === ent && x.seriesId === ser && st.test(x.stage)).sort((p, q) => p.fiscalYearEnd - q.fiscalYearEnd);
  const last = a => a.at(-1), first = a => a[0];
  const out = [];
  const el = V('power', 'power-electricity-loss-financial'), elp = V('power', 'power-electricity-loss').filter(x => /note 40/.test(x.locator || ''));
  const elpL = elp.filter(x => x.fiscalYearEnd === last(el)?.fiscalYearEnd)[0];
  if (el.length) out.push({ k: 'Electricity lost in distribution', v: `R${(last(el).value / 1000).toFixed(1)}bn`, t: `in FY${fy(last(el).fiscalYearEnd)}${elpL ? `, ${fmt(elpL.value, 0)}% of the electricity bought` : ''}, through technical losses, theft and unbilled use. Up from R${(first(el).value / 1000).toFixed(1)}bn in FY${fy(first(el).fiscalYearEnd)}.`, c: last(el), tone: 'bad' });
  const nrw = V('water', 'non-revenue-water');
  if (nrw.length) out.push({ k: 'Water that earns nothing', v: `${fmt(last(nrw).value, 1)}%`, t: `of the water Johannesburg Water bought in FY${fy(last(nrw).fiscalYearEnd)} produced no revenue: lost to leaks or not billed.`, c: last(nrw), tone: 'bad' });
  const cc = metric('Cash coverage');
  if (cc) out.push({ k: 'Cash on hand', v: `${fmt(cc.raw, 2)} months`, t: `of operating spending at ${esc(cc.period)}, about ${Math.round(cc.raw * 30)} days. National Treasury's norm is one to three months.`, m: cc, tone: 'bad' });
  const cd = V('city', 'agsa-creditor-payment-days');
  if (cd.length) { const pk = cd.reduce((a, b) => b.value > a.value ? b : a); out.push({ k: 'Time to pay suppliers', v: `${fmt(last(cd).value, 0)} days`, t: `in FY${fy(last(cd).fiscalYearEnd)} against a 30-day legal norm. Better than ${fmt(pk.value, 0)} days in FY${fy(pk.fiscalYearEnd)}, still more than four times the limit.`, c: last(cd), tone: 'bad' }); }
  const dd = V('city', 'agsa-debtor-collection-days'), di = V('city', 'agsa-debt-irrecoverable');
  if (dd.length > 1) out.push({ k: 'Time to collect from customers', v: `${fmt(last(dd).value, 0)} days`, t: `in FY${fy(last(dd).fiscalYearEnd)}, up from ${fmt(dd.at(-2).value, 0)} days a year earlier. AGSA judged ${fmt(last(di)?.value, 0)}% of the City's debtors unlikely to be recovered.`, c: last(dd), tone: 'bad' });
  const pay = V('coj-group', 'group-payables'), ar = V('coj-group', 'agsa-eskom-waterboard-arrears');
  if (pay.length) out.push({ k: 'Current payables', v: `R${(last(pay).value / 1000).toFixed(1)}bn`, t: `in current payables from exchange transactions, group, June ${last(pay).fiscalYearEnd}${ar.length ? `. AGSA put the group's arrears to Eskom and water boards at R${(last(ar).value / 1000).toFixed(1)}bn` : ''}.`, c: last(pay), tone: 'warn' });
  const city = aud.filter(a => a.entityId === 'city').sort((p, q) => p.fiscalYearEnd - q.fiscalYearEnd); const lc = last(city);
  const grp = aud.filter(a => a.entityId === 'coj-group' && lc && a.fiscalYearEnd === lc.fiscalYearEnd)[0];
  if (lc) { let n = 0; for (let i = city.length - 2; i >= 0 && /^Unqualified/.test(city[i].opinion); i--) n++;
    out.push({ k: 'City audit', v: lc.opinion.replace(' with findings', ''), t: `for FY${fy(lc.fiscalYearEnd)}${n ? `: the City's own accounts slipped after ${n} straight years unqualified` : ''}${grp ? `, while the consolidated group was ${grp.opinion.toLowerCase()}` : ''}. Who signs the contract matters.`, c: lc, tone: /^Unqualified/.test(lc.opinion) ? 'warn' : 'bad' }); }
  const ce = cap.filter(x => x.capital && x.capital.fiscalYearEnd === 2026).map(x => ({ ...x, ...x.capital })).sort((a, b) => a.month.localeCompare(b.month));
  if (ce.length) out.push({ k: 'Capital budget spent', v: `${last(ce).pct}%`, t: `of the FY2025/26 group capital budget by ${MLONG(last(ce).month)}: R${fmt(last(ce).ytdRm, 0)}m of R${fmt(last(ce).budgetRm, 0)}m, with ${100 - last(ce).pct}% left unspent at year end.`, c: { citation: { title: last(ce).title, url: last(ce).url, locator: last(ce).locator } }, tone: 'warn' });
  return out;
}

async function viewOverview() {
  const [sc, dec, cap, aud, fd, ev, src, et] = await Promise.all([api('/v1/scores'), api('/v1/decisions'), api('/v1/capital'), api('/v1/audit?limit=1000'), api('/v1/findings?limit=200'), api('/v1/evidence?limit=2000'), api('/v1/sources?limit=1000'), api('/v1/evidence-tests?limit=500')]);
  const tests = et.data;
  const S0 = new Map(src.data.map(x => [x.id, x]));
  const months = sc.data; const L = months.length - 1; S.month ??= months[L].month;
  const cur = months.find(m => m.month === S.month);
  const full = await api(`/v1/scores/${S.month}`);
  const s = cur.index, s0 = months[0].index, dl = s - s0;
  const all = full.pillars.flatMap(p => p.metrics); const metric = n => all.find(m => m.name === n);
  const nSrc = all.filter(m => m.cls === 'sourced').length, nAss = all.filter(m => m.cls === 'assessed').length;
  const vals = months.map(m => m.index), lo = Math.floor(Math.min(...vals) / 2) * 2 - 2, hi = Math.ceil(Math.max(...vals) / 2) * 2 + 2;
  draws.push(() => lineChart($('#ch'), { labels: months.map(m => MSHORT(m.month)), min: lo, max: hi, step: 2, h: 200, series: [{ name: 'Johannesburg', color: '#0B63E5', values: vals, dots: true, w: 2.5 }] }));
  const ins = insights(ev.data, aud.data, cap.data, metric);
  const weakest = [...full.pillars].sort((a, b) => a.score - b.score).slice(0, 2), strongest = [...full.pillars].sort((a, b) => b.score - a.score)[0];
  return `
  <div class="h-row">
   <div class="card"><p class="mname">City of Johannesburg</p><p class="msub">Metropolitan municipality · Gauteng · population 4.8m</p>
     <div class="big num">${s.toFixed(1)}<small> / 100</small></div>
     <div class="band">${band(s / 10)}</div>
     <div class="delta ${dl < -0.05 ? 'down' : dl > 0.05 ? 'up' : 'flat'}">${dl > 0 ? '+' : ''}${dl.toFixed(1)} since ${MLONG(months[0].month)}</div>
     <div class="row" style="margin-top:12px"><label class="f">Month<select id="month">${months.map(m => `<option value="${m.month}" ${m.month === S.month ? 'selected' : ''}>${MLONG(m.month)}</option>`).join('')}</select></label></div>
     <div class="foot">${all.length} metrics, all scored: ${nSrc} from published figures, ${nAss} from document checks. Every metric has a source for every month.</div></div>
   <div class="card"><h3>Social Contract Index <span>${MLONG(months[0].month)} to ${MLONG(months[L].month)} · 0 to 100</span></h3><div id="ch"></div>
     <p class="take">Johannesburg is strongest on <b>${esc(strongest.label)}</b> (${strongest.score.toFixed(1)}/10) and weakest on <b>${esc(weakest[0].label)}</b> (${weakest[0].score.toFixed(1)}) and <b>${esc(weakest[1].label)}</b> (${weakest[1].score.toFixed(1)}). The City is <b>short of cash, slow to pay suppliers and losing a large share of the water and electricity it buys</b>, and its public record is thin: under the strict rule (a test counts only when a public document shows it) the City meets ${tests.filter(t => (t.byMonth?.[S.month] || t).result === 'PASS').length} of ${tests.length} governance document tests in ${MLONG(S.month)}.</p></div>
  </div>
  <div class="card"><h3>What the data shows <span>each figure is computed from a cited record · open the source to check it</span></h3>
   <div class="ins">${ins.map(x => `<div class="in ${x.tone}"><div class="k">${esc(x.k)}</div><div class="v num">${esc(x.v)}</div><div class="t">${x.t}</div><div class="src">${x.c ? `${x.c.fiscalYearEnd ? `FY${fy(x.c.fiscalYearEnd)} · ` : ''}${cite(x.c.citation)}${x.c.locator && !x.c.citation?.locator ? ` · ${esc(x.c.locator)}` : ''}` : x.m ? srcLinks(x.m.sourceIds, S0) : ''}</div></div>`).join('')}</div></div>
  <div class="card"><h3>Governance Pillars <span>${MLONG(S.month)} · score out of 10 · change since ${MSHORT(months[0].month)} · open a pillar to see its metrics</span></h3>
  ${pillarTiles(full, months)}
  <p style="margin:10px 0 0"><button class="btn ghost" data-go="pillars">All ${all.length} metrics by pillar →</button></p></div>
  ${findingsCard('Latest developments', fd.data.filter(f => /^ctx-/.test(f.id)), 'Treasury, City and news reports · July to November 2026')}
  <div class="card"><h3>Infrastructure decisions <span>six calls from the evidence · open one in Bid check to apply it to a package</span></h3>
   <div class="grid2">${dec.data.map(c => `<div class="card decision" style="background:var(--panel2)"><span class="act">${esc(c.action)}</span><span class="ttl">${esc(c.title)}</span><span class="src">${esc(c.owner)}</span><span>${esc(c.case)}</span><span class="src"><b style="color:var(--fg)">Before committing:</b> ${esc(c.gate)}</span>
     <details><summary>Evidence (${c.evidence.filter(e => !e.missing).length})</summary><table><tbody>${c.evidence.map(e => e.missing ? '' : `<tr><td>${esc(e.seriesId.replace(/-/g, ' '))}<div class="src">${esc(e.stage.replace(/_/g, ' '))} · FY${fy(e.fiscalYearEnd)}</div></td><td class="r num">${esc(fmt(e.value))} ${esc(e.unit)}</td><td class="src">${cite(e.citation)}</td></tr>`).join('')}</tbody></table></details>
     <button class="btn ghost" data-dec="${esc(c.id)}" style="align-self:flex-start;margin-top:4px">Open in Bid check →</button></div>`).join('')}</div></div>
  <div class="foot">Scores come from the social-contract.ai monthly workbooks (formulas, not typed values). The index uses the ${all.length} metrics scored from a public source in every month; the Governance Pillars page lists them all, with an evidence grade for each. Each month uses only documents that were public by the end of that month.</div>`;
}


// ---------- GOVERNANCE PILLARS ----------
function pillarTiles(full, months) {
  return `<div class="ticker">${full.pillars.map((p, i) => { const v = p.score, c = v - months[0].pillars[i].score; return `<button class="tick" data-p="${i}" aria-pressed="${S.view === 'pillars' && i === S.pillar}"><span class="l">${esc(p.label)}</span><span class="v"><span class="sc ${cls(v)}">${v.toFixed(1)}</span></span><span class="c ${c < -0.05 ? 'down' : c > 0.05 ? 'up' : 'flat'}">${c > 0 ? '+' : ''}${c.toFixed(1)} · weight ${Math.round(p.weight * 100)}% · ${p.metrics.length} metrics</span></button>`; }).join('')}</div>`;
}
async function viewPillars() {
  const [sc, src] = await Promise.all([api('/v1/scores'), api('/v1/sources?limit=1000')]);
  const S0 = new Map(src.data.map(x => [x.id, x]));
  const months = sc.data; S.month ??= months[months.length - 1].month;
  const full = await api(`/v1/scores/${S.month}`);
  const all = full.pillars.flatMap(p => p.metrics);
  const nSrc = all.filter(m => m.cls === 'sourced').length, nAss = all.filter(m => m.cls === 'assessed').length;
  return `
  <div class="card"><h3>Governance Pillars <span>${MLONG(S.month)} · ${full.pillars.length} pillars · ${all.length} scored metrics · score out of 10 · change since ${MSHORT(months[0].month)}</span></h3>
   <div class="row" style="margin-bottom:12px"><label class="f">Month<select id="month">${months.map(m => `<option value="${m.month}" ${m.month === S.month ? 'selected' : ''}>${MLONG(m.month)}</option>`).join('')}</select></label>
   <span class="src" style="align-self:end">${nSrc} metrics from published figures, ${nAss} from document checks. Every metric has a source in every month.</span></div>
   <p class="src" style="margin:0 0 12px">Evidence grade: <span class="gr gA">A</span> audited statements, Auditor-General or official statistics (${all.filter(m => m.grade === 'A').length}) · <span class="gr gB">B</span> official City or regulator publication, not separately audited (${all.filter(m => m.grade === 'B').length}) · <span class="gr gC">C</span> social-contract.ai document check or third-party model (${all.filter(m => m.grade === 'C').length}). Each month uses only documents public by the end of that month.</p>
   ${pillarTiles(full, months)}</div>
  ${full.pillars.map((P, i) => `<details class="card pfold" id="pillar-${i}" ${S.pillar === i ? 'open' : ''}><summary><span class="pn">${i + 1}</span>${esc(P.label)}<span class="sc ${cls(P.score)}">${P.score.toFixed(1)}</span><span class="src">${P.metrics.length} metrics · weight ${Math.round(P.weight * 100)}%</span></summary>
   <div class="scroll"><table><thead><tr><th>Metric</th><th class="r">Value</th><th class="r">Score /10</th><th>Grade</th><th>As of · entity</th><th>Source</th></tr></thead><tbody>
   ${P.metrics.map(m => `<tr><td>${esc(brand(m.name))}<details><summary>How it was scored</summary><div class="ev">${esc(m.evidence)}</div></details></td><td class="r num">${esc(fmt(m.raw))} <span class="src">${esc(brand(m.unit).replace(/x national average/, '× SA household income'))}</span></td><td class="r"><span class="sc ${cls(m.score)}">${m.score}</span></td><td><span class="gr g${m.grade}" title="${esc(m.gradeNote || '')}">${m.grade || ''}</span></td><td class="src">${esc(m.period)}<br>${esc(m.entity || '')}</td><td class="src">${srcLinks(m.sourceIds, S0)}</td></tr>`).join('')}
   </tbody></table></div></details>`).join('')}
  <div class="card"><h3>Governance Pillars by month <span>score out of 10 · index out of 100</span></h3><div class="scroll"><table><thead><tr><th>Pillar</th>${months.map(m => `<th class="r">${MSHORT(m.month)}</th>`).join('')}</tr></thead><tbody>
     ${full.pillars.map((p, i) => `<tr><td>${esc(p.label)}</td>${months.map(m => `<td class="r"><span class="sc ${cls(m.pillars[i].score)}">${m.pillars[i].score.toFixed(1)}</span></td>`).join('')}</tr>`).join('')}
     <tr><td><b>Index</b></td>${months.map(m => `<td class="r num"><b>${m.index.toFixed(1)}</b></td>`).join('')}</tr></tbody></table></div></div>
  <div class="foot">The social-contract.ai framework has 80 metrics across the eight Governance Pillars. The index uses the ${all.length} that are scored from a public source in every month, with pillar weights rebalanced to match. Three are not yet scored and are left out of the index: Functional ward committees (Transparency &amp; Accountability; the first public figure is from February 2026), and Investor competitiveness and Ease of doing business (Economic Competitiveness; our business survey has not yet been run).</div>`;
}

// ---------- SECTORS ----------
const SECT = { water: ['Water & sanitation', ['water']], power: ['Electricity & grid', ['power']], roads: ['Roads & stormwater', ['jra']], transport: ['Transport & waste', ['metrobus', 'rea-vaya', 'pikitup', 'jda']] };
async function viewSectors() {
  const [title, ents] = SECT[S.sector];
  const [ev, aud, en, fd] = await Promise.all([api('/v1/evidence?limit=2000'), api('/v1/audit?limit=1000'), api('/v1/entities'), api('/v1/findings?limit=200')]);
  const name = id => en.data.find(e => e.id === id)?.name ?? id;
  const rows = ev.data.filter(e => ents.includes(e.entityId));
  const by = {}; for (const e of rows) (by[e.seriesId] ??= []).push(e);
  const series = Object.entries(by).sort((a, b) => b[1].length - a[1].length);
  const yrs = [2022, 2023, 2024, 2025, 2026];
  const PAL = ['#0B63E5', '#E5A23C', '#11845B', '#C8261C', '#7C5CD6'];
  series.slice(0, 6).forEach(([sid, list], k) => {
    const u = list[0].unit; const st = [...new Set(list.filter(x => x.unit === u).map(x => x.stage))].filter(s => new Set(list.filter(x => x.stage === s && x.unit === u).map(x => x.fiscalYearEnd)).size >= 2);
    if (!st.length) return;
    const vals = list.filter(x => x.unit === u).map(x => x.value); const mn = Math.min(0, ...vals);
    const raw = (Math.max(...vals) - mn) / 4 || 1, mag = 10 ** Math.floor(Math.log10(raw)), stepv = [1, 2, 2.5, 5, 10].map(f => f * mag).find(f => f >= raw);
    const top = mn + Math.ceil((Math.max(...vals) - mn) / stepv) * stepv;
    draws.push(() => lineChart($(`#sx${k}`), { labels: yrs.map(fy), h: 150, min: mn, max: top, step: stepv, series: st.map((s, i) => ({ name: s.replace(/_/g, ' '), color: PAL[i % 5], dots: true, values: yrs.map(y => list.find(x => x.stage === s && x.fiscalYearEnd === y && x.unit === u)?.value ?? null) })) }));
  });
  return `<div class="card"><h3>Sector desk · ${esc(title)} <span>${rows.length} sourced observations · plan, budget and delivery stages</span></h3>
   <div class="sub">${Object.entries(SECT).map(([k, [t]]) => `<button class="tab" data-sec="${k}" aria-selected="${k === S.sector}">${esc(t)}</button>`).join('')}</div></div>
  ${findingsCard(`${title} · findings`, fd.data.filter(f => ents.includes(f.entityId)))}
  <div class="grid2">${series.map(([sid, list], k) => {
    const u = list[0].unit;
    const st = k < 6 ? [...new Set(list.filter(x => x.unit === u).map(x => x.stage))].filter(s => new Set(list.filter(x => x.stage === s && x.unit === u).map(x => x.fiscalYearEnd)).size >= 2) : [];
    return `<div class="card"><h3>${esc(sid.replace(/-/g, ' '))} <span>${esc(name(list[0].entityId))} · ${esc(u)}</span></h3>
     ${st.length ? legend(st.map((s, i) => [s.replace(/_/g, ' '), PAL[i % 5]])) + `<div id="sx${k}"></div>` : ''}
     <table><thead><tr><th>FY</th><th>Stage</th><th class="r">Value</th><th>Source</th></tr></thead><tbody>${list.sort((a, b) => a.fiscalYearEnd - b.fiscalYearEnd).map(x => `<tr><td class="num">${fy(x.fiscalYearEnd)}</td><td class="src">${esc(x.stage.replace(/_/g, ' '))}</td><td class="r num">${esc(fmt(x.value))} <span class="src">${esc(x.unit)}</span></td><td class="src">${cite(x.citation)}</td></tr>`).join('')}</tbody></table></div>`; }).join('') || '<div class="card">No observations in this release.</div>'}</div>
  <div class="card"><h3>Counterparty audit outcomes <span>AGSA · City, group and sector entities</span></h3><table><thead><tr><th>Entity</th><th>FY</th><th>Opinion</th><th>Source</th></tr></thead><tbody>
  ${aud.data.filter(a => ents.includes(a.entityId) || ['city', 'coj-group'].includes(a.entityId)).sort((a, b) => a.entityId.localeCompare(b.entityId) || b.fiscalYearEnd - a.fiscalYearEnd).map(a => `<tr><td>${esc(name(a.entityId))}</td><td class="num">${fy(a.fiscalYearEnd)}</td><td><span class="sc ${/no findings/.test(a.opinion) ? 's-hi' : /^Unqualified/.test(a.opinion) ? 's-mid' : 's-lo'}" style="font-weight:500">${esc(a.opinion)}</span></td><td class="src">${cite(a.citation)}</td></tr>`).join('')}</tbody></table></div>`;
}

// ---------- PROJECTS ----------
async function viewProjects() {
  const s = await api('/v1/projects/summary');
  const P = S.proj; const qs = new URLSearchParams({ limit: 40, offset: P.offset }); for (const k of ['q', 'measure']) if (P[k]) qs.set(k, P[k]);
  const list = await api(`/v1/projects?${qs}`);
  const money = v => Math.abs(v) >= 1e6 ? `R${fmt(v / 1e6, 1)}m` : Math.abs(v) >= 1e3 ? `R${fmt(v / 1e3, 0)}k` : `R${fmt(v, 0)}`;
  const figs = r => { const b = r.approvedBudget ?? r.budget; const out = [];
    if (b != null) out.push(`<span class="pf"><i>${r.approvedBudget != null ? 'Approved' : 'Budget'}</i>${money(b)}</span>`);
    if (r.adjustment != null && r.approvedBudget != null) { const adj = r.approvedBudget + r.adjustment; out.push(adj === 0 ? `<span class="pf"><i>Adjustment</i><em class="cut">cut to R0</em></span>` : `<span class="pf"><i>Adjusted to</i>${money(adj)}</span>`); }
    if (r.actual != null) out.push(`<span class="pf"><i>Spent</i>${money(r.actual)}${b ? ` <em>${Math.round(100 * r.actual / b)}%</em>` : ''}</span>`);
    return out.join(''); };
  const maxR = Math.max(...s.rows.map(r => r.records));
  return `<div class="kpis"><div class="kpi"><div class="l">Projects in the register</div><div class="v">${s.records.toLocaleString('en-ZA')}</div><div class="n">${esc(s.period)}</div></div>
   ${s.rows.map(r => `<div class="kpi"><div class="l">${esc(r.measure)}</div><div class="v">${r.records.toLocaleString('en-ZA')}</div><div class="n">${r.citations.map(c => cite(c)).join(' · ')}</div></div>`).join('')}</div>
  <div class="card"><h3>Capital project register <span>${esc(s.period)} · documents published in the last 12 months</span></h3>
   <form class="row" id="pf"><label class="f">Project or code<input type="search" id="pq" value="${esc(P.q)}" placeholder="e.g. reservoir, 31283"></label>
    <label class="f">Document<select id="pm"><option value="">All documents</option>${s.rows.map(r => `<option ${r.measure === P.measure ? 'selected' : ''}>${esc(r.measure)}</option>`).join('')}</select></label>
    <button class="btn" type="submit">Search</button><span class="src" style="align-self:center">${list.count.toLocaleString('en-ZA')} matching projects</span></form>
   <div class="scroll"><table><thead><tr><th>Project</th><th>Owner</th><th>Figures</th><th>Source</th></tr></thead><tbody>
   ${list.data.map(r => `<tr><td><b style="font-weight:500">${esc(r.name)}</b>${r.code ? `<div class="src">Project ${esc(r.code)}</div>` : ''}</td><td class="src">${esc(r.owner)}</td><td>${figs(r)}</td><td class="src">${cite(r.citation)}</td></tr>`).join('')}</tbody></table></div>
   <div class="row" style="margin-top:12px">${P.offset > 0 ? '<button class="btn ghost" id="pprev">← Previous</button>' : ''}${P.offset + 40 < list.count ? '<button class="btn ghost" id="pnext">Next 40 →</button>' : ''}<span class="src">Showing ${list.count ? P.offset + 1 : 0}\u2013${Math.min(P.offset + 40, list.count)} of ${list.count.toLocaleString('en-ZA')}</span></div>
   <p class="foot">${esc(s.note)}</p></div>`;
}

// ---------- CAPITAL ----------
async function viewCapital() {
  const c = await api('/v1/capital');
  const rows = c.data.filter(x => x.capital).map(x => ({ ...x, ...x.capital })).sort((a, b) => a.month.localeCompare(b.month));
  const fys = [...new Set(rows.map(r => r.fiscalYearEnd))].sort();
  const COL = { 2024: '#A7B3C4', 2025: '#11845B', 2026: '#0B63E5', 2027: '#E5A23C' };
  const MON = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
  const per = m => { const mo = +m.slice(5); return mo >= 7 ? mo - 7 : mo + 5; };       // July = period 0
  draws.push(() => lineChart($('#cap'), { labels: MON, min: 0, max: 100, step: 25, unit: '%',
    series: fys.map(f => ({ name: `FY${fy(f)}`, color: COL[f] || '#7C5CD6', dots: true, dash: f < 2026, w: f < 2026 ? 1.5 : 2, values: MON.map((_, i) => rows.find(r => r.fiscalYearEnd === f && per(r.month) === i)?.pct ?? null) })) }));
  const last = rows.filter(r => r.fiscalYearEnd === 2026).at(-1);
  const prior = rows.find(r => r.fiscalYearEnd === 2025 && per(r.month) === per(last.month));
  const loc = r => r.locator || (r.page ? `p. ${r.page}` : '');
  return `<div class="h-row"><div class="card"><h3>Group capital · FY${fy(2026)}</h3><div class="big num">${last.pct}<small>% spent</small></div><div class="delta flat">R${fmt(last.ytdRm, 0)}m of R${fmt(last.budgetRm, 0)}m by ${MLONG(last.month)}${prior ? ` · FY${fy(2025)} at the same point: ${prior.pct}%` : ''}</div><div class="foot">${cite({ title: last.title, url: last.url, locator: loc(last) })}</div></div>
   <div class="card"><h3>Year-to-date capital spent <span>% of budget · by month of the financial year</span></h3>${legend(fys.map(f => [`FY${fy(f)}`, COL[f] || '#7C5CD6', f < 2026]))}<div id="cap"></div><p class="foot">FY2023/24: National Treasury monthly actuals (Municipal Money). FY2024/25 and FY2025/26: National Treasury quarterly Section 71 tables (preliminary monthly actuals); the FY2024/25 year-end point uses the audited total in the City's annual report, because Treasury's preliminary June 2025 figure booked R3.7bn in one month. The City's own Section 71 reports agree where both exist (Aug 2025 R372m, Jan 2026 R2,297m, Feb 2026 R2,574m). Latest published month: ${esc(MLONG(rows.at(-1).month))}.</p></div></div>
  <div class="card"><h3>Capital register <span>${rows.length} months, July 2023 to ${esc(MLONG(rows.at(-1).month))}, no month missing</span></h3><table><thead><tr><th>Month</th><th>FY</th><th class="r">Budget Rm</th><th class="r">YTD Rm</th><th class="r">Spent</th><th>Basis</th><th>Source</th></tr></thead><tbody>
  ${[...rows].reverse().map(r => `<tr><td class="num">${esc(r.month)}</td><td class="num">${fy(r.fiscalYearEnd)}</td><td class="r num">${fmt(r.budgetRm, 0)}</td><td class="r num">${fmt(r.ytdRm, 0)}</td><td class="r"><span class="sc ${r.pct >= 70 ? 's-hi' : r.pct >= 40 ? 's-mid' : 's-lo'}">${r.pct}%</span></td><td class="src">${esc(r.basis)}</td><td class="src">${cite({ title: r.title, url: r.url, locator: loc(r) })}</td></tr>`).join('')}</tbody></table></div>`;
}

// ---------- findings (AGSA, AFS, Treasury, news) ----------
const SEV = { high: 's-lo', medium: 's-mid', low: 's-hi' };
const findingsCard = (title, list, sub = '') => !list.length ? '' : `<div class="card"><h3>${esc(title)} <span>${esc(sub || `${list.length} findings · each with its source`)}</span></h3><ul class="list">${list.map(f =>
  `<li class="${f.severity === 'high' ? 'bad' : ''}"><span class="basis" style="margin-right:6px">${esc(f.theme)}</span>${esc(f.text)}<span class="src">FY${fy(f.fiscalYearEnd)} · ${cite(f.citation)}</span></li>`).join('')}</ul></div>`;

// ---------- AUDIT ----------
async function viewAudit() {
  const [a, en, fd, ev] = await Promise.all([api('/v1/audit?limit=1000'), api('/v1/entities'), api('/v1/findings?limit=200'), api('/v1/evidence?limit=2000')]);
  const years = [...new Set(a.data.map(x => x.fiscalYearEnd))].sort().slice(-3);
  const order = ['coj-group', 'city', 'water', 'power', 'jra', 'pikitup', 'metrobus', 'jda', 'joshco', 'jpc', 'parks', 'market', 'mtc', 'theatres', 'tourism'];
  const ids = [...new Set(a.data.map(x => x.entityId))].sort((p, q) => order.indexOf(p) - order.indexOf(q));
  const name = id => en.data.find(e => e.id === id)?.name ?? id;
  const c = o => /no findings/.test(o) ? 's-hi' : /^Unqualified/.test(o) ? 's-mid' : 's-lo';
  const ab = o => /no findings/.test(o) ? 'Clean' : /^Unqualified/.test(o) ? 'Findings' : /^Qualified/.test(o) ? 'Qualified' : o.split(' ')[0];
  const latest = id => a.data.filter(x => x.entityId === id).sort((p, q) => q.fiscalYearEnd - p.fiscalYearEnd)[0];
  const fh = (id, s) => ev.data.filter(x => x.entityId === id && x.seriesId === s).sort((p, q) => q.fiscalYearEnd - p.fiscalYearEnd)[0];
  const FH = [['agsa-creditor-payment-days', 'Creditor days'], ['agsa-debtor-collection-days', 'Debtor days'], ['agsa-debt-irrecoverable', 'Debt irrecoverable'], ['agsa-senior-management-vacancy-rate', 'Senior vacancy'], ['agsa-findings-areas', 'Finding areas']];
  return `<div class="card"><h3>AGSA audit outcomes by legal entity <span>${ids.length} auditees · last three audit cycles, ${fy(years[0])} to ${fy(years.at(-1))} · Clean = unqualified, no findings · Findings = unqualified with findings · Qualified = qualified with findings</span></h3><div class="scroll"><table><thead><tr><th>Entity</th>${years.map(y => `<th class="r">${fy(y)}</th>`).join('')}<th>Latest source</th></tr></thead><tbody>
  ${ids.map(id => { const L = latest(id); return `<tr><td>${esc(name(id))}</td>${years.map(y => { const r = a.data.find(x => x.entityId === id && x.fiscalYearEnd === y);
    return `<td class="r">${r ? `<span class="sc ${c(r.opinion)}" title="${esc(r.opinion)}">${ab(r.opinion)}</span>${r.corroboration ? '<span class="src" title="Confirmed by a second AGSA source"> ✓</span>' : ''}` : '<span class="src">\u2014</span>'}</td>`; }).join('')}
    <td class="src">${cite(L?.citation)}</td></tr>`; }).join('')}</tbody></table></div>
  <p class="foot">The City's own accounts regressed to qualified in 2024/25 while the consolidated group stayed unqualified with findings: the legal counterparty matters. ✓ = the AGSA annexure and the AGSA online profile agree.</p></div>
  <div class="card"><h3>Financial health per auditee · latest AGSA profile <span>days · % · counts as captured by AGSA</span></h3><div class="scroll"><table><thead><tr><th>Entity</th>${FH.map(([, l]) => `<th class="r">${l}</th>`).join('')}</tr></thead><tbody>
  ${ids.filter(id => FH.every(([s]) => fh(id, s))).map(id => `<tr><td>${esc(name(id))}</td>${FH.map(([s]) => { const x = fh(id, s); return `<td class="r num" title="${x ? esc(`FY${fy(x.fiscalYearEnd)} · ${x.citation?.title ?? ''} · ${x.locator}${x.note ? ' · ' + x.note : ''}`) : ''}">${x ? `${fmt(x.value, 1)}${x.unit === '%' ? '%' : ''}` : '<span class="src">\u2014</span>'}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>
  <p class="foot">Hover a figure for its year and source. Auditees for which AGSA published the full set of these indicators.</p></div>
  ${findingsCard('What the auditors and the accounts say', fd.data.filter(f => /^(scopa|afs)/.test(f.id)))}`;
}

// ---------- DILIGENCE ----------
const CHECKS = ['Tender or project code and current scope', 'Legal counterparty and delegated signing authority', 'Approved project budget, funding source and dated cash release', 'Procurement stage and package-specific approvals', 'Invoice certification, payment milestones and recourse', 'Site access, utilities and delivery dependencies'];
async function viewDiligence() {
  const [dec, fd] = await Promise.all([api('/v1/decisions'), api('/v1/findings?limit=200')]); S.dec ??= dec.data[0].id; const c = dec.data.find(x => x.id === S.dec);
  const rel = fd.data.filter(f => f.entityId === c.entity || ['city', 'coj-group'].includes(f.entityId) && /Contractor payment|Finance|Project delivery|Procurement/.test(f.theme));
  return `<div class="h-row"><div class="card"><h3>Bid / project review</h3>
    <label class="f">Project or bid reference<input type="text" id="dref" value="${esc(S.ref || '')}"></label>
    <label class="f" style="margin-top:8px">Sector<select id="dsec">${dec.data.map(x => `<option value="${esc(x.id)}" ${x.id === S.dec ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select></label>
    <div style="margin-top:10px">${CHECKS.map((t, i) => `<label class="check"><input type="checkbox" data-i="${i}" ${S.done.has(i) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</div>
    <div class="big num" style="font-size:32px;margin-top:10px" id="dcount">${CHECKS.length - S.done.size}<small> of ${CHECKS.length} checks open</small></div>
    <p class="foot">Tick a check only after reviewing the project-level document. Nothing is saved or sent.</p></div>
   <div class="card decision"><span class="act">${esc(c.action)}</span><span class="ttl">${esc(c.title)}</span><span class="src">${esc(c.owner)}</span><p class="take" style="margin:4px 0">${esc(c.case)}</p><span class="src"><b style="color:var(--fg)">Before committing:</b> ${esc(c.gate)}</span>
    <table style="margin-top:8px"><thead><tr><th>Measure</th><th>FY</th><th class="r">Value</th><th>Source</th></tr></thead><tbody>${c.evidence.map(e => e.missing ? '' : `<tr><td>${esc(e.seriesId.replace(/-/g, ' '))}<div class="src">${esc(e.stage.replace(/_/g, ' '))}</div></td><td class="num">${fy(e.fiscalYearEnd)}</td><td class="r num">${esc(fmt(e.value))} ${esc(e.unit)}</td><td class="src">${cite(e.citation)}</td></tr>`).join('')}</tbody></table></div></div>
  ${findingsCard('Red flags for this package', rel, `${rel.length} findings on the counterparty and the City · AGSA, audited AFS, Treasury`)}`;
}

// ---------- SOURCES ----------
async function viewSources() {
  const sc = await api('/v1/scores');
  const [s, g, t, ...M] = await Promise.all([api('/v1/sources?limit=1000'), api('/v1/gaps'), api('/v1/evidence-tests?limit=500'), ...sc.data.map(m => api('/v1/scores/' + m.month))]);
  const S0 = new Map(s.data.map(x => [x.id, x]));
  const ls = {}; for (const x of s.data) { const k = x.linkStatus || 'live'; ls[k] = (ls[k] || 0) + 1; }
  const LS = { live: 'Live link', migrated: 'Moved to new City site', archived: 'Internet Archive copy', public: 'Public copy elsewhere', offline: 'Offline, no copy', private: 'social-contract.ai file' };
  const CL = { hard: 'Not published', not_yet: 'Not yet published', verifier: 'Awaiting sign-off', next_pass: 'Next research pass', private: 'Our own files' };
  const last = M.at(-1); const rows = last.pillars.flatMap(p => p.metrics.map(m => ({ p: p.label, row: m.row, name: m.name, ids: m.sourceIds })));
  const cell = (mo, p, row) => mo.pillars.find(x => x.label === p).metrics.find(x => x.row === row);
  let filled = 0; const total = rows.length * M.length;
  const grid = rows.map(r => `<tr><td class="src">${esc(r.p)}</td><td>${esc(brand(r.name))}</td>${M.map(mo => { const c = cell(mo, r.p, r.row); const ok = c && ['sourced', 'assessed'].includes(c.cls) && (c.sourceIds || []).length; filled += !!ok;
    return `<td class="r" title="${c ? esc(`${MLONG(mo.month)} · ${fmt(c.raw)} ${c.unit ?? ''} · score ${c.score} · period ${c.period}`) : ''}">${ok ? `<span class="dot ok"></span>` : '<span class="dot no"></span>'}</td>`; }).join('')}</tr>`).join('');
  const used = new Set(rows.flatMap(r => r.ids || []));
  const strict = last.pillars.flatMap(p => p.metrics).filter(m => m.strictAssessment);
  return `<div class="kpis"><div class="kpi"><div class="l">Index readings sourced</div><div class="v">${filled} / ${total}</div><div class="n">${rows.length} metrics × ${M.length} months</div></div>
    <div class="kpi"><div class="l">Months covered</div><div class="v">${M.length}</div><div class="n">${MLONG(M[0].month)} to ${MLONG(last.month)}</div></div>
    <div class="kpi"><div class="l">Documents behind the index</div><div class="v">${used.size}</div><div class="n">${[...used].filter(i => S0.get(i)?.url && S0.get(i)?.linkStatus !== 'private').length} public links · ${[...used].filter(i => !S0.get(i)?.url || S0.get(i)?.linkStatus === 'private').length} City reports now offline (our copies)</div></div>
    <div class="kpi"><div class="l">Documents in the register</div><div class="v">${s.count}</div><div class="n">AGSA, Treasury, City, entities, news</div></div></div>
  <div class="card"><h3>Coverage by month <span>every index metric, every month · hover a dot for the value and period · green = scored with a cited source</span></h3><div class="scroll grid13"><table><thead><tr><th>Pillar</th><th>Metric</th>${M.map(m => `<th class="r">${MSHORT(m.month)}</th>`).join('')}</tr></thead><tbody>${grid}</tbody></table></div>
   <p class="foot">Annual figures (audits, annual reports, census) carry the latest published year into each month until the next one appears, so a month's value is what was publicly known that month.</p></div>
  <details class="card fold"><summary>Where each index metric comes from <span class="src">${rows.length} metrics · ${used.size} documents</span></summary><div class="scroll" style="margin-top:10px"><table><thead><tr><th>Pillar</th><th>Metric</th><th>Sources</th></tr></thead><tbody>
  ${rows.map(r => `<tr><td class="src">${esc(r.p)}</td><td>${esc(brand(r.name))}</td><td class="src">${srcLinks(r.ids, S0)}</td></tr>`).join('')}</tbody></table></div></details>
  <details class="card fold"><summary>Full source register <span class="src">${s.count} documents · ${Object.entries(ls).map(([k, v]) => `${esc(LS[k] || k)} ${v}`).join(' · ')}</span></summary><div class="scroll" style="margin-top:10px"><table><thead><tr><th>Source</th><th>Kind</th><th>Link</th><th>Retrieved</th></tr></thead><tbody>
  ${s.data.map(x => `<tr><td>${cite({ title: x.title, url: x.url })}</td><td class="src">${esc(x.kind)}</td><td class="src" title="${esc(x.linkNote || '')}">${esc(LS[x.linkStatus || 'live'])}</td><td class="num src">${esc(x.retrievedOn)}</td></tr>`).join('')}</tbody></table></div>
  <p class="foot">The City relaunched joburg.org.za in November 2026 and its old document links stopped working; affected sources point to the new City library, an Internet Archive copy or a public copy elsewhere.</p></details>
  <details class="card fold"><summary>Beyond the index: what the public record does not hold <span class="src">${g.data.length} items</span></summary><div class="scroll" style="margin-top:10px"><table><thead><tr><th>Area</th><th>Status</th><th>Item</th><th>Next step</th></tr></thead><tbody>
  ${g.data.map(x => `<tr><td class="src">${esc(x.area)}</td><td class="src">${esc(CL[x.cls] || x.cls)}</td><td>${esc(x.text)}</td><td class="src">${esc(x.nextStep)}</td></tr>`).join('')}</tbody></table></div>
  <p class="foot">Every index reading above is scored and cited. These items record where the public record is thin (for example a figure the City quotes from a commercial model) or a document has not been published, so a reader knows the limits.</p></details>
  <details class="card fold"><summary>Strict evidence tests <span class="src">${strict.length} metrics · applied 2 Dec 2026</span></summary><div class="scroll" style="margin-top:10px"><table><thead><tr><th>Metric</th><th class="r">Earlier relaxed basis</th><th class="r">Strict, latest month</th><th class="r">Contradicted</th><th class="r">Not public</th></tr></thead><tbody>
  ${strict.map(m => `<tr><td>${esc(brand(m.name))}</td><td class="r num">${m.strictAssessment.relaxedRaw}/10</td><td class="r num"><b>${m.raw}/10</b></td><td class="r num">${m.strictAssessment.contradicted}</td><td class="r num">${m.strictAssessment.notPublic}</td></tr>`).join('')}</tbody></table></div>
  <p class="foot">A test passes only when a document public by the end of the month shows it. ${esc(g.data.find(x => x.id === 'idx-strict')?.text || '')} For October 2025 to January 2026 the tests were re-checked against the 2023/24 annual report and financial statements, the editions public then. Every test, month by month, with source and page: /v1/evidence-tests.</p></details>`;
}

// ---------- render ----------
const VIEWS = { overview: viewOverview, pillars: viewPillars, sectors: viewSectors, projects: viewProjects, capital: viewCapital, audit: viewAudit, diligence: viewDiligence, sources: viewSources };
async function render() {
  const main = $('#main'); draws.length = 0;
  document.querySelectorAll('#tabs .tab').forEach(t => t.setAttribute('aria-selected', t.dataset.v === S.view));
  try { main.innerHTML = await VIEWS[S.view](); draws.forEach(f => f()); wire(); }
  catch (e) { main.innerHTML = `<div class="banner">Could not load: ${esc(e.message)}</div>`; }
  chips();
}
function wire() {
  const mo = $('#month'); if (mo) mo.onchange = () => { S.month = mo.value; render(); };
  document.querySelectorAll('.tick').forEach(b => b.onclick = () => { S.pillar = +b.dataset.p; if (S.view !== 'pillars') go('pillars'); else render(); setTimeout(() => document.getElementById('pillar-' + S.pillar)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 250); });
  document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
  document.querySelectorAll('[data-sec]').forEach(b => b.onclick = () => { S.sector = b.dataset.sec; render(); });
  document.querySelectorAll('[data-dec]').forEach(b => b.onclick = () => { S.dec = b.dataset.dec; S.done.clear(); go('diligence'); });
  const pf = $('#pf'); if (pf) pf.onsubmit = e => { e.preventDefault(); Object.assign(S.proj, { q: $('#pq').value.trim(), measure: $('#pm').value, offset: 0 }); render(); };
  if ($('#pnext')) $('#pnext').onclick = () => { S.proj.offset += 40; render(); };
  if ($('#pprev')) $('#pprev').onclick = () => { S.proj.offset = Math.max(0, S.proj.offset - 40); render(); };
  if ($('#dref')) $('#dref').oninput = e => { S.ref = e.target.value; };
  if ($('#dsec')) $('#dsec').onchange = e => { S.dec = e.target.value; S.done.clear(); render(); };
  document.querySelectorAll('input[data-i]').forEach(cb => cb.onchange = () => { cb.checked ? S.done.add(+cb.dataset.i) : S.done.delete(+cb.dataset.i); $('#dcount').innerHTML = `${CHECKS.length - S.done.size}<small> of ${CHECKS.length} checks open</small>`; });
}
function go(v) { S.view = v; try { history.replaceState(null, '', '#' + v); } catch {} render(); window.scrollTo(0, 0); }
document.querySelectorAll('#tabs .tab').forEach(t => t.onclick = () => go(t.dataset.v));
addEventListener('hashchange', () => { const v = location.hash.slice(1); if (VIEWS[v] && v !== S.view) { S.view = v; render(); } });
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => draws.forEach(f => f()), 150); });

// ---------- Agent ----------
const CH = {
  pillars: ['Why is Audit Outcomes the weakest pillar?', 'Which metrics pull Financial Management down?', 'Which pillar improved most this year?', 'What would lift Economic Competitiveness?'],
  overview: ['Can the City pay a contractor on time?', 'Why did the City\'s audit slip to qualified?', 'How much electricity and water is lost?', 'Which pillar improved most this year?'],
  sectors: ['How bad are Johannesburg Water\'s losses?', 'Did JRA hit its resurfacing targets?', 'What are City Power\'s electricity losses?'],
  projects: ['Which stormwater projects are budgeted for 2025/26?', 'Show the biggest JRA projects.', 'What changed in the 2025/26 adjustment budget?'],
  capital: ['How much of the capital budget was spent in 2025/26?', 'Is capital execution improving?', 'Which entities underspend?'],
  audit: ['Which entities had clean audits in 2024/25?', 'Why do the City and group opinions differ?', 'What is the water maintenance material irregularity?'],
  diligence: ['What should we verify before bidding on water work?', 'What are the payment risks with City Power?', 'Who is the legal counterparty for a JRA package?'],
  sources: ['Where does the cash coverage figure come from?', 'What is the most recent source?', 'Which documents back the audit pillar?'] };
function chips() { const c = $('#chips'); c.innerHTML = (CH[S.view] || CH.overview).map(q => `<button class="chip" type="button">${esc(q)}</button>`).join(''); c.querySelectorAll('.chip').forEach(b => b.onclick = () => ask(b.textContent)); }
const log = $('#log');
function add(role, text) { log.hidden = false; const d = document.createElement('div'); d.className = 'msg ' + (role === 'user' ? 'u' : 'a'); d.textContent = text; log.appendChild(d); log.scrollTop = log.scrollHeight; return d; }
let samp = null, busy = false, hist = [];
(async () => { try { samp = await window.claude?.use?.('sample'); } catch { samp = null; } })();

async function brief() {
  const [sc, dec, cap, fd] = await Promise.all([api('/v1/scores'), api('/v1/decisions'), api('/v1/capital'), api('/v1/findings?limit=200')]);
  const last = sc.data.at(-1); const lc = await api('/v1/coverage-summary');
  return `INDEX (Social Contract Index, 0-100, computed from scored metrics only): monthly ${sc.data.map(m => `${m.month} ${m.index.toFixed(1)}`).join('; ')}.
PILLARS ${last.month} (score/10, weight): ${last.pillars.map(p => `${p.label} ${p.score.toFixed(2)} (${Math.round(p.weight * 100)}%)`).join('; ')}.
BASIS ${last.month}: ${lc.total} metrics, all scored: ${lc.sourced} from published figures, ${lc.assessed} from document checks. Three metrics are left out because no public source covers every month: two business surveys and ward-committee functionality.
CAPITAL (Section 71, % of group capital budget spent YTD): ${cap.data.filter(x => x.capital).map(x => `${x.month} FY${fy(x.capital.fiscalYearEnd)} ${x.capital.pct}% [${x.title}${x.capital.page ? ' p.' + x.capital.page : ''}]`).join('; ')}.
FINDINGS: ${fd.data.map(f => `[${f.theme}, ${f.entityId}, FY${fy(f.fiscalYearEnd)}] ${f.text} (${f.citation?.title ?? f.sourceId}, ${f.locator})`).join(' | ')}
DECISIONS: ${dec.data.map(c => `${c.title} (${c.owner}): ${c.action}. ${c.case} Gate: ${c.gate}`).join(' | ')}`;
}
const TOOLS = () => [
  { name: 'search_evidence', description: 'Keyword search over cited Johannesburg records: entity evidence (targets, budgets, actuals by fiscal year), AGSA audit outcomes and financial-health fields, audited AFS figures, AGSA and Treasury findings, index metrics with their evidence, and the project register. Returns records with source title, URL and page/cell locator. Use short keyword queries; call several times with different words if needed.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' }, kind: { type: 'string', enum: ['evidence', 'audit', 'metric', 'project', 'finding'] } }, required: ['query'] },
    execute: async ({ query, kind }) => { const r = await api(`/v1/search?q=${encodeURIComponent(query)}&limit=12${kind ? '&kind=' + kind : ''}`); return r.data.map(x => { const { citation: c, evidence, ...rest } = x; return { ...rest, evidence: evidence ? String(evidence).slice(0, 300) : undefined, source: c ? `${c.title}${c.locator ? ' · ' + c.locator : ''}` : null }; }); } },
  { name: 'get_pillar', description: 'All metrics of one index pillar for a month (YYYY-MM, 2025-10 to 2026-10): value, unit, score /10, basis (sourced = published figure, assessed = document check), period, evidence and source.',
    inputSchema: { type: 'object', properties: { pillar: { type: 'string', enum: ['audit-outcomes', 'procurement-scm', 'financial-management', 'administrative-capacity', 'transparency-accountability', 'service-delivery', 'economic-competitiveness', 'livability-equity'] }, month: { type: 'string' } }, required: ['pillar'] },
    execute: async ({ pillar, month }) => { const m = await api(`/v1/scores/${month || '2026-10'}`); const p = m.pillars.find(x => x.id === pillar); if (!p) throw new Error('unknown pillar'); return { pillar: p.label, score: p.score, metrics: p.metrics.map(x => ({ name: brand(x.name), value: x.raw, unit: x.unit, score: x.score, basis: x.cls, period: x.period, evidence: String(x.evidence).slice(0, 260), source: `${m.file} ${x.locator}` })) }; } },
];
async function ask(q) {
  q = (q || '').trim(); if (!q || busy) return;
  add('user', q); $('#q').value = '';
  const out = add('a', '\u2026');
  if (!samp) { try { samp = await window.claude?.use?.('sample'); } catch {} }
  if (!samp) { // no model here: answer with cited records only
    try { const r = await api(`/v1/search?q=${encodeURIComponent(q)}&limit=6`);
      out.textContent = r.data.length ? 'Closest cited records:' : 'No cited records match. Try other words.';
      for (const x of r.data) { const s = document.createElement('span'); s.className = 'hit'; s.innerHTML = `• ${esc(x.entity || x.pillar || x.name || '')} ${esc((x.series || x.metric || x.measure || '').replace?.(/-/g, ' ') || '')} ${x.fiscalYearEnd ? 'FY' + fy(x.fiscalYearEnd) : ''}: <b>${esc(fmt(x.value ?? x.raw ?? x.opinion ?? x.approvedBudget ?? x.budget))} ${esc(x.unit || '')}</b><br><span class="src">${cite(x.citation)}</span>`; out.appendChild(s); }
    } catch (e) { out.textContent = 'Search is not available just now.'; }
    return;
  }
  busy = true; $('#send').disabled = true;
  try {
    const sys = `You are the social-contract.ai Agent for the City of Johannesburg, briefing a business leader on infrastructure work and municipal counterparty risk. Be assertive, direct and informative: lead with the answer, use numbers, no hedging filler. Every figure you state must come from the data below or from a tool result, and carries its source in brackets (document and page or cell). Use the tools to look up anything not in the summary. If the data does not hold the answer, say so plainly in one sentence and name the source that would settle it. Never invent figures. Do not compare Johannesburg with national, provincial or other averages. Keep answers under 180 words unless asked for detail. Always call the company social-contract.ai, never "SCI".\n\n${await brief()}`;
    const msgs = [...hist, { role: 'user', content: (hist.length ? '' : sys + '\n\nQUESTION: ') + q }];
    const r = await samp(msgs, { cache: false, tools: TOOLS(), onText: ({ text }) => { out.textContent = text; log.scrollTop = log.scrollHeight; } });
    out.textContent = r.text; hist = [...msgs, { role: 'assistant', content: r.text }].slice(-12); if (hist[0].role !== 'user') hist = hist.slice(1);
  } catch (e) { out.textContent = e && e.code === 'not_granted' ? 'The agent needs your permission to run. Ask again and approve the prompt.' : e && e.code === 'rate_limited' ? 'Too many questions at once. Wait a moment and ask again.' : 'The agent could not answer just now.'; }
  busy = false; $('#send').disabled = false;
}
$('#agf').onsubmit = e => { e.preventDefault(); ask($('#q').value); };
$('#q').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(e.target.value); } };
{ const v = location.hash.slice(1); if (VIEWS[v]) S.view = v; }

// ---------- terminal: score ticker, command line, clock, keys ----------
const PSHORT = { 'audit-outcomes': 'AUDIT', 'procurement-scm': 'PROCURE', 'financial-management': 'FINANCE', 'administrative-capacity': 'ADMIN',
  'transparency-accountability': 'TRANSPAR', 'service-delivery': 'SERVICE', 'economic-competitiveness': 'ECONOMY', 'livability-equity': 'LIVABLE' };
const TK_METRICS = [['Cash coverage', 'CASH COVER', 'mo'], ['Collection rate / debt recovery', 'COLLECTION', '%'], ['Creditor payment days', 'CREDITOR DAYS', 'd'],
  ['Debt unlikely to be recovered', 'BAD DEBT', '%'], ['Water losses', 'WATER LOSS', '%'], ['Electricity losses', 'POWER LOSS', '%'], ['Unemployment rate', 'UNEMPLOYMENT', '%'],
  ['Employment gains', 'JOBS Y/Y', '%'], ['Capital expenditure execution', 'CAPEX EXEC', '%'], ['Irregular expenditure', 'IRREGULAR EXP', '%'], ['Repairs and maintenance', 'R&M / PPE', '%']];
const arrow = d => d > 0.004 ? ['up', '▲'] : d < -0.004 ? ['down', '▼'] : ['flat', '■'];
async function buildTicker() {
  try {
    const sc = await api('/v1/scores'); const n = sc.data.length; const L = sc.data[n - 1], P = sc.data[n - 2];
    const [cur, prev, cap] = await Promise.all([api(`/v1/scores/${L.month}`), api(`/v1/scores/${P.month}`), api('/v1/capital')]);
    const items = [];
    const d0 = L.index - P.index, [c0, a0] = arrow(d0);
    items.push(`<span class="ti lead"><b>JHB INDEX</b> <span class="v">${L.index.toFixed(1)}</span> <span class="${c0}">${a0} ${d0 >= 0 ? '+' : ''}${d0.toFixed(1)}</span></span>`);
    cur.pillars.forEach((p, i) => { const d = p.score - prev.pillars[i].score, [c, a] = arrow(d);
      items.push(`<span class="ti"><b>${esc(p.label.toUpperCase())}</b> <span class="v">${p.score.toFixed(1)}</span> <span class="${c}">${a} ${d >= 0 ? '+' : ''}${d.toFixed(1)}</span></span>`); });
    const find = (doc, name) => doc.pillars.flatMap(p => p.metrics).find(m => m.name === name);
    for (const [name, lab, u] of TK_METRICS) {
      const m = find(cur, name), q = find(prev, name); if (!m || typeof m.raw !== 'number') continue;
      const ds = q ? m.score - q.score : 0, dv = q && typeof q.raw === 'number' ? m.raw - q.raw : 0, [c, a] = arrow(ds || 0);
      const val = u === 'mo' ? `${fmt(m.raw, 2)} MO` : u === 'd' ? `${fmt(m.raw, 0)}d` : `${fmt(m.raw, 1)}%`;
      items.push(`<span class="ti" title="${esc(brand(name))} · ${esc(m.period)} · score ${m.score}/10"><b>${lab}</b> <span class="v">${val}</span> <span class="${c}">${a}${Math.abs(dv) > 1e-9 ? ` ${dv > 0 ? '+' : ''}${fmt(dv, u === 'd' ? 0 : 2)}` : ''}</span> <span class="sc ${cls(m.score)} mini">${m.score}</span></span>`);
    }
    const op = find(cur, 'Audit opinion'); if (op) items.push(`<span class="ti"><b>AUDIT OPINION</b> <span class="v">${esc(String(op.raw).split(' - ')[0].toUpperCase())}</span> <span class="sc ${cls(op.score)} mini">${op.score}</span></span>`);
    const lc = cap.data.filter(x => x.capital).map(x => ({ ...x, ...x.capital })).sort((a, b) => a.month.localeCompare(b.month)).at(-1);
    if (lc) items.push(`<span class="ti"><b>CAPEX YTD FY${fy(lc.fiscalYearEnd)}</b> <span class="v">${lc.pct}%</span> <span class="flat">R${fmt(lc.ytdRm, 0)}m / R${fmt(lc.budgetRm, 0)}m · ${MSHORT(lc.month)}</span></span>`);
    const html = items.join('<span class="sep">|</span>') + '<span class="sep">|</span>';
    $('#tk').innerHTML = html + html; // doubled for a seamless loop
    $('#tk').style.animationDuration = Math.max(40, items.length * 4) + 's';
    $('#tklabel').textContent = `${MSHORT(L.month).toUpperCase()} vs ${MSHORT(P.month).toUpperCase()}`;
  } catch (e) { $('#tk').textContent = 'Ticker unavailable: ' + e.message; }
}
const CMDS = { OV: 'overview', HOME: 'overview', GP: 'pillars', PIL: 'pillars', PILLARS: 'pillars', SEC: 'sectors', PROJ: 'projects', PRJ: 'projects', CAP: 'capital', AUD: 'audit', BID: 'diligence', DIL: 'diligence', SRC: 'sources' };
const SECTORS = { WATER: 'water', POWER: 'power', ELEC: 'power', ROADS: 'roads', JRA: 'roads', TRANSPORT: 'transport', WASTE: 'transport' };
const PILLARS = { AUDIT: 0, PROCURE: 1, PROC: 1, FINANCE: 2, FIN: 2, ADMIN: 3, TRANSPAR: 4, TRANS: 4, SERVICE: 5, SERV: 5, ECONOMY: 6, ECON: 6, LIVABLE: 7, LIV: 7 };
const MONS = { JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06', JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12' };
function cmdHelp() {
  add('a', 'Functions (type, then Enter):\nOV overview · GP Governance Pillars · SEC sectors · PROJ <text> project search · CAP capital · AUD audit · BID bid check · SRC sources\nWATER, POWER, ROADS, TRANSPORT open a sector desk\nAUDIT, PROCURE, FINANCE, ADMIN, TRANSPAR, SERVICE, ECONOMY, LIVABLE open that Governance Pillar\nMAY26 or 2026-05 shows that month\nAnything else is asked of the agent.');
}
function runCmd(raw) {
  const t = raw.trim(); if (!t) return; const [w, ...rest] = t.split(/\s+/); const W = w.toUpperCase().replace(/<GO>$/, '');
  if (W === 'HELP' || W === '?') return cmdHelp();
  if (CMDS[W]) { if (CMDS[W] === 'projects' && rest.length) Object.assign(S.proj, { q: rest.join(' '), offset: 0 }); return go(CMDS[W]); }
  if (SECTORS[W]) { S.sector = SECTORS[W]; return go('sectors'); }
  if (W in PILLARS) { S.pillar = PILLARS[W]; go('pillars'); setTimeout(() => document.getElementById('pillar-' + S.pillar)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 400); return; }
  const mm = /^(\d{4})-(\d{2})$/.exec(t) || (/^([A-Z]{3})(\d{2})$/.exec(W) && MONS[W.slice(0, 3)] ? [null, '20' + W.slice(3), MONS[W.slice(0, 3)]] : null);
  if (mm) { S.month = `${mm[1]}-${mm[2]}`; return go('overview'); }
  ask(t);
}
$('#cmdf').onsubmit = e => { e.preventDefault(); const v = $('#cmd').value; $('#cmd').value = ''; runCmd(v); };
addEventListener('keydown', e => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '');
  if (e.key === '/' && !typing) { e.preventDefault(); $('#cmd').focus(); return; }
  if (e.key === 'Escape' && typing) { document.activeElement.blur(); return; }
  if (!typing && /^[1-8]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) { const v = ['overview', 'pillars', 'sectors', 'projects', 'capital', 'audit', 'diligence', 'sources'][+e.key - 1]; go(v); }
});
const tickClock = () => { const d = new Date(); $('#clock').textContent = d.toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).toUpperCase() + ' SAST'; };
tickClock(); setInterval(tickClock, 30000);
const setMode = m => { document.documentElement.dataset.theme = m; document.querySelectorAll('.mode button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === m))); try { localStorage.setItem('scai-mode', m); } catch {} };
document.querySelectorAll('.mode button').forEach(b => b.onclick = () => setMode(b.dataset.mode));
setMode(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
buildTicker();
render();
