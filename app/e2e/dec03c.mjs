// 3 Dec 2026 (Lou): right-click on a task opens the bar of several tasks for it; Ongoing from the
// bar, the key p and the phone's menu. Demo account Alex. Usage: node e2e/dec03c.mjs <app> <api>
import { chromium } from 'playwright-core';
const [base, api] = process.argv.slice(2);
const jwt = (await (await fetch(api + '/api/v1/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'Alex', password: 'local-test-only-456' }) })).json()).token;
const H = { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' };
const req = async (m, p, b) => (await fetch(api + p, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined })).json().catch(() => null);
const labels = await req('GET', '/api/v1/labels?per_page=200');
const valid = labels.find((l) => l.title === 'ctx:validated');
const move = await req('PUT', '/api/v1/projects', { title: 'Right-click test' });
for (const t of ['Alpha one', 'Bravo two', 'Charlie three', 'Delta four']) { const x = await req('PUT', `/api/v1/projects/${move.id}/tasks`, { title: t }); if (valid) await req('PUT', `/api/v1/tasks/${x.id}/labels`, { label_id: valid.id }); }
let ok = 0, n = 0;
const check = (name, cond, got = '') => { n++; if (cond) ok++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : `  → ${String(got).slice(0, 300)}`}`); };
const ongoing = async (id) => ((await req('GET', `/api/v1/tasks/${id}`)).labels ?? []).some((l) => l.title === 'ctx:ongoing');
const b = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addInitScript(([a, j]) => { localStorage.setItem('vikunja_api_url', a); localStorage.setItem('vikunja_jwt', j); localStorage.setItem('news_seen', '2099'); }, [api, jwt]);
const p = await ctx.newPage();
await p.goto(base + `/project/${move.id}`); await p.waitForTimeout(4500);
const rows = p.locator('.row');
const tid = async (r) => Number(await r.getAttribute('data-task-id') ?? await r.evaluate((e) => e.closest('[data-id]')?.getAttribute('data-id')));
// Right-click a task: the bar, for that one task, and it is selected.
await rows.nth(1).click({ button: 'right', position: { x: 60, y: 12 } }); await p.waitForTimeout(300);
check('right-click: the bar of several tasks', (await p.locator('.bulk').count()) === 1 && /\b1\b/.test(await p.locator('.bulk').innerText()), await p.locator('.bulk').count());
check('…for that task, shown selected', (await rows.nth(1).evaluate((e) => e.classList.contains('selected') || e.classList.contains('picked'))));
// Ongoing from the bar.
const name1 = (await rows.nth(1).locator('.title').first().innerText()).trim();
await p.locator('.bulk').getByRole('button', { name: 'Ongoing' }).click(); await p.waitForTimeout(2500);
const t1 = ((await req('GET', `/api/v1/projects/${move.id}/tasks?per_page=100`)) ?? []).find((t) => t.title === name1) ?? (await req('GET', `/api/v1/tasks?s=${encodeURIComponent(name1)}`))?.[0];
check('the bar: Ongoing marks it', t1 && (await ongoing(t1.id)), name1);
check('…and the selection ends', (await p.locator('.bulk').count()) === 0);
// Right-click inside a selection of two keeps both.
await rows.nth(2).click({ position: { x: 4, y: 12 }, modifiers: ['ControlOrMeta'] });
await rows.nth(3).click({ position: { x: 4, y: 12 }, modifiers: ['ControlOrMeta'] }); await p.waitForTimeout(200);
await rows.nth(3).click({ button: 'right', position: { x: 60, y: 12 } }); await p.waitForTimeout(300);
check('right-click inside a selection keeps it', /\b2\b/.test(await p.locator('.bulk').innerText()), await p.locator('.bulk').innerText());
await p.keyboard.press('Escape'); await p.waitForTimeout(200);
// Key p.
await rows.nth(1).click({ position: { x: 4, y: 12 } }); await p.keyboard.press('Escape'); await p.waitForTimeout(100);
await rows.nth(1).click({ position: { x: 4, y: 12 } }); await p.keyboard.press('p'); await p.waitForTimeout(2500);
check('key p: no longer ongoing', t1 && !(await ongoing(t1.id)));
await p.keyboard.press('p'); await p.waitForTimeout(2500);
check('key p again: ongoing', t1 && (await ongoing(t1.id)));
// The home page shows it in Ongoing.
await p.goto(base + '/'); await p.waitForTimeout(3000);
check('the home page: in the Ongoing block', (await p.locator('section', { hasText: 'Ongoing' }).filter({ hasText: name1 }).count()) > 0);
// Phone menu.
const ph = await b.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
await ph.addInitScript(([a, j]) => { localStorage.setItem('vikunja_api_url', a); localStorage.setItem('vikunja_jwt', j); localStorage.setItem('news_seen', '2099'); }, [api, jwt]);
const q = await ph.newPage(); await q.goto(base + `/project/${move.id}`); await q.waitForTimeout(4500);
const r = await q.locator('.row', { hasText: name1 }).first().boundingBox();
const cdp = await ph.newCDPSession(q);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x + 120, y: r.y + 20 }] }); await q.waitForTimeout(800);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await q.waitForTimeout(600);
await q.getByRole('button', { name: 'No longer ongoing' }).click(); await q.waitForTimeout(2500);
check('phone menu: No longer ongoing', t1 && !(await ongoing(t1.id)));
await b.close();
await req('DELETE', `/api/v1/projects/${move.id}`);
console.log(`${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
