// 7 Dec 2026 (Lou): the Bibliography page, against a mock Vikunja and a mock OpenAlex (nothing real is
// touched). Article of the day, Ask (database, then the literature), filters, ticking and .bib export,
// settings kept in the account. Screenshots in $OUT (default /tmp/bib-shots).
// Usage:  npm run build && npx vite preview --port 4300 &  node e2e/bibliography.mjs [baseUrl]
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const base = process.argv[2] || 'http://localhost:4300';
const out = process.env.OUT || '/tmp/bib-shots';
fs.mkdirSync(out, { recursive: true });
const ZERO = '0001-01-01T00:00:00Z';
const labels = [{ id: 1, title: 'bibliography', hex_color: '6d4c41' }, { id: 2, title: 'ctx:validated', hex_color: '4caf50' }];
const projects = [{ id: 1, title: 'Inbox' }, { id: 5, title: 'Bibliography', description: '[ctx:pro]\n' }];
const paper = (id, title, m, notes = '') => ({ id, title, project_id: 5, done: false, due_date: ZERO, start_date: ZERO, priority: 0, labels, description: `[paper] ${JSON.stringify(m)}\n${notes}` });
const tasks = [
	paper(1, 'Rapid diversification of coevolving marine Synechococcus and a virus', { id: 'doi:10.1073/pnas.1200132109', doi: '10.1073/pnas.1200132109', authors: 'Marston, Martha; Pierciey, Francis; Shepard, Alicia', year: '2012', journal: 'PNAS', status: 'Read', found: '2026-01-10', source: 'Zotero, Obsidian', key: 'Marston2012', tags: ['Coevolution'] }),
	paper(2, 'A thermal trade-off between viral production and degradation drives virus–phytoplankton population dynamics', { id: 'doi:10.1111/ele.13722', doi: '10.1111/ele.13722', authors: 'Demory, David; Weitz, Joshua S.', year: '2021', journal: 'Ecology Letters', status: 'To read', found: '2026-03-02', source: 'Zotero', abstract: 'Temperature shapes the infection of Micromonas by prasinoviruses: viral production and decay both depend on temperature.' }),
	paper(3, 'Costs of resistance to viruses in phytoplankton hosts', { id: 't:abc', year: '2020', status: 'Suggested', found: '2026-12-06', source: 'Watch', why: 'New on "Resistance"', abstract: 'Resistance carries a growth cost in Ostreococcus.' }),
	paper(4, 'Bayesian inference of ODE models with Stan', { id: 't:def', year: '2019', status: 'To read', found: '2026-11-20', source: 'Mac', file: 'papers/Anon2019Bayesian.pdf' })
];
let settings = { tasks_bibliography: { topics: [{ name: 'Coevolution', keywords: ['arms race', 'coevolving'] }, { name: 'Temperature', keywords: ['thermal'] }, { name: 'Resistance', keywords: ['resistance cost'] }], focus: 'temperature effect on viral production and host resistance', watch: false } };
const work = { id: 'https://openalex.org/W9', doi: 'https://doi.org/10.1038/s41396-024-0001', title: 'Single-cell RNA sequencing of diatoms under viral infection', publication_year: 2024, type: 'article', authorships: [{ author: { display_name: 'Ana Smith' } }], primary_location: { source: { display_name: 'ISME J' }, landing_page_url: 'https://example.org/x' }, abstract_inverted_index: { Diatoms: [0], infected: [1] } };

