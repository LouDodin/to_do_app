// Every window and pop-up fits its screen (2 Dec 2026, Lou: the Waiting for window spilled out
// of its frame; "check all panels, on every kind of screen"). At phone, tablet and computer
// widths: each one stays inside the screen, nothing inside it is wider than it or cut off, and it
// never scrolls sideways. Demo account Alex (guide/demo-data.mjs).
// Usage: node e2e/dialogs.mjs <app> <api> [pcRoot]
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const [base, api, pcRoot = '/tmp/claude-0/t'] = process.argv.slice(2);
const jwt = (await (await fetch(api + '/api/v1/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'Alex', password: 'local-test-only-456' }) })).json()).token;
const H = { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' };
const req = async (m, p, b) => (await fetch(api + p, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined })).json().catch(() => null);
let ok = 0, n = 0;
const check = (name, cond, got = '') => { n++; if (cond) ok++; if (!cond) console.log(`FAIL  ${name}  → ${String(got).slice(0, 400)}`); };
const me = await req('GET', '/api/v1/user');
const projects = await req('GET', '/api/v1/projects');
const move = projects.find((p) => p.title === 'Move flat');
// A long-named task planned today 10:00–11:00, and a meeting with long details.
const t10 = new Date(); t10.setHours(10, 0, 0, 0);
const T = await req('PUT', `/api/v1/projects/${move.id}/tasks`, { title: 'Ramonage : réponse de Bernard et Claude au sujet du devis pour la cheminée du salon', start_date: t10.toISOString(), end_date: new Date(t10.getTime() + 3600e3).toISOString() });
fs.mkdirSync(`${pcRoot}/state/calendars`, { recursive: true });
fs.writeFileSync(`${pcRoot}/state/calendars/${me.id}.json`, JSON.stringify({ updated: new Date().toISOString(), failed: [], events: [{ start: new Date(t10.getTime() + 4 * 3600e3).toISOString(), end: new Date(t10.getTime() + 5 * 3600e3).toISOString(), title: 'Quarterly steering committee with the whole department and the external partners', allDay: false, description: 'Agenda:\n' + 'A very long line without spaces https://teams.microsoft.com/l/meetup-join/19%3ameeting_ZmE2ZDk0YjAtNjk1ZC00ZGE3LWJkYTItYzQ2ZjU1ZjU0ZmRk%40thread.v2/0?context=abc\n'.repeat(3), location: 'Building B, room 4.12', link: 'https://teams.microsoft.com/l/meetup-join/abc', organiser: 'Ann Lee', guests: Array.from({ length: 20 }, (_, i) => `person.number${i}@example.org`) }] }));

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
async function fits(p, label) {
	const r = await p.evaluate(() => {
		const W = document.documentElement.clientWidth, Hh = document.documentElement.clientHeight;
		const boxes = [...document.querySelectorAll('.modal, [role=dialog]:not(.backdrop), [role=menu], .bmenu, .pop, .popover, .inline > .drop')].filter((e) => {
			const b = e.getBoundingClientRect();
			return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden';
		});
		const bad = [];
		for (const box of boxes) {
			const bb = box.getBoundingClientRect();
			const name = `${box.tagName.toLowerCase()}.${[...box.classList].join('.')}[${box.getAttribute('aria-label') ?? ''}]`;
			if (bb.left < -1 || bb.right > W + 1) bad.push(`${name} off screen ${Math.round(bb.left)}..${Math.round(bb.right)} / ${W}`);
			if (bb.top < -1 || bb.bottom > Hh + 1) bad.push(`${name} off screen vertically ${Math.round(bb.top)}..${Math.round(bb.bottom)} / ${Hh}`);
			for (const el of box.querySelectorAll('*')) {
				const st = getComputedStyle(el);
				if (st.visibility === 'hidden' || st.display === 'none') continue;
				const b = el.getBoundingClientRect();
				if (!b.width || !b.height) continue;
				if (/(auto|scroll)/.test(st.overflowX) && el.scrollWidth > el.clientWidth + 1) bad.push(`${name}: scrolls sideways (${el.tagName.toLowerCase()}.${[...el.classList].join('.')} ${el.scrollWidth}/${el.clientWidth})`);
				// clipped by its nearest clipping ancestor inside the box?
				let lim = bb;
				for (let a = el.parentElement; a && a !== box.parentElement; a = a.parentElement) {
					if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(a).overflowX)) { lim = a.getBoundingClientRect(); break; }
				}
				if (b.right > lim.right + 1.5 || b.left < lim.left - 1.5) bad.push(`${name}: ${el.tagName.toLowerCase()}.${[...el.classList].join('.')} ${Math.round(b.left)}..${Math.round(b.right)} outside ${Math.round(lim.left)}..${Math.round(lim.right)}`);
			}
		}
		return { url: location.pathname, act: document.activeElement?.className, count: boxes.length, bad: [...new Set(bad)].slice(0, 4) };
	});
	check(label, r.count > 0 && r.bad.length === 0, r.count ? r.bad.join(' | ') : `nothing open on ${r.url}, focus ${r.act}`);
}
const close = async (p) => { await p.keyboard.press('Escape'); await p.waitForTimeout(250); await p.keyboard.press('Escape'); await p.waitForTimeout(250); };

for (const [w, h] of [[320, 640], [390, 844], [768, 1024], [1280, 800]]) {
	const ctx = await browser.newContext({ viewport: { width: w, height: h } });
	await ctx.addInitScript(([a, j]) => { localStorage.setItem('vikunja_api_url', a); localStorage.setItem('vikunja_jwt', j); localStorage.setItem('news_seen', '2099'); localStorage.setItem('planner_mode', 'day'); }, [api, jwt]);
	const p = await ctx.newPage();
	await p.goto(base + `/project/${move.id}`); await p.waitForTimeout(5000);
	const tag = (s) => `${w}px ${s}`;
	const row = p.locator('.row', { hasText: 'Ramonage' }).first();
	await row.click({ position: { x: 60, y: 8 } }).catch(() => {}); await p.waitForTimeout(300);
	await p.keyboard.press('w'); await p.waitForTimeout(500);
	await p.getByRole('dialog', { name: /Waiting for/ }).getByRole('button', { name: 'In 2 weeks' }).click().catch(() => {});
	await fits(p, tag('Waiting for window')); await close(p);
	if (w >= 768) {
	await row.click({ position: { x: 60, y: 8 } }).catch(() => {}); await p.keyboard.press('l'); await p.waitForTimeout(500);
	await p.keyboard.type('a'); await p.waitForTimeout(200);
	await fits(p, tag('Label box')); await close(p);
	await row.click({ position: { x: 60, y: 8 } }).catch(() => {}); await p.keyboard.press('m'); await p.waitForTimeout(500);
	await fits(p, tag('Project picker')); await close(p);
	}
	await p.locator('main').click({ position: { x: 2, y: 2 } }).catch(() => {});
	await p.keyboard.press('n'); await p.waitForTimeout(500);
	const nd = p.getByRole('dialog', { name: 'New task' });
	await nd.getByLabel('Task', { exact: true }).fill('A very long task title to see how the window copes with it on a small phone screen');
	await nd.getByRole('button', { name: 'Waiting for' }).click().catch(() => {});
	await fits(p, tag('New task window, waiting for')); await close(p);
	if (w >= 768) {
		await row.getByRole('button', { name: 'Change start date' }).click().catch(() => {}); await p.waitForTimeout(400);
		await fits(p, tag('Start date pop-up')); await close(p);
	}
	await p.goto(base + '/'); await p.waitForTimeout(2500);
	await p.keyboard.press('?'); await p.waitForTimeout(700);
	await fits(p, tag('Help centre'));
	for (const tab of ['Updates', 'Status', 'Settings']) { await p.getByRole('tab', { name: tab }).click().catch(() => {}); await p.waitForTimeout(500); await fits(p, tag(`Help centre › ${tab}`)); }
	await close(p);
	await p.locator('input[aria-label="Search"]').fill('a').catch(() => {}); await p.waitForTimeout(800);
	if (w >= 768) await fits(p, tag('Search results'));
	await close(p);
	for (const [label, name] of [['New project', 'New project'], ['New label', 'New label'], ['New filter', 'New filter']]) {
		if (w < 768 && label === 'New label') continue; // the same window as New project, its button sits in a folded section on phones
		if (w < 768 && !(await p.getByRole('button', { name: label }).first().isVisible())) { await p.getByRole('button', { name: /^Menu/ }).first().click().catch(() => {}); await p.waitForTimeout(400); }
		await p.getByRole('button', { name: label }).first().click().catch(() => {}); await p.waitForTimeout(500);
		await fits(p, tag(`${name} window`)); await close(p);
	}
	await p.goto(base + '/planner'); await p.waitForTimeout(3500);
	const blk = p.locator('.block.task', { hasText: 'Ramonage' }).first();
	await blk.scrollIntoViewIfNeeded().catch(() => {}); await blk.click().catch(() => {}); await p.waitForTimeout(500);
	await fits(p, tag('Planner block menu'));
	await p.getByRole('menuitem', { name: /Repeat every week/ }).click().catch(() => {}); await p.waitForTimeout(500);
	await fits(p, tag('Planner repeat window')); await close(p);
	const mt = p.locator('.block.meeting').first();
	await mt.scrollIntoViewIfNeeded().catch(() => {}); await mt.click().catch(() => {}); await p.waitForTimeout(500);
	await fits(p, tag('Meeting details')); await close(p);
	await ctx.close();
}
// Phone: the long-press task menu.
const pc = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
await pc.addInitScript(([a, j]) => { localStorage.setItem('vikunja_api_url', a); localStorage.setItem('vikunja_jwt', j); localStorage.setItem('news_seen', '2099'); }, [api, jwt]);
const ph = await pc.newPage(); await ph.goto(base + `/project/${move.id}`); await ph.waitForTimeout(5000);
const r = await ph.locator('.row', { hasText: 'Ramonage' }).first().boundingBox();
const cdp = await pc.newCDPSession(ph);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x + 120, y: r.y + 20 }] }); await ph.waitForTimeout(800);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await ph.waitForTimeout(600);
await fits(ph, 'phone: task menu (long press)');
await browser.close();
fs.rmSync(`${pcRoot}/state/calendars/${me.id}.json`, { force: true });
await req('DELETE', `/api/v1/tasks/${T.id}`);
console.log(`${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
