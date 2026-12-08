// 5 Dec 2026 (Lou): an Origin column filled by hand; a default filter the Library opens with.
// Usage: node e2e/dec05b.mjs <app> <api> <user> <password>   (TEST Vikunja only)
import { chromium } from 'playwright-core';
const [base, api, user, pass] = process.argv.slice(2);
const jwt = (await (await fetch(api + '/api/v1/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user, password: pass }) })).json()).token;
const H = { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' };
const req = async (m, p, b) => (await fetch(api + p, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined })).json().catch(() => null);
let ok = 0, n = 0;
const check = (name, cond, got = '') => { n++; if (cond) ok++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : `  → ${String(got).slice(0, 300)}`}`); };
const st = Math.random().toString(36).slice(2, 6);
const meta = async (title) => {
	const t = ((await req('GET', `/api/v1/tasks?s=${encodeURIComponent(title)}`)) ?? []).find((x) => x.title === title);
	const m = /^\s*\[library\]\s*(\{.*\})/m.exec(t?.description ?? '');
	return m ? JSON.parse(m[1]) : null;
};
const b = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } });
await ctx.addInitScript(([a, j]) => { localStorage.setItem('vikunja_api_url', a); localStorage.setItem('vikunja_jwt', j); localStorage.setItem('news_seen', '2099'); }, [api, jwt]);
await ctx.route(/wikidata\.org|openlibrary\.org/, (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{}' }));
const p = await ctx.newPage();
await p.goto(base + '/library'); await p.waitForTimeout(3500);
const nr = p.locator('form.newrow');
// 5 Dec 2026: a new item starts with the first of the user's statuses.
const firstS = (await req('GET', '/api/v1/user')).settings.frontend_settings.tasks_library_lists?.statuses?.[0] ?? 'Want';
check('the first line starts with the first status', (await nr.getByLabel('Status').inputValue()) === firstS, await nr.getByLabel('Status').inputValue());
await nr.getByLabel('Title').fill(`Wanted ${st}`); await nr.getByLabel('Origin').fill('Paul'); await nr.getByLabel('Status').selectOption('Want');
await nr.getByLabel('Title').press('Enter'); await p.waitForTimeout(2500);
check('…and again after adding one', (await nr.getByLabel('Status').inputValue()) === firstS);
await nr.getByLabel('Title').fill(`Read ${st}`); await nr.getByLabel('Status').selectOption('Done');
await nr.getByLabel('Title').press('Enter'); await p.waitForTimeout(3000);
check('Origin: given when adding', (await meta(`Wanted ${st}`))?.source === 'Paul');
const cell = p.getByLabel(`Origin of Read ${st}`);
await cell.fill('A podcast'); await cell.press('Enter'); await p.waitForTimeout(2500);
check('Origin: changed in the table', (await meta(`Read ${st}`))?.source === 'A podcast');
check('no tick on the lines (8 Dec 2026: the status says it)', (await p.locator('.table button[aria-label^="Complete"]').count()) === 0);
check('Origin: a column of its own', (await p.locator('.tr.head').innerText()).includes('Origin'));
await p.locator('input[aria-label="Search"]').fill('podcast'); await p.waitForTimeout(400);
const rows = () => p.locator('.table .tr[role="row"]:not(.head):not(.newrow)').count();
check('the search finds the origin', (await rows()) === 1);
await p.locator('input[aria-label="Search"]').fill(st); await p.waitForTimeout(400);

// The default filter.
await p.locator('.filters').getByRole('button', { name: /^Status/ }).click();
await p.getByRole('dialog', { name: 'Status' }).getByRole('button', { name: 'Want' }).click(); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
await p.getByRole('button', { name: 'Make default' }).click(); await p.waitForTimeout(1500);
const fs = (await req('GET', '/api/v1/user')).settings.frontend_settings.tasks_library_filter;
check('Make default: kept in the account', JSON.stringify(fs?.statuses) === '["Want"]', JSON.stringify(fs));
check('…shown as the default', (await p.locator('.filters .dflt').count()) === 1);
await p.reload(); await p.waitForTimeout(3500);
await p.locator('input[aria-label="Search"]').fill(st); await p.waitForTimeout(400);
check('the page opens with it', (await rows()) === 1 && /Want/.test(await p.locator('.filters').innerText()), await rows());
// Another device (a fresh browser): the same.
const ctx2 = await b.newContext({ viewport: { width: 1280, height: 900 } });
await ctx2.addInitScript(([a, j]) => { localStorage.setItem('vikunja_api_url', a); localStorage.setItem('vikunja_jwt', j); localStorage.setItem('news_seen', '2099'); }, [api, jwt]);
const q = await ctx2.newPage(); await q.goto(base + '/library'); await q.waitForTimeout(4500);
check('…on another device too', /Want/.test(await q.locator('.filters').innerText()), await q.locator('.filters').innerText());
await ctx2.close();
await p.locator('h1').click(); await p.waitForTimeout(200); // closes the search's list
await p.getByRole('button', { name: 'Clear', exact: true }).click(); await p.waitForTimeout(300);
check('Clear: no filter now, Back to default offered', (await rows()) === 2 && (await p.getByRole('button', { name: 'Back to default' }).count()) === 1);
await p.getByRole('button', { name: 'Back to default' }).click(); await p.waitForTimeout(300);
check('Back to default', (await rows()) === 1);
await p.getByRole('button', { name: 'Clear', exact: true }).click(); await p.waitForTimeout(200); await p.getByRole('button', { name: 'Make default' }).click(); await p.waitForTimeout(1500);
await p.reload(); await p.waitForTimeout(3500); await p.locator('input[aria-label="Search"]').fill(st); await p.waitForTimeout(400); await p.locator('h1').click();
check('no filter as the default', (await rows()) === 2 && (await p.locator('.fbtn.on').count()) === 0);
await b.close();
for (const t of [`Wanted ${st}`, `Read ${st}`]) { const x = ((await req('GET', `/api/v1/tasks?s=${encodeURIComponent(t)}`)) ?? []).find((y) => y.title === t); if (x) await req('DELETE', `/api/v1/tasks/${x.id}`); }
console.log(`${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
