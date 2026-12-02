// 2 Dec 2026 (Lou): a click on an empty part of the page unselects the selected task, on every
// page with tasks. Demo account Alex. Usage: node e2e/dec02.mjs <app> <api>
import { chromium } from 'playwright-core';
const [base, api] = process.argv.slice(2);
const jwt = (await (await fetch(api + '/api/v1/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'Alex', password: 'local-test-only-456' }) })).json()).token;
const H = { Authorization: 'Bearer ' + jwt };
const projects = await (await fetch(api + '/api/v1/projects', { headers: H })).json();
const move = projects.find((p) => p.title === 'Move flat');
let ok = 0, n = 0;
const check = (name, cond, got = '') => { n++; if (cond) ok++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : `  → ${got}`}`); };
const b = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addInitScript(([a, j]) => { localStorage.setItem('vikunja_api_url', a); localStorage.setItem('vikunja_jwt', j); localStorage.setItem('news_seen', '2099'); }, [api, jwt]);
const p = await ctx.newPage();
for (const path of ['/', `/project/${move.id}`, '/waiting', '/inbox', '/planner?view=list', '/completed']) {
	await p.goto(base + path); await p.waitForTimeout(3500);
	const row = p.locator('.row').first();
	if (!(await row.count())) continue; // nothing on that page in the demo account
	await row.click({ position: { x: 4, y: 12 } }); await p.waitForTimeout(200);
	const sel = await p.locator('.row.selected').count();
	check(`${path}: a click selects`, sel === 1, sel);
	// An empty part of the page: the bottom of the main area, then the page title.
	const box = await p.locator('main').boundingBox();
	await p.mouse.click(box.x + box.width - 20, box.y + box.height - 10); await p.waitForTimeout(200);
	check(`${path}: a click on an empty space unselects`, (await p.locator('.row.selected').count()) === 0, await p.locator('.row.selected').count());
	await row.click({ position: { x: 4, y: 12 } }); await p.waitForTimeout(200);
	const h = p.locator('main h1, main h2').first();
	if (await h.count()) {
		await h.click(); await p.waitForTimeout(200);
		check(`${path}: a click on the title unselects`, (await p.locator('.row.selected').count()) === 0);
	}
}
// Still selected after a click in the task's own row, or on a button of the page.
await p.goto(base + `/project/${move.id}`); await p.waitForTimeout(3500);
const row = p.locator('.row').first();
await row.click({ position: { x: 4, y: 12 } }); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(200);
check('arrows still move the selection', (await p.locator('.row.selected').count()) === 1);
await b.close();
console.log(`${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
