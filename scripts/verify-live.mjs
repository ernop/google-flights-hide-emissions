import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const firefox = process.env.FIREFOX_BIN || `${os.homedir()}/.local/opt/firefox/firefox`;

const sleep = ms => new Promise(r => setTimeout(r, ms));

function printed(child, pattern, what) {
    return new Promise((resolve, reject) => {
        let text = '';
        const onData = data => {
            text += data;
            const match = text.match(pattern);
            if (match) resolve(match);
        };
        child.stdout.on('data', onData);
        child.stderr.on('data', onData);
        child.once('error', reject);
        child.once('exit', code => reject(new Error(`${what} exited (${code}):\n${text}`)));
    });
}

async function connectBidi(url) {
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
        socket.addEventListener('open', resolve, {once: true});
        socket.addEventListener('error', () => reject(new Error(`WebSocket failed: ${url}`)), {once: true});
    });
    const pending = new Map();
    let nextId = 1;
    socket.addEventListener('message', ({data}) => {
        const msg = JSON.parse(data);
        const w = pending.get(msg.id);
        if (!w) return;
        pending.delete(msg.id);
        if (msg.type === 'success') w.resolve(msg.result);
        else w.reject(new Error(`${w.method}: ${msg.error} ${msg.message}`));
    });
    return {
        send: (method, params = {}) => new Promise((resolve, reject) => {
            const id = nextId++;
            const timer = setTimeout(() => {
                pending.delete(id);
                reject(new Error(`${method} timeout`));
            }, 30_000);
            const settle = fn => v => { clearTimeout(timer); fn(v); };
            pending.set(id, {method, resolve: settle(resolve), reject: settle(reject)});
            socket.send(JSON.stringify({id, method, params}));
        }),
        close: () => socket.close(),
    };
}

// Allow testing either the unpacked repo or a signed .xpi passed as argv[2].
const targetPath = process.argv[2] ? path.resolve(process.argv[2]) : root;
const extType = targetPath.endsWith('.xpi') ? 'archivePath' : 'path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-hide-emissions-verify-'));
const profile = path.join(tmp, 'profile');
fs.mkdirSync(profile);
fs.writeFileSync(path.join(profile, 'user.js'), [
    'user_pref("browser.shell.checkDefaultBrowser", false);',
    'user_pref("datareporting.policy.dataSubmissionEnabled", false);',
    'user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);',
    'user_pref("intl.accept_languages", "en-US, en");',
].join('\n'));

const browser = spawn(firefox, [
    '--headless', '--no-remote', '--profile', profile,
    '--remote-debugging-port', '0',
], {
    env: {...process.env, MOZ_HEADLESS_WIDTH: '1360', MOZ_HEADLESS_HEIGHT: '1000'},
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
});

const failures = [];
function assert(cond, msg) {
    if (cond) {
        console.log('PASS:', msg);
    } else {
        console.error('FAIL:', msg);
        failures.push(msg);
    }
}

