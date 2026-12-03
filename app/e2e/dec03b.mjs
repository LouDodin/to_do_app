// 3 Dec 2026 (Lou): the Planner leaves out pending projects, the Inbox and Shopping (its panel and
// its List). Usage: node e2e/dec03b.mjs <app> <api> <user> <password>
import { chromium } from 'playwright-core';
const [base, api, user, pass] = process.argv.slice(2);
const jwt = (await (await fetch(api + '/api/v1/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user, password: pass }) })).json()).token;
const H = { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' };
const req = async (m, p, b) => (await fetch(api + p, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined })).json().catch(() => null);
let ok = 0, n = 0;
const check = (name, cond, got = '') => { n++; if (cond) ok++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : `  → ${String(got).slice(0, 300)}`}`); };
const st = Math.random().toString(36).slice(2, 6);
const labels = await req('GET', '/api/v1/labels?per_page=200');
const label = async (title, hex) => labels.find((l) => l.title === title) ?? (await req('PUT', '/api/v1/labels', { title, hex_color: hex }));
const valid = await label('ctx:validated', '4caf50');
const shopL = await label('shopping', '8bc34a');
const pendL = await label('ctx:pending', '9e9e9e');
const projects = await req('GET', '/api/v1/projects');
const inbox = projects.find((p) => /inbox/i.test(p.title));
const work = await req('PUT', '/api/v1/projects', { title: `Plan ok ${st}` });
const later = await req('PUT', '/api/v1/projects', { title: `Later ${st}`, description: '[pending]\n' });
const shop = projects.find((p) => !p.parent_project_id && p.title.trim().toLowerCase() === 'shopping') ?? (await req('PUT', '/api/v1/projects', { title: 'Shopping' }));
const due = new Date(Date.now() + 2 * 86400e3).toISOString();
const mk = async (pid, title, ls) => { const t = await req('PUT', `/api/v1/projects/${pid}/tasks`, { title, due_date: due }); for (const l of ls) await req('PUT', `/api/v1/tasks/${t.id}/labels`, { label_id: l.id }); return t; };
const made = [
	await mk(work.id, `plan me ${st}`, [valid]),
	await mk(inbox.id, `inbox one ${st}`, []),
	await mk(later.id, `pending project ${st}`, [valid]),
	await mk(work.id, `pending task ${st}`, [valid, pendL]),
	await mk(work.id, `buy milk ${st}`, [valid, shopL]),
	await mk(shop.id, `in shopping ${st}`, [valid])
];
const b = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } });
await ctx.addInitScript(([a, j]) => { localStorage.setItem('vikunja_api_url', a); localStorage.setItem('vikunja_jwt', j); localStorage.setItem('news_seen', '2099'); localStorage.setItem('view', 'all'); }, [api, jwt]);
const p = await ctx.newPage();
for (const [view, where] of [['day', 'aside.toplan'], ['list', 'main']]) {
	await p.goto(base + `/planner?view=${view}`);
	await p.locator('input[aria-label="Search"]').fill(st);
	await p.locator(where, { hasText: `plan me ${st}` }).first().waitFor({ timeout: 20000 }).catch(() => {});
	await p.waitForTimeout(500);
	const txt = await p.locator(where).innerText();
	check(`${view}: a task to plan shows`, txt.includes(`plan me ${st}`), txt.slice(0, 200));
	for (const x of ['inbox one', 'pending project', 'pending task', 'buy milk', 'in shopping']) check(`${view}: no "${x}"`, !txt.includes(`${x} ${st}`));
}
await b.close();
for (const t of made) await req('DELETE', `/api/v1/tasks/${t.id}`);
for (const pr of [work, later]) await req('DELETE', `/api/v1/projects/${pr.id}`);
console.log(`${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
