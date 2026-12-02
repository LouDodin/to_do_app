// 30 Nov 2026 (Lou Canava's feedback on the Planner): the List and every other task beside the
// grid; a task in several slots (drop it again, Alt-drag, Duplicate); a weekly repeat changed for
// one week or every week; a slot ticked done for its day; Mon–Fri; full screen (Esc); short blocks
// keep their title. TEST Vikunja only. Usage: node e2e/nov30c.mjs <app> <api> <user> <pass>
import { chromium, devices } from 'playwright-core';
const [base, api, user, pass] = process.argv.slice(2);
const jwt = (await (await fetch(api + '/api/v1/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user, password: pass }) })).json()).token;
const H = { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' };
const req = async (m, p, b) => { for (let k = 0; k < 6; k++) { const r = await fetch(api + p, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined }).catch(() => null); if (r && (r.ok || r.status < 500)) return r.json().catch(() => null); await new Promise((x) => setTimeout(x, 400 * (k + 1))); } return null; };
let ok = 0, n = 0;
const check = (name, cond, got = '') => { n++; if (cond) ok++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  → ' + String(got).slice(0, 300)}`); };
const st = Date.now().toString(36).slice(-4);
const P = await req('PUT', '/api/v1/projects', { title: `Slots ${st}` });
const labels = await req('GET', '/api/v1/labels?per_page=100');
const valid = labels.find((l) => l.title === 'ctx:validated') ?? (await req('PUT', '/api/v1/labels', { title: 'ctx:validated', hex_color: '4caf50' }));
const mk = async (title, o = {}) => { const t = await req('PUT', `/api/v1/projects/${P.id}/tasks`, { title, ...o }); await req('PUT', `/api/v1/tasks/${t.id}/labels`, { label_id: valid.id }); return t; };
const day0 = new Date(); day0.setHours(0, 0, 0, 0);
const monday = new Date(day0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
const dayN = (i, h = 0, m = 0) => { const d = new Date(monday); d.setDate(d.getDate() + i); d.setHours(h, m, 0, 0); return d; };
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const X = await mk(`gym session ${st}`);
const Y = await mk(`quick call ${st}`, { start_date: dayN(0, 9).toISOString(), end_date: dayN(0, 9, 15).toISOString() });
const pl = async () => (await req('GET', '/api/v1/user')).settings?.frontend_settings?.tasks_planner ?? {};
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const init = ([x, j, m]) => { if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', '1'); localStorage.setItem('vikunja_api_url', x); localStorage.setItem('vikunja_jwt', j); localStorage.setItem('news_seen', '2099'); localStorage.setItem('view', 'all'); localStorage.setItem('planner_mode', m); localStorage.removeItem('planner_workweek'); localStorage.removeItem('tasks_planner_v1'); };
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
await ctx.addInitScript(init, [api, jwt, 'week']);
const p = await ctx.newPage();
const errors = []; p.on('pageerror', (e) => errors.push(e.message));
await p.goto(base + '/planner'); await p.waitForTimeout(4500);
const HOUR = 48, FIRST = 6;
await p.locator('.grid').evaluate((g) => g.scrollTo({ top: 0 }));
const col = (i) => p.locator('.col').nth(i);
const item = p.locator('.toplan .item', { hasText: `gym session ${st}` });
// A new task with no date: under To consider › Recently added (folded at first), since 30 Nov evening.
await p.locator('.toplan details', { has: p.locator('.item', { hasText: `gym session ${st}` }) }).locator('summary').click(); await p.waitForTimeout(300);
check('beside the grid: the List, To consider and every other task', (await p.locator('.toplan h2', { hasText: 'To consider' }).count()) === 1 && (await item.isVisible()));
await item.dragTo(col(1), { targetPosition: { x: 30, y: (10 - FIRST) * HOUR + 2 } }); await p.waitForTimeout(2000);
let t = await req('GET', `/api/v1/tasks/${X.id}`);
if (process.env.DBG_X) console.log('DBG', await p.evaluate((st) => [...document.querySelectorAll('.toplan .item')].filter((e) => e.textContent.includes('gym session ' + st)).map((e) => [e.closest('details')?.open, e.closest('details')?.querySelector('summary')?.textContent, e.getBoundingClientRect().height]), st));
check('dropped on Tuesday 10:00: planned there', new Date(t.start_date).getTime() === dayN(1, 10).getTime(), t.start_date);
await item.first().dragTo(col(3), { targetPosition: { x: 30, y: (12 - FIRST) * HOUR + 2 } }); await p.waitForTimeout(2500);
let d = await pl();
const blocks = () => p.locator('.block.task', { hasText: `gym session ${st}` });
check('dropped again on Thursday 12:00: one more slot (the first stays)', (d.slots?.[X.id] ?? []).length === 1 && (await blocks().count()) === 2 && new Date((await req('GET', `/api/v1/tasks/${X.id}`)).start_date).getTime() === dayN(1, 10).getTime(), JSON.stringify(d.slots));
// Alt-drag the Thursday block to Friday
let bb = await p.locator(`.col >> nth=3`).locator('.block.task', { hasText: `gym session ${st}` }).boundingBox();
const fri = await col(4).boundingBox();
await p.keyboard.down('Alt'); await p.mouse.move(bb.x + 30, bb.y + 20); await p.mouse.down(); await p.mouse.move(fri.x + 30, bb.y + 20, { steps: 6 }); await p.mouse.up(); await p.keyboard.up('Alt');
await p.waitForTimeout(2500);
d = await pl();
check('Alt-drag a block: a copy on Friday, Thursday kept', (d.slots?.[X.id] ?? []).length === 2 && (await blocks().count()) === 3, JSON.stringify(d.slots));
// tick Tuesday done
await col(1).locator('.block.task', { hasText: `gym session ${st}` }).getByRole('button', { name: /^Done/ }).click(); await p.waitForTimeout(2000);
d = await pl();
t = await req('GET', `/api/v1/tasks/${X.id}`);
check('tick a slot: done for that day, the task stays open', Object.keys(d.done ?? {}).some((k) => k.startsWith(`${X.id}:m:`)) && !t.done && (await col(1).locator('.block.task.done', { hasText: `gym session ${st}` }).count()) === 1, JSON.stringify(d.done));
// Thursday: repeat every week, Wednesdays too
await col(3).locator('.block.task', { hasText: `gym session ${st}` }).click(); await p.waitForTimeout(400);
await p.getByRole('menuitem', { name: /Repeat every week/ }).click(); await p.waitForTimeout(400);
await p.getByRole('dialog').getByRole('button', { name: 'Wed' }).click();
await p.getByRole('dialog').getByRole('button', { name: 'Save' }).click(); await p.waitForTimeout(2500);
d = await pl();
check('Repeat every week (Wed and Thu, 12:00–13:00)', JSON.stringify(d.rules?.[X.id]?.days) === '[2,3]' && d.rules[X.id].start === '12:00' && d.rules[X.id].min === 60 && (d.slots?.[X.id] ?? []).length === 1, JSON.stringify(d.rules));
check('…Wednesday and Thursday blocks, marked as repeating; Tuesday and Friday stay', (await p.locator('.block.task.repeat', { hasText: `gym session ${st}` }).count()) === 2 && (await blocks().count()) === 4, await blocks().count());
// Wednesday one hour later, this week only
bb = await col(2).locator('.block.task', { hasText: `gym session ${st}` }).boundingBox();
await p.mouse.move(bb.x + 30, bb.y + 20); await p.mouse.down(); await p.mouse.move(bb.x + 30, bb.y + 20 + HOUR / 2, { steps: 4 }); await p.mouse.move(bb.x + 30, bb.y + 20 + HOUR, { steps: 4 }); await p.mouse.up();
await p.waitForTimeout(600);
check('moving a repeat asks: this week only, or every week', (await p.getByRole('button', { name: 'This week only' }).count()) === 1 && (await p.getByRole('button', { name: 'Every week' }).count()) === 1);
await p.getByRole('button', { name: 'This week only' }).click(); await p.waitForTimeout(2500);
d = await pl();
const mv = d.rules?.[X.id]?.moved?.[ymd(dayN(2))];
check('This week only: Wednesday 13:00 this week, 12:00 the others', mv && new Date(mv.s).getTime() === dayN(2, 13).getTime() && d.rules[X.id].start === '12:00', JSON.stringify(d.rules?.[X.id]));
await p.getByRole('button', { name: 'Next', exact: true }).click(); await p.waitForTimeout(800);
const wedNext = await col(2).locator('.block.task', { hasText: `gym session ${st}` }).innerText().catch(() => '');
check('…next week Wednesday is at 12:00', wedNext.includes('12:00'), wedNext);
// Thursday 30 min later, every week (from next week's block)
bb = await col(3).locator('.block.task', { hasText: `gym session ${st}` }).boundingBox();
await p.mouse.move(bb.x + 30, bb.y + 20); await p.mouse.down(); await p.mouse.move(bb.x + 30, bb.y + 20 + HOUR / 2, { steps: 5 }); await p.mouse.up();
await p.waitForTimeout(600);
await p.getByRole('button', { name: 'Every week' }).click(); await p.waitForTimeout(2500);
d = await pl();
check('Every week: the repeat moves to 12:30', d.rules?.[X.id]?.start === '12:30', JSON.stringify(d.rules?.[X.id]));
// take next week's Wednesday off, only that one
await col(2).locator('.block.task', { hasText: `gym session ${st}` }).click(); await p.waitForTimeout(400);
await p.getByRole('menuitem', { name: 'Take off the planner' }).click(); await p.waitForTimeout(400);
await p.getByRole('button', { name: 'This one only' }).click(); await p.waitForTimeout(2500);
d = await pl();
const nextWed = new Date(dayN(2)); nextWed.setDate(nextWed.getDate() + 7);
check('Take off one repeat: only that week', d.rules?.[X.id]?.skip?.[ymd(nextWed)] === true && (await col(2).locator('.block.task', { hasText: `gym session ${st}` }).count()) === 0 && (await col(3).locator('.block.task', { hasText: `gym session ${st}` }).count()) === 1, JSON.stringify(d.rules?.[X.id]));
await p.getByRole('button', { name: 'Previous', exact: true }).click(); await p.waitForTimeout(600);
// Mon–Fri and full screen
await p.getByRole('button', { name: 'Mon–Fri' }).click(); await p.waitForTimeout(400);
check('Mon–Fri: five days', (await p.locator('.col').count()) === 5);
await p.getByRole('button', { name: 'Mon–Fri' }).click(); await p.waitForTimeout(300);
await p.getByRole('button', { name: 'Full screen' }).click(); await p.waitForTimeout(500);
const big = await p.locator('.planner.big').boundingBox();
check('Full screen: the whole window', big && big.width >= 1399 && big.height >= 999, JSON.stringify(big));
await p.keyboard.press('Escape'); await p.waitForTimeout(400);
check('…Esc leaves it (and stays on the Planner)', (await p.locator('.planner.big').count()) === 0 && p.url().endsWith('/planner'), p.url());
// a 15-minute task keeps its title
const yb = p.locator('.block.task', { hasText: `quick call ${st}` });
const ytitle = await yb.locator('.bt').boundingBox().catch(() => null);
check('a 15-minute block shows its title', (await yb.count()) === 1 && ytitle && ytitle.height >= 10 && ytitle.width >= 40, JSON.stringify(ytitle));
check('no script error', errors.length === 0, errors.join(' | '));
await ctx.close();
// Phone: a tap on a block opens its menu (the quick call moved to today 10:00–11:00)
await req('POST', `/api/v1/tasks/${Y.id}`, { ...(await req('GET', `/api/v1/tasks/${Y.id}`)), start_date: (() => { const x = new Date(day0); x.setHours(10); return x.toISOString(); })(), end_date: (() => { const x = new Date(day0); x.setHours(11); return x.toISOString(); })() });
const pc = await browser.newContext({ ...devices['Pixel 5'] });
await pc.addInitScript(init, [api, jwt, 'day']);
const ph = await pc.newPage();
await ph.goto(base + '/planner'); await ph.waitForTimeout(4000);
const yb2 = ph.locator('.block.task', { hasText: `quick call ${st}` });
await yb2.scrollIntoViewIfNeeded(); await yb2.tap(); await ph.waitForTimeout(500);
check('phone: a tap on a block opens its menu', (await ph.getByRole('menu').count()) === 1);
check('phone: nothing wider than the screen', await ph.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
await browser.close();
for (const x of [X, Y]) await req('DELETE', `/api/v1/tasks/${x.id}`);
await req('DELETE', `/api/v1/projects/${P.id}`);
console.log(`${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
