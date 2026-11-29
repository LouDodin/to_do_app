// 29 Nov 2026 (Lou Canava's feedback): + next to a section's name adds a task in place, then the
// row shortcuts work; tasks starting on a later day wait (with Pending); a task created in the
// Shopping project is a shopping item. TEST Vikunja only. Usage: node e2e/nov29.mjs <app> <api> <user> <pass>
import { chromium } from 'playwright-core';
const [base, api, user, pass] = process.argv.slice(2);
const jwt = (await (await fetch(api + '/api/v1/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user, password: pass }) })).json()).token;
const H = { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' };
const req = async (m, p, b) => { for (let k = 0; k < 6; k++) { const r = await fetch(api + p, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined }).catch(() => null); if (r && (r.ok || r.status < 500)) return r.json().catch(() => null); await new Promise((x) => setTimeout(x, 400 * (k + 1))); } return null; };
let ok = 0, n = 0;
const check = (name, cond, got = '') => { n++; if (cond) ok++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  → ' + String(got).slice(0, 300)}`); };
const st = Date.now().toString(36).slice(-4);
const titles = (t) => (t?.labels ?? []).map((l) => l.title);
const P = await req('PUT', '/api/v1/projects', { title: `Nov29 ${st}` });
const views = await req('GET', `/api/v1/projects/${P.id}/views`);
const sec = await req('PUT', '/api/v1/projects', { title: `Kitchen ${st}` }).then(() => null);
const later = new Date(Date.now() + 3 * 86400e3); later.setHours(9, 0, 0, 0);
const tNow = await req('PUT', `/api/v1/projects/${P.id}/tasks`, { title: `starts now ${st}` });
const tLater = await req('PUT', `/api/v1/projects/${P.id}/tasks`, { title: `starts later ${st}`, start_date: later.toISOString() });
let shop = (await req('GET', '/api/v1/projects')).find((p) => p.title.toLowerCase() === 'shopping' && !p.parent_project_id) ?? (await req('PUT', '/api/v1/projects', { title: 'Shopping' }));
const lost = await req('PUT', `/api/v1/projects/${shop.id}/tasks`, { title: `unmarked in shopping ${st}` });
const made = [];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addInitScript(([x, j]) => { if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', '1'); localStorage.setItem('vikunja_api_url', x); localStorage.setItem('vikunja_jwt', j); localStorage.setItem('news_seen', '2099'); localStorage.setItem('view', 'all'); localStorage.removeItem('project_show_pending'); }, [api, jwt]);
const p = await ctx.newPage();
await p.goto(base + `/project/${P.id}`); await p.waitForTimeout(5000);

// start dates
check('a task starting on a later day is not listed', (await p.getByText(`starts now ${st}`).count()) === 1 && (await p.getByText(`starts later ${st}`).count()) === 0);
await p.locator('.tools').getByRole('button', { name: 'Pending', exact: true }).click(); await p.waitForTimeout(600);
const lr = p.locator('.row', { hasText: `starts later ${st}` });
check('…Pending shows it, greyed, "from <day>"', (await lr.count()) === 1 && (await lr.innerText()).includes('from ' + later.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })), await lr.innerText().catch(() => ''));
await p.locator('.tools').getByRole('button', { name: 'Pending', exact: true }).click(); await p.waitForTimeout(400);

// in-place add: section
await p.getByPlaceholder('New section…').fill(`Kitchen ${st}`); await p.keyboard.press('Enter'); await p.waitForTimeout(2500);
const head = p.locator('.section-header', { hasText: `Kitchen ${st}` });
const plus = head.getByRole('button', { name: `New task in Kitchen ${st}` });
const hb = await head.locator('h2').boundingBox(), pb = await plus.boundingBox();
check('section: + right next to its name', pb.x - (hb.x + hb.width) < 40, JSON.stringify({ hb, pb }));
await head.hover(); await plus.click(); await p.waitForTimeout(400);
const field = p.locator('.inline-add input');
check('…+ opens a line in the section, the cursor in it', (await field.count()) === 1 && (await field.evaluate((e) => e === document.activeElement)));
await field.fill(`kettle ${st}`); await p.keyboard.press('Control+Enter'); await p.waitForTimeout(1500);
check('…Ctrl+Enter adds it and keeps the line', (await field.count()) === 1 && (await field.inputValue()) === '' && (await p.locator('.sec', { hasText: `Kitchen ${st}` }).getByText(`Kettle ${st}`).count()) === 1);
await field.fill(`toaster ${st}`); await p.keyboard.press('Enter'); await p.waitForTimeout(2500);
check('…Enter adds it, closes the line', (await field.count()) === 0 && (await p.locator('.sec', { hasText: `Kitchen ${st}` }).getByText(`Toaster ${st}`).count()) === 1);
check('…and selects the new row', (await p.locator('.row.selected', { hasText: `Toaster ${st}` }).count()) === 1, await p.locator('.row.selected').allInnerTexts());
await p.keyboard.press('l'); await p.waitForTimeout(600);
check('…l then opens its labels', (await p.locator('.labels-anchor, .label-popover, [role="dialog"][aria-label*="abel"]').count()) >= 1);
await p.keyboard.press('Escape'); await p.waitForTimeout(3000);
let found = (await req('GET', `/api/v1/tasks?s=${encodeURIComponent(`toaster ${st}`)}`)) ?? [];
check('…in this project, validated', found[0]?.project_id === P.id && titles(found[0]).includes('ctx:validated'), JSON.stringify([found[0]?.project_id, titles(found[0])]));
// project +
await p.getByRole('button', { name: 'New task in this project' }).click(); await p.waitForTimeout(300);
check('project +: the same line, outside the sections', (await p.locator('.inline-add input').count()) === 1);
await p.keyboard.press('Escape');

// Shopping project
await p.goto(base + '/'); await p.waitForTimeout(2000);
await p.keyboard.press('n'); await p.waitForTimeout(600);
const dlg = p.getByRole('dialog', { name: 'New task' });
await dlg.getByLabel('Task', { exact: true }).fill(`soap ${st}`);
await dlg.getByLabel('Project', { exact: true }).selectOption(String(shop.id));
await dlg.getByRole('button', { name: 'Add the task' }).click(); await p.waitForTimeout(3500);
found = (await req('GET', `/api/v1/tasks?s=${encodeURIComponent(`soap ${st}`)}`)) ?? [];
made.push(...found);
check('new task in the Shopping project: a shopping item', titles(found[0]).includes('shopping'), JSON.stringify(titles(found[0])));
await p.goto(base + '/shopping'); await p.waitForTimeout(2500);
check('…on the Shopping page', (await p.getByText(`Soap ${st}`).count()) === 1);
check('a task already in the Shopping project without the mark: listed too', (await p.getByText(`unmarked in shopping ${st}`).count()) === 1);
await browser.close();
for (const t of [...made, lost, tNow, tLater]) if (t?.id) await req('DELETE', `/api/v1/tasks/${t.id}`);
await req('DELETE', `/api/v1/projects/${P.id}`);
console.log(`${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
