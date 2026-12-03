// Pure logic shared by the server and the static build. No Node APIs.
// ---------- helpers ----------
export const cite = (d, sourceId, locator) => {
  const s = d.sourceById.get(sourceId) || d.projectSources?.[sourceId];
  return s ? { sourceId, title: s.title, url: s.url, locator: locator ?? null } : { sourceId, title: null, url: null, locator: locator ?? null };
};
const page = (items, q) => {
  const limit = Math.min(Math.max(parseInt(q.get('limit') ?? '100', 10) || 100, 1), 1000);
  const offset = Math.max(parseInt(q.get('offset') ?? '0', 10) || 0, 0);
  return { count: items.length, limit, offset, data: items.slice(offset, offset + limit) };
};
const filterCommon = (items, q) => items.filter(r =>
  (!q.get('fy') || r.fiscalYearEnd === Number(q.get('fy'))) &&
  (!q.get('entity') || r.entityId === q.get('entity')) &&
  (!q.get('metric') || r.metricId === q.get('metric')));

export function coverageSummary(month) {
  const out = { month: month.month, sourced: 0, assessed: 0, placeholder: 0, excluded: 0, total: 0, weight: { sourced: 0, assessed: 0, placeholder: 0 }, pillars: [] };
  for (const p of month.pillars) {
    const row = { id: p.id, label: p.label, sourced: 0, assessed: 0, placeholder: 0, excluded: 0, total: p.metrics.length,
      weight: { sourced: 0, assessed: 0, placeholder: 0 } };
    const den = p.metrics.filter(m => m.cls !== 'excluded').reduce((a, m) => a + m.weight, 0) || 1;
    for (const m of p.metrics) {
      row[m.cls]++; out[m.cls]++; out.total++;
      if (m.cls !== 'excluded') { row.weight[m.cls] += m.weight / den; out.weight[m.cls] += m.weight / den * p.weight; }
    }
    out.pillars.push(row);
  }
  for (const k of Object.keys(out.weight)) out.weight[k] = Math.round(out.weight[k] * 1000) / 1000;
  return out;
}

const STOP = new Set('the a an and or of for to in on at is are was were what which how did does do with from by about city johannesburg joburg show tell me'.split(' '));
const words = t => (String(t).toLowerCase().match(/[a-z0-9.%]+/g) || []).filter(w => w.length > 1 && !STOP.has(w));

export function buildIndex(d) {
  const docs = [];
  const add = (kind, id, text, payload) => docs.push({ kind, id, text, terms: words(text), payload });
  for (const e of d.evidence) {
    const ent = d.entityById.get(e.entityId)?.name ?? e.entityId;
    add('evidence', e.id, `${ent} ${e.seriesId.replace(/-/g, ' ')} ${e.stage.replace(/_/g, ' ')} ${e.value} ${e.unit} FY${e.fiscalYearEnd}`,
      { entity: ent, series: e.seriesId, fiscalYearEnd: e.fiscalYearEnd, stage: e.stage, value: e.value, unit: e.unit, citation: cite(d, e.sourceId, e.locator) });
  }
  for (const a of d.audit) {
    const ent = d.entityById.get(a.entityId)?.name ?? a.entityId;
    add('audit', a.id, `${ent} audit opinion ${a.opinion} FY${a.fiscalYearEnd}`, { entity: ent, fiscalYearEnd: a.fiscalYearEnd, opinion: a.opinion, citation: cite(d, a.sourceId, a.locator) });
  }
  for (const f of d.findings ?? []) {
    const ent = d.entityById.get(f.entityId)?.name ?? f.entityId;
    add('finding', f.id, `${ent} ${f.theme} ${f.text} FY${f.fiscalYearEnd}`, { entity: ent, theme: f.theme, severity: f.severity, fiscalYearEnd: f.fiscalYearEnd, text: f.text, citation: cite(d, f.sourceId, f.locator) });
  }
  const last = d.scores.months.at(-1);
  for (const p of last.pillars) for (const m of p.metrics)
    add('metric', `${p.id}:${m.row}`, `${p.label} ${m.name} ${m.raw} ${m.unit ?? ''} ${m.assessment ?? ''}`,
      { pillar: p.label, metric: m.name, raw: m.raw, unit: m.unit, score: m.score, class: m.cls, period: m.period,
        citation: { sourceId: last.file, title: `${last.file} (${last.edition})`, url: last.url, locator: m.locator }, evidence: m.evidence,
        sources: (m.sourceIds ?? []).map(id => cite(d, id, null)), strictAssessment: m.strictAssessment ?? null });
  for (const t of d.evidencetests ?? [])
    add('evidence-test', t.id, `${t.metric} evidence test ${t.result} ${t.kind} ${t.criterion} ${t.note ?? ''}`,
      { metric: t.metric, result: t.result, kind: t.kind, relaxedResult: t.relaxedResult, criterion: t.criterion, note: t.note, citation: t.sourceId ? cite(d, t.sourceId, t.locator) : null });
  for (const g of d.gaps ?? []) add('gap', g.id, `${g.area} gap ${g.cls} ${g.text}`, g);
  for (const [i, r] of d.projects.records.entries())
    add('project', `p${i}`, `${r.name} ${r.owner ?? ''} ${r.code ?? ''} ${r.measure} FY${r.year}`,
      { name: r.name, owner: r.owner, code: r.code, fiscalYearEnd: r.year, measure: r.measure, budget: r.budget, approvedBudget: r.approvedBudget ?? null,
        adjustment: r.adjustment ?? null, actual: r.actual, citation: cite(d, r.sourceId, r.page ? `PDF p. ${r.page}` : null) });
  const df = new Map();
  for (const doc of docs) for (const t of new Set(doc.terms)) df.set(t, (df.get(t) || 0) + 1);
  return { docs, df, n: docs.length };
}

