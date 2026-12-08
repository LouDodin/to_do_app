// 30 Nov 2026 (Lou): Waiting for as a property (who/what, a follow-up day, to-chase from that day),
// the Library (the book: books, films, series… in a table), and sections in the project picker.
// TEST Vikunja only. Usage: node e2e/nov30e.mjs <app> <api> <user> <pass>
import { chromium } from 'playwright-core';
const [base, api, user, pass] = process.argv.slice(2);
const jwt = (await (await fetch(api + '/api/v1/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user, password: pass }) })).json()).token;
const H = { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' };
const req = async (m, p, b) => { for (let k = 0; k < 6; k++) { const r = await fetch(api + p, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined }).catch(() => null); if (r && (r.ok || r.status < 500)) return r.json().catch(() => null); await new Promise((x) => setTimeout(x, 400 * (k + 1))); } return null; };
let ok = 0, n = 0;
const check = (name, cond, got = '') => { n++; if (cond) ok++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  → ' + String(got).slice(0, 300)}`); };
const st = Date.now().toString(36).slice(-4);
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const P = await req('PUT', '/api/v1/projects', { title: `Wait ${st}` });
const labels = await req('GET', '/api/v1/labels?per_page=100');
const valid = labels.find((l) => l.title === 'ctx:validated') ?? (await req('PUT', '/api/v1/labels', { title: 'ctx:validated', hex_color: '4caf50' }));
const mk = async (title, o = {}) => { const t = await req('PUT', `/api/v1/projects/${P.id}/tasks`, { title, ...o }); await req('PUT', `/api/v1/tasks/${t.id}/labels`, { label_id: valid.id }); return t; };
const A = await mk(`quote from Bob ${st}`, { description: 'my own notes' });
const B = await mk(`parcel ${st}`);
const C = await mk(`to file ${st}`);
const tl = async (id) => ((await req('GET', `/api/v1/tasks/${id}`)).labels ?? []).map((l) => l.title);
const desc = async (id) => (await req('GET', `/api/v1/tasks/${id}`)).description ?? '';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
await ctx.addInitScript(([x, j]) => { if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', '1'); localStorage.setItem('vikunja_api_url', x); localStorage.setItem('vikunja_jwt', j); localStorage.setItem('news_seen', '2099'); localStorage.setItem('view', 'all'); }, [api, jwt]);
const p = await ctx.newPage();
const errors = []; p.on('pageerror', (e) => errors.push(e.message));
await p.goto(base + '/'); await p.waitForTimeout(5000);
check('menu: Library and Waiting for, after Shopping', (await p.locator('nav.places a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))).join().includes('/shopping,/library,/bibliography,/waiting'));

// ---- Waiting for with w
await p.goto(base + `/project/${P.id}`); await p.waitForTimeout(2500);
await p.locator('.row', { hasText: `quote from Bob ${st}` }).click({ position: { x: 400, y: 10 }, modifiers: ['Control'] }); await p.waitForTimeout(300);
await p.keyboard.press('w'); await p.waitForTimeout(500);
let dlg = p.getByRole('dialog', { name: /Waiting for/ });
check('w on a task: the Waiting for window', (await dlg.count()) === 1);
await dlg.getByPlaceholder('Bob, the signed quote').fill('Bob, the signed quote');
await dlg.getByRole('button', { name: 'In a week' }).click();
await dlg.getByRole('button', { name: 'Save' }).click(); await p.waitForTimeout(2500);
const inWeek = new Date(); inWeek.setDate(inWeek.getDate() + 7);
check('…the waiting-for label and a hidden line with who and the day, the notes kept', (await tl(A.id)).includes('waiting-for') && (await desc(A.id)) === `[waiting-for:${ymd(inWeek)}] Bob, the signed quote\nmy own notes`, await desc(A.id));
// today's follow-up: to-chase at once
await p.locator('.row', { hasText: `parcel ${st}` }).click({ position: { x: 400, y: 10 }, modifiers: ['Control'] }); await p.waitForTimeout(300);
await p.keyboard.press('w'); await p.waitForTimeout(400);
dlg = p.getByRole('dialog', { name: /Waiting for/ });
await dlg.getByPlaceholder('Bob, the signed quote').fill('the post');
await dlg.getByLabel('Follow-up day').fill(ymd(new Date()));
await dlg.getByRole('button', { name: 'Save' }).click(); await p.waitForTimeout(2500);
check('follow-up day today: the to-chase label straight away', (await tl(B.id)).includes('to-chase'), JSON.stringify(await tl(B.id)));
// task page: the line is hidden in the notes
await p.goto(base + `/task/${A.id}`); await p.waitForTimeout(2000);
check('task page: Waiting for shown, the hidden line not in the notes', /Bob, the signed quote/.test(await p.locator('.wait-bar').innerText()) && !(await p.locator('.desc, .desc-edit').first().innerText().catch(() => '')).includes('[waiting-for'));
// Waiting page
await p.goto(base + '/waiting'); await p.waitForTimeout(2000);
check('Waiting for page: To chase first, then later', (await p.locator('section', { hasText: 'To chase' }).locator('.row', { hasText: `parcel ${st}` }).count()) === 1 && (await p.locator('section', { hasText: 'Follow up later' }).locator('.row', { hasText: `quote from Bob ${st}` }).count()) === 1);
// home: to-chase in Today
await p.goto(base + '/'); await p.waitForTimeout(2500);
check('home page: the task to chase is in Today', (await p.locator('section, .block', { hasText: 'Today' }).locator('.row', { hasText: `parcel ${st}` }).count()) >= 1);

// ---- Library
await p.keyboard.press('n'); await p.waitForTimeout(600);
const nd = p.getByRole('dialog', { name: 'New task' });
await nd.getByLabel('Task', { exact: true }).fill(`Dune ${st}`);
await nd.getByRole('button', { name: 'Library' }).click();
await nd.getByLabel('Comments').fill('Paul');
await nd.getByLabel('Comments').press('Enter'); await p.waitForTimeout(2500);
const all = await req('GET', `/api/v1/tasks?filter=${encodeURIComponent(`title like '%Dune ${st}%'`)}`) ?? [];
const D = (Array.isArray(all) ? all : []).find((t) => t.title === `Dune ${st}`);
check('the book in the New task window: into the Library, with its comments (5 Dec 2026)', D && D.labels.some((l) => l.title === 'library') && /^\[library\] \{[^\n]*\}\nPaul$/.test(D.description), JSON.stringify(D && [D.labels.map((l) => l.title), D.description]));
// as the night pass would leave it
await req('POST', `/api/v1/tasks/${D.id}`, { ...(await req('GET', `/api/v1/tasks/${D.id}`)), description: '[library] {"type":"Book","title":"Dune","year":"1965","author":"Frank Herbert","topic":"science fiction","source":"Paul","checked":"2026-12-01","link":"https://en.wikipedia.org/wiki/Dune_(novel)"}\n' });
const V = await req('PUT', `/api/v1/projects/${D.project_id}/tasks`, { title: `Agnès Varda ${st}`, description: '[library] {"type":"Person","topic":"film director","works":"Cléo from 5 to 7; Vagabond","checked":"2026-12-01"}\n' });
const libLabel = D.labels.find((l) => l.title === 'library');
await req('PUT', `/api/v1/tasks/${V.id}/labels`, { label_id: libLabel.id });
await p.goto(base + '/library'); await p.waitForTimeout(3500);
const row = p.locator(`.tr:has(a[href="/task/${D.id}"])`);
const vals = async () => (await row.locator('input, select').evaluateAll((l) => l.map((e) => e.value))).join('|') + '|' + (await row.innerText());
check('Library: type, title, date, author (5 Dec 2026: no topic, link or works shown)', /Book/.test(await vals()) && /1965/.test(await vals()) && /Frank Herbert/.test(await vals()) && !/science fiction|wikipedia/.test(await vals()), await vals());
await row.getByLabel(`Author of Dune ${st}`).fill('F. Herbert'); await row.getByLabel(`Author of Dune ${st}`).press('Enter'); await p.waitForTimeout(1500);
await row.getByLabel('Title').fill(`Dune I ${st}`); await row.getByLabel('Title').press('Enter'); await p.waitForTimeout(1500);
const dd = await req('GET', `/api/v1/tasks/${D.id}`);
check('…the title and the cells change right there', dd.title === `Dune I ${st}` && dd.description.includes('"author":"F. Herbert"'), JSON.stringify([dd.title, dd.description]));
await row.getByLabel(/^Status of /).selectOption('Want'); await p.waitForTimeout(2000);
check('…the status is yours to set', (await desc(D.id)).includes('"status":"Want"') && (await desc(D.id)).includes('"author":"F. Herbert"'), await desc(D.id));
await p.locator('.filters').getByRole('button', { name: /^Type/ }).click(); await p.getByRole('dialog', { name: 'Type' }).getByRole('button', { name: 'Book' }).click(); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
check('…filter by type', (await p.locator('.tr:not(.head):not(.newrow)').count()) === 1);
await p.goto(base + '/'); await p.waitForTimeout(2500);
check('a Library item is not a task on the home page', (await p.getByText(`Dune ${st}`).count()) === 0);
// bulk: Library from a project
await p.goto(base + `/project/${P.id}`); await p.waitForTimeout(2500);
await p.locator('.row', { hasText: `to file ${st}` }).click({ position: { x: 400, y: 10 }, modifiers: ['Control'] }); await p.waitForTimeout(300);
await p.keyboard.press('m'); await p.waitForTimeout(400);
// ---- project picker: sections
await p.keyboard.press('Escape');
await p.getByPlaceholder('New section…').fill(`Admin ${st}`); await p.keyboard.press('Enter'); await p.waitForTimeout(800);
await p.getByPlaceholder('New section…').fill(`Home ${st}`); await p.keyboard.press('Enter'); await p.waitForTimeout(800);
await p.locator('.row', { hasText: `to file ${st}` }).click({ position: { x: 400, y: 10 }, modifiers: ['Control'] }); await p.waitForTimeout(300);
await p.keyboard.press('m'); await p.waitForTimeout(500);
const pick = p.getByRole('dialog', { name: 'Choose a project' });
await pick.locator('input').fill(`Home ${st}`); await p.waitForTimeout(300);
check('project picker: a section found by its name, with its project', (await pick.locator('.line.sec').first().innerText()).includes(`Home ${st}`) && (await pick.locator('.line.sec .in').first().innerText()) === `Wait ${st}`);
await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await p.waitForTimeout(1200);
check('…Enter puts the task in that section', (await p.locator('.section', { hasText: `Home ${st}` }).locator('.row', { hasText: `to file ${st}` }).count()) === 1 || (await p.locator('section', { hasText: `Home ${st}` }).locator('.row', { hasText: `to file ${st}` }).count()) === 1);
await p.locator('.row', { hasText: `to file ${st}` }).click({ position: { x: 400, y: 10 }, modifiers: ['Control'] }); await p.waitForTimeout(300);
await p.keyboard.press('m'); await p.waitForTimeout(500);
const projLine = pick.locator('.line', { hasText: `Wait ${st}` }).first();
await projLine.locator('.more').click(); await p.waitForTimeout(300);
check('…▸ next to a project shows its sections', (await pick.locator('.line.sec', { hasText: `Admin ${st}` }).count()) === 1);
await pick.locator('.line.sec', { hasText: `Admin ${st}` }).locator('.option').click(); await p.waitForTimeout(1200);
check('…a click moves it there', (await p.locator('section, .section', { hasText: `Admin ${st}` }).locator('.row', { hasText: `to file ${st}` }).count()) >= 1);
check('no script error', errors.length === 0, errors.join(' | '));
await browser.close();
for (const t of [A, B, C, D, V]) if (t) await req('DELETE', `/api/v1/tasks/${t.id}`);
await req('DELETE', `/api/v1/projects/${P.id}`);
console.log(`${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
