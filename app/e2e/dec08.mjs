// 8 Dec 2026 (Lou): nothing is ticked in the Library: no tick on its lines or on an item's page, no
// key or bar completes one, and those ticked before are opened again.
// Usage: node e2e/dec08.mjs <app> <api> <user> <password>   (TEST Vikunja only)
import { chromium } from 'playwright-core';
const [base, api, user, pass] = process.argv.slice(2);
const jwt = (await (await fetch(api + '/api/v1/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user, password: pass }) })).json()).token;
const H = { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' };
const req = async (m, p, b) => (await fetch(api + p, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined })).json().catch(() => null);
let ok = 0, n = 0;
const check = (name, cond, got = '') => { n++; if (cond) ok++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : `  → ${String(got).slice(0, 300)}`}`); };
const st = Math.random().toString(36).slice(2, 6);
const b = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addInitScript(([a, j]) => { localStorage.setItem('vikunja_api_url', a); localStorage.setItem('vikunja_jwt', j); localStorage.setItem('news_seen', '2099'); }, [api, jwt]);
await ctx.route(/wikidata\.org|openlibrary\.org/, (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{}' }));
const p = await ctx.newPage();
// Two items, through the Library page (so they are real Library items).
await p.goto(base + '/library'); await p.waitForTimeout(3500);
const nr = p.locator('form.newrow');
for (const t of [`Open one ${st}`, `Ticked one ${st}`]) { await nr.getByLabel('Title').fill(t); await nr.getByLabel('Title').press('Enter'); await p.waitForTimeout(2500); }
const find = async (t) => ((await req('GET', `/api/v1/tasks?s=${encodeURIComponent(t)}`)) ?? []).find((x) => x.title === t);
const A = await find(`Open one ${st}`), B = await find(`Ticked one ${st}`);
// One ticked the old way (on the server, as before today).
await req('POST', `/api/v1/tasks/${B.id}`, { ...B, done: true });
check('setup: one ticked on the server', (await find(`Ticked one ${st}`)).done === true);
await p.reload(); await p.waitForTimeout(8000);
check('opening the Library un-ticks it', (await find(`Ticked one ${st}`)).done === false);
check('no tick on the Library\'s lines', (await p.locator('.table button[aria-label^="Complete"]').count()) === 0);
// The item's page: a book, no tick; x and space do nothing.
await p.goto(base + `/task/${A.id}`); await p.waitForTimeout(2500);
check('item page: no tick, a book instead', (await p.locator('.top-row button.checkbox').count()) === 0 && (await p.locator('.top-row .libmark').count()) === 1);
await p.locator('body').click({ position: { x: 5, y: 600 } }); await p.keyboard.press('x'); await p.waitForTimeout(2000);
check('item page: x does not tick it', (await find(`Open one ${st}`)).done === false);
// In a task list (search everywhere shows rows): no tick either.
await p.goto(base + '/'); await p.waitForTimeout(2000);
await p.locator('input[aria-label="Search"]').fill(`Open one ${st}`); await p.locator('input[aria-label="Search"]').press('Enter'); await p.waitForTimeout(2000);
const rows = p.locator('.row', { hasText: `Open one ${st}` });
if (await rows.count()) {
	check('a list row: a book, no tick', (await rows.first().locator('button.checkbox').count()) === 0 && (await rows.first().locator('.libmark').count()) === 1);
	await rows.first().click({ position: { x: 60, y: 12 }, button: 'right' }); await p.waitForTimeout(300);
	if (await p.locator('.bulk').count()) { await p.locator('.bulk').getByRole('button', { name: 'Complete' }).click().catch(() => {}); await p.waitForTimeout(2000); }
	check('the bar\'s Complete leaves it open', (await find(`Open one ${st}`)).done === false);
}
await b.close();
for (const t of [A, B]) await req('DELETE', `/api/v1/tasks/${t.id}`);
console.log(`${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