export function search(index, q, kind, limit = 10) {
  const qt = words(q); if (!qt.length) return [];
  const years = (q.match(/20\d\d/g) || []).map(Number);
  const scored = [];
  for (const doc of index.docs) {
    if (kind && doc.kind !== kind) continue;
    let s = 0;
    for (const t of qt) if (doc.terms.includes(t)) s += Math.log(1 + index.n / (index.df.get(t) || 1));
    if (!s) continue;
    if (years.length && doc.payload.fiscalYearEnd && years.includes(doc.payload.fiscalYearEnd)) s *= 1.5;
    if (doc.kind === 'project') s *= 0.6; // projects are numerous; keep evidence first
    scored.push([s, doc]);
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, limit).map(([s, doc]) => ({ kind: doc.kind, id: doc.id, relevance: Math.round(s * 100) / 100, ...doc.payload }));
}

// ---------- routes ----------
export function routes(d) {
  const index = buildIndex(d);
  const months = d.scores.months;
  const byMonth = new Map(months.map(m => [m.month, m]));
  const r = new Map();
  r.set('/health', () => ({ status: 'ok', release: d.manifest.release, records: {
    months: months.length, evidence: d.evidence.length, commitments: d.commitments.length, coverage: d.coverage.length,
    audit: d.audit.length, sources: d.sources.length, projects: d.projects.records.length, decisions: d.decisions.length } }));
  r.set('/v1/municipality', () => ({ name: d.scores.municipality, code: d.scores.code, platformCode: d.scores.platformCode,
    province: d.scores.province, published: d.live }));
  r.set('/v1/scores', () => ({ edition: months[0]?.edition, data: months.map(m => ({ month: m.month, index: m.index, file: m.file, sha256: m.sha256,
    pillars: m.pillars.map(p => ({ id: p.id, label: p.label, weight: p.weight, score: p.score, contribution: p.contribution })), coverage: coverageSummary(m) })) }));
  r.set('/v1/scores/:month', (q, month) => { const m = byMonth.get(month); return m ? m : [404, { error: 'No workbook for that month. Use YYYY-MM.' }]; });
  r.set('/v1/coverage-summary', q => { const m = byMonth.get(q.get('month') ?? months.at(-1).month); return m ? coverageSummary(m) : [404, { error: 'Unknown month.' }]; });
  r.set('/v1/decisions', () => ({ data: d.decisions.map(c => ({ ...c, evidence: c.evidence.map(id => {
    const e = d.evidenceById.get(id); return e ? { ...e, citation: cite(d, e.sourceId, e.locator) } : { id, missing: true }; }) })) }));
  r.set('/v1/capital', () => ({ basis: 'Section 71 capital summaries as published, Treasury Municipal Money monthly actuals, and Treasury quarterly Section 71 monthly tables; each month states its basis.', data: d.capital }));
  r.set('/v1/projects/summary', () => {
    const by = {}; for (const x of d.projects.records) { const b = (by[x.measure] ??= { measure: x.measure, records: 0, sourceIds: new Set(), budget: 0 }); b.records++; b.sourceIds.add(x.sourceId); b.budget += (x.approvedBudget ?? x.budget ?? 0) + (x.adjustment ?? 0); }
    const rows = Object.values(by).map(b => ({ measure: b.measure, records: b.records, budgetR: b.budget, citations: [...b.sourceIds].map(id => cite(d, id)) }));
    return { period: d.projects.period ?? null, records: d.projects.records.length, rows, note: 'Project records published in the last 12 months (FY2025/26). A project can appear in more than one document.' };
  });
  r.set('/v1/projects', q => {
    const t = (q.get('q') ?? '').toLowerCase();
    const items = d.projects.records.filter(x =>
      (!q.get('fy') || x.year === Number(q.get('fy'))) && (!q.get('owner') || x.owner === q.get('owner')) &&
      (!q.get('measure') || x.measure === q.get('measure')) &&
      (!t || `${x.name} ${x.code ?? ''}`.toLowerCase().includes(t))).map(x => ({ ...x, citation: cite(d, x.sourceId, x.page ? `PDF p. ${x.page}` : null) }));
    return page(items, q);
  });
  for (const n of ['evidence', 'commitments', 'coverage', 'audit', 'findings']) {
    r.set(`/v1/${n}`, q => page(filterCommon(d[n], q).map(x => x.sourceId ? { ...x, citation: cite(d, x.sourceId, x.locator) } : x), q));
    r.set(`/v1/${n}/:id`, (q, id) => d[n].find(x => x.id === id) ?? [404, { error: 'Record not found.' }]);
  }
  r.set('/v1/metrics', () => ({ data: d.metrics }));
  r.set('/v1/evidence-tests', q => {
    const t = d.evidencetests ?? []; const m = q.get('metric');
    const rows = t.filter(x => !m || x.metric.toLowerCase().includes(m.toLowerCase())).map(x => ({ ...x, citation: x.sourceId ? cite(d, x.sourceId, x.locator) : null }));
    const by = {}; for (const x of t) { by[x.metric] ??= { metric: x.metric, strict: 0, relaxed: 0, contradicted: 0, notPublic: 0 };
      const b = by[x.metric]; b.strict += x.result === 'PASS'; b.relaxed += x.relaxedResult === 'PASS'; b.contradicted += x.kind === 'contradicted'; b.notPublic += x.kind === 'not public'; }
    return { rule: 'Evidence Test Library v0.1, rule 1: a test passes only when the named evidence has been seen and cited. Applied to the published scores on 2 Dec 2026; each test counts from the month its evidence document was public (byMonth).',
      summary: Object.values(by), ...page(rows, q) };
  });
  r.set('/v1/gaps', q => ({ note: 'Everything still missing after the 30 Nov 2026 pass, with its class and next step. Nothing outside this list is an unexplained gap.',
    data: (d.gaps ?? []).filter(g => !q.get('class') || g.cls === q.get('class')) }));
  r.set('/v1/sources', q => page(d.sources.filter(s => !q.get('entity') || s.entityId === q.get('entity')), q));
  r.set('/v1/entities', () => ({ data: d.entities }));
  r.set('/v1/search', q => {
    const text = q.get('q') ?? ''; if (text.trim().length < 2) return [400, { error: 'Add a question or keywords in q.' }];
    return { query: text, method: 'Keyword retrieval over cited records. Every result carries its source; nothing is generated.',
      data: search(index, text, q.get('kind'), Math.min(Number(q.get('limit') ?? 12) || 12, 50)) };
  });
  return r;
}


