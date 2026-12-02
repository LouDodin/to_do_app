// 3 Dec 2026 (Lou): tick in the Planner, a quieter panel with a label filter, Pro/Perso keeps the
// page, group by date or by project (Planner, Tomorrow), weekly tasks in the Weekly review.
// Demo account Alex. Usage: node e2e/dec03.mjs <app> <api>
import { chromium } from 'playwright-core';
const [base, api] = process.argv.slice(2);
const jwt = (await (await fetch(api + '/api/v1/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'Alex', password: 'local-test-only-456' }) })).json()).token;
const H = { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' };
const req = async (m, p, b) => (await fetch(api + p, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined })).json().catch(() => null);
let ok = 0, n = 0;
const check = (name, cond, got = '') => { n++; if (cond) ok++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : `  → ${String(got).slice(0, 300)}`}`); };
const b = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } });
await ctx.addInitScript(([a, j]) => { localStorage.setItem('vikunja_api_url', a); localStorage.setItem('vikunja_jwt', j); localStorage.setItem('news_seen', '2099'); localStorage.setItem('planner_mode', 'day'); }, [api, jwt]);
const p = await ctx.newPage();
await p.goto(base + '/planner?view=day'); await p.waitForTimeout(4500);
const panel = p.locator('aside.toplan');

// Pro / Perso keeps you on the Planner.
await p.getByRole('radio', { name: 'Perso', exact: true }).click(); await p.waitForTimeout(600);
check('Perso: still on the Planner', new URL(p.url()).pathname === '/planner', p.url());
const persoCount = await panel.locator('.item').count();
await p.getByRole('radio', { name: 'All', exact: true }).click(); await p.waitForTimeout(600);
const allCount = await panel.locator('.item').count();
check('the panel follows Perso (fewer tasks than All)', persoCount > 0 && persoCount < allCount, `${persoCount} / ${allCount}`);
await p.getByRole('radio', { name: 'Pro', exact: true }).click(); await p.waitForTimeout(400);
await p.goto(base + '/library'); await p.waitForTimeout(1500);
await p.getByRole('radio', { name: 'All', exact: true }).click(); await p.waitForTimeout(600);
check('a page that does not follow the view still goes home', new URL(p.url()).pathname === '/', p.url());
await p.goto(base + '/planner?view=day'); await p.waitForTimeout(3500);

// A tick on a task of the panel completes it.
const first = panel.locator('.item').first();
const title = (await first.locator('.tl').innerText()).trim();
await first.locator('.tick').click(); await p.waitForTimeout(2500);
const all = await req('GET', `/api/v1/tasks?s=${encodeURIComponent(title)}&per_page=50`);
check('the tick completes the task', (all ?? []).some((t) => t.title === title && t.done), title);
check('…with Undo', (await p.getByRole('button', { name: 'Undo' }).count()) > 0);
await p.getByRole('button', { name: 'Undo' }).first().click(); await p.waitForTimeout(2000);

// Only a label.
const sel = panel.getByLabel('Only the tasks with a label');
const opts = await sel.locator('option').allTextContents();
check('a label list in the panel', opts.length > 1, opts.join(','));
await sel.selectOption({ index: 1 }); await p.waitForTimeout(400);
const lab = opts[1];
const labelled = await p.evaluate(async (l) => {
	const items = [...document.querySelectorAll('aside.toplan .item')];
	return items.length;
}, lab);
check('a label keeps fewer tasks', labelled > 0 && labelled < allCount, `${labelled} / ${allCount}`);
await sel.selectOption({ index: 0 }); await p.waitForTimeout(300);

// By project.
await panel.getByRole('radio', { name: 'By project' }).click(); await p.waitForTimeout(400);
const sums = await panel.locator('summary').allInnerTexts();
check('by project: one group per project, no date headings', sums.length > 1 && (await panel.locator('h2').count()) === 0, sums.join(' | '));
await p.reload(); await p.waitForTimeout(3500);
check('…remembered', (await panel.getByRole('radio', { name: 'By project' }).getAttribute('aria-checked')) === 'true');
await panel.getByRole('radio', { name: 'By date' }).click(); await p.waitForTimeout(300);

// Quieter labels and projects (panel pulled wide; the List).
await p.evaluate(() => localStorage.setItem('planner_panel_w', '500')); await p.reload(); await p.waitForTimeout(3500);
const metaFilter = await panel.locator('.meta').first().evaluate((e) => getComputedStyle(e).filter).catch(() => 'none');
check('panel: project and labels in grey', /grayscale/.test(metaFilter), metaFilter);
await p.goto(base + '/planner?view=list'); await p.waitForTimeout(3500);
const chipFilter = await p.locator('.rows .row .chip').first().evaluate((e) => getComputedStyle(e).filter).catch(() => 'none');
check('List: labels in grey', /grayscale/.test(chipFilter), chipFilter);

// Tomorrow by project.
await p.goto(base + '/today-review'); await p.waitForTimeout(3000);
const step = p.locator('[data-step="consider"]');
await step.getByRole('radio', { name: 'By project' }).click(); await p.waitForTimeout(400);
const names = await step.locator('.group').allInnerTexts();
check('Tomorrow: To consider by project', names.length > 0 && !names.some((x) => /Due in the next two weeks|Next actions/.test(x)), names.join(' | '));
await step.getByRole('radio', { name: 'By date' }).click();

// Weekly tasks.
await p.goto(base + '/weekly'); await p.waitForTimeout(3000);
const wk = p.locator('[data-step="routines"]');
check('Weekly review: a Weekly tasks step, second', (await p.locator('section.step').nth(1).getAttribute('data-step')) === 'routines');
await wk.getByLabel('A weekly task').fill('Water the plants'); await wk.getByLabel('Day of the week').selectOption('5');
await wk.getByRole('button', { name: 'Add' }).click(); await p.waitForTimeout(3000);
const made = ((await req('GET', '/api/v1/tasks?s=Water%20the%20plants')) ?? []).find((t) => t.title === 'Water the plants');
check('it repeats every week', made?.repeat_after === 604800, JSON.stringify(made && { r: made.repeat_after }));
check('…due on a Saturday evening', made && new Date(made.due_date).getDay() === 6 && new Date(made.due_date).getHours() === 18, made?.due_date);
check('…shows in the step, "Every Saturday"', (await wk.locator('.row', { hasText: 'Water the plants' }).count()) === 1 && (await wk.getByText('Every Saturday').count()) >= 1);
if (made) await req('DELETE', `/api/v1/tasks/${made.id}`);
await b.close();
console.log(`${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
