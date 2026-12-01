// 1 Dec 2026 (Lou: "Faire retour de mission", due today, had no today / last-day label at first):
// a due date of today or earlier gets its labels at once in the app, before the PC's pass.
// TEST Vikunja only (no automation running there). Usage: node e2e/dec01.mjs <app> <api> <user> <pass>
import { chromium } from 'playwright-core';
const [base, api, user, pass] = process.argv.slice(2);
const jwt = (await (await fetch(api + '/api/v1/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user, password: pass }) })).json()).token;
const H = { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' };
const req = async (m, p, b) => (await fetch(api + p, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined })).json().catch(() => null);
let ok = 0, n = 0;
const check = (name, cond, got = '') => { n++; if (cond) ok++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  → ' + String(got).slice(0, 300)}`); };
const st = Date.now().toString(36).slice(-4);
const P = await req('PUT', '/api/v1/projects', { title: `Due ${st}` });
const labels = await req('GET', '/api/v1/labels?per_page=100');
const valid = labels.find((l) => l.title === 'ctx:validated') ?? (await req('PUT', '/api/v1/labels', { title: 'ctx:validated', hex_color: '4caf50' }));
const mk = async (title) => { const t = await req('PUT', `/api/v1/projects/${P.id}/tasks`, { title }); await req('PUT', `/api/v1/tasks/${t.id}/labels`, { label_id: valid.id }); return t; };
const A = await mk(`retour de mission ${st}`), B = await mk(`late one ${st}`), C = await mk(`later one ${st}`);
const tl = async (id) => ((await req('GET', `/api/v1/tasks/${id}`)).labels ?? []).map((l) => l.title).sort();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
await ctx.addInitScript(([x, j]) => { localStorage.setItem('vikunja_api_url', x); localStorage.setItem('vikunja_jwt', j); localStorage.setItem('news_seen', '2099'); }, [api, jwt]);
const p = await ctx.newPage();
await p.goto(base + '/'); await p.waitForTimeout(4500);
// Through the task page's due date field.
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
async function due(task, d) {
	await p.goto(base + `/task/${task.id}`); await p.waitForTimeout(1500);
	await p.getByRole('group', { name: 'Due' }).locator('input.day').fill(ymd(d)); await p.waitForTimeout(2500);
}
const today = new Date(), yesterday = new Date(Date.now() - 864e5), next = new Date(Date.now() + 3 * 864e5);
await due(A, today);
check('due today: today and last-day at once', JSON.stringify(await tl(A.id)) === JSON.stringify(['ctx:validated', 'last-day', 'today']), JSON.stringify(await tl(A.id)));
await due(B, yesterday);
check('due yesterday: today and overdue at once', JSON.stringify(await tl(B.id)) === JSON.stringify(['ctx:validated', 'overdue', 'today']), JSON.stringify(await tl(B.id)));
await due(C, next);
check('due in 3 days: nothing added', JSON.stringify(await tl(C.id)) === JSON.stringify(['ctx:validated']), JSON.stringify(await tl(C.id)));
await browser.close();
for (const t of [A, B, C]) await req('DELETE', `/api/v1/tasks/${t.id}`);
await req('DELETE', `/api/v1/projects/${P.id}`);
console.log(`${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
