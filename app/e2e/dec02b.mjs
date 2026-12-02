// 2 Dec 2026 (Lou): "check all the basic user clicks… all these little things we don't think
// about". Clicks and keys that must behave the same everywhere. Demo account Alex.
// Usage: node e2e/dec02b.mjs <app> <api>
import { chromium } from 'playwright-core';
const [base, api] = process.argv.slice(2);
const jwt = (await (await fetch(api + '/api/v1/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'Alex', password: 'local-test-only-456' }) })).json()).token;
const H = { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' };
const req = async (m, p, b) => (await fetch(api + p, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined })).json().catch(() => null);
const projects = await req('GET', '/api/v1/projects');
const move = projects.find((p) => p.title === 'Move flat');
let ok = 0, n = 0;
const check = (name, cond, got = '') => { n++; if (cond) ok++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : `  → ${got}`}`); };
const b = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addInitScript(([a, j]) => { localStorage.setItem('vikunja_api_url', a); localStorage.setItem('vikunja_jwt', j); localStorage.setItem('news_seen', '2099'); }, [api, jwt]);
const p = await ctx.newPage();
let dialogs = 0;
p.on('dialog', async (d) => { dialogs++; await d.dismiss(); });
const empty = async () => { const bx = await p.locator('main').boundingBox(); await p.mouse.click(bx.x + bx.width - 20, bx.y + bx.height - 10); await p.waitForTimeout(250); };
await p.goto(base + `/project/${move.id}`); await p.waitForTimeout(4000);
const row = () => p.locator('.row').first();
const sel = (x) => x.click({ position: { x: 4, y: 12 } });

// Pop-ups close on a click elsewhere.
await sel(row()); await p.keyboard.press('l'); await p.waitForTimeout(300);
const lp = await p.locator('.pop, .popover').count();
await empty();
check('label box: a click elsewhere closes it', lp > 0 && (await p.locator('.pop, .popover').count()) === 0, lp);
await sel(row()); await p.keyboard.press('m'); await p.waitForTimeout(300);
await empty();
check('project picker: a click elsewhere closes it', (await p.locator('.popover').count()) === 0);
// Escape: first closes, then unselects.
await sel(row()); await p.keyboard.press('m'); await p.waitForTimeout(300);
await p.keyboard.press('Escape'); await p.waitForTimeout(200);
check('Esc closes the picker, the task stays selected', (await p.locator('.popover').count()) === 0 && (await p.locator('.row.selected').count()) === 1);
await p.keyboard.press('Escape'); await p.waitForTimeout(200);
check('Esc again unselects', (await p.locator('.row.selected').count()) === 0);
// Renaming in place: a click elsewhere keeps the new name.
const t1 = await req('PUT', `/api/v1/projects/${move.id}/tasks`, { title: 'Rename me' });
await p.reload(); await p.waitForTimeout(4000);
const r1 = p.locator('.row', { hasText: 'Rename me' }).first();
await sel(r1); await p.keyboard.press('r'); await p.waitForTimeout(300);
await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.type('Renamed by a click away');
await empty();
check('rename: a click elsewhere keeps the new name', (await p.locator('.row', { hasText: 'Renamed by a click away' }).count()) === 1 && (await p.locator('.row input').count()) === 0);
// Several selected: a click on an empty space ends it.
const rows = p.locator('.row');
await rows.nth(0).click({ position: { x: 4, y: 12 }, modifiers: ['ControlOrMeta'] });
await rows.nth(1).click({ position: { x: 4, y: 12 }, modifiers: ['ControlOrMeta'] });
await p.waitForTimeout(200);
const bar = await p.locator('.bulk').count();
await empty();
check('several selected: a click on an empty space ends it', bar === 1 && (await p.locator('.bulk').count()) === 0, bar);
// Delete moves to the Bin with Undo, no browser question.
await sel(p.locator('.row', { hasText: 'Renamed by a click away' }).first()); await p.keyboard.press('Delete'); await p.waitForTimeout(500);
check('Delete: no browser question', dialogs === 0, dialogs);
check('Delete: moved to the Bin, with Undo', (await p.locator('.row', { hasText: 'Renamed by a click away' }).count()) === 0 && (await p.getByRole('button', { name: 'Undo' }).count()) > 0);
// The Bin: grouped by day like Completed, Restore.
await p.goto(base + '/bin'); await p.waitForTimeout(2500);
check('Bin: under Today, with column names', (await p.locator('section[aria-label="Today"]').count()) === 1 && (await p.locator('.head', { hasText: 'Task' }).count()) === 1);
await p.locator('input[aria-label="Search"]').fill('zzz-nothing'); await p.waitForTimeout(400);
check('Bin: the search filters it', (await p.getByText('Nothing in the Bin matches the search').count()) === 1);
await p.locator('input[aria-label="Search"]').fill(''); await p.waitForTimeout(300);
await p.getByRole('button', { name: 'Delete Renamed by a click away for good' }).click(); await p.waitForTimeout(300);
check('Bin: Delete for good asks in the app\'s own window', (await p.getByRole('dialog', { name: 'Delete for good' }).count()) === 1 && dialogs === 0);
await p.keyboard.press('Escape'); await p.waitForTimeout(250);
check('Bin: Esc cancels, the task stays', (await p.getByRole('dialog').count()) === 0 && (await p.getByText('Renamed by a click away').count()) === 1);
await p.locator('.row', { hasText: 'Renamed by a click away' }).getByRole('button', { name: 'Restore' }).click(); await p.waitForTimeout(400);
check('Bin: Restore takes it out', (await p.locator('.row', { hasText: 'Renamed by a click away' }).count()) === 0);
// A window: a click outside closes it, as Esc does.
await p.goto(base + '/'); await p.waitForTimeout(2500);
await p.keyboard.press('n'); await p.waitForTimeout(400);
const nd = await p.getByRole('dialog', { name: 'New task' }).count();
await p.mouse.click(5, 880); await p.waitForTimeout(300);
check('a window closes on a click outside it', nd === 1 && (await p.getByRole('dialog', { name: 'New task' }).count()) === 0, nd);
// The project name: Enter keeps it, Esc puts it back.
await p.goto(base + `/project/${move.id}`); await p.waitForTimeout(2500);
const name = p.getByLabel('Project name');
await name.click(); await name.fill('Move flat X'); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
check('project name: Esc puts it back', (await name.inputValue()) === 'Move flat');
await name.click(); await name.fill('Move flat'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
check('project name: Enter leaves the box', await p.evaluate(() => document.activeElement?.getAttribute('aria-label') !== 'Project name'));
// Shopping: Esc puts a name back; the search filters it.
await p.goto(base + '/shopping'); await p.waitForTimeout(2500);
const nm = p.locator('input.name').first();
if (await nm.count()) {
	const was = await nm.inputValue();
	await nm.click(); await nm.fill('Something else'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
	check('Shopping: Esc puts the name back', (await nm.inputValue()) === was, await nm.inputValue());
	await p.locator('input[aria-label="Search"]').fill('zzz-nothing'); await p.waitForTimeout(400);
	check('Shopping: the search filters it', (await p.locator('input.name').count()) === 0);
}
// Planner: a task picked in the panel is let go with Esc.
await p.goto(base + '/planner?view=day'); await p.waitForTimeout(3000);
const it = p.locator('.toplan .item').first();
if (await it.count()) {
	await it.click(); await p.waitForTimeout(300);
	const picked = await p.locator('.item.placing').count();
	await p.keyboard.press('Escape'); await p.waitForTimeout(200);
	check('Planner: Esc lets go of a picked task', picked === 1 && (await p.locator('.item.placing').count()) === 0, picked);
}
// The New task window's project list: a tree, no saved filter, not even a deleted one.
const f1 = await req('PUT', '/api/v1/filters', { title: 'Groceries test', filters: { filter: 'done = false' } });
const f2 = await req('PUT', '/api/v1/filters', { title: 'Kept filter', filters: { filter: 'done = false' } });
await p.goto(base + '/'); await p.waitForTimeout(4500);
await req('DELETE', `/api/v1/filters/${f1.id}`);
await p.reload(); await p.waitForTimeout(4500);
const stale = await p.evaluate(() => new Promise((res) => {
	const r = indexedDB.open('vikunja-frontend'); r.onsuccess = () => { try { const tx = r.result.transaction('projects'); const q = tx.objectStore('projects').getAll(); q.onsuccess = () => res(q.result.filter((x) => x.id < 0 && x.id > -1e9).map((x) => x.title)); } catch (e) { res(String(e)); } };
}));
check('a deleted filter leaves the device\'s project list', Array.isArray(stale) && !stale.includes('Groceries test') && stale.includes('Kept filter'), JSON.stringify(stale));
await p.keyboard.press('n'); await p.waitForTimeout(500);
const opts = await p.getByRole('dialog', { name: 'New task' }).getByLabel('Project', { exact: true }).locator('option').allTextContents();
check('project list: no saved filter, deleted or not', opts.length > 3 && !opts.some((o) => /Groceries test|Kept filter/.test(o)), opts.join(' | '));
check('project list: sub-projects indented under their parent', opts.some((o) => o.includes('└')), opts.join(' | '));
check('project list: the Inbox first', /inbox/i.test(opts[0]), opts[0]);
await p.keyboard.press('Escape');
await req('DELETE', `/api/v1/filters/${f2.id}`);
await req('DELETE', `/api/v1/tasks/${t1.id}`);
await b.close();
console.log(`${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