let session = null;
try {
    const [, socketUrl] = await printed(browser, /WebDriver BiDi listening on (ws:\/\/\S+)/u, 'Firefox');
    session = await connectBidi(`${socketUrl}/session`);
    await session.send('session.new', {capabilities: {}});
    await session.send('webExtension.install', {extensionData: {type: extType, path: targetPath}});

    const {contexts: [{context}]} = await session.send('browsingContext.getTree', {});
    const evalJson = async expr => {
        const res = await session.send('script.evaluate', {
            expression: `JSON.stringify((() => { ${expr} })())`,
            target: {context},
            awaitPromise: false,
        });
        if (res.type === 'exception') throw new Error(`JS exception: ${res.exceptionDetails?.text}`);
        return JSON.parse(res.result.value);
    };

    const waitFor = async (expr, label, timeoutMs = 15_000) => {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
            const ok = await evalJson(`return Boolean(${expr});`);
            if (ok) return true;
            await sleep(250);
        }
        const diag = await evalJson(`return {url: location.href, khCount: document.querySelectorAll('.KhL0De').length, text: (document.body?.innerText || '').replace(/\\s+/g, ' ').slice(0, 400)};`);
        throw new Error(`Timed out waiting for: ${label} (diag=${JSON.stringify(diag)})`);
    };

    const auditFn = `
        const re = /\\b(?:co2e?|co₂e?|carbon|emissions?|contrail)\\b/i;
        const visibleEmissions = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = walker.nextNode())) {
            const t = (n.textContent || '').replace(/\\s+/g, ' ').trim();
            if (!t || !re.test(t)) continue;
            const el = n.parentElement;
            if (!el) continue;
            const cs = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            if (cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0) {
                visibleEmissions.push({text: t.slice(0, 120), tag: el.tagName, cls: (el.className || '').toString()});
            }
        }
        const stylePresent = Boolean(document.getElementById('google-flights-hide-emissions-style'));
        const visibleRows = [...document.querySelectorAll('.KhL0De')].filter(el => {
            const r = el.getBoundingClientRect();
            return r.width > 400 && r.height > 20;
        }).map(row => ({
            w: Math.round(row.getBoundingClientRect().width),
            visibleCols: [...row.children].filter(c => getComputedStyle(c).display !== 'none' && c.getBoundingClientRect().width > 0).map(c => ({
                cls: (c.className || '').toString(),
                w: Math.round(c.getBoundingClientRect().width),
            })),
        }));
    `;

    // 1. Bare /travel/flights (no slash)
    await session.send('browsingContext.navigate', {context, url: 'https://www.google.com/travel/flights?hl=en&curr=USD', wait: 'complete'});
    await waitFor(`document.getElementById('google-flights-hide-emissions-style')`, 'style on bare /travel/flights');
    const homeCheck = await evalJson(`${auditFn} return {url: location.href, stylePresent};`);
    assert(homeCheck.stylePresent, `content script injected on bare ${homeCheck.url}`);

    // 2. Results via /travel/flights?q=... (no trailing slash before ?)
    const depDate = new Date(Date.now() + 16 * 86400_000).toISOString().slice(0, 10);
    const retDate = new Date(Date.now() + 21 * 86400_000).toISOString().slice(0, 10);
    const searchUrl = `https://www.google.com/travel/flights?q=Flights%20to%20JFK%20from%20SFO%20on%20${depDate}%20through%20${retDate}&hl=en&curr=USD`;
    await session.send('browsingContext.navigate', {context, url: searchUrl, wait: 'complete'});
    await waitFor(`document.querySelectorAll('.KhL0De').length >= 5`, 'departing flight rows');
    await sleep(400);

    const resCheck = await evalJson(`
        ${auditFn}
        const getBtnRect = label => {
            const b = [...document.querySelectorAll('button')].find(x =>
                new RegExp('^\\\\s*' + label + '\\\\b', 'i').test(x.textContent || '') &&
                x.getBoundingClientRect().height > 0
            );
            return b ? b.getBoundingClientRect() : null;
        };
        const priceR = getBtnRect('Price');
        const timesR = getBtnRect('Times');
        const connR = getBtnRect('Connecting airports');
        const gapNormal = (priceR && timesR) ? Math.round(timesR.left - priceR.right) : null;
        const gapAcrossHidden = (timesR && connR) ? Math.round(connR.left - timesR.right) : null;
        return {stylePresent, visibleEmissions, visibleRowsCount: visibleRows.length, sampleCols: visibleRows[0]?.visibleCols.length, gapNormal, gapAcrossHidden};
    `);
    assert(resCheck.stylePresent, 'style injected on /travel/flights?q=...');
    assert(resCheck.visibleEmissions.length === 0, `results page has 0 visible emissions (got ${resCheck.visibleEmissions.length})`);
    assert(resCheck.visibleRowsCount >= 5, `results page keeps >= 5 flight rows visible (got ${resCheck.visibleRowsCount})`);
    assert(resCheck.sampleCols === 5, `results row has logo + 4 non-emissions columns (got ${resCheck.sampleCols})`);
    assert(
        resCheck.gapNormal !== null && resCheck.gapAcrossHidden !== null && Math.abs(resCheck.gapAcrossHidden - resCheck.gapNormal) <= 2,
        `filter chip gap collapsed cleanly (normal=${resCheck.gapNormal}px, acrossHidden=${resCheck.gapAcrossHidden}px)`
    );

    // 3. Expand first flight row
    await evalJson(`
        const b = [...document.querySelectorAll('button[aria-label*="Flight details" i]')].find(x => x.getBoundingClientRect().height > 0);
        if (b) b.click();
        return Boolean(b);
    `);
    await waitFor(`[...document.querySelectorAll('ul.elO9Ce li')].some(li => li.getBoundingClientRect().height > 0)`, 'expanded flight amenities');
    await sleep(300);
    const expCheck = await evalJson(`
        ${auditFn}
        const visibleAmenities = [...document.querySelectorAll('ul.elO9Ce li')].filter(li =>
            getComputedStyle(li).display !== 'none' && li.getBoundingClientRect().height > 0
        ).length;
        return {visibleEmissions, visibleAmenities};
    `);
    assert(expCheck.visibleEmissions.length === 0, `expanded row has 0 visible emissions/contrails (got ${expCheck.visibleEmissions.length})`);
    assert(expCheck.visibleAmenities >= 2, `expanded row keeps real amenities visible (got ${expCheck.visibleAmenities})`);

    // 4. All filters modal
    await evalJson(`
        const b = [...document.querySelectorAll('button')].find(x => /all filters/i.test(x.textContent || ''));
        if (b) b.click();
        return Boolean(b);
    `);
    await waitFor(`[...document.querySelectorAll('section h2, section h3')].some(h => h.textContent.trim() === 'Stops')`, 'All filters sections');
    await sleep(300);
    const filtersCheck = await evalJson(`
        ${auditFn}
        const sections = [...document.querySelectorAll('section')].map(s => ({
            heading: (s.querySelector('h2,h3')?.textContent || '').trim(),
            hidden: s.hasAttribute('data-hide-flight-emissions') || getComputedStyle(s).display === 'none',
        })).filter(s => s.heading);
        const closeBtn = [...document.querySelectorAll('button[aria-label*="Close" i]')].find(b => b.getBoundingClientRect().height > 0 && b.getBoundingClientRect().x < 600);
        if (closeBtn) closeBtn.click();
        return {visibleEmissions, sections};
    `);
    assert(filtersCheck.visibleEmissions.length === 0, `All filters modal has 0 visible emissions (got ${filtersCheck.visibleEmissions.length})`);
    assert(filtersCheck.sections.some(s => s.heading === 'Emissions' && s.hidden), 'All filters hides Emissions section');
    assert(filtersCheck.sections.some(s => s.heading === 'Stops' && !s.hidden), 'All filters keeps Stops section');
    await sleep(300);

    // 5. Sort menu
    await evalJson(`
        const b = [...document.querySelectorAll('button')].find(x => /sorted by/i.test(x.textContent || ''));
        if (b) b.click();
        return Boolean(b);
    `);
    await waitFor(`[...document.querySelectorAll('[role="menuitemradio"], [role="menuitem"], li')].some(el => /^\\s*Duration\\s*$/.test(el.textContent || '') && el.getBoundingClientRect().height > 0)`, 'Sort menu');
    await sleep(300);
    const sortCheck = await evalJson(`${auditFn} document.body.click(); return {visibleEmissions};`);
    assert(sortCheck.visibleEmissions.length === 0, `Sort menu has 0 visible emissions (got ${sortCheck.visibleEmissions.length})`);
    await sleep(300);

    // 6. Departing -> Returning -> Booking / Checkout (SPA navigation)
    await evalJson(`
        for (const li of document.querySelectorAll('li.pIav2d')) {
            if (li.getBoundingClientRect().height > 40) {
                (li.querySelector('.JMc5Xc, [role="link"]') || li).click();
                return true;
            }
        }
        return false;
    `);
    await waitFor(`location.pathname.includes('/search') && [...document.querySelectorAll('h2,h3')].some(h => /returning flights/i.test(h.textContent || '')) && document.querySelectorAll('.KhL0De').length >= 3`, 'returning flights page');
    await sleep(400);
    const retCheck = await evalJson(`${auditFn} return {visibleEmissions, visibleRowsCount: visibleRows.length};`);
    assert(retCheck.visibleEmissions.length === 0, `returning flights page has 0 visible emissions (got ${retCheck.visibleEmissions.length})`);
    assert(retCheck.visibleRowsCount >= 3, `returning flights page keeps >= 3 rows visible (got ${retCheck.visibleRowsCount})`);

    await evalJson(`
        for (const li of document.querySelectorAll('li.pIav2d')) {
            if (li.getBoundingClientRect().height > 40) {
                (li.querySelector('.JMc5Xc, [role="link"]') || li).click();
                return true;
            }
        }
        return false;
    `);
    await waitFor(`location.pathname.includes('/booking') && document.querySelectorAll('.KhL0De').length >= 2 && [...document.querySelectorAll('*')].some(el => el.children.length === 0 && /booking options/i.test(el.textContent || '') && el.getBoundingClientRect().height > 0)`, 'booking checkout page', 20_000);
    await sleep(500);
    const bookCheck = await evalJson(`
        ${auditFn}
        const totalRows = document.querySelectorAll('.KhL0De').length;
        const bookingOptionsVisible = [...document.querySelectorAll('*')].some(el =>
            el.children.length === 0 && /booking options/i.test(el.textContent || '') && el.getBoundingClientRect().height > 0
        );
        return {url: location.href, visibleEmissions, totalRows, visibleRows, bookingOptionsVisible};
    `);
    assert(bookCheck.url.includes('/travel/flights/booking'), 'navigated to /travel/flights/booking');
    assert(bookCheck.visibleEmissions.length === 0, `booking page has 0 visible emissions (got ${bookCheck.visibleEmissions.length})`);
    assert(bookCheck.totalRows === 2 && bookCheck.visibleRows.length === 2, `both Selected flights rows stay visible (total=${bookCheck.totalRows}, visible=${bookCheck.visibleRows.length})`);
    assert(bookCheck.visibleRows.length === 2 && bookCheck.visibleRows.every(r => r.visibleCols.length === 4), `Selected flights rows have logo + 3 data cols without emissions col (got ${JSON.stringify(bookCheck.visibleRows.map(r => r.visibleCols.length))})`);
    assert(bookCheck.bookingOptionsVisible, 'Booking options stay visible');

    // 7. Expand departing flight on booking page
    await evalJson(`
        const b = [...document.querySelectorAll('button[aria-label*="Flight details" i]')].find(x => x.getBoundingClientRect().height > 0);
        if (b) b.click();
        return Boolean(b);
    `);
    await waitFor(`[...document.querySelectorAll('button')].some(b => /change flight/i.test(b.textContent || '') && b.getBoundingClientRect().height > 0)`, 'expanded booking row');
    await sleep(300);
    const bookExpCheck = await evalJson(`
        ${auditFn}
        const hasChangeFlight = [...document.querySelectorAll('button')].some(b => /change flight/i.test(b.textContent || '') && b.getBoundingClientRect().height > 0);
        return {visibleEmissions, hasChangeFlight};
    `);
    assert(bookExpCheck.visibleEmissions.length === 0, `expanded booking row has 0 visible emissions/contrails (got ${bookExpCheck.visibleEmissions.length})`);
    assert(bookExpCheck.hasChangeFlight, 'Change flight button stays visible in expanded booking row');
} finally {
    try { session?.close(); } catch {}
    try { process.kill(-browser.pid, 'SIGTERM'); } catch {}
    await sleep(500);
    fs.rmSync(tmp, {recursive: true, force: true});
}

if (failures.length > 0) {
    console.error(`\n${failures.length} failure(s)`);
    process.exit(1);
}
console.log(`\nALL CHECKS PASSED (${extType}: ${targetPath})`);