let ok = 0, n = 0;
const check = (name, cond, got = '') => { n++; if (cond) ok++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : `  → ${String(got).slice(0, 300)}`}`); };
const b = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1360, height: 950 }, acceptDownloads: true });
await ctx.addInitScript(() => { localStorage.setItem('vikunja_api_url', 'http://localhost:3456'); localStorage.setItem('vikunja_jwt', 'x'); localStorage.setItem('news_seen', '2099'); });
const asked = [];
await ctx.route(/api\.openalex\.org/, (route) => { asked.push(route.request().url()); route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ results: [work] }) }); });
const writes = [];
await ctx.route('http://localhost:3456/**', (route) => {
	const req = route.request(); const u = new URL(req.url()); const m = req.method();
	const body = () => { try { return JSON.parse(req.postData() || '{}'); } catch { return {}; } };
	const json = (x, s = 200) => route.fulfill({ status: s, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(x) });
	if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
	if (m !== 'GET') writes.push({ m, path: u.pathname, body: body() });
	let r;
	if (u.pathname === '/api/v1/user') return json({ id: 1, username: 'lou', settings: { frontend_settings: settings } });
	if (m === 'POST' && u.pathname === '/api/v1/user/settings/general') { settings = body().frontend_settings; return json({}); }
	if (m === 'PUT' && (r = u.pathname.match(/\/projects\/(\d+)\/tasks$/))) { const t = { id: 100 + tasks.length, done: false, labels: [], due_date: ZERO, start_date: ZERO, project_id: +r[1], ...body() }; tasks.push(t); return json(t); }
	if (m === 'POST' && (r = u.pathname.match(/\/tasks\/(\d+)\/labels\/bulk$/))) { const t = tasks.find((x) => x.id === +r[1]); if (t) t.labels = (body().labels || []).map((l) => labels.find((x) => x.id === l.id) || l); return json(body()); }
	if (m === 'PUT' && (r = u.pathname.match(/\/tasks\/(\d+)\/labels$/))) { const t = tasks.find((x) => x.id === +r[1]); const l = labels.find((x) => x.id === body().label_id); if (t && l) t.labels = [...(t.labels || []), l]; return json(body()); }
	if (m === 'PUT' && u.pathname === '/api/v1/labels') { const l = { id: 50 + labels.length, ...body() }; labels.push(l); return json(l); }
	if (m === 'POST' && (r = u.pathname.match(/^\/api\/v1\/tasks\/(\d+)$/))) { const t = tasks.find((x) => x.id === +r[1]); if (t) Object.assign(t, body()); return json({ ...(t || {}), labels: null }); }
	if (m !== 'GET') return json(body());
	if (u.pathname === '/api/v1/projects') return json(projects);
	if (u.pathname === '/api/v1/labels') return json(labels);
	if (u.pathname === '/api/v1/tasks') return json(!u.searchParams.get('page') || u.searchParams.get('page') === '1' ? tasks : []);
	if ((r = u.pathname.match(/^\/api\/v1\/tasks\/(\d+)$/))) return json(tasks.find((t) => t.id === +r[1]) || {});
	if (u.pathname === '/api/v1/filters') return json([]);
	return json({});
});
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
await p.goto(base + '/bibliography'); await p.waitForTimeout(3000);
const rows = () => p.locator('.table .tr[role="row"]:not(.head):not(.newrow)').count();
check('four articles', (await rows()) === 4, await rows());
check('the menu has the page', (await p.locator('a.place[href="/bibliography"]').count()) >= 1);
const daily = await p.locator('section.daily').innerText();
check('article of the day: an unread one for the focus', /thermal trade-off|Costs of resistance/.test(daily) && !/Rapid diversification/.test(daily), daily);
check('topics found from keywords', (await p.locator('.tr', { hasText: 'Rapid diversification' }).locator('.themes').innerText()).includes('Coevolution'));
await p.screenshot({ path: `${out}/1_page.png`, fullPage: true });

// Ask: in the database.
await p.getByLabel('What are you looking for?').fill('thermal viral production');
await p.getByRole('button', { name: 'Find' }).click(); await p.waitForTimeout(600);
check('Ask: the best article of the database first', (await p.locator('.answers li').first().innerText()).includes('thermal trade-off'));
check('…and the literature is not searched when the database has it', asked.length === 0, asked.join(' '));
// Ask: nothing good → the literature.
await p.getByLabel('What are you looking for?').fill('single-cell RNA sequencing diatoms');
await p.getByRole('button', { name: 'Find' }).click(); await p.waitForTimeout(1200);
check('Ask: says nothing fits, and searches OpenAlex', (await p.locator('section.ask').innerText()).includes('Nothing in your bibliography') && asked.length === 1, await p.locator('section.ask').innerText());
check('…only the words go to OpenAlex', asked.every((x) => x.startsWith('https://api.openalex.org/works?') && x.includes('search=single-cell')));
await p.screenshot({ path: `${out}/2_ask.png`, fullPage: false });
await p.locator('.outside li').first().getByRole('button', { name: 'Add', exact: true }).click(); await p.waitForTimeout(2500);
check('added from the literature', (await rows()) === 5, await rows());
const added = tasks.find((t) => t.title.startsWith('Single-cell'));
check('…with its data, its found date and why', !!added && added.description.includes('"doi":"10.1038/s41396-024-0001"') && /"found":"\d{4}-\d\d-\d\d"/.test(added.description) && added.description.includes('Asked:'), added?.description);
await p.getByRole('button', { name: 'Leave it to the night watch' }).click(); await p.waitForTimeout(800);
check('a subject left to the night watch is kept in the account', settings.tasks_bibliography.requests?.some((r) => r.q === 'single-cell RNA sequencing diatoms'), JSON.stringify(settings.tasks_bibliography.requests));

// Filters.
await p.locator('.filters').getByRole('button', { name: /^Status/ }).click(); await p.getByRole('dialog', { name: 'Status' }).getByRole('button', { name: 'To read' }).click(); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
check('filter Status To read', (await rows()) === 3, await rows());
await p.locator('.filters').getByRole('button', { name: /^Topic/ }).click(); await p.getByRole('dialog', { name: 'Topic' }).getByRole('button', { name: 'Temperature' }).click(); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
check('…and Topic Temperature', (await rows()) === 1, await rows());
await p.getByRole('button', { name: 'Clear', exact: true }).click(); await p.waitForTimeout(300);

// Status from the table.
await p.getByLabel('Status of Bayesian inference of ODE models with Stan').selectOption('Read'); await p.waitForTimeout(2500);
check('status changed, with the day it was read', /"status":"Read".*"read_on":"\d{4}/.test(tasks[3].description), tasks[3].description);

// Tick and export.
await p.getByLabel('Tick Rapid diversification of coevolving marine Synechococcus and a virus').check();
await p.getByLabel(/^Tick A thermal trade-off/).check();
const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: /Export \.bib \(2\)/ }).click()]);
const bibText = fs.readFileSync(await dl.path(), 'utf8');
check('.bib of the two ticked articles', (bibText.match(/^@article\{/gm) || []).length === 2 && bibText.includes('@article{Marston2012,') && bibText.includes('@article{Demory2021Thermal,'), bibText);
check('…named references_YYMMDD.bib', /^references_\d{6}\.bib$/.test(dl.suggestedFilename()), dl.suggestedFilename());

// Details.
await p.locator('button.cell.name', { hasText: 'A thermal trade-off' }).first().click(); // a button in a cell (role cell) await p.waitForTimeout(300);
check('details: abstract and DOI', (await p.locator('.detail').innerText()).includes('prasinoviruses') && (await p.locator('.detail a[href="https://doi.org/10.1111/ele.13722"]').count()) === 1);
await p.screenshot({ path: `${out}/3_details.png`, fullPage: true });

// Settings: another account's own subject.
await p.getByRole('button', { name: 'Settings', exact: true }).click(); await p.waitForTimeout(400);
const dlg = p.getByRole('dialog', { name: 'Bibliography settings' });
await dlg.locator('textarea').nth(1).fill('Coevolution: arms race, coevolving\nTemperature: thermal\nResistance: resistance cost\nDiatoms: diatom, Phaeodactylum');
await dlg.locator('textarea').first().fill('diatom viruses');
await p.screenshot({ path: `${out}/4_settings.png` });
await dlg.getByRole('button', { name: 'Save' }).click(); await p.waitForTimeout(1200);
const s = settings.tasks_bibliography;
check('settings saved in the account', s.topics.length === 4 && s.topics[3].keywords.includes('Phaeodactylum') && s.focus === 'diatom viruses' && s.focusByUser === true, JSON.stringify(s));
// 8 Dec 2026: which article depends on the day and on those already shown (one a day, not the
// same twice), so the check is that it now answers the new focus, not which one it is.
await p.locator('section.daily', { hasText: 'what you work on now' }).waitFor({ timeout: 8000 }).catch(() => {});
check('the article of the day follows the new focus', /For what you work on now: .*(virus|diatom)/i.test(await p.locator('section.daily').innerText()), await p.locator('section.daily').innerText());

// Phone.
await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(400);
check('phone: the page itself does not scroll sideways', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
await p.screenshot({ path: `${out}/5_phone.png`, fullPage: false });
check('no error in the page', errors.length === 0, errors.join(' | '));
await b.close();
console.log(`${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
