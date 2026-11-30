// 29 Nov 2026: the Planner (day / week time grid), meetings from calendar links, Settings.
// TEST Vikunja only. Usage: node e2e/nov29b.mjs <app> <api> <user> <pass>
// Meetings: written as the PC would (automations/calendars.py) into CAL_DIR (default the test PC's).
import { chromium, devices } from 'playwright-core';
import fs from 'node:fs';
const [base, api, user, pass] = process.argv.slice(2);
const CAL_DIR = process.env.CAL_DIR || '/tmp/claude-0/t/state/calendars';
const jwt = (await (await fetch(api + '/api/v1/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user, password: pass }) })).json()).token;
const H = { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' };
const req = async (m, p, b) => { for (let k = 0; k < 6; k++) { const r = await fetch(api + p, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined }).catch(() => null); if (r && (r.ok || r.status < 500)) return r.json().catch(() => null); await new Promise((x) => setTimeout(x, 400 * (k + 1))); } return null; };
let ok = 0, n = 0;
const check = (name, cond, got = '') => { n++; if (cond) ok++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  → ' + String(got).slice(0, 300)}`); };
const st = Date.now().toString(36).slice(-4);
const me = await req('GET', '/api/v1/user');
const P = await req('PUT', '/api/v1/projects', { title: `Plan ${st}` });
const labels = await req('GET', '/api/v1/labels?per_page=100');
const lab = async (t, hex) => labels.find((l) => l.title === t) ?? (await req('PUT', '/api/v1/labels', { title: t, hex_color: hex }));
const valid = await lab('ctx:validated', '4caf50'), today = await lab('today', '000000');
const mk = async (title) => { const t = await req('PUT', `/api/v1/projects/${P.id}/tasks`, { title }); for (const l of [valid, today]) await req('PUT', `/api/v1/tasks/${t.id}/labels`, { label_id: l.id }); return t; };
const a = await mk(`write the report ${st}`), b2 = await mk(`call the bank ${st}`);
const day0 = new Date(); day0.setHours(0, 0, 0, 0);
const at = (h, m = 0) => { const d = new Date(day0); d.setHours(h, m, 0, 0); return d; };
fs.mkdirSync(CAL_DIR, { recursive: true });
const calFile = `${CAL_DIR}/${me.id}.json`;
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
fs.writeFileSync(calFile, JSON.stringify({ key: 'x', at: Date.now() / 1000, updated: new Date().toISOString(), failed: [], events: [
	{ start: at(14).toISOString().replace('.000', ''), end: at(15).toISOString().replace('.000', ''), title: `Board meeting ${st}`, allDay: false, cal: 0 },
	{ start: ymd(day0), end: ymd(new Date(day0.getTime() + 86400e3)), title: `Holiday ${st}`, allDay: true, cal: 0 }
] }));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const init = ([x, j, m]) => { if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', '1'); localStorage.setItem('vikunja_api_url', x); localStorage.setItem('vikunja_jwt', j); localStorage.setItem('news_seen', '2099'); localStorage.setItem('view', 'all'); if (m) localStorage.setItem('planner_mode', m); else localStorage.removeItem('planner_mode'); };
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
await ctx.addInitScript(init, [api, jwt, 'day']);
const p = await ctx.newPage();

// Settings
await p.goto(base + '/settings?tab=settings'); await p.waitForTimeout(4000);
const sec = p.locator('section.features');
check('Settings: Planner and Meetings in the planner, ticked', (await sec.getByLabel('Planner', { exact: false }).first().isChecked()) && (await sec.getByLabel('Meetings in the planner', { exact: false }).isChecked()));
await sec.getByLabel('New calendar link').fill('webcal://calendar.google.com/calendar/ical/secret/basic.ics');
await sec.getByRole('button', { name: 'Add', exact: true }).click(); await p.waitForTimeout(1500);
let fs1 = (await req('GET', '/api/v1/user')).settings?.frontend_settings ?? {};
check('…a calendar link is saved on the account, shown by its name only', (fs1.tasks_calendar_urls ?? []).length === 1 && (await sec.locator('.cal-link').innerText()).includes('Google Calendar') && !(await sec.locator('.cal-link').innerText()).includes('secret'), JSON.stringify(fs1.tasks_calendar_urls));
await sec.getByRole('button', { name: 'Remove calendar link 1' }).click(); await p.waitForTimeout(1500);
fs1 = (await req('GET', '/api/v1/user')).settings?.frontend_settings ?? {};
check('…and removed', (fs1.tasks_calendar_urls ?? []).length === 0, JSON.stringify(fs1.tasks_calendar_urls));

// Planner, day view (computer)
await p.goto(base + '/planner'); await p.waitForTimeout(3500);
check('menu: Planner', (await p.locator('nav.places a[href="/planner"]').count()) === 1);
check('To plan: today’s tasks', (await p.locator('.toplan .item', { hasText: `write the report ${st}` }).count()) === 1);
check('a meeting from the calendar, greyed, at its time', (await p.locator('.block.meeting', { hasText: `Board meeting ${st}` }).count()) === 1 && (await p.locator('.block.meeting', { hasText: `Board meeting ${st}` }).innerText()).includes('14:00–15:00'));
check('an all-day meeting above the day', (await p.locator('.allday', { hasText: `Holiday ${st}` }).count()) === 1);
const col = p.locator('.col').first();
const HOUR = 48, FIRST = 6;
await p.locator('.grid').evaluate((g) => g.scrollTo({ top: 0 }));
await p.locator('.toplan .item', { hasText: `write the report ${st}` }).dragTo(col, { targetPosition: { x: 60, y: (10 - FIRST) * HOUR + 2 } });
await p.waitForTimeout(2500);
let t = await req('GET', `/api/v1/tasks/${a.id}`);
check('drag onto 10:00: planned 10:00–11:00', new Date(t.start_date).getTime() === at(10).getTime() && new Date(t.end_date).getTime() === at(11).getTime(), JSON.stringify([t.start_date, t.end_date]));
const blk = p.locator('.block.task', { hasText: `write the report ${st}` });
check('…a block on the grid; the panel marks it as planned (30 Nov 2026)', (await blk.count()) === 1 && (await p.locator('.toplan .item', { hasText: `write the report ${st}` }).locator('.in').count()) >= 1);
// move down one hour
let bb = await blk.boundingBox();
await p.mouse.move(bb.x + 20, bb.y + 10); await p.mouse.down(); await p.mouse.move(bb.x + 20, bb.y + 10 + HOUR / 2, { steps: 4 }); await p.mouse.move(bb.x + 20, bb.y + 10 + HOUR, { steps: 4 }); await p.mouse.up();
await p.waitForTimeout(2500);
t = await req('GET', `/api/v1/tasks/${a.id}`);
check('drag the block one hour down: 11:00–12:00', new Date(t.start_date).getTime() === at(11).getTime() && new Date(t.end_date).getTime() === at(12).getTime(), JSON.stringify([t.start_date, t.end_date]));
// resize +30 min
bb = await blk.boundingBox();
await p.mouse.move(bb.x + 20, bb.y + bb.height - 3); await p.mouse.down(); await p.mouse.move(bb.x + 20, bb.y + bb.height - 3 + HOUR / 2, { steps: 5 }); await p.mouse.up();
await p.waitForTimeout(2500);
t = await req('GET', `/api/v1/tasks/${a.id}`);
check('drag its lower edge: 11:00–12:30', new Date(t.end_date).getTime() === at(12, 30).getTime(), t.end_date);
// overlap with the meeting: side by side
await p.locator('.toplan .item', { hasText: `call the bank ${st}` }).dragTo(col, { targetPosition: { x: 60, y: (14 - FIRST) * HOUR + 2 } });
await p.waitForTimeout(2500);
const mb = await p.locator('.block.meeting', { hasText: `Board meeting ${st}` }).boundingBox(), cb = await p.locator('.block.task', { hasText: `call the bank ${st}` }).boundingBox();
check('a task at the meeting’s time: side by side, not on top', cb && mb && (cb.x >= mb.x + mb.width - 2 || mb.x >= cb.x + cb.width - 2), JSON.stringify([mb, cb]));
// click opens
await p.locator('.block.task', { hasText: `call the bank ${st}` }).click(); await p.waitForTimeout(500);
await p.getByRole('menuitem', { name: 'Open the task' }).click(); await p.waitForTimeout(1500);
check('a click on a block: its menu, Open the task (30 Nov 2026)', p.url().includes(`/task/${b2.id}`), p.url());
await p.goBack(); await p.waitForTimeout(2000);
// × unplans
await blk.click(); await p.waitForTimeout(400); await p.getByRole('menuitem', { name: 'Take off the planner' }).click(); await p.waitForTimeout(2500);
t = await req('GET', `/api/v1/tasks/${a.id}`);
check('Take off the planner: off the grid (its start stays)', (!t.end_date || t.end_date.startsWith('0001')) && new Date(t.start_date).getTime() === at(11).getTime() && (await blk.count()) === 0, JSON.stringify([t.start_date, t.end_date]));
// week view
await p.getByRole('radio', { name: 'Week' }).click(); await p.waitForTimeout(800);
check('Week: seven days, today marked', (await p.locator('.col').count()) === 7 && (await p.locator('.dhead.today').count()) === 1);
// meetings switched off
await p.goto(base + '/settings?tab=settings'); await p.waitForTimeout(2500);
await sec.getByLabel('Meetings in the planner', { exact: false }).uncheck(); await p.waitForTimeout(1500);
await p.goto(base + '/planner'); await p.waitForTimeout(3000);
check('Meetings unticked: none shown', (await p.locator('.block.meeting').count()) === 0);
await p.goto(base + '/settings?tab=settings'); await p.waitForTimeout(2500);
await sec.getByLabel('Meetings in the planner', { exact: false }).check(); await p.waitForTimeout(1500);
await ctx.close();

// Phone: day view, tap a task then a time
const pc = await browser.newContext({ ...devices['Pixel 5'] });
await pc.addInitScript(init, [api, jwt, null]);
const ph = await pc.newPage();
await ph.goto(base + '/planner'); await ph.waitForTimeout(4000);
check('phone: the day view', (await ph.locator('.col').count()) === 1);
await ph.locator('.grid').evaluate((g) => g.scrollTo({ top: 0 }));
await ph.locator('.toplan .item', { hasText: `write the report ${st}` }).tap(); await ph.waitForTimeout(300);
const pcol = await ph.locator('.col').first().boundingBox();
await ph.mouse.click(pcol.x + 30, pcol.y + (9 - FIRST) * HOUR + 2); await ph.waitForTimeout(2500);
t = await req('GET', `/api/v1/tasks/${a.id}`);
check('phone: tap the task, then 9:00: planned there', new Date(t.start_date).getTime() === at(9).getTime() && t.end_date && !t.end_date.startsWith('0001'), JSON.stringify([t.start_date, t.end_date]));
check('phone: nothing wider than the screen', await ph.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
await browser.close();
fs.rmSync(calFile, { force: true });
for (const x of [a, b2]) await req('DELETE', `/api/v1/tasks/${x.id}`);
await req('DELETE', `/api/v1/projects/${P.id}`);
console.log(`${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
