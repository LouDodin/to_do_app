// 30 Nov 2026 (Lou): one search box (it filters the page as you type; Enter opens a match from
// everywhere); a Planner step in the Weekly review; swipe a task left on the phone to plan it.
// TEST Vikunja only. Usage: node e2e/nov30.mjs <app> <api> <user> <pass>
import { chromium, devices } from 'playwright-core';
const [base, api, user, pass] = process.argv.slice(2);
const jwt = (await (await fetch(api + '/api/v1/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user, password: pass }) })).json()).token;
const H = { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' };
const req = async (m, p, b) => { for (let k = 0; k < 6; k++) { const r = await fetch(api + p, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined }).catch(() => null); if (r && (r.ok || r.status < 500)) return r.json().catch(() => null); await new Promise((x) => setTimeout(x, 400 * (k + 1))); } return null; };
let ok = 0, n = 0;
const check = (name, cond, got = '') => { n++; if (cond) ok++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  → ' + String(got).slice(0, 300)}`); };
const st = Date.now().toString(36).slice(-4);
const titles = (t) => (t?.labels ?? []).map((l) => l.title);
const P = await req('PUT', '/api/v1/projects', { title: `Nov30 ${st}` });
const labels = await req('GET', '/api/v1/labels?per_page=100');
const lab = async (t, hex) => labels.find((l) => l.title === t) ?? (await req('PUT', '/api/v1/labels', { title: t, hex_color: hex }));
const valid = await lab('ctx:validated', '4caf50'), today = await lab('today', '000000'), na = await lab('next-action', '5f5ff6');
const mk = async (title, ls = []) => { const t = await req('PUT', `/api/v1/projects/${P.id}/tasks`, { title }); for (const l of [valid, ...ls]) await req('PUT', `/api/v1/tasks/${t.id}/labels`, { label_id: l.id }); return t; };
const t1 = await mk(`zebra crossing ${st}`, [today]), t2 = await mk(`apple pie ${st}`, [today]), t3 = await mk(`swipe me ${st}`, [na]);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const init = ([x, j]) => { if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', '1'); localStorage.setItem('vikunja_api_url', x); localStorage.setItem('vikunja_jwt', j); localStorage.setItem('news_seen', '2099'); localStorage.setItem('view', 'all'); localStorage.removeItem('self_filter_v1'); };
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addInitScript(init, [api, jwt]);
const p = await ctx.newPage();
await p.goto(base + '/'); await p.waitForTimeout(6000);
const box = p.locator('input[aria-label="Search"]');
check('one text box on the home page: the top one; the filters behind a Filter button', (await box.count()) === 1 && (await p.getByRole('textbox', { name: 'Filter tasks' }).count()) === 0 && (await p.getByRole('button', { name: /Filter/ }).count()) >= 1);
await box.fill(`crossing ${st}`); await p.waitForTimeout(1200);
check('typing filters the home page', (await p.getByText(`zebra crossing ${st}`).count()) >= 1 && (await p.locator('main').getByText(`apple pie ${st}`).count()) === 0);
check('…and lists the matches from everywhere under the box', (await p.locator('.drop .result', { hasText: `zebra crossing ${st}` }).count()) === 1);
await p.keyboard.press('Enter'); await p.waitForTimeout(1500);
check('Enter opens the match', p.url().includes(`/task/${t1.id}`), p.url());
check('…and the box is empty on the new page', (await box.inputValue()) === '');
await p.goto(base + `/project/${P.id}`); await p.waitForTimeout(2500);
await box.click(); await box.fill('apple'); await p.waitForTimeout(600);
check('on a project page too: only the matching rows', (await p.locator('.row', { hasText: `apple pie ${st}` }).count()) === 1 && (await p.locator('.row', { hasText: `zebra crossing ${st}` }).count()) === 0);
await p.keyboard.press('Escape'); await p.waitForTimeout(400);
check('Esc clears it: every row back', (await box.inputValue()) === '' && (await p.locator('.row', { hasText: `zebra crossing ${st}` }).count()) === 1);
await p.locator('main').click({ position: { x: 5, y: 5 } }); await p.keyboard.press('Control+k'); await p.waitForTimeout(300);
check('Ctrl+K puts the cursor in it', await box.evaluate((e) => e === document.activeElement));
await p.keyboard.press('Escape');
// Filter button (labels)
await p.goto(base + '/'); await p.waitForTimeout(2500);
await p.locator('.filter-btn').click(); await p.waitForTimeout(400);
const lb = p.getByRole('textbox', { name: 'Filter by label' });
await lb.fill('today'); await p.waitForTimeout(300); await p.keyboard.press('Enter'); await p.waitForTimeout(800);
check('Filter: a label chip filters the home page', (await p.locator('.results').getByText(`zebra crossing ${st}`).count()) === 1 && (await p.locator('.results').getByText(`swipe me ${st}`).count()) === 0);
await box.fill(`apple ${st}`); await p.waitForTimeout(600);
check('…combined with the words of the top box', (await p.locator('.results').getByText(`apple pie ${st}`).count()) === 1 && (await p.locator('.results').getByText(`zebra crossing ${st}`).count()) === 0);
await box.fill(''); await p.getByRole('button', { name: 'Clear', exact: true }).click(); await p.waitForTimeout(400);
// Weekly review step
await p.goto(base + '/weekly'); await p.waitForTimeout(3000);
const step = p.locator('[data-step="place"]');
check('Weekly review: a step to place the big ones in the Planner', (await step.count()) === 1 && (await step.getByRole('link', { name: /Open the Planner/ }).count()) === 1);
await step.getByRole('link', { name: /Open the Planner/ }).click(); await p.waitForTimeout(1500);
check('…its link opens the Planner', p.url().endsWith('/planner'), p.url());
await ctx.close();

// Phone
const pc = await browser.newContext({ ...devices['Pixel 5'] });
await pc.addInitScript(init, [api, jwt]);
const ph = await pc.newPage();
await ph.goto(base + `/project/${P.id}`); await ph.waitForTimeout(4500);
await ph.locator('button.trigger').tap(); await ph.waitForTimeout(400);
await ph.keyboard.type('zebra'); await ph.waitForTimeout(500);
await ph.mouse.click(10, 700); await ph.waitForTimeout(500);
check('phone: the words stay in the bar, the page filtered', (await ph.locator('.row', { hasText: `apple pie ${st}` }).count()) === 0 && (await ph.locator('button.trigger.on .word').textContent()) === 'zebra' && (await ph.getByRole('button', { name: 'Clear the search' }).count()) === 1 && (await ph.locator('.box').count()) === 0, JSON.stringify([await ph.locator('.row', { hasText: `apple pie ${st}` }).count(), await ph.locator('button.trigger').innerText(), await ph.locator('.box').count(), ph.url()]));
await ph.getByRole('button', { name: 'Clear the search' }).tap(); await ph.waitForTimeout(400);
check('…× clears it', (await ph.locator('.row', { hasText: `apple pie ${st}` }).count()) === 1);
const cdp = await pc.newCDPSession(ph);
async function swipeLeft(text) {
	const r = await ph.locator('.row', { hasText: text }).boundingBox();
	let x = r.x + r.width - 40; const y = r.y + r.height / 2;
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
	for (let k = 0; k < 10; k++) { x -= 14; await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }); await ph.waitForTimeout(16); }
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	await ph.waitForTimeout(700);
}
await swipeLeft(`swipe me ${st}`);
const sheet = ph.locator('.modal', { has: ph.locator('.plan') });
check('phone: swiping a task left opens Plan (Today, Tomorrow, This week, A day)', (await sheet.count()) === 1 && (await sheet.locator('.opt').allInnerTexts()).join(',').replace(/\s+/g, '') === 'Today,Tomorrow,Thisweek,Aday', await sheet.locator('.opt').allInnerTexts().catch(() => []));
check('…without opening the task', new URL(ph.url()).pathname === `/project/${P.id}`, ph.url());
await sheet.getByRole('button', { name: 'Tomorrow' }).tap(); await ph.waitForTimeout(2500);
let s = await req('GET', `/api/v1/tasks/${t3.id}`);
const tom = new Date(); tom.setDate(tom.getDate() + 1); tom.setHours(9, 0, 0, 0);
check('Tomorrow: on tomorrow’s list, waits until tomorrow 9:00', titles(s).includes('today') && new Date(s.start_date).getTime() === tom.getTime(), JSON.stringify([titles(s), s.start_date]));
await ph.goto(base + `/project/${P.id}`); await ph.waitForTimeout(2500);
await swipeLeft(`zebra crossing ${st}`);
await sheet.getByRole('button', { name: 'This week' }).tap(); await ph.waitForTimeout(2500);
s = await req('GET', `/api/v1/tasks/${t1.id}`);
check('This week: the week label (and no longer today)', titles(s).includes('week') && !titles(s).includes('today'), JSON.stringify(titles(s)));
await ph.locator('.row', { hasText: `apple pie ${st}` }).scrollIntoViewIfNeeded();
const before = ph.url();
const rr = await ph.locator('.row', { hasText: `apple pie ${st}` }).boundingBox();
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: rr.x + 100, y: rr.y + 20 }] });
for (let k = 0; k < 8; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: rr.x + 100, y: rr.y + 20 - k * 12 }] });
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await ph.waitForTimeout(600);
check('a vertical slide is not a swipe (no Plan, still the list)', (await sheet.count()) === 0 && ph.url() === before);
await browser.close();
for (const x of [t1, t2, t3]) await req('DELETE', `/api/v1/tasks/${x.id}`);
await req('DELETE', `/api/v1/projects/${P.id}`);
console.log(`${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