export function prepare(d) {
  d.sourceById = new Map(d.sources.map(s => [s.id, s]));
  d.entityById = new Map(d.entities.map(e => [e.id, e]));
  d.evidenceById = new Map(d.evidence.map(e => [e.id, e]));
  d.projectSources = d.projects.sources;
  return d;
}
export const DATA_FILES = ['scores', 'live', 'audit', 'commitments', 'coverage', 'entities', 'evidence', 'metrics', 'sources', 'decisions', 'capital', 'projects', 'findings', 'evidencetests', 'gaps', 'manifest'];

// answer one API path (with query) from the routes table; returns [status, body]
export function answer(table, release, path) {
  const url = new URL(path, 'http://x'); const p = url.pathname;
  let handler = table.get(p), arg;
  if (!handler) {
    const m = /^(\/v1\/[a-z-]+)\/([A-Za-z0-9_.:-]{1,120})$/.exec(p);
    if (m && table.has(`${m[1]}/:id`)) { handler = table.get(`${m[1]}/:id`); arg = m[2]; }
    if (m && table.has(`${m[1]}/:month`)) { handler = table.get(`${m[1]}/:month`); arg = m[2]; }
  }
  if (!handler) return [404, { error: 'Route not found. See /openapi.json.' }];
  const out = handler(url.searchParams, arg);
  return Array.isArray(out) && typeof out[0] === 'number' ? out : [200, { release, ...out }];
}
