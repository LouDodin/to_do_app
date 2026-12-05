// Every page at phone, tablet and computer widths (30 Nov 2026, Lou: "the planner width doesn't
// adapt to the phone"): nothing wider than the screen or cut by its box, no sideways scrolling.
// Demo account Alex (guide/demo-data.mjs). Usage: node e2e/widths.mjs <app> <api> [shotsDir]
import { chromium } from 'playwright-core';
const [base, api, out] = process.argv.slice(2);
let ok = 0, n = 0;
const jwt = (await (await fetch(api + '/api/v1/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'Alex', password: 'local-test-only-456' }) })).json()).token;
const H = { Authorization: 'Bearer ' + jwt };
const projs = await (await fetch(api + '/api/v1/projects', { headers: H })).json();
const tasks = await (await fetch(api + '/api/v1/tasks?per_page=50', { headers: H })).json();
const labels = await (await fetch(api + '/api/v1/labels', { headers: H })).json();
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const pages = ['/', '/inbox', '/shopping', '/planner#day', '/planner#week', '/planner#list', '/today-review', '/weekly', '/completed', '/library', '/waiting', '/bin', `/project/${projs.find((p) => p.title === 'HOME').id}`, `/project/${projs.find((p) => p.title === 'Move flat').id}`, `/task/${tasks[0].id}`, `/label/${labels[0].id}`, '/settings?tab=help', '/settings?tab=updates', '/settings?tab=status', '/settings?tab=settings'];
for (const w of (process.env.WS ?? '320,360,390,412,600,768,1024,1280').split(',').map(Number)) {
	const c = await b.newContext({ viewport: { width: w, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
	await c.addInitScript(([a, j]) => { localStorage.setItem('vikunja_api_url', a); localStorage.setItem('vikunja_jwt', j); localStorage.setItem('news_seen', '2099'); }, [api, jwt]);
	const p = await c.newPage();
	await p.goto(base + '/'); await p.waitForTimeout(5000);
	for (const path of pages) {
		const [u, mode] = path.split('#');
		if (mode) await p.evaluate((m) => localStorage.setItem('planner_mode', m), mode);
		await p.goto(base + u); await p.waitForTimeout(1800);
		const r = await p.evaluate(() => {
			const W = document.documentElement.clientWidth;
			const wide = [], scrollers = [];
			for (const el of document.querySelectorAll('body *')) {
				// A table made to slide sideways (data-scroll-x, the Library since 5 Dec 2026) is allowed to.
				if (el.closest('.swipe-hint, [aria-hidden="true"], [data-scroll-x]')) continue;
				const st = getComputedStyle(el);
				if (st.visibility === 'hidden' || st.opacity === '0') continue;
				const b = el.getBoundingClientRect();
				if (b.width === 0 || b.height === 0) continue;
				if (/(auto|scroll)/.test(st.overflowX) && el.scrollWidth > el.clientWidth + 1) scrollers.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} ${el.scrollWidth}/${el.clientWidth}`);
				let right = W, left = 0;
				for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) { const s = getComputedStyle(a); if (/(auto|scroll|hidden|clip)/.test(s.overflowX)) { const ab = a.getBoundingClientRect(); right = Math.min(right, ab.right); left = Math.max(left, ab.left); break; } }
				if (b.right > right + 1 || b.left < left - 1) wide.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} [${Math.round(b.left)}..${Math.round(b.right)} in ${Math.round(left)}..${Math.round(right)}]`);
			}
			return { W, sw: document.documentElement.scrollWidth, wide: wide.slice(0, 5), scrollers: scrollers.slice(0, 4) };
		});
		const bad = r.sw > r.W || r.wide.length || r.scrollers.length;
		n++; if (!bad) ok++;
		if (bad) { console.log(`FAIL  ${w}px ${path}: page ${r.sw}/${r.W}`, r.wide.join(' | '), '|| scroll:', r.scrollers.join(' | ')); if (out) await p.screenshot({ path: `${out}/ov-${w}-${path.replace(/[^a-z0-9]/gi, '_')}.png` }); }
	}
	await c.close();
}
await b.close();
console.log(`${ok}/${n} passed`);
process.exit(ok === n ? 0 : 1);
