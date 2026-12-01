// 1 Dec 2026 (Lou): a new task with Waiting for straight away (the hourglass in the New task
// window), and New on the Waiting for page, with Waiting for already on.
// TEST Vikunja only. Usage: node e2e/dec01b.mjs <app> <api> <user> <pass>
import { chromium } from 'playwright-core';
const [base, api, user, pass] = process.argv.slice(2);
const jwt = (await (await fetch(api + '/api/v1/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user, password: pass }) })).json()).token;
const H = { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' };
const req = async (m, p, b) => (await fetch(api + p, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined })).json().catch(() => null);
let ok = 0, n = 0;
const check = (name, cond, got = '') => { n++; if (cond) ok++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  → ' + String(got).slice(0, 300)}`); };
const st = Date.now().toString(36).slice(-4);
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const find = async (title) => ((await req('GET', `/api/v1/tasks?filter=${encodeURIComponent(`title like '%${title}%'`)}`)) ?? []).find((t) => t.title === title);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
await ctx.addInitScript(([x, j]) => { localStorage.setItem('vikunja_api_url', x); localStorage.setItem('vikunja_jwt', j); localStorage.setItem('news_seen', '2099'); localStorage.setItem('view', 'all'); }, [api, jwt]);
const p = await ctx.newPage();
const errors = []; p.on('pageerror', (e) => errors.push(e.message));
await p.goto(base + '/waiting'); await p.waitForTimeout(4500);
await p.getByRole('button', { name: 'New', exact: true }).click(); await p.waitForTimeout(500);
let d = p.getByRole('dialog', { name: 'New task' });
check('Waiting for page › New: the hourglass already on, who and when ready', (await d.getByRole('button', { name: 'Waiting for' }).getAttribute('aria-pressed')) === 'true' && (await d.getByLabel('Waiting for: who or what').count()) === 1);
await d.getByLabel('Task', { exact: true }).fill(`Contract back ${st}`);
await d.getByLabel('Waiting for: who or what').fill('Anna, the signed contract');
await d.getByRole('button', { name: 'In a week' }).click();
await d.getByLabel('Waiting for: who or what').press('Enter'); await p.waitForTimeout(3000);
const week = new Date(); week.setDate(week.getDate() + 7);
let t = await find(`Contract back ${st}`);
check('…created waiting for Anna, follow-up in a week', t && t.labels.some((l) => l.title === 'waiting-for') && t.description.startsWith(`[waiting-for:${ymd(week)}] Anna, the signed contract`), JSON.stringify(t && [t.labels.map((l) => l.title), t.description]));

check('…and listed on the page', (await p.locator('.row', { hasText: `Contract back ${st}` }).count()) === 1, await p.locator('main').innerText());
// From anywhere: n, then the hourglass
await p.goto(base + '/'); await p.waitForTimeout(2500);
await p.keyboard.press('n'); await p.waitForTimeout(500);
d = p.getByRole('dialog', { name: 'New task' });
check('New task window: the hourglass, off at first', (await d.getByRole('button', { name: 'Waiting for' }).getAttribute('aria-pressed')) === 'false' && (await d.getByLabel('Waiting for: who or what').count()) === 0);
await d.getByLabel('Task', { exact: true }).fill(`Bank answer ${st}`);
await d.getByRole('button', { name: 'Waiting for' }).click();
await d.getByLabel('Waiting for: who or what').fill('the bank');
await d.getByLabel('Waiting for: who or what').press('Enter'); await p.waitForTimeout(3000);
t = await find(`Bank answer ${st}`);
check('…on: waiting for the bank, no follow-up day', t && t.labels.some((l) => l.title === 'waiting-for') && t.description.startsWith('[waiting-for] the bank'), JSON.stringify(t && [t.labels.map((l) => l.title), t.description]));
check('no script error', errors.length === 0, errors.join(' | '));
await browser.close();
for (const x of [`Contract back ${st}`, `Bank answer ${st}`]) { const y = await find(x); if (y) await req('DELETE', `/api/v1/tasks/${y.id}`); }
console.log(`${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
