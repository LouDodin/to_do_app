// 5 Dec 2026 (Lou): the Library reworked. Lists (types, themes, statuses) to add to and remove from
// (removing empties the items); filters alone or together; a first line to add with any field;
// the author and year found in a catalogue, in another colour; one line per item.
// Usage: node e2e/dec05.mjs <app> <api> <user> <password>   (TEST Vikunja only)
import { chromium } from 'playwright-core';
const [base, api, user, pass] = process.argv.slice(2);
const jwt = (await (await fetch(api + '/api/v1/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user, password: pass }) })).json()).token;
const H = { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' };
const req = async (m, p, b) => (await fetch(api + p, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined })).json().catch(() => null);
let ok = 0, n = 0;
const check = (name, cond, got = '') => { n++; if (cond) ok++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : `  → ${String(got).slice(0, 300)}`}`); };
const st = Math.random().toString(36).slice(2, 6);
const meta = async (title) => {
	const t = ((await req('GET', `/api/v1/tasks?s=${encodeURIComponent(title)}`)) ?? []).find((x) => x.title === title);
	const m = /^\s*\[library\]\s*(\{.*\})/m.exec(t?.description ?? '');
	return m ? JSON.parse(m[1]) : null;
};
const b = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addInitScript(([a, j]) => { localStorage.setItem('vikunja_api_url', a); localStorage.setItem('vikunja_jwt', j); localStorage.setItem('news_seen', '2099'); }, [api, jwt]);
// The catalogues, answered here (the test machine has no internet): "Dune <st>" is Frank Herbert's.
const asked = [];
await ctx.route(/wikidata\.org|openlibrary\.org/, async (route) => {
	const u = route.request().url();
	asked.push(u);
	const body = u.includes('wbsearchentities')
		? { search: u.includes(encodeURIComponent(`Dune ${st}`)) ? [{ id: 'Q1' }] : [] }
		: u.includes('ids=Q1&')
			? { entities: { Q1: { id: 'Q1', claims: { P31: [{ mainsnak: { datavalue: { value: { id: 'Q7725634' } } } }], P50: [{ mainsnak: { datavalue: { value: { id: 'Q9' } } } }], P577: [{ mainsnak: { datavalue: { value: { time: '+1965-08-01T00:00:00Z' } } } }] } } } }
			: u.includes('ids=Q9&')
				? { entities: { Q9: { labels: { en: { value: 'Frank Herbert' } } } } }
				: { docs: [] };
	await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
});
const p = await ctx.newPage();
await p.goto(base + '/library'); await p.waitForTimeout(3500);

// Lists: add two themes and a type.
await p.getByRole('button', { name: 'Lists' }).click(); await p.waitForTimeout(300);
const dlg = p.getByRole('dialog', { name: "The Library's lists" });
for (const [what, v] of [['theme', `SF${st}`], ['theme', `Philo${st}`], ['type', `Comic${st}`]]) { await dlg.getByLabel(`Add a ${what}`).fill(v); await dlg.getByLabel(`Add a ${what}`).press('Enter'); await p.waitForTimeout(250); }
check('Lists: the new values are there', (await dlg.getByText(`SF${st}`).count()) === 1 && (await dlg.getByText(`Comic${st}`).count()) === 1);
await p.keyboard.press('Escape'); await p.waitForTimeout(300);
const fs = (await req('GET', '/api/v1/user')).settings.frontend_settings.tasks_library_lists;
check('…kept in the account', fs.themes.includes(`SF${st}`) && fs.types.includes(`Comic${st}`), JSON.stringify(fs));

// The first line: any field.
const nr = p.locator('form.newrow');
await nr.getByLabel('Type').selectOption('Book');
await nr.getByLabel('Themes').click(); await p.waitForTimeout(200);
await p.getByRole('dialog', { name: 'Themes' }).getByRole('button', { name: `SF${st}` }).click();
await p.getByRole('dialog', { name: 'Themes' }).getByRole('button', { name: `Philo${st}` }).click();
await p.keyboard.press('Escape');
await nr.getByLabel('Title').fill(`Dune ${st}`);
await nr.getByLabel('Comments').fill('Paul says it is great');
await nr.getByLabel('Status').selectOption('Want');
await nr.getByLabel('Title').press('Enter'); await p.waitForTimeout(4000);
const m1 = await meta(`Dune ${st}`);
check('added with its type, themes, status and comments', m1?.type === 'Book' && m1?.status === 'Want' && JSON.stringify(m1?.themes) === JSON.stringify([`SF${st}`, `Philo${st}`]), JSON.stringify(m1));
check('…the author and year found, marked as found', m1?.author === 'Frank Herbert' && m1?.year === '1965' && m1?.auto === 'author,year', JSON.stringify(m1));
check('…only the title went to the catalogues', asked.length > 0 && asked.every((u) => /wikidata\.org|openlibrary\.org/.test(u) && !/Paul/.test(u)));
const row = p.locator('.tr[role="row"]', { has: p.getByLabel(`Author of Dune ${st}`) });
await p.waitForTimeout(1500);
const authorCell = row.getByLabel(`Author of Dune ${st}`);
check('the found author shows in another colour', await authorCell.evaluate((e) => e.classList.contains('auto')), await authorCell.getAttribute('class'));
check('no link is shown', (await row.locator('a[target="_blank"]').count()) === 0);
await authorCell.fill('F. Herbert'); await authorCell.press('Enter'); await p.waitForTimeout(2500);
const m2 = await meta(`Dune ${st}`);
check('changed by hand: the user\'s, no longer marked', m2?.author === 'F. Herbert' && m2?.auto === 'year', JSON.stringify(m2));

// A second item, a film, done.
await nr.getByLabel('Type').selectOption(`Comic${st}`);
await nr.getByLabel('Title').fill(`Strip ${st}`);
await nr.getByLabel('Author').fill('Me');
await nr.getByLabel('Status').selectOption('Done');
await p.locator('form.newrow button[aria-label="Add"]').click(); await p.waitForTimeout(3500);
await p.locator('input[aria-label="Search"]').fill(st); await p.waitForTimeout(500);
const rows = () => p.locator('.table .tr[role="row"]:not(.head):not(.newrow)').count();
check('two items', (await rows()) === 2, await rows());
// Filters.
await p.locator('.filters').getByRole('button', { name: /^Type/ }).click(); await p.getByRole('dialog', { name: 'Type' }).getByRole('button', { name: 'Book' }).click(); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
check('filter Type Book: one', (await rows()) === 1);
await p.locator('.filters').getByRole('button', { name: /^Status/ }).click(); await p.getByRole('dialog', { name: 'Status' }).getByRole('button', { name: 'Done' }).click(); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
check('Book and Done together: none', (await rows()) === 0);
await p.locator('.filters').getByRole('button', { name: /^Type/ }).click(); await p.getByRole('dialog', { name: 'Type' }).getByRole('button', { name: `Comic${st}` }).click(); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
check('(Book or Comic) and Done: one', (await rows()) === 1);
await p.getByRole('button', { name: 'Clear', exact: true }).click();
await p.locator('.filters').getByRole('button', { name: /^Theme/ }).click(); await p.getByRole('dialog', { name: 'Theme' }).getByRole('button', { name: `Philo${st}` }).click(); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
check('filter Theme: one', (await rows()) === 1);
await p.getByRole('button', { name: 'Clear', exact: true }).click(); await p.waitForTimeout(200);

// One line each, on a computer and a phone.
const oneLine = async () => p.evaluate(() => [...document.querySelectorAll('.table .tr:not(.head)')].every((r) => r.getBoundingClientRect().height <= 42));
check('computer: each item on one line', await oneLine());
await p.setViewportSize({ width: 390, height: 800 }); await p.waitForTimeout(400);
check('phone: each item on one line (the table scrolls sideways)', await oneLine());
check('phone: the page itself does not scroll sideways', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
await p.setViewportSize({ width: 1280, height: 900 }); await p.waitForTimeout(300);

// Removing a value empties it on the items.
await p.getByRole('button', { name: 'Lists' }).click(); await p.waitForTimeout(300);
await dlg.getByRole('button', { name: `Remove SF${st}` }).click(); await p.waitForTimeout(300);
await p.getByRole('dialog', { name: 'Remove the theme' }).getByRole('button', { name: 'Remove' }).click(); await p.waitForTimeout(500);
await dlg.getByRole('button', { name: `Remove Comic${st}` }).click(); await p.waitForTimeout(300);
await p.getByRole('dialog', { name: 'Remove the type' }).getByRole('button', { name: 'Remove' }).click(); await p.waitForTimeout(3500);
await dlg.getByRole('button', { name: `Remove Philo${st}` }).click(); await p.waitForTimeout(300);
await p.getByRole('dialog', { name: 'Remove the theme' }).getByRole('button', { name: 'Remove' }).click(); await p.waitForTimeout(3500);
const m3 = await meta(`Dune ${st}`);
const m4 = await meta(`Strip ${st}`);
check('a theme removed: gone from the item', m3 && !m3.themes, JSON.stringify(m3));
check('a type removed: the item has no type', m4 && !m4.type, JSON.stringify(m4));
await p.keyboard.press('Escape');
await b.close();
for (const t of [`Dune ${st}`, `Strip ${st}`]) { const x = ((await req('GET', `/api/v1/tasks?s=${encodeURIComponent(t)}`)) ?? []).find((y) => y.title === t); if (x) await req('DELETE', `/api/v1/tasks/${x.id}`); }
console.log(`${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
