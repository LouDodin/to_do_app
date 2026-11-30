// 30 Nov 2026 (evening, Lou Canava): the Completed page; column names that stay at the top, in
// project sections too; the label picker's closest match with Shift+Enter; the Planner's panel
// pulled wider (projects and labels, Tomorrow's groups); a meeting's details.
// TEST Vikunja only. Usage: node e2e/nov30d.mjs <app> <api> <user> <pass> [pcRoot]
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const [base, api, user, pass, pcRoot = '/tmp/claude-0/t'] = process.argv.slice(2);
const jwt = (await (await fetch(api + '/api/v1/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user, password: pass }) })).json()).token;
const H = { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' };
const req = async (m, p, b) => { for (let k = 0; k < 6; k++) { const r = await fetch(api + p, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined }).catch(() => null); if (r && (r.ok || r.status < 500)) return r.json().catch(() => null); await new Promise((x) => setTimeout(x, 400 * (k + 1))); } return null; };
let ok = 0, n = 0;
const check = (name, cond, got = '') => { n++; if (cond) ok++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  → ' + String(got).slice(0, 300)}`); };
const st = Date.now().toString(36).slice(-4);
const me = await req('GET', '/api/v1/user');
const P = await req('PUT', '/api/v1/projects', { title: `Eve ${st}` });
const labels = await req('GET', '/api/v1/labels?per_page=100');
const lab = async (t, hex) => labels.find((l) => l.title === t) ?? (await req('PUT', '/api/v1/labels', { title: t, hex_color: hex }));
const valid = await lab('ctx:validated', '4caf50'), na = await lab('next-action', '5f5ff6');
const e1 = await lab(`🔥Energy${st}`, 'ff473d'), e3 = await lab(`🔥🔥🔥Energy${st}`, 'ff473d'), q15 = await lab(`<15m${st}`, '00bcd4');
const mk = async (title, ls = []) => { const t = await req('PUT', `/api/v1/projects/${P.id}/tasks`, { title }); for (const l of [valid, ...ls]) await req('PUT', `/api/v1/tasks/${t.id}/labels`, { label_id: l.id }); return t; };
const sec = await req('PUT', `/api/v1/projects/${P.id}/buckets`, { title: 'unused' }).catch(() => null);
void sec;
const tasks = [];
for (let i = 0; i < 30; i++) tasks.push(await mk(`row ${String(i).padStart(2, '0')} ${st}`, i === 0 ? [na] : []));
const old = await mk(`ticked by mistake ${st}`);
await req('POST', `/api/v1/tasks/${old.id}`, { ...(await req('GET', `/api/v1/tasks/${old.id}`)), done: true });
// A meeting with details, today 10:00–11:00, as the PC writes it.
const t10 = new Date(); t10.setHours(10, 0, 0, 0);
fs.mkdirSync(`${pcRoot}/state/calendars`, { recursive: true });
fs.writeFileSync(`${pcRoot}/state/calendars/${me.id}.json`, JSON.stringify({ updated: new Date().toISOString(), failed: [], events: [{ start: t10.toISOString().replace('.000', ''), end: new Date(t10.getTime() + 3600e3).toISOString().replace('.000', ''), title: `Project review ${st}`, allDay: false, description: 'Agenda:\n1. Figures\nhttps://example.org/notes', location: 'Room 4', link: 'https://teams.microsoft.com/l/meetup-join/abc', organiser: 'Ann Lee', guests: ['Lou Canava', 'bob@example.org'] }] }));

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 800 } });
await ctx.addInitScript(([x, j]) => { if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', '1'); localStorage.setItem('vikunja_api_url', x); localStorage.setItem('vikunja_jwt', j); localStorage.setItem('news_seen', '2099'); localStorage.setItem('view', 'all'); localStorage.setItem('planner_mode', 'day'); localStorage.removeItem('planner_panel_w'); }, [api, jwt]);
const p = await ctx.newPage();
const errors = []; p.on('pageerror', (e) => errors.push(e.message));
await p.goto(base + '/'); await p.waitForTimeout(5000);
// Completed
check('menu: Completed, before the Bin', (await p.locator('nav.places a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))).join().includes('/completed,/bin'));
await p.goto(base + '/completed'); await p.waitForTimeout(2500);
const row = p.locator('.row', { hasText: `ticked by mistake ${st}` });
check('Completed: the task under Today', (await p.locator('section.day', { hasText: 'Today' }).locator('.row', { hasText: `ticked by mistake ${st}` }).count()) === 1);
await row.getByRole('checkbox').first().click().catch(async () => row.locator('.checkbox').first().click()); await p.waitForTimeout(2500);
check('…untick it: open again', (await req('GET', `/api/v1/tasks/${old.id}`)).done === false);
// Project: column names, sticky
await p.goto(base + `/project/${P.id}`); await p.waitForTimeout(2500);
const head = p.locator('.head').first();
check('project: the column names (Task, Project, Start, Due, Links)', (await head.innerText()).replace(/\s+/g, ' ').trim() === 'Task Project Start Due Links', await head.innerText());
await p.locator('main').evaluate((m) => m.scrollTo({ top: 700 })); await p.waitForTimeout(300);
const hb = await head.boundingBox(), mb = await p.locator('main').boundingBox();
check('…they stay at the top while scrolling', hb && Math.abs(hb.y - mb.y) < 3, JSON.stringify([hb?.y, mb?.y]));
await p.locator('main').evaluate((m) => m.scrollTo({ top: 0 }));
// Label picker: closest match, Shift+Enter
await p.locator('.row', { hasText: `row 05 ${st}` }).locator('.title').first().click({ position: { x: 2, y: 2 } }).catch(() => {});
await p.keyboard.press('Escape');
await p.locator('.row', { hasText: `row 05 ${st}` }).click({ position: { x: 300, y: 10 }, modifiers: ['Control'] }); await p.waitForTimeout(300);
await p.keyboard.press('l'); await p.waitForTimeout(400);
const pop = p.getByRole('dialog', { name: 'Edit labels' });
await pop.locator('input[type=text]').fill(`energy${st}`); await p.waitForTimeout(300);
check('label picker: the closest label is highlighted as you type', ((await pop.locator('.option.hi').innerText()) || '').includes(`Energy${st}`), await pop.locator('.option.hi').innerText().catch(() => ''));
await pop.locator('input[type=text]').fill(`🔥🔥🔥e`); await p.waitForTimeout(200);
await pop.locator("input[type=text]").fill(`15m${st}`); await p.waitForTimeout(300);
await p.keyboard.press('Shift+Enter'); await p.waitForTimeout(1500);
await pop.locator('input[type=text]').fill(`nxt`); await p.waitForTimeout(300);
check('…abbreviations too ("nxt" → next-action)', ((await pop.locator('.option.hi').innerText()) || '').includes('next-action'));
await p.keyboard.press('Shift+Enter'); await p.waitForTimeout(1500);
const tl = (await req('GET', `/api/v1/tasks/${tasks[5].id}`)).labels.map((l) => l.title);
check('…Shift+Enter adds it, the box stays open for the next', tl.includes(`<15m${st}`) && tl.includes('next-action') && (await pop.count()) === 1 && (await pop.locator('input[type=text]').inputValue()) === '', JSON.stringify(tl));
await p.keyboard.press('Escape');
// Planner: panel wider, labels and project, To consider, meeting details
await p.goto(base + '/planner'); await p.waitForTimeout(3500);
const panel = p.locator('aside.toplan');
const w0 = (await panel.boundingBox()).width;
const rz = await p.locator('.resize').boundingBox();
await p.mouse.move(rz.x + 4, rz.y + 100); await p.mouse.down(); await p.mouse.move(rz.x + 204, rz.y + 100, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(400);
const w1 = (await panel.boundingBox()).width;
check('Planner: the list pulled 200 px wider', Math.abs(w1 - w0 - 200) < 6, JSON.stringify([w0, w1]));
check('…tasks then show their project and labels', (await panel.locator('.item .meta', { hasText: `Eve ${st}` }).count()) >= 1 && (await panel.locator('.item .lab', { hasText: 'next-action' }).count()) >= 1);
check('…and Tomorrow’s groups (To consider › Next actions)', (await panel.locator('h2', { hasText: 'To consider' }).count()) === 1 && (await panel.locator('summary', { hasText: 'Next actions' }).count()) === 1);
await p.reload(); await p.waitForTimeout(3000);
check('…the width is remembered', Math.abs((await panel.boundingBox()).width - w1) < 3);
const mt = p.locator('.block.meeting', { hasText: `Project review ${st}` });
await mt.scrollIntoViewIfNeeded(); await mt.click(); await p.waitForTimeout(500);
const dlg = p.getByRole('dialog', { name: `Project review ${st}` });
check('a click on a meeting: its details (place, Join, organiser, guests, description)', (await dlg.count()) === 1 && (await dlg.getByRole('link', { name: 'Join the meeting' }).getAttribute('href')) === 'https://teams.microsoft.com/l/meetup-join/abc' && /Room 4/.test(await dlg.innerText()) && /Ann Lee/.test(await dlg.innerText()) && /Lou Canava, bob@example.org/.test(await dlg.innerText()) && (await dlg.getByRole('link', { name: 'https://example.org/notes' }).count()) === 1, await dlg.innerText().catch(() => ''));
check('no script error', errors.length === 0, errors.join(' | '));
await browser.close();
fs.rmSync(`${pcRoot}/state/calendars/${me.id}.json`, { force: true });
for (const t of [...tasks, old]) await req('DELETE', `/api/v1/tasks/${t.id}`);
for (const l of [e1, e3, q15]) await req('DELETE', `/api/v1/labels/${l.id}`);
await req('DELETE', `/api/v1/projects/${P.id}`);
console.log(`${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
