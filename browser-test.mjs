// node browser-test.mjs: a smoke test of the editor in headless Chrome, on fixtures and the demo.
// Needs playwright-core and a Chrome: `npm i && npx playwright install chromium-headless-shell`,
// or point PLAYWRIGHT_CORE at a playwright-core folder and CHROME at a chrome(-headless-shell) binary.
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, readFile, copyFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const here = path.dirname(new URL(import.meta.url).pathname);
const require = createRequire(process.env.PLAYWRIGHT_CORE ? path.join(process.env.PLAYWRIGHT_CORE, 'x') : import.meta.url);
const { chromium } = require('playwright-core');

const FIXTURE = {
    version: 1,
    _show: 'colors',
    nav: { how: 'How it works' },
    how: { title: 'How it works', p1: 'The agent wrote this.', p2: ['There are {n} things, ', { me: 'I promise' }, '.'], note: 'Shown only sometimes.', photo: 'A diagram of the agent at work.' },
    deep: { far: 'Far down a panel that scrolls.' },
    list: { title: 'A list', p1: 'First item.', p2: ['Second, ', { me: 'all mine' }, '.'] },
};
const page = (text) => `<!doctype html><html><head><meta charset="utf-8"><title>Fixture</title><link rel="icon" href="data:,">
<link rel="stylesheet" href="slop.css"></head><body style="font: 16px Georgia; max-width: 600px; margin: 40px auto">
<div data-slop-meter></div><nav><a href="#" data-slop="nav.how"></a></nav>
<h1 data-slop="how.title"></h1><p data-slop="how.p1"></p><p data-slop="how.p2"></p><p id="note"></p>
<img id="photo" data-slop-attr="alt:how.photo title:how.photo" width="40" height="20" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
<div id="list" data-slop-list="list"><h3 data-slop="list.title"></h3><p data-slop="list.p1"></p><aside id="aside">Not a text.</aside></div>
<div id="panel" style="height: 120px; overflow: auto"><div style="height: 900px"></div><button data-slop-ref="deep.far">Far down a panel that scrolls.</button></div>
<script type="application/json" id="slop-text">\n${JSON.stringify(text, null, 2)}\n</script>
<script src="slop.js"></script>
<script>
  Slop.vars.n = 7;
  let showNote = false;
  const draw = () => { const n = document.getElementById('note'); if (showNote) n.dataset.slop = 'how.note'; else { n.removeAttribute('data-slop'); n.textContent = ''; } Slop.fill(); };
  Slop.reveal('how.note', () => { showNote = true; draw(); return () => { showNote = false; draw(); }; });
  Slop.onChange(draw);
  Slop.start(location.protocol === 'file:' && location.hash !== '#read' ? { edit: 'local' } : {}); // #read: as readers see it
</script></body></html>`;

// lists the page didn't mark: one that is, scroll steps (data-b), paragraphs in two parents, and one opted out
const LISTS = {
    version: 1,
    auto: { title: 'Unmarked', p1: 'One.', p2: 'Two.' },
    steps: { p1: 'Step one.', p2: 'Step two.' },
    split: { p1: 'Here.', p2: 'There.' },
    off: { p1: 'Off one.', p2: 'Off two.' },
};
const listsPage = (text) => `<!doctype html><html><head><meta charset="utf-8"><title>Lists</title>
<link rel="stylesheet" href="slop.css"></head><body style="font: 16px Georgia; max-width: 600px; margin: 40px auto">
<div id="auto"><h2 data-slop="auto.title"></h2><p class="lede" data-slop="auto.p1"></p><p class="lede" data-slop="auto.p2"></p><aside>Not a text.</aside></div>
<div id="steps"><p data-b="0" data-slop="steps.p1"></p><p data-b="1" data-slop="steps.p2"></p></div>
<div><p data-slop="split.p1"></p></div><div><p data-slop="split.p2"></p></div>
<div id="off" data-slop-list="off"><p data-slop="off.p1"></p><p data-slop="off.p2"></p></div>
<script type="application/json" id="slop-text">\n${JSON.stringify(text, null, 2)}\n</script>
<script src="slop.js"></script>
<script>Slop.start({ edit: 'local' });</script></body></html>`;

async function fixture() {
    const dir = await mkdtemp(path.join(tmpdir(), 'slop-editor-'));
    await Promise.all(['slop.js', 'slop.css'].map((f) => copyFile(path.join(here, f), path.join(dir, f))));
    await writeFile(path.join(dir, 'page.html'), page(FIXTURE));
    return path.join(dir, 'page.html');
}
const block = async (file) => JSON.parse(/id="slop-text">([\s\S]*?)<\/script>/.exec(await readFile(file, 'utf8'))[1]);

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const errors = [];
async function open(url) {
    const p = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => { if (m.type() === 'warning' || (m.type() === 'error' && !/409/.test(m.text()))) errors.push(m.text() + " " + m.location().url); });
    await p.goto(url);
    return p;
}
const get = (p, at) => p.evaluate((x) => Slop.get(x), at);
const field = (at) => `.sp-field[data-path="${at}"]`;
// the All tab, with every section open
async function all(p) {
    await p.click('.sp-tabs [data-tab="all"]');
    for (const det of await p.$$('.sp-group:not([open]) summary .sp-gname')) await det.click();
}
// the full panel: the editor opens as a bar unless the panel was open last time
async function panel(p) {
    await p.waitForSelector('.slop-panel');
    if (await p.$eval('.slop-panel', (x) => x.classList.contains('sp-mini'))) await p.click('.sp-mode');
}
let passed = 0;
async function check(name, fn) {
    await fn();
    passed++;
    console.log(`ok - ${name}`);
}

try {
    await check('the demo offers a standalone install and copies the agent prompt without a plugin', async () => {
        const demo = await open(new URL('index.html#install', import.meta.url).href);
        const install = demo.locator('#install');
        assert.match(await install.innerText(), /npx slop-editor install --auto page.html/);
        assert.equal(await install.locator('details[open]').count(), 0);
        await demo.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
            configurable: true, value: { writeText: async (text) => { window.copied = text; } },
        }));
        await install.locator('#copy-prompt').click();
        const prompt = await demo.evaluate(() => window.copied);
        assert.match(prompt, /npx slop-editor install --auto/);
        assert.match(prompt, /npx slop-editor edit/);
        await demo.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
        await install.locator('#copy-prompt').click();
        assert.equal(await demo.evaluate(() => window.getSelection().toString()), prompt);
        await demo.close();
    });

    await check('the demo invites edits: they survive a reload once saved, and Restore original undoes them all, undoably', async () => {
        const demo = await open(new URL('index.html', import.meta.url).href);
        const invite = demo.locator('[data-slop="hero.invite"]');
        const restore = demo.locator('#restore');
        const was = await demo.evaluate(() => JSON.stringify(Slop.get('hero.invite')));
        const words = await invite.innerText();
        assert.ok(await restore.isDisabled());
        const top = () => demo.$eval('.ctas', (x) => x.getBoundingClientRect().top + scrollY);
        const at = await top();
        await invite.click();
        await demo.keyboard.press('End');
        await demo.keyboard.type(' Mine');
        await demo.waitForFunction(() => !document.getElementById('restore').disabled);
        await demo.click('.sp-save');
        await demo.reload();
        await demo.waitForSelector('.slop-panel');
        assert.match(await invite.innerText(), /Mine/);
        assert.ok(await restore.isEnabled());
        await restore.click();
        await demo.waitForFunction(() => document.getElementById('restore').disabled);
        assert.equal(await demo.evaluate(() => JSON.stringify(Slop.get('hero.invite'))), was);
        assert.equal(await invite.innerText(), words);
        assert.equal(await top(), at);
        await demo.click('.sp-history'); // Undo: the edits are back, unsaved
        await demo.waitForFunction(() => !document.getElementById('restore').disabled);
        assert.match(await invite.innerText(), /Mine/);
        assert.equal(await demo.textContent('.sp-save'), 'Save 1');
        await restore.click();
        await demo.waitForFunction(() => document.getElementById('restore').disabled);
        await demo.reload();
        await demo.waitForSelector('.slop-panel');
        assert.equal(await invite.innerText(), words);
        await demo.close();
    });

    // ---------- the browser editor (file://), which saves in localStorage ----------
    const local = await fixture();
    let p = await open(`file://${local}#read`);

    await check('readers see what the page chose; the meter starts on', async () => {
        assert.equal(await p.$eval('.slop-meter', (m) => m.dataset.show), 'colors');
        assert.ok(await p.evaluate(() => document.documentElement.classList.contains('slop-on')));
        assert.ok((await p.textContent('.slop-legend')).includes('%'));
    });

    await check('a meter added later is built; with a path, it measures only that group', async () => {
        await p.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<section id="sec"><div data-slop-meter="how"></div><p id="sec-ai" data-slop="how.p1"></p><p data-slop="how.p2"></p></section>'));
        await p.waitForSelector('#sec .slop-meter .slop-key');
        const want = await p.evaluate(() => {
            const m = Slop.makeup(Slop.entries().filter(([at]) => at.startsWith('how.')).map(([, v]) => v));
            return Math.round(((m.counts.me ?? 0) / m.letters) * 100);
        });
        assert.match(await p.textContent('#sec .slop-key[data-id="me"]'), new RegExp(`${want}%`));
        assert.notEqual(await p.textContent('#sec .slop-legend'), await p.textContent('.slop-legend'));
    });

    await check('a section\'s switch follows the page\'s until flipped, and colors only its section', async () => {
        const color = (sel) => p.$eval(sel, (x) => getComputedStyle(x.querySelector('.slop-ai') ?? x).color);
        const ink = await p.evaluate(() => getComputedStyle(document.body).color);
        assert.equal(await p.$eval('#sec .slop-meter-btn', (b) => b.getAttribute('aria-pressed')), 'true');
        await p.click('#sec .slop-meter-btn');
        assert.ok(await p.$eval('#sec', (x) => x.classList.contains('slop-off')));
        assert.equal(await color('#sec-ai'), ink);
        assert.notEqual(await color('[data-slop="how.p1"]'), ink); // the rest of the page stays colored
        await p.click('.slop-meter-btn'); // the page's switch, off
        await p.click('#sec .slop-meter-btn'); // this section's, on
        assert.ok(!(await p.evaluate(() => document.documentElement.classList.contains('slop-on'))));
        assert.notEqual(await color('#sec-ai'), ink);
        assert.equal(await color('[data-slop="how.p1"]'), ink);
        await p.click('.slop-meter-btn');
    });

    await check('pointing at a tag dims everyone else\'s words, in its section', async () => {
        await p.hover('#sec .slop-key[data-id="me"]');
        assert.equal(await p.$eval('#sec', (x) => x.dataset.slopOnly), 'me');
        assert.equal(await p.$eval('#sec-ai .slop-ai, #sec-ai', (x) => getComputedStyle(x.querySelector('.slop-ai') ?? x).opacity), '0.3');
        assert.equal(await p.$eval('[data-slop="how.p1"]', (x) => getComputedStyle(x.querySelector('.slop-ai') ?? x).opacity), '1');
        await p.mouse.move(0, 0);
        assert.equal(await p.$eval('#sec', (x) => x.dataset.slopOnly), undefined);
        await p.evaluate(() => document.getElementById('sec').remove());
    });

    await check('onChange returns a function that unsubscribes', async () => {
        assert.ok(await p.evaluate(() => { let n = 0; const off = Slop.onChange(() => n++); off(); return typeof off === 'function'; }));
    });

    await p.close();
    p = await open(`file://${local}`);
    await panel(p);
    await check('the editor opens on repeated text that still has slop', async () => {
        assert.equal(await p.$eval('.sp-tabs [aria-selected="true"]', (t) => t.dataset.tab), 'repeats');
    });

    await all(p);
    await check('a copy\'s switch changes that copy only, and says so', async () => {
        await p.click(`${field('nav.how')} .sp-toggle`);
        assert.deepEqual(await get(p, 'nav.how'), [{ ok: 'How it works' }]);
        assert.equal(await get(p, 'how.title'), 'How it works');
        assert.match(await p.textContent(`${field('nav.how')} .sp-hint`), /Only this copy changed/);
        await p.click(`${field('nav.how')} .sp-hint button`);
        assert.deepEqual(await get(p, 'how.title'), [{ ok: 'How it works' }]);
    });

    await check('⌘Z with no text focused undoes the last switch', async () => {
        await p.click(`${field('how.p1')} .sp-toggle`);
        assert.deepEqual(await get(p, 'how.p1'), [{ ok: 'The agent wrote this.' }]);
        await p.keyboard.press('Meta+z');
        assert.equal(await get(p, 'how.p1'), 'The agent wrote this.');
    });

    await check('typing is mine; ⌘Z in the text gives the words back to the AI', async () => {
        const ta = p.locator(`${field('how.p1')} textarea`);
        await ta.click();
        await ta.evaluate((t) => t.setSelectionRange(4, 9)); // "agent"
        await p.keyboard.insertText('machine');
        assert.deepEqual(await get(p, 'how.p1'), ['The ', { me: 'machine' }, ' wrote this.']);
        await p.keyboard.press('Meta+z');
        assert.equal(await get(p, 'how.p1'), 'The agent wrote this.');
    });

    await check('typing over a selection is mine, even a letter that matches the first one selected', async () => {
        const ta = p.locator(`${field('how.p1')} textarea`);
        await ta.click();
        await ta.evaluate((t) => t.setSelectionRange(4, 9)); // "agent"
        await p.keyboard.type('a');
        assert.deepEqual(await get(p, 'how.p1'), ['The ', { me: 'a' }, ' wrote this.']);
        await p.keyboard.press('Meta+z');
        assert.equal(await get(p, 'how.p1'), 'The agent wrote this.');
    });

    await check('a text\'s pie sits next to its name, its switch at the end', async () => {
        assert.ok(await p.$eval(`${field('how.p1')} .sp-flabel label + .sp-pie`, (x) => !!x));
        assert.ok(await p.$eval(`${field('how.p1')} .sp-fend > .sp-ctl:last-child .sp-toggle`, (x) => !!x));
    });

    await check('marking a selection as a category', async () => {
        const ta = p.locator(`${field('how.p1')} textarea`);
        await ta.click();
        await ta.evaluate((t) => t.setSelectionRange(0, 3));
        await p.locator('.sp-assign .sp-as', { hasText: 'Data' }).click();
        assert.deepEqual(await get(p, 'how.p1'), [{ data: 'The' }, ' agent wrote this.']);
    });

    await check('the row says "Mark selection as" while a selection is still being dragged out', async () => {
        const ta = p.locator(`${field('how.p1')} textarea`);
        await ta.click();
        await ta.press('End');
        assert.equal(await p.textContent('.sp-assign-label'), 'Mark all as');
        // a drag fires selectionchange as it goes, and its select and pointerup only at the end. Read the row before those
        assert.equal(await ta.evaluate((t) => {
            t.selectionStart = 0;
            t.dispatchEvent(new Event('selectionchange'));
            return document.querySelector('.sp-assign-label').textContent;
        }), 'Mark selection as');
        await ta.press('End');
    });

    await check('words copied from a text keep their authors when pasted; from anywhere else, they\'re mine', async () => {
        const ta = p.locator(`${field('how.p2')} textarea`);
        await ta.click();
        // headless Chrome has no clipboard: the copy and the paste are events with a DataTransfer of their own, and the
        // paste puts the words in as the browser would
        const paste = (t, d) => {
            t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
            const words = d.getData('text/plain');
            const at = t.value.length;
            t.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertFromPaste', bubbles: true }));
            t.setRangeText(words, at, at, 'end');
            t.dispatchEvent(new InputEvent('input', { inputType: 'insertFromPaste', bubbles: true }));
        };
        await ta.evaluate((t, src) => {
            const paste = eval(src);
            t.setSelectionRange(0, 25); // "There are {n} things, I p"
            const d = new DataTransfer();
            t.dispatchEvent(new ClipboardEvent('copy', { clipboardData: d, bubbles: true, cancelable: true }));
            t.setSelectionRange(t.value.length, t.value.length);
            paste(t, d);
        }, `(${paste})`);
        assert.deepEqual(await get(p, 'how.p2'), ['There are {n} things, ', { me: 'I promise' }, '.There are {n} things, ', { me: 'I p' }]);
        await ta.evaluate((t, src) => {
            const paste = eval(src);
            t.value = t.value.slice(0, 32);
            t.dispatchEvent(new InputEvent('input', { inputType: 'deleteContentBackward', bubbles: true }));
            const d = new DataTransfer();
            d.setData('text/plain', ' Elsewhere');
            paste(t, d);
        }, `(${paste})`);
        assert.deepEqual(await get(p, 'how.p2'), ['There are {n} things, ', { me: 'I promise' }, '.', { me: ' Elsewhere' }]);
        await ta.evaluate((t) => { t.value = t.value.slice(0, 32); t.dispatchEvent(new InputEvent('input', { inputType: 'deleteContentBackward', bubbles: true })); });
        assert.deepEqual(await get(p, 'how.p2'), ['There are {n} things, ', { me: 'I promise' }, '.']);
    });

    await check('the editor\'s Colors switch turns the page\'s colors off and on; its text boxes keep theirs', async () => {
        const on = () => p.evaluate(() => document.documentElement.classList.contains('slop-on'));
        assert.equal(await p.$eval('.sp-colors', (b) => b.getAttribute('aria-checked')), 'true');
        assert.ok(await on());
        await p.click('.sp-colors');
        assert.ok(!(await on()));
        const ink = await p.evaluate(() => getComputedStyle(document.body).color);
        assert.notEqual(await p.$eval(`${field('how.p2')} .sp-mirror .slop-me`, (x) => getComputedStyle(x).color), ink);
        assert.equal(await p.$eval('.slop-meter-btn', (b) => b.getAttribute('aria-pressed')), 'false'); // the page's switch agrees
        await p.click('.slop-meter-btn');
        assert.ok(await on());
        assert.equal(await p.$eval('.sp-colors', (b) => b.getAttribute('aria-checked')), 'true');
    });

    await check('an open section\'s name stays at the top of the panel; closing it there goes back to its start', async () => {
        await p.setViewportSize({ width: 1280, height: 420 });
        await all(p);
        const sum = p.locator('.sp-group[data-group="how"] > summary');
        await p.$eval('.sp-body', (b) => { b.scrollTop += b.querySelector('[data-group="how"]').getBoundingClientRect().top - b.getBoundingClientRect().top + 120; });
        const top = await p.$eval('.sp-body', (b) => b.getBoundingClientRect().top);
        assert.ok(Math.abs((await sum.boundingBox()).y - top) < 1);
        await sum.locator('.sp-gname').click();
        await p.waitForFunction((t) => {
            const det = document.querySelector('.sp-group[data-group="how"]');
            return !det.open && det.getBoundingClientRect().top >= t - 1;
        }, top, { timeout: 3000 });
        await sum.locator('.sp-gname').click();
        await p.setViewportSize({ width: 1280, height: 860 });
    });

    await check('Revert goes back to the last save; Save saves', async () => {
        assert.match(await p.textContent('.sp-save'), /^Save \d/);
        await p.locator(`${field('how.p1')} .sp-revert`).click();
        assert.equal(await get(p, 'how.p1'), 'The agent wrote this.');
        await p.click('.sp-save');
        assert.equal(await p.textContent('.sp-save'), 'Saved');
        await p.reload();
        assert.deepEqual(await get(p, 'nav.how'), [{ ok: 'How it works' }]); // kept by the browser
    });

    await check('a reload asks first, and keeps the unsaved changes either way', async () => {
        await panel(p);
        await all(p);
        const ta = p.locator(`${field('how.title')} textarea`);
        await ta.click();
        await ta.press('End');
        await p.keyboard.type('!');
        let asked = '';
        p.once('dialog', (d) => { asked = d.type(); d.accept(); });
        await p.reload();
        assert.equal(asked, 'beforeunload');
        assert.match(await p.textContent('.sp-status'), /Unsaved changes from before the reload/);
        assert.deepEqual(await get(p, 'how.title'), [{ ok: 'How it works' }, { me: '!' }]);
        assert.match(await p.textContent('.sp-save'), /^Save 1/);
        await p.click('.sp-status .sp-link'); // Discard
        assert.deepEqual(await get(p, 'how.title'), [{ ok: 'How it works' }]);
        await p.reload();
        assert.doesNotMatch(await p.textContent('.sp-status'), /Unsaved/); // nothing kept
    });

    await check('a hidden text is shown on the page while it\'s edited', async () => {
        await panel(p);
        await all(p);
        assert.equal(await p.textContent('#note'), '');
        await p.click(`${field('how.note')} .sp-unseen`);
        assert.equal(await p.textContent('#note'), 'Shown only sometimes.');
        await p.click(`${field('how.p1')} textarea`);
        assert.equal(await p.textContent('#note'), '');
    });

    await check('alt text is filled, and has its own tab', async () => {
        assert.equal(await p.getAttribute('#photo', 'alt'), 'A diagram of the agent at work.');
        assert.equal(await p.textContent('.sp-tabs [data-tab="hidden"] span'), '1');
        await p.click('.sp-tabs [data-tab="hidden"]');
        assert.deepEqual(await p.$$eval('.sp-body .sp-field', (fs) => fs.map((f) => f.dataset.path)), ['how.photo']);
        assert.equal(await p.textContent(`${field('how.photo')} .sp-kind`), 'alt text');
        const ta = p.locator(`${field('how.photo')} textarea`);
        await ta.click();
        assert.ok(await p.$eval('#photo', (x) => x.classList.contains('slop-focus')));
        await ta.evaluate((t) => t.setSelectionRange(t.value.length, t.value.length));
        await p.keyboard.insertText(' Mine.');
        await p.waitForFunction(() => document.getElementById('photo').alt.endsWith('Mine.'));
        await p.keyboard.press('Meta+z');
        await p.click('.sp-tabs [data-tab="all"]');
    });

    await check('a [data-slop-ref] text is found, and scrolled to inside a panel that scrolls', async () => {
        assert.equal(await p.$eval('#panel', (x) => x.scrollTop), 0);
        await p.click(`${field('deep.far')} textarea`);
        assert.ok(await p.$eval('[data-slop-ref]', (x) => x.classList.contains('slop-focus')));
        await p.waitForFunction(() => document.getElementById('panel').scrollTop > 500);
    });

    const order = () => p.evaluate(() => Object.keys(Slop.text.list).filter((k) => k !== 'title'));
    const shown = () => p.$$eval('#list > p', (xs) => xs.map((x) => x.textContent));
    await check('a list draws a copy of its first child for each text in its group', async () => {
        assert.deepEqual(await p.$$eval('#list > p', (xs) => xs.map((x) => x.dataset.slop)), ['list.p1', 'list.p2']);
        assert.deepEqual(await shown(), ['First item.', 'Second, all mine.']);
        // the group's other texts and the element's other children stay put, and only paragraphs get a trash can
        assert.deepEqual(await p.$$eval('#list > *', (xs) => xs.map((x) => x.dataset.slop ?? x.id)), ['list.title', 'list.p1', 'list.p2', 'aside']);
    });

    await check('a blank line starts a paragraph of its own on the page', async () => {
        const ta = p.locator(`${field('list.p1')} textarea`);
        await ta.click();
        await ta.evaluate((t) => t.setSelectionRange(t.value.length, t.value.length));
        await p.keyboard.insertText('\n\nA second paragraph.');
        await p.waitForSelector('[data-slop-more="list.p1"]');
        assert.deepEqual(await shown(), ['First item.', 'A second paragraph.', 'Second, all mine.']);
        await p.keyboard.press('Meta+z');
        await p.waitForFunction(() => !document.querySelector('[data-slop-more]'));
        assert.equal(await get(p, 'list.p1'), 'First item.');
    });

    await check('each text box shows its words in their authors\' colors', async () => {
        const spans = await p.$eval(`${field('list.p2')} .sp-mirror`, (m) => [...m.children].map((x) => [x.className, x.textContent, getComputedStyle(x).color]));
        assert.deepEqual(spans.map(([c, t]) => [c, t]), [['slop-ai', 'Second, '], ['slop-me', 'all mine'], ['slop-ai', '.']]);
        assert.notEqual(spans[0][2], spans[1][2]);
        assert.equal(await p.$eval(`${field('list.p2')} textarea`, (t) => getComputedStyle(t).color), 'rgba(0, 0, 0, 0)');
    });

    await check('in a list, a paragraph can be added below another, taken out, and restored', async () => {
        await p.hover(`${field('list.p1')} .sp-insert`);
        assert.equal(await p.$eval('#list > p', (x) => x.classList.contains('slop-insert-after')), true); // where it would go
        await p.click(`${field('list.p1')} .sp-insert`);
        assert.deepEqual(await order(), ['p1', 'p3', 'p2']);
        assert.equal(await p.$$eval('.slop-insert-after', (xs) => xs.length), 0);
        assert.equal(await p.evaluate(() => document.activeElement.closest('.sp-field')?.dataset.path), 'list.p3');
        assert.equal(await p.textContent(`${field('list.p3')} label`), 'Paragraph 2');
        await p.waitForFunction(() => document.querySelector('.sp-field[data-path="list.p3"] .sp-unseen').hidden); // on the page once drawn
        const shown = (sel) => p.$eval(`${field('list.p3')} ${sel}`, (r) => [...r.children].filter((x) => !x.hidden).map((x) => x.className.split(' ')[0]));
        assert.deepEqual(await shown('.sp-flabel'), ['', 'sp-pie', 'sp-fend']); // name and pie, then the rest at the end
        assert.deepEqual((await shown('.sp-fend')).slice(-2), ['sp-trash', 'sp-ctl']); // the trash can, then the switch
        await p.keyboard.insertText('Added.');
        assert.deepEqual(await get(p, 'list.p3'), [{ me: 'Added.' }]);
        await p.waitForFunction(() => document.querySelectorAll('#list > p')[1]?.textContent === 'Added.');
        const remove = p.locator(`${field('list.p2')} .sp-trash`);
        await remove.hover();
        assert.ok(await p.$eval('[data-slop="list.p2"]', (x) => x.classList.contains('slop-remove-hint')));
        await remove.click();
        assert.deepEqual(await order(), ['p1', 'p3', 'p2']); // one with words takes a second click, and is red until then
        assert.ok(await p.$eval('[data-slop="list.p2"]', (x) => x.classList.contains('slop-removing')));
        assert.equal(await remove.textContent(), 'Remove?');
        await remove.click();
        assert.deepEqual(await order(), ['p1', 'p3']);
        await p.waitForFunction(() => document.querySelectorAll('#list > p').length === 2);
        assert.match(await p.textContent('.sp-gone'), /Paragraph 2 removed/);
        await p.click('.sp-gone button');
        assert.deepEqual(await order(), ['p1', 'p2', 'p3']); // where it was at the last save: after p1
        assert.deepEqual(await get(p, 'list.p2'), ['Second, ', { me: 'all mine' }, '.']);
        await p.waitForFunction(() => document.querySelectorAll('#list > p').length === 3);
        assert.deepEqual(await p.$$eval('#list > *', (xs) => xs.map((x) => x.dataset.slop ?? x.id)), ['list.title', 'list.p1', 'list.p2', 'list.p3', 'aside']);
        assert.equal(await p.$$eval(`${field('list.title')} .sp-trash, ${field('list.title')} .sp-insert`, (xs) => xs.length), 0);
    });

    await check('the legend and the editor\'s categories list the biggest share first', async () => {
        const shares = (sel) => p.$$eval(sel, (xs) => xs.map((x) => (/(<?)(\d+)%/.exec(x.textContent) ?? [0, '', '0']).slice(1)).map(([lt, n]) => (lt ? 0.5 : +n)));
        const descending = (xs) => xs.every((x, i) => !i || xs[i - 1] >= x);
        const legend = await shares('body > [data-slop-meter] .slop-key');
        assert.ok(legend.length > 1 && descending(legend), String(legend));
        const chips = await shares('.sp-cat .sp-cat-pct');
        assert.ok(chips.length > 2 && descending(chips), String(chips));
    });

    await check('a category\'s color: its picker and eyedropper, or drag its dot onto the page; Revert colors', async () => {
        const color = () => p.evaluate(() => Slop.text._categories?.ai?.color);
        // the picker: a rectangle of shades, the eyedropper, the color and a hue bar, then its numbers
        await p.click('.sp-cat[data-id="ai"] .sp-swatch');
        assert.ok(await p.isVisible('.sp-pick'));
        const sv = await (await p.$('.sp-pick-sv')).boundingBox();
        await p.mouse.click(sv.x + sv.width - 14, sv.y + 14); // near the top right: the hue, nearly full
        assert.match(await color(), /^#[0-9a-f]{6}$/);
        await p.fill('.sp-pick-num input >> nth=0', '43');
        await p.fill('.sp-pick-num input >> nth=1', '159');
        await p.fill('.sp-pick-num input >> nth=2', '192');
        assert.equal(await color(), '#2b9fc0');
        assert.equal(await p.$eval('.sp-cat[data-id="ai"] .sp-swatch', (x) => getComputedStyle(x).backgroundColor), 'rgb(43, 159, 192)');
        await p.click('.sp-pick-swap');
        assert.equal(await p.inputValue('.sp-pick-num input'), '#2b9fc0'); // HEX
        await p.fill('.sp-pick-num input', '#336699');
        assert.equal(await color(), '#336699');
        await p.click('.sp-pick-swap'); // HSL
        assert.deepEqual(await p.$$eval('.sp-pick-num span', (xs) => xs.map((x) => x.textContent)), ['H', 'S', 'L']);
        await p.click('.sp-pick-swap'); // back to RGB
        // its eyedropper: the magnifier follows the pointer, beside it, until a click takes the color
        await p.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<div id="paint2" style="position:fixed;left:20px;top:500px;width:80px;height:80px;background:#654321"></div>'));
        await p.click('.sp-pick-drop');
        await p.mouse.move(60, 540, { steps: 4 });
        assert.ok(await p.isVisible('.slop-sampler'));
        const away = await p.$eval('.slop-sampler-lens', (x) => { const r = x.getBoundingClientRect(); return Math.hypot(r.left + r.width / 2 - 60, r.top + r.height / 2 - 540) > r.width / 2; });
        assert.ok(away, 'the magnifier is beside the pointer');
        await p.mouse.click(60, 540);
        assert.equal(await color(), '#654321');
        assert.equal(await p.$('.slop-sampler'), null);
        assert.ok(await p.isVisible('.sp-pick')); // still open, showing it
        assert.deepEqual(await p.$$eval('.sp-pick-num input', (xs) => xs.map((x) => x.value)), ['101', '67', '33']);
        await p.keyboard.press('Escape');
        assert.equal(await p.$('.sp-pick'), null);
        await p.evaluate(() => document.getElementById('paint2').remove());
        // drag the dot onto a color on the page: the ring is at the point, the color in a circle beside it, joined by a line
        await p.evaluate(() => {
            document.body.insertAdjacentHTML('beforeend', '<div id="paint" style="position:fixed;left:20px;top:300px;width:80px;height:80px;background:#123456"></div>'
                + '<span id="ink" style="position:fixed;left:20px;top:420px;font:60px/1 sans-serif;color:#aa0000">WW</span>');
        });
        const dot = await (await p.$('.sp-cat[data-id="ai"] .sp-swatch')).boundingBox();
        await p.mouse.move(dot.x + 9, dot.y + 9);
        await p.mouse.down();
        await p.mouse.move(200, 200, { steps: 4 });
        await p.mouse.move(60, 340, { steps: 4 });
        const lens = await p.$eval('.slop-sampler', (s) => {
            const rect = (q) => s.querySelector(q).getBoundingClientRect();
            const mid = (r) => [r.left + r.width / 2, r.top + r.height / 2];
            const big = rect('.slop-sampler-lens');
            const line = s.querySelector('line');
            const seen = s.querySelector('.slop-sampler-page #paint').getBoundingClientRect(); // the magnified copy of what's under the point
            return { ring: mid(rect('.slop-sampler-ring')), lens: mid(big), r: big.width / 2, rim: getComputedStyle(s.querySelector('.slop-sampler-lens')).borderTopColor, hex: s.querySelector('.slop-sampler-hex').textContent,
                line: ['x1', 'y1', 'x2', 'y2'].map((k) => +line.getAttribute(k)), seen: [seen.left, seen.top, seen.width] };
        });
        assert.deepEqual(lens.ring.map(Math.round), [60, 340]);
        // beside the point, clear of it
        assert.ok(Math.hypot(lens.lens[0] - 60, lens.lens[1] - 340) > lens.r + 20, 'the magnifier is beside the point, not over it');
        assert.deepEqual(lens.line.slice(0, 2).map(Math.round), [60, 340]);
        assert.ok(Math.abs(Math.hypot(lens.line[2] - lens.lens[0], lens.line[3] - lens.lens[1]) - lens.r) < 6, 'the line reaches its rim');
        // it shows the page around the point, three times bigger: the 80px square under it, now 240px, around its middle
        assert.equal(Math.round(lens.seen[2]), 240);
        assert.ok(lens.seen[0] < lens.lens[0] && lens.seen[0] + 240 > lens.lens[0] && lens.seen[1] < lens.lens[1] && lens.seen[1] + 240 > lens.lens[1]);
        assert.equal(Math.round(lens.lens[0] - lens.seen[0]), 40 * 3); // (60 - 20) px into the square
        assert.equal(lens.rim, 'rgb(18, 52, 86)');
        assert.equal(lens.hex, '#123456');
        await p.mouse.up();
        assert.equal(await color(), '#123456');
        assert.equal(await p.$('.slop-sampler'), null);
        // over a letter, the letter's color
        const ink = await (await p.$('#ink')).boundingBox();
        await p.mouse.move(dot.x + 9, dot.y + 9);
        await p.mouse.down();
        await p.mouse.move(ink.x + 22, ink.y + ink.height / 2, { steps: 6 });
        await p.mouse.up();
        assert.equal(await color(), '#aa0000');
        // Escape drops it
        await p.mouse.move(dot.x + 9, dot.y + 9);
        await p.mouse.down();
        await p.mouse.move(60, 340, { steps: 4 });
        await p.keyboard.press('Escape');
        await p.mouse.up();
        assert.equal(await color(), '#aa0000');
        await p.evaluate(() => { document.getElementById('paint').remove(); document.getElementById('ink').remove(); });
        // Revert colors: grey, no outline
        assert.deepEqual(await p.$eval('.sp-cat-revert', (x) => [getComputedStyle(x).borderTopStyle, getComputedStyle(x).backgroundColor]), ['none', 'rgba(0, 0, 0, 0)']);
        await p.click('.sp-cat-revert');
        assert.equal(await color(), undefined);
        assert.ok(await p.$eval('.sp-cat-revert', (x) => x.hidden));
        await p.click('.sp-status .sp-link'); // Undo
        assert.equal(await color(), '#aa0000');
    });

    await check('a new category asks whose words they are, and can ask an agent to find them', async () => {
        await p.click('.sp-cat-add');
        await p.keyboard.type('Bob');
        await p.keyboard.press('Enter');
        await p.waitForSelector('.sp-about');
        assert.match(await p.textContent('.sp-about-q'), /Whose words are Bob\?/);
        assert.ok(await p.$eval('.sp-about textarea', (x) => document.activeElement === x));
        await p.keyboard.type('My co-author: the methods section');
        const bob = () => p.evaluate(() => Slop.text._categories.bob);
        assert.equal((await bob()).about, 'My co-author: the methods section');
        assert.ok(await p.$eval('.sp-about-note', (x) => x.hidden));
        await p.click('.sp-check');
        assert.equal((await bob()).find, true);
        assert.match(await p.textContent('.sp-about-note'), /Waiting for an agent/);
        await p.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.copied = t; } }, configurable: true }));
        await p.click('.sp-about-note .sp-link');
        await p.waitForFunction(() => window.copied);
        assert.match(await p.evaluate(() => window.copied), /"Bob" \(My co-author: the methods section\)[\s\S]*Categories to find/);
        assert.match(await p.textContent('.sp-status'), /Prompt copied/);
        await p.click('.sp-about-done');
        assert.equal(await p.$('.sp-about'), null);
        await p.click('.sp-cat[data-id="bob"] .sp-cat-pct'); // selecting it opens it again
        assert.equal(await p.inputValue('.sp-about textarea'), 'My co-author: the methods section');
        assert.ok(await p.$eval('.sp-cat[data-id="bob"]', (x) => x.classList.contains('sp-cat-on')));
        // a built-in category has a description too; an agent can find facts and quotes, never the author's words
        const unsaved = await p.textContent('.sp-save');
        await p.click('.sp-cat[data-id="me"] .sp-cat-pct');
        assert.match(await p.textContent('.sp-about-q'), /Whose words are My words\?/);
        assert.ok(await p.$eval('.sp-about .sp-check', (x) => x.hidden));
        assert.equal(await p.textContent('.sp-save'), unsaved); // opening it changes nothing
        await p.fill('.sp-about textarea', 'Mine, typed or dictated');
        assert.equal(await p.evaluate(() => Slop.text._categories.me.about), 'Mine, typed or dictated');
        await p.fill('.sp-about textarea', '');
        assert.equal(await p.evaluate(() => Slop.text._categories.me), undefined);
        await p.click('.sp-cat[data-id="data"] .sp-cat-pct');
        assert.ok(await p.$eval('.sp-about .sp-check', (x) => !x.hidden));
        await p.click('.sp-about-done');
        assert.equal(await p.$('.sp-cat-on'), null);
    });

    await check('what an agent marked waits for Keep or Undo', async () => {
        const mark = () => p.evaluate(() => {
            const was = Slop.get('how.p1');
            Slop.set('how.p1', [{ bob: 'The agent wrote this.' }]);
            const bob = Slop.text._categories.bob;
            delete bob.find;
            bob.found = { on: '2026-11-25', before: { 'how.p1': was } };
            Slop.refresh();
            return was;
        });
        const was = await mark();
        assert.match(await p.textContent('.sp-found'), /An agent marked 1 text as Bob on Nov 25/);
        await p.click('.sp-found .sp-link:text("Undo")');
        assert.deepEqual(await get(p, 'how.p1'), was);
        assert.equal(await p.evaluate(() => Slop.text._categories.bob.found), undefined);
        assert.equal(await p.$('.sp-found'), null);
        await mark();
        await p.click('.sp-found .sp-link:text("Keep")');
        assert.deepEqual(await get(p, 'how.p1'), [{ bob: 'The agent wrote this.' }]);
        assert.deepEqual(await p.evaluate(() => Slop.text._categories.bob.found), { on: '2026-11-25' });
        await p.click('.sp-cat[data-id="bob"] .sp-cat-name');
        assert.match(await p.textContent('.sp-about-note'), /Found by an agent · Nov 25/);
    });
    await p.close();

    // ---------- editing on the page ----------
    p = await open(`file://${await fixture()}`);
    await check('page actions add a list paragraph, remove it and restore authors with Undo', async () => {
        await p.click('[data-slop="list.p1"]');
        await p.keyboard.press('Meta+j');
        assert.equal(await p.evaluate(() => document.activeElement.className), 'sp-page-add');
        await p.keyboard.press('Enter');
        assert.equal(await p.evaluate(() => document.activeElement.dataset.slop), 'list.p3');
        await p.keyboard.type('New');
        await p.click('.sp-page-drop');
        assert.equal(await p.locator('[data-slop="list.p3"]').count(), 0);
        await p.click('.sp-status button');
        assert.equal(await p.textContent('[data-slop="list.p3"]'), 'New');
        await p.click('[data-slop="list.p2"]');
        await p.click('.sp-page-drop');
        await p.keyboard.press('Meta+z');
        assert.deepEqual(await get(p, 'list.p2'), FIXTURE.list.p2);
    });
    await check('fixed texts clear in place and Revert restores the saved text', async () => {
        await p.click('[data-slop="how.title"]');
        await p.click('.sp-page-drop');
        assert.equal(await p.textContent('[data-slop="how.title"]'), '');
        await p.click('.sp-page-back');
        assert.equal(await get(p, 'how.title'), FIXTURE.how.title);
    });
    await check('other copies change only on request, in one undoable step', async () => {
        await p.click('[data-slop="how.title"]');
        assert.equal(await p.textContent('.sp-page-copies'), '2 copies');
        await p.keyboard.press('Home');
        await p.keyboard.type('New ');
        assert.equal(await get(p, 'nav.how'), FIXTURE.nav.how);
        await p.click('.sp-page-copies');
        assert.deepEqual(await get(p, 'nav.how'), [{ me: 'New ' }, FIXTURE.nav.how]);
        await p.keyboard.press('Meta+z');
        assert.equal(await get(p, 'nav.how'), FIXTURE.nav.how);
    });
    await p.close();

    p = await open(`file://${await fixture()}`);
    await check('approval of another copy is explicit, and undo leaves the first approved', async () => {
        await p.click('[data-slop="nav.how"]');
        await p.click('.slop-float .sp-toggle');
        assert.equal(await get(p, 'how.title'), FIXTURE.how.title);
        await p.click('.sp-page-copies');
        assert.deepEqual(await get(p, 'how.title'), [{ ok: FIXTURE.how.title }]);
        await p.keyboard.press('Meta+z');
        assert.deepEqual(await get(p, 'nav.how'), [{ ok: FIXTURE.nav.how }]);
        assert.equal(await get(p, 'how.title'), FIXTURE.how.title);
    });
    await p.close();

    const actionsDoc = await fixture();
    await writeFile(actionsDoc, listsPage({ version: 1, doc: { body: ['# Title\n\n', { me: 'Keep' }, '\n\nLast'] } })
        .replace(/<div id="auto">[\s\S]*?(?=<script)/, '<article id="doc" data-slop="doc.body" data-slop-md></article>\n'));
    p = await open(`file://${actionsDoc}`);
    await check('Markdown actions affect just the current block and keep neighbouring authors', async () => {
        await p.click('#doc h1');
        await p.click('.sp-page-drop');
        assert.deepEqual(await get(p, 'doc.body'), [{ me: 'Keep' }, '\n\nLast']);
        await p.click('.sp-page-add');
        await p.keyboard.type('Inserted');
        assert.equal(await p.textContent('#doc p:nth-child(2)'), 'Inserted');
        await p.click('.sp-page-drop');
        assert.equal(await p.textContent('#doc p:nth-child(2)'), 'Last');
        await p.click('.sp-page-back');
        assert.deepEqual(await get(p, 'doc.body'), ['# Title\n\n', { me: 'Keep' }, '\n\nLast']);
    });
    await p.close();

    p = await open(`file://${await fixture()}`);
    await check('on the page: the panel shrinks to a bar, and a text is typed into where it is', async () => {
        assert.ok(await p.$eval('.slop-panel', (x) => !x.hidden && x.classList.contains('sp-mini'))); // open, as a bar
        assert.equal(await p.$('.slop-edit-btn, .sp-close'), null);
        await p.click('[data-slop="how.p1"]');
        await p.keyboard.press('Meta+ArrowDown');
        await p.keyboard.type(' Mine*');
        assert.deepEqual(await get(p, 'how.p1'), ['The agent wrote this.', { me: ' Mine\\*' }]);
        assert.equal(await p.textContent('[data-slop="how.p1"]'), 'The agent wrote this. Mine*');
        assert.ok(await p.$eval('.slop-float', (x) => !x.hidden));
        await p.keyboard.press('Meta+z');
        assert.equal(await get(p, 'how.p1'), 'The agent wrote this.');
    });

    await check('on the page: Enter breaks the line, Enter twice starts a paragraph, Backspace at its start joins it back', async () => {
        await p.keyboard.press('Enter');
        assert.deepEqual(await get(p, 'how.p1'), ['The agent wrote this.', { me: '\n' }]);
        assert.equal(await p.evaluate(() => document.activeElement.dataset.slop), 'how.p1');
        await p.keyboard.press('Enter');
        await p.keyboard.type('Two');
        assert.deepEqual(await get(p, 'how.p1'), ['The agent wrote this.', { me: '\n\nTwo' }]);
        assert.equal(await p.evaluate(() => document.activeElement.dataset.slopMore), 'how.p1');
        for (let i = 0; i < 4; i++) await p.keyboard.press('Backspace');
        assert.equal(await get(p, 'how.p1'), 'The agent wrote this.');
        assert.equal(await p.evaluate(() => document.activeElement.dataset.slop), 'how.p1');
    });

    await check('on the page: a {name} is deleted whole, a link isn\'t followed, and marking works', async () => {
        await p.$eval('[data-slop="how.p2"] [data-slop-v]', (x) => {
            const r = document.createRange();
            r.setStartAfter(x);
            x.closest('[contenteditable="true"]').focus();
            getSelection().removeAllRanges();
            getSelection().addRange(r);
        });
        await p.keyboard.press('Backspace');
        assert.deepEqual(await get(p, 'how.p2'), ['There are  things, ', { me: 'I promise' }, '.']);
        await p.click('[data-slop="nav.how"]');
        assert.ok(!p.url().endsWith('#'));
        await p.keyboard.press('Home');
        await p.keyboard.press('Shift+ArrowRight');
        await p.waitForFunction(() => document.querySelector('.slop-float .sp-assign-label').textContent === 'Mark selection as');
        await p.click('.slop-float .sp-as:has-text("Data")');
        assert.equal(JSON.stringify(await get(p, 'nav.how')).includes('"data"'), true);
    });

    await check('on the page: a + in the row makes a category, with whose words it means, and marks the selection', async () => {
        await p.click('[data-slop="how.title"]');
        await p.keyboard.press('Home');
        await p.keyboard.press('Shift+ArrowRight');
        await p.keyboard.press('Shift+ArrowRight');
        await p.keyboard.press('Shift+ArrowRight');
        await p.click('.slop-float .sp-as-new');
        await p.fill('.slop-float .sp-newcat-name', 'Editor');
        await p.keyboard.press('Enter');
        await p.keyboard.type('Our copy editor');
        await p.keyboard.press('Enter');
        assert.deepEqual(await p.evaluate(() => Slop.text._categories.editor), { label: 'Editor', color: '#e0662b', about: 'Our copy editor' });
        assert.deepEqual(await get(p, 'how.title'), [{ editor: 'How' }, ' it works']);
        assert.ok(await p.$('.slop-float .sp-as:has-text("Editor")'));
    });

    await check('on the page: ⌘B, ⌘I and ⌘E restyle the selection, ⌘K links it; the words keep their authors', async () => {
        await p.click('[data-slop="how.p1"]');
        await p.keyboard.press('Meta+ArrowUp');
        for (let i = 0; i < 3; i++) await p.keyboard.press('Shift+ArrowRight');
        await p.keyboard.press('Meta+b');
        assert.equal(await get(p, 'how.p1'), '**The** agent wrote this.');
        assert.equal(await p.textContent('[data-slop="how.p1"] strong'), 'The');
        await p.keyboard.press('Meta+b');
        assert.equal(await get(p, 'how.p1'), 'The agent wrote this.');
        await p.keyboard.press('Meta+k');
        await p.fill('.slop-float .sp-linkform input', 'example.com');
        await p.keyboard.press('Enter');
        assert.equal(await get(p, 'how.p1'), '[The](https://example.com) agent wrote this.');
        await p.keyboard.press('Meta+k');
        assert.equal(await get(p, 'how.p1'), 'The agent wrote this.');
        await p.keyboard.press('Meta+i');
        await p.keyboard.press('Meta+z');
        assert.equal(await get(p, 'how.p1'), 'The agent wrote this.');
        // just a caret: in bold words, ⌘B takes their bold off and the caret stays; in plain words, nothing happens
        await p.keyboard.press('Meta+ArrowUp');
        for (let i = 0; i < 3; i++) await p.keyboard.press('Shift+ArrowRight');
        await p.keyboard.press('Meta+b');
        assert.equal(await get(p, 'how.p1'), '**The** agent wrote this.');
        await p.keyboard.press('ArrowLeft');
        await p.keyboard.press('ArrowRight');
        await p.keyboard.press('Meta+b');
        assert.equal(await get(p, 'how.p1'), 'The agent wrote this.');
        assert.deepEqual(await p.evaluate(() => [getSelection().isCollapsed, getSelection().anchorOffset]), [true, 1]);
        // in plain words, at a text's end, or at a bold's edge, ⌘B and ⌘I are for what's typed next: the words don't change
        await p.keyboard.press('Meta+b');
        await p.keyboard.press('Meta+i');
        assert.equal(await get(p, 'how.p1'), 'The agent wrote this.');
        assert.equal(await p.textContent('.sp-status'), 'What you type next: bold, italic');
        await p.keyboard.press('Meta+ArrowDown'); // moving the caret drops it
        await p.keyboard.type('X');
        await p.keyboard.press('Meta+b');
        await p.keyboard.type('Yz');
        await p.keyboard.press('Meta+b'); // after a bold: not bold
        assert.equal(await p.textContent('.sp-status'), 'What you type next: plain');
        await p.keyboard.type('w');
        const now = await get(p, 'how.p1');
        assert.equal([now].flat().map((r) => (typeof r === 'string' ? r : Object.values(r)[0])).join(''), 'The agent wrote this.X**Yz**w');
        assert.equal(await p.textContent('[data-slop="how.p1"] strong'), 'Yz');
        for (let i = 0; i < 6 && JSON.stringify(await get(p, 'how.p1')) !== '"The agent wrote this."'; i++) await p.keyboard.press('Meta+z');
        assert.equal(await get(p, 'how.p1'), 'The agent wrote this.');
    });

    await check('on the page: words copied keep their authors and markup when pasted on the page', async () => {
        const x = p.locator('[data-slop="how.p2"]');
        // "things, I promise" in how.p2, copied (headless Chrome has no clipboard: the events carry one of their own)
        const d = await x.evaluateHandle((el) => {
            const t = [...el.childNodes].map((n) => n.textContent).join('');
            const range = document.createRange();
            const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            const at = (k) => { let n = 0; walk.currentNode = el; for (let y = walk.nextNode(); y; y = walk.nextNode()) { if (k <= n + y.length) return [y, k - n]; n += y.length; } return null; };
            const from = t.indexOf('things');
            range.setStart(...at(from));
            range.setEnd(...at(t.indexOf('.', from)));
            el.focus();
            getSelection().removeAllRanges();
            getSelection().addRange(range);
            const dt = new DataTransfer();
            el.dispatchEvent(new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true }));
            return dt;
        });
        assert.equal(await d.evaluate((dt) => dt.getData('text/plain')), 'things, I promise');
        await p.locator('[data-slop="how.p1"]').evaluate((el, dt) => {
            el.focus();
            getSelection().collapse(el.lastChild, el.lastChild.length ?? el.lastChild.childNodes.length);
            el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
        }, d);
        assert.deepEqual(await get(p, 'how.p1'), ['The agent wrote this.things, ', { me: 'I promise' }]);
        await p.keyboard.press('Meta+z');
        assert.equal(await get(p, 'how.p1'), 'The agent wrote this.');
    });

    await check('with the panel open, a text on the page is typed into, and its box follows', async () => {
        await p.click('.sp-mode');
        assert.ok(await p.$eval('.slop-panel', (x) => !x.classList.contains('sp-mini')));
        await p.click('[data-slop="how.p1"]');
        await p.keyboard.press('Meta+ArrowDown');
        await p.keyboard.type(' Yes.');
        assert.deepEqual(await get(p, 'how.p1'), ['The agent wrote this.', { me: ' Yes.' }]);
        assert.equal(await p.$eval(`${field('how.p1')} textarea`, (t) => t.value), 'The agent wrote this. Yes.');
        await p.click('.sp-mode');
        assert.ok(await p.$eval('.slop-panel', (x) => x.classList.contains('sp-mini')));
    });

    await check('the bar is dragged by its title; against a side it stands on end; a double-click puts it back', async () => {
        const box = () => p.$eval('.slop-panel', (x) => { const r = x.getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height, tall: x.classList.contains('sp-tall') }; });
        const was = await box();
        const t = await p.$eval('.slop-panel .sp-head h2', (x) => { const r = x.getBoundingClientRect(); return { x: r.left + 10, y: r.top + r.height / 2 }; });
        await p.mouse.move(t.x, t.y);
        await p.mouse.down();
        await p.mouse.move(400, 200, { steps: 4 });
        await p.mouse.up();
        let now = await box();
        assert.ok(Math.abs(now.l - (400 - 10 - (t.x - 10 - was.l))) < 3 && !now.tall, JSON.stringify(now));
        await p.mouse.move(410, now.t + 10);
        await p.mouse.down();
        await p.mouse.move(1275, 300, { steps: 4 });
        await p.mouse.up();
        now = await box();
        assert.ok(now.tall && now.h > now.w && Math.round(1280 - now.l - now.w) === 8, JSON.stringify(now));
        // its switches still work on end
        await p.click('.slop-panel .sp-colors:not(.sp-source)');
        await p.click('.slop-panel .sp-colors:not(.sp-source)');
        await p.dblclick('.slop-panel .sp-head h2');
        now = await box();
        assert.ok(!now.tall && Math.abs(now.l - was.l) < 2 && Math.abs(now.t - was.t) < 2, JSON.stringify(now));
    });
    await p.close();

    // ---------- one history for everything, and a heading's switch ----------
    p = await open(`file://${await fixture()}`);
    const selected = () => p.evaluate(() => getSelection().toString());
    await check('on the page: ⌘Z takes back a mark and selects its words again, after typing too; ⌘⇧Z does it again', async () => {
        await p.click('[data-slop="how.p1"]');
        await p.keyboard.press('Meta+ArrowDown');
        await p.keyboard.type(' Mine');
        await p.keyboard.press('Meta+ArrowUp');
        for (let i = 0; i < 3; i++) await p.keyboard.press('Shift+ArrowRight');
        await p.waitForFunction(() => document.querySelector('.slop-float .sp-assign-label').textContent === 'Mark selection as');
        await p.click('.slop-float .sp-as:has-text("Data")');
        const marked = [{ data: 'The' }, ' agent wrote this.', { me: ' Mine' }];
        assert.deepEqual(await get(p, 'how.p1'), marked);
        // shown at once, and still selected, to mark as something else
        assert.match(await p.innerHTML('[data-slop="how.p1"]'), /^<span class="slop-data">The<\/span>/);
        assert.equal(await selected(), 'The');
        assert.equal(await p.textContent('.slop-float .sp-assign-label'), 'Mark selection as');
        await p.keyboard.press('Meta+z');
        assert.deepEqual(await get(p, 'how.p1'), ['The agent wrote this.', { me: ' Mine' }]);
        assert.equal(await selected(), 'The');
        await p.keyboard.press('Meta+z');
        assert.equal(await get(p, 'how.p1'), 'The agent wrote this.');
        await p.keyboard.press('Meta+Shift+z');
        await p.keyboard.press('Meta+Shift+z');
        assert.deepEqual(await get(p, 'how.p1'), marked);
        assert.equal(await selected(), 'The');
        assert.match(await p.textContent('.sp-status'), /Marked the selection as Data/);
        await p.keyboard.press('Meta+z');
        await p.keyboard.press('Meta+z');
        assert.equal(await get(p, 'how.p1'), 'The agent wrote this.');
    });

    await check('in a box: ⌘Z takes back a mark and selects its words again; ⌘⇧Z does it again', async () => {
        await panel(p);
        await all(p);
        const ta = p.locator(`${field('how.p1')} textarea`);
        await ta.click();
        await ta.evaluate((t) => t.setSelectionRange(4, 9)); // "agent"
        await p.locator(`${field('how.p1')} .sp-as`, { hasText: 'Data' }).click();
        assert.deepEqual(await get(p, 'how.p1'), ['The ', { data: 'agent' }, ' wrote this.']);
        const box = () => p.evaluate(() => { const a = document.activeElement; return [a.closest('.sp-field')?.dataset.path, a.selectionStart, a.selectionEnd]; });
        assert.deepEqual(await box(), ['how.p1', 4, 9]); // still selected
        await p.keyboard.press('Meta+z');
        assert.equal(await get(p, 'how.p1'), 'The agent wrote this.');
        assert.deepEqual(await box(), ['how.p1', 4, 9]);
        await p.keyboard.press('Meta+Shift+z');
        assert.deepEqual(await get(p, 'how.p1'), ['The ', { data: 'agent' }, ' wrote this.']);
        await p.keyboard.press('Meta+z');
        // on the Slop tab, which is drawn again after a mark, too
        await p.click('.sp-tabs [data-tab="slop"]');
        await ta.click();
        await ta.evaluate((t) => t.setSelectionRange(4, 9));
        await p.locator(`${field('how.p1')} .sp-as`, { hasText: 'Data' }).click();
        assert.deepEqual(await box(), ['how.p1', 4, 9]);
        await p.keyboard.press('Meta+z');
        await all(p);
    });

    await check('a space typed at the start of a box stays', async () => {
        const ta = p.locator(`${field('how.p1')} textarea`);
        await ta.click();
        await ta.evaluate((t) => t.setSelectionRange(0, 0));
        await p.keyboard.type(' ');
        assert.deepEqual(await get(p, 'how.p1'), [{ me: ' ' }, 'The agent wrote this.']);
        await p.keyboard.type('x');
        assert.deepEqual(await get(p, 'how.p1'), [{ me: ' x' }, 'The agent wrote this.']);
        await p.keyboard.press('Meta+z');
        assert.equal(await get(p, 'how.p1'), 'The agent wrote this.');
    });

    await check('⌘⇧Z with no text focused does the last switch again', async () => {
        await p.click(`${field('how.p1')} .sp-toggle`);
        await p.keyboard.press('Meta+z');
        assert.equal(await get(p, 'how.p1'), 'The agent wrote this.');
        assert.match(await p.textContent('.sp-status'), /^Undone: Approved .* · Redo$/);
        await p.keyboard.press('Meta+Shift+z');
        assert.deepEqual(await get(p, 'how.p1'), [{ ok: 'The agent wrote this.' }]);
        await p.keyboard.press('Meta+z');
        await p.click('.sp-mode');
    });

    await check('a heading\'s switch covers its section, and switched back takes back only what it approved', async () => {
        const slop = (at) => p.evaluate((x) => Slop.makeup([Slop.get(x)]).counts.ai ?? 0, at);
        await p.click('[data-slop="how.p1"]');
        await p.click('.slop-float .sp-toggle'); // this paragraph on its own, first
        assert.deepEqual(await get(p, 'how.p1'), [{ ok: 'The agent wrote this.' }]);
        await p.mouse.click(5, 400); // away: the row goes, and no longer covers the heading
        await p.waitForSelector('.slop-float', { state: 'hidden' });
        await p.click('[data-slop="how.title"]');
        assert.match(await p.getAttribute('.slop-float .sp-toggle', 'title'), /^This heading and 3 texts under it: Slop/);
        const before = await p.evaluate(() => JSON.stringify(Slop.text));
        await p.click('.slop-float .sp-toggle');
        for (const at of ['how.title', 'how.p1', 'how.p2', 'how.photo']) assert.equal(await slop(at), 0, at);
        assert.equal(await get(p, 'list.title'), 'A list'); // another group
        assert.match(await p.textContent('.sp-status'), /and 3 texts under it/);
        await p.click('.slop-float .sp-toggle');
        assert.equal(await p.evaluate(() => JSON.stringify(Slop.text)), before);
        await p.click('.slop-float .sp-toggle');
        await p.mouse.click(5, 400);
        await p.waitForSelector('.slop-float', { state: 'hidden' });
        await p.click('[data-slop="how.p1"]');
        await p.click('.slop-float .sp-toggle'); // a switch with nothing of its own to take back makes it all slop
        assert.equal(await get(p, 'how.p1'), 'The agent wrote this.');
    });

    await check('typing mid-text keeps the caret where it is, with quotes in the words', async () => {
        await p.evaluate(() => { Slop.set('list.p1', 'It\'s the "first" item.'); Slop.fill(); });
        await p.waitForTimeout(50);
        const x = await p.evaluate(() => { // just after "first"
            const t = document.querySelector('[data-slop="list.p1"]').firstChild.firstChild;
            const r = document.createRange();
            r.setStart(t, 15);
            const b = r.getBoundingClientRect();
            return [b.left, b.top + b.height / 2];
        });
        await p.mouse.click(...x);
        for (const ch of 'XYZ') { await p.keyboard.type(ch); await p.waitForTimeout(40); }
        assert.deepEqual(await get(p, 'list.p1'), ['It\'s the "first', { me: 'XYZ' }, '" item.']);
    });

    await check('typing over a selection after a non-breaking space gives me only what I typed', async () => {
        await p.evaluate(() => { Slop.set('list.p1', 'One\u00a0two three.'); Slop.fill(); });
        await p.waitForTimeout(50);
        const x = await p.evaluate(() => { // on the "t" of "three"
            const t = document.querySelector('[data-slop="list.p1"]').firstChild.firstChild;
            const r = document.createRange();
            r.setStart(t, 8);
            r.setEnd(t, 9);
            const b = r.getBoundingClientRect();
            return [b.left + 1, b.top + b.height / 2];
        });
        await p.mouse.click(...x);
        await p.keyboard.press('Shift+ArrowRight');
        await p.keyboard.type('T');
        assert.deepEqual(await get(p, 'list.p1'), ['One\u00a0two ', { me: 'T' }, 'hree.']);
    });

    await check('the caret is in my color, in anyone\'s words', async () => {
        await p.evaluate(() => { Slop.set('list.p1', 'First item.'); Slop.fill(); });
        await p.click('[data-slop="list.p1"]');
        const [caret, ink, ai] = await p.evaluate(() => { const s = document.querySelector('[data-slop="list.p1"] .slop-ai'); return [getComputedStyle(s).caretColor, getComputedStyle(s.parentElement).color, getComputedStyle(s).color]; });
        assert.equal(caret, ink);
        assert.notEqual(caret, ai);
    });

    await check('a space typed at the end of a line, before a line break, stays', async () => {
        await p.evaluate(() => { Slop.set('list.p1', 'Best,\nMe'); Slop.fill(); });
        const x = await p.evaluate(() => { // after "Best,"
            const t = document.querySelector('[data-slop="list.p1"]').firstChild.firstChild;
            const r = document.createRange();
            r.setStart(t, 4);
            r.setEnd(t, 5);
            const b = r.getBoundingClientRect();
            return [b.right - 1, b.top + b.height / 2];
        });
        await p.mouse.click(...x);
        await p.keyboard.press('End');
        for (const ch of ' x ') { await p.keyboard.type(ch); await p.waitForTimeout(40); }
        assert.deepEqual(await get(p, 'list.p1'), ['Best,', { me: ' x ' }, '\nMe']);
    });

    await check('a space typed at the start of a text\'s second paragraph stays', async () => {
        await p.mouse.click(5, 400);
        await p.evaluate(() => { Slop.set('list.p1', 'One.\n\nTwo.'); Slop.fill(); });
        await p.click('[data-slop-more="list.p1"]');
        await p.keyboard.press('Meta+ArrowUp');
        for (const ch of ' x') { await p.keyboard.type(ch); await p.waitForTimeout(40); }
        assert.deepEqual(await get(p, 'list.p1'), ['One.\n\n', { me: ' x' }, 'Two.']);
    });

    await check('a space typed next to another one keeps both', async () => {
        await p.mouse.click(5, 400); // away: the row over the text goes
        await p.waitForSelector('.slop-float', { state: 'hidden' });
        await p.evaluate(() => { Slop.set('list.p1', 'One two.'); Slop.fill(); });
        const x = await p.evaluate(() => { // after "One"
            const t = document.querySelector('[data-slop="list.p1"]').firstChild.firstChild;
            const r = document.createRange();
            r.setStart(t, 2);
            r.setEnd(t, 3);
            const b = r.getBoundingClientRect();
            return [b.right - 1, b.top + b.height / 2];
        });
        await p.mouse.click(...x);
        for (const ch of ' x') { await p.keyboard.type(ch); await p.waitForTimeout(40); }
        assert.deepEqual(await get(p, 'list.p1'), ['One', { me: ' x' }, ' two.']);
    });
    await p.close();

    // ---------- the browser editor after the author publishes a new version ----------
    const republished = await fixture();
    p = await open(`file://${republished}`);
    await check('edits saved in the browser survive a new version: the author\'s changes win, the rest stays', async () => {
        await panel(p);
        await all(p);
        for (const at of ['how.p1', 'how.title']) {
            const ta = p.locator(`${field(at)} textarea`);
            await ta.click();
            await ta.press('End');
            await p.keyboard.type(' Mine.');
        }
        await p.click('.sp-save');
        assert.equal(await p.textContent('.sp-save'), 'Saved');
        const next = JSON.parse(JSON.stringify(FIXTURE));
        Object.assign(next, { version: 2 });
        next.how.title = 'How it all works';
        next.list.p3 = 'Third, new.';
        await writeFile(republished, page(next));
        await p.reload();
        assert.deepEqual(await get(p, 'how.p1'), ['The agent wrote this.', { me: ' Mine.' }]);
        assert.equal(await get(p, 'how.title'), 'How it all works');
        assert.equal(await get(p, 'list.p3'), 'Third, new.');
        assert.equal(await p.evaluate(() => Slop.text.version), 2);
        assert.deepEqual(await p.$$eval('#list > p', (xs) => xs.map((x) => x.textContent)), ['First item.', 'Second, all mine.', 'Third, new.']);
        assert.equal(await p.textContent('.sp-save'), 'Saved');
    });
    await check('a copy saved without the page it was based on (before 0.4) is dropped on a new version', async () => {
        await p.evaluate((key) => localStorage.setItem(key, JSON.stringify({ base: 1, text: { version: 1, how: { p1: 'Old copy.' } } })), `slop-text:${new URL(`file://${republished}`).pathname}`);
        await p.reload();
        assert.equal(await get(p, 'how.p1'), 'The agent wrote this.');
    });
    await check('a save the browser refuses says so', async () => {
        await p.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('blocked'); }; });
        await panel(p);
        await all(p);
        await p.click(`${field('how.p1')} .sp-toggle`);
        await p.click('.sp-save');
        assert.equal(await p.textContent('.sp-status'), "Couldn't save in this browser");
        assert.match(await p.textContent('.sp-save'), /^Save 1/);
    });
    await p.close();

    // ---------- lists without marking ----------
    const lists = await fixture();
    await writeFile(lists, listsPage(LISTS));
    p = await open(`file://${lists}`);
    await check('a group\'s paragraphs in alike elements with one parent are a list without marking', async () => {
        await panel(p);
        await all(p);
        const plus = (at) => p.$$eval(`${field(at)} .sp-insert`, (xs) => xs.length);
        assert.equal(await plus('auto.p1'), 1);
        assert.equal(await plus('auto.title'), 0);
        // scroll steps (data-b="0", "1"), paragraphs in two parents, and data-slop-list="off" aren't lists
        for (const at of ['steps.p1', 'split.p1', 'off.p1']) assert.equal(await plus(at), 0, at);
        assert.match(await p.textContent(`${field('auto.p2')} .sp-flabel`), /Paragraph 2/);
        await p.click(`${field('auto.p1')} .sp-insert`);
        await p.keyboard.insertText('Added.');
        const shown = () => p.$$eval('#auto > *', (xs) => xs.map((x) => `${x.tagName}.${[...x.classList].filter((c) => !c.startsWith('slop-')).join(' ')}:${x.textContent}`));
        await p.waitForFunction(() => [...document.querySelectorAll('#auto > p')].some((x) => x.textContent === 'Added.'));
        assert.deepEqual(await shown(), ['H2.:Unmarked', 'P.lede:One.', 'P.lede:Added.', 'P.lede:Two.', 'ASIDE.:Not a text.']);
        await p.click('.sp-save');
        // the page still has two of them; the saved one is drawn in its place
        await p.reload();
        await p.waitForFunction(() => [...document.querySelectorAll('#auto > p')].some((x) => x.textContent === 'Added.'));
        assert.deepEqual(await shown(), ['H2.:Unmarked', 'P.lede:One.', 'P.lede:Added.', 'P.lede:Two.', 'ASIDE.:Not a text.']);
        assert.equal(await p.$$eval('#steps > p, #off > p', (xs) => xs.length), 4);
    });
    await p.close();

    // ---------- markdown blocks (data-slop-md) ----------
    const md = await fixture();
    await writeFile(md, listsPage({ version: 1, doc: { body: '# Title\n\nFirst words.\n\n> A quote.' } })
        .replace(/<div id="auto">[\s\S]*?(?=<script)/, '<article id="doc" data-slop="doc.body" data-slop-md></article>\n'));
    p = await open(`file://${md}`);
    // the caret at the start of a block, in the text's one box
    const into = (sel) => p.$eval(sel, (y) => {
        y.parentElement.focus();
        const r = document.createRange();
        r.setStart(y, 0);
        getSelection().removeAllRanges();
        getSelection().addRange(r);
    });
    const blocks = () => p.$$eval('#doc > *', (xs) => xs.map((x) => `${x.tagName}:${x.textContent.replace(/\u00a0/g, ' ')}`));
    await check('data-slop-md draws a text\'s paragraphs as headings, quotes and paragraphs, the marks left out', async () => {
        assert.deepEqual(await blocks(), ['H1:Title', 'P:First words.', 'BLOCKQUOTE:A quote.']);
        // one box: the text takes the typing, not each block
        assert.equal(await p.$eval('#doc', (x) => x.contentEditable), 'true');
        assert.deepEqual(await p.$$eval('#doc > *', (xs) => xs.map((x) => x.hasAttribute('contenteditable'))), [false, false, false]);
    });
    await check('"## " typed at a paragraph\'s start makes it a heading, and the block typed into shows its mark', async () => {
        await p.click('#doc > p');
        await p.keyboard.press('Home');
        await p.keyboard.type('## ');
        await p.waitForFunction(() => document.querySelector('#doc > h2')?.textContent.replace(/\u00a0/g, ' ') === '## First words.');
        assert.deepEqual(await get(p, 'doc.body'), ['# Title\n\n', { me: '## ' }, 'First words.\n\n> A quote.']);
        assert.equal((await p.textContent('#doc > h2 [data-slop-mark]')).replace(/\u00a0/g, ' '), '## ');
        // its mark changed after the fact: one # more is a smaller heading
        await p.keyboard.press('Home');
        await p.keyboard.type('#');
        await p.waitForFunction(() => document.querySelector('#doc > h3')?.textContent.replace(/\u00a0/g, ' ') === '### First words.');
        await p.keyboard.press('Backspace');
        await p.waitForFunction(() => document.querySelector('#doc > h2')?.textContent.replace(/\u00a0/g, ' ') === '## First words.');
        // every block shows its mark while the box is typed into
        assert.equal((await p.textContent('#doc > h1')).replace(/\u00a0/g, ' '), '# Title');
        await into('#doc > blockquote');
        assert.equal((await p.textContent('#doc > blockquote')).replace(/\u00a0/g, ' '), '> A quote.');
        // taking the mark out makes it a paragraph again
        await p.keyboard.press('Delete');
        await p.keyboard.press('Delete');
        await p.waitForFunction(() => document.querySelector('#doc > p:last-child')?.textContent === 'A quote.');
        // and once the box is left, none shows
        await p.$eval('#doc', (x) => x.blur());
        // (it timed out about 1 run in 7 without saying why: if it does again, what the page was like)
        await p.waitForFunction(() => document.querySelector('#doc > h1')?.textContent === 'Title', null, { timeout: 5000 }).catch(async (err) => {
            const state = await p.evaluate(() => ({ active: document.activeElement?.id || document.activeElement?.tagName, h1: document.querySelector('#doc > h1')?.textContent, row: document.querySelector('.slop-float')?.hidden ? 'hidden' : 'shown' }));
            throw new Error(`${err.message}\n${JSON.stringify(state)}`);
        });
        assert.deepEqual(await blocks(), ['H1:Title', 'H2:First words.', 'P:A quote.']);
    });
    await check('in a block, Enter breaks the line and Enter twice starts a block', async () => {
        const inBlock = () => p.evaluate(() => getSelection().anchorNode.parentElement.closest('#doc > *').tagName);
        await into('#doc > h1');
        await p.waitForFunction(() => document.querySelector('#doc > h1')?.textContent.replace(/\u00a0/g, ' ') === '# Title');
        // Enter at a heading's end: a paragraph under it
        await p.keyboard.press('Meta+ArrowRight');
        await p.keyboard.press('Enter');
        assert.deepEqual((await blocks()).slice(0, 2), ['H1:# Title', 'P:']);
        await p.keyboard.type('Under it');
        assert.equal(await inBlock(), 'P');
        assert.deepEqual((await blocks()).slice(0, 2), ['H1:# Title', 'P:Under it']);
        // in a paragraph, Enter breaks the line
        await p.keyboard.press('Enter');
        assert.deepEqual((await blocks()).slice(0, 2), ['H1:# Title', 'P:Under it']);
        assert.equal(await p.$$eval('#doc > p:first-of-type br', (xs) => xs.length), 2); // the line break, and what holds it open
        await p.keyboard.press('Backspace');
        // Enter at a block's start: an empty one before it
        await p.keyboard.press('Meta+ArrowLeft');
        await p.keyboard.press('Enter');
        assert.deepEqual((await blocks()).slice(0, 3), ['H1:# Title', 'P:', 'P:Under it']);
        await p.keyboard.press('Backspace');
        assert.deepEqual((await blocks()).slice(0, 2), ['H1:# Title', 'P:Under it']);
        // and right after a heading's mark, the heading stays one
        await into('#doc > h1');
        for (let i = 0; i < 2; i++) await p.keyboard.press('ArrowRight');
        await p.keyboard.press('Enter');
        assert.deepEqual((await blocks()).slice(0, 2), ['P:', 'H1:# Title']);
        assert.equal(await inBlock(), 'H1');
        await p.keyboard.press('Meta+z');
        assert.deepEqual((await blocks())[0], 'H1:# Title');
        assert.equal(await get(p, 'doc.body').then((v) => v.map((x) => (typeof x === 'string' ? x : Object.values(x)[0])).join('').slice(0, 18)), '# Title\nUnder it\n\n');
    });
    await check('the box is one: a selection across blocks is typed over, and ⌘A then paste replaces the text', async () => {
        await into('#doc > h1');
        await p.keyboard.press('Meta+ArrowRight');
        await p.keyboard.press('Meta+Shift+ArrowDown');
        await p.keyboard.type('X');
        assert.equal((await blocks())[0], 'H1:# TitleX');
        await p.keyboard.press('Meta+z');
        await p.waitForFunction(() => document.querySelectorAll('#doc > *').length > 2);
        const before = await get(p, 'doc.body');
        await p.keyboard.press('Meta+a');
        await p.evaluate(() => {
            const d = new DataTransfer();
            d.setData('text/plain', '# New\n\nAll **mine**.');
            document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
        });
        assert.deepEqual(await get(p, 'doc.body'), [{ me: '# New\n\nAll **mine**.' }]);
        await p.keyboard.press('Meta+z');
        assert.deepEqual(await get(p, 'doc.body'), before);
    });
    await check('pasted markdown keeps its marks; a heading\'s line is a block, other lines stay in theirs', async () => {
        await into('#doc > p:last-child');
        await p.keyboard.press('Meta+ArrowRight');
        await p.evaluate(() => {
            const d = new DataTransfer();
            d.setData('text/plain', '\n\n## Pasted\nSome **bold** words.\nA second line.');
            document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
        });
        await p.waitForFunction(() => document.querySelector('#doc > h2:last-of-type')?.textContent.replace(/\u00a0/g, ' ') === '## Pasted');
        assert.deepEqual((await blocks()).slice(-2), ['H2:## Pasted', 'P:Some bold words.A second line.']);
        assert.equal(await p.$$eval('#doc > p:last-child br', (xs) => xs.length), 1);
        assert.equal(await p.$eval('#doc > p:last-child strong', (x) => x.textContent), 'bold');
    });
    await p.close();

    // a markdown text's sections: the row over the one the caret is in, its switch for that section only
    const md2 = await fixture();
    await writeFile(md2, listsPage({ version: 1, doc: { body: '# Top\n\nIntro.\n\n## One\n\nFirst.\n\n## Two\n\nSecond.' } })
        .replace(/<div id="auto">[\s\S]*?(?=<script)/, '<article id="doc" data-slop="doc.body" data-slop-md></article>\n'));
    p = await open(`file://${md2}`);
    await check('in a markdown text, the row sits over the section the caret is in, and its switch covers that section', async () => {
        await p.$eval('#doc > p:last-child', (y) => {
            y.parentElement.focus();
            const r = document.createRange();
            r.setStart(y, 0);
            getSelection().removeAllRanges();
            getSelection().addRange(r);
        });
        await p.waitForFunction(() => !document.querySelector('.slop-float').hidden);
        await p.waitForTimeout(50);
        // over the section's heading, or at the screen's top when there's no room above it
        const rowOver = (sel) => p.evaluate((q) => {
            const f = document.querySelector('.slop-float');
            const r = document.querySelector(q).getBoundingClientRect();
            return [Math.round(f.getBoundingClientRect().top), Math.round(Math.max(8, r.top - f.offsetHeight - 10))];
        }, sel);
        const [row, want] = await rowOver('#doc > h2:last-of-type');
        assert.equal(row, want, 'the row over the section "Two"');
        assert.match(await p.getAttribute('.slop-float .sp-toggle', 'title'), /^This section/);
        await p.click('.slop-float .sp-toggle');
        assert.deepEqual(await get(p, 'doc.body'), ['# Top\n\nIntro.\n\n## One\n\nFirst.\n\n', { ok: '## Two\n\nSecond.' }]);
        // the caret under "One": its section, and the row moves there
        await p.$eval('#doc > p:nth-of-type(2)', (y) => { const r = document.createRange(); r.setStart(y, 0); getSelection().removeAllRanges(); getSelection().addRange(r); });
        await p.waitForFunction(() => document.querySelector('.slop-float .sp-toggle').getAttribute('aria-checked') === 'true');
        const [row2, want2] = await rowOver('#doc > h2:first-of-type');
        assert.equal(row2, want2, 'the row over the section "One"');
        // under the top heading, before any other: the whole text
        await p.$eval('#doc > p:first-of-type', (y) => { const r = document.createRange(); r.setStart(y, 0); getSelection().removeAllRanges(); getSelection().addRange(r); });
        await p.click('.slop-float .sp-toggle');
        assert.deepEqual(await get(p, 'doc.body'), [{ ok: '# Top\n\nIntro.\n\n## One\n\nFirst.\n\n## Two\n\nSecond.' }]);
    });
    await check('"## " typed at the start of a new line makes that line a heading, as in markdown', async () => {
        await p.$eval('#doc > p:last-child', (y) => { const r = document.createRange(); r.selectNodeContents(y); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r); });
        await p.keyboard.press('Enter');
        await p.keyboard.type('## Three');
        await p.waitForFunction(() => document.querySelector('#doc > h2:last-of-type')?.textContent.replace(/\u00a0/g, ' ') === '## Three');
        assert.deepEqual((await blocks()).slice(-2), ['P:Second.', 'H2:## Three']);
        // Enter at its end: a new line, under it, is a paragraph again
        await p.keyboard.press('Enter');
        await p.keyboard.type('Under.');
        assert.deepEqual((await blocks()).slice(-3), ['P:Second.', 'H2:## Three', 'P:Under.']);
        assert.ok((await get(p, 'doc.body')).map((x) => (typeof x === 'string' ? x : Object.values(x)[0])).join('').endsWith('Second.\n## Three\nUnder.'));
    });
    await p.close();

    // ---------- a markdown table, with an image in it ----------
    const GIF = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
    await writeFile(md, listsPage({ version: 1, doc: { body: `# T\n\n| Step | Shot |\n|---|---|\n| one | ![a shot](${GIF}) |\n\nAfter.` } })
        .replace(/<div id="auto">[\s\S]*?(?=<script)/, '<article id="doc" data-slop="doc.body" data-slop-md></article>\n'));
    p = await open(`file://${md}`);
    const src = async () => (await get(p, 'doc.body').then((v) => (typeof v === 'string' ? v : v.map((x) => (typeof x === 'string' ? x : Object.values(x)[0])).join(''))));
    const cells = () => p.$$eval('#doc tr', (rs) => rs.map((r) => [...r.cells].map((c) => c.querySelector('[data-slop-cell]').textContent)));
    await check('a "|" paragraph is a table: its cells are typed into where they are, Tab moves, Enter makes a row', async () => {
        assert.deepEqual(await p.$$eval('#doc > *', (xs) => xs.map((x) => x.tagName)), ['H1', 'TABLE', 'P']);
        assert.deepEqual(await cells(), [['Step', 'Shot'], ['one', '']]);
        assert.equal(await p.$eval('#doc td img', (x) => x.alt), 'a shot');
        // the pipes are in the page, hidden
        assert.equal(await p.$eval('#doc [data-slop-hide]', (x) => getComputedStyle(x).display), 'none');
        await p.click('#doc td [data-slop-cell]');
        await p.keyboard.press('End');
        await p.keyboard.type(' more|x');
        assert.ok((await src()).includes('| one more\\|x | ![a shot]'));
        assert.deepEqual((await cells())[1][0], 'one more|x');
        // Tab from the header's first cell selects the next one's words
        await p.click('#doc th [data-slop-cell]');
        await p.keyboard.press('Tab');
        assert.equal(await p.evaluate(() => getSelection().toString()), 'Shot');
        // Enter: an empty row after the header (after its |---| row), the caret in it
        await p.keyboard.press('Enter');
        await p.keyboard.type('new');
        assert.deepEqual((await cells()).map((r) => r[0]), ['Step', 'new', 'one more|x']);
        assert.ok((await src()).includes('|---|---|\n| new |  |\n| one'));
        // Backspace in an emptied row takes it out, the caret at the end of the row before; it leaves the pipes next to it
        for (let i = 0; i < 3; i++) await p.keyboard.press('Backspace');
        assert.deepEqual((await cells()).map((r) => r[0]), ['Step', '', 'one more|x']);
        await p.keyboard.press('Backspace');
        assert.deepEqual((await cells()).map((r) => r[0]), ['Step', 'one more|x']);
        await p.keyboard.press('Backspace');
        assert.deepEqual((await cells())[0], ['Step', 'Sho']);
        await p.keyboard.press('Alt+Backspace');
        assert.deepEqual((await cells())[0], ['Step', '']);
        await p.keyboard.press('Backspace');
        assert.deepEqual((await cells())[0], ['Step', '']);
        assert.ok((await src()).startsWith('# T\n\n| Step |  |\n|---|---|\n'));
        await p.keyboard.press('Meta+z');
        await p.keyboard.press('Meta+z');
        assert.deepEqual((await cells())[0], ['Step', 'Shot']);
        // Tab in the last cell makes a row
        await p.click('#doc tr:last-child td:last-child');
        await p.keyboard.press('Tab');
        assert.equal((await cells()).length, 4);
        await p.keyboard.press('Meta+z');
        assert.equal((await cells()).length, 3);
        assert.deepEqual(await p.$$eval('#doc > *', (xs) => xs.map((x) => x.tagName)), ['H1', 'TABLE', 'P']);
        // with nothing selected, the row marks the cell the caret is in
        await p.click('#doc th [data-slop-cell]');
        await p.waitForFunction(() => document.querySelector('.slop-float .sp-assign-label')?.textContent === 'Mark cell as', null, { timeout: 3000 });
        await p.click('.slop-float .sp-as:has-text("Data & quotes")');
        const body = await get(p, 'doc.body');
        assert.deepEqual(body.filter((x) => typeof x === 'object' && x.data).map((x) => x.data), ['Step']);
        // the row sits over the table, and its switch, like Mark cell as, covers the cell the caret is in
        await p.evaluate(() => {
            const y = [...document.querySelectorAll('#doc td [data-slop-cell]')].find((x) => x.textContent.startsWith('one'));
            y.closest('[contenteditable]').focus();
            const r = document.createRange();
            r.selectNodeContents(y);
            r.collapse(true);
            getSelection().removeAllRanges();
            getSelection().addRange(r);
        });
        await p.waitForFunction(() => document.querySelector('.slop-float .sp-toggle')?.title.startsWith('This cell'));
        const [row, want] = await p.evaluate(() => {
            const f = document.querySelector('.slop-float');
            const t = document.querySelector('#doc table').getBoundingClientRect();
            return [Math.round(f.getBoundingClientRect().top), Math.round(Math.min(Math.max(8, t.top - f.offsetHeight - 10), t.bottom - f.offsetHeight))];
        });
        assert.equal(row, want, 'the row over the table');
        await p.click('.slop-float .sp-toggle');
        const after = await get(p, 'doc.body');
        assert.deepEqual(after.filter((x) => typeof x === 'object' && x.ok).map((x) => x.ok), ['one'], 'only the cell\'s words are approved');
        assert.ok(after.some((x) => typeof x === 'string' && x.includes('Shot')), 'the rest of the table is still slop');
    });
    await p.close();

    // ---------- picking cells in a markdown table, and lines in a cell ----------
    await writeFile(md, listsPage({ version: 1, doc: { body: '# Picks\n\nRoom for the row over the table.\n\nAnd more.\n\n| A | B | C |\n|---|---|---|\n| a1 | b1 | c1 |\n| a2 | b2 | c2 |\n| a3 | b3 | c3 |\n\nAfter.' } })
        .replace(/<div id="auto">[\s\S]*?(?=<script)/, '<article id="doc" data-slop="doc.body" data-slop-md></article>\n'));
    p = await open(`file://${md}`);
    const at = (r, c) => `#doc tr:nth-child(${r + 1}) > :nth-child(${c + 1}) [data-slop-cell]`;
    // a drag from one cell's words into another's
    const drag = async (a, b) => {
        const [x, y] = await Promise.all([p.locator(a).boundingBox(), p.locator(b).boundingBox()]);
        await p.mouse.move(x.x + 2, x.y + x.height / 2);
        await p.mouse.down();
        await p.mouse.move(y.x + y.width - 2, y.y + y.height / 2, { steps: 5 });
        await p.mouse.up();
    };
    const pickedCells = () => p.$$eval('#doc [data-slop-picked] [data-slop-cell]', (xs) => xs.map((x) => x.textContent));
    await check('a drag from one cell into another picks the cells between, shaded; Backspace empties them, and again takes their rows out', async () => {
        await drag(at(1, 1), at(2, 2));
        await p.waitForFunction(() => document.querySelectorAll('#doc [data-slop-picked]').length === 4);
        assert.deepEqual(await pickedCells(), ['b1', 'c1', 'b2', 'c2']);
        assert.equal(await p.$eval('#doc table', (x) => x.hasAttribute('data-slop-picking')), true);
        // all of one cell's words picks it too; part of them doesn't
        await p.evaluate(() => { const y = document.querySelectorAll('#doc td [data-slop-cell]')[0]; const r = document.createRange(); r.selectNodeContents(y); getSelection().removeAllRanges(); getSelection().addRange(r); });
        await p.waitForFunction(() => document.querySelectorAll('#doc [data-slop-picked]').length === 1);
        await p.evaluate(() => { const t = document.querySelectorAll('#doc td [data-slop-cell]')[0].querySelector('span').firstChild; const r = document.createRange(); r.setStart(t, 0); r.setEnd(t, 1); getSelection().removeAllRanges(); getSelection().addRange(r); });
        await p.waitForFunction(() => !document.querySelector('#doc [data-slop-picked]'));
        // Backspace on a rectangle empties its cells only
        await drag(at(1, 1), at(2, 2));
        await p.waitForFunction(() => document.querySelectorAll('#doc [data-slop-picked]').length === 4);
        await p.keyboard.press('Backspace');
        assert.deepEqual(await cells(), [['A', 'B', 'C'], ['a1', '', ''], ['a2', '', ''], ['a3', 'b3', 'c3']]);
        // again: not whole rows, so nothing more
        await p.keyboard.press('Backspace');
        assert.deepEqual(await cells(), [['A', 'B', 'C'], ['a1', '', ''], ['a2', '', ''], ['a3', 'b3', 'c3']]);
        await p.keyboard.press('Meta+z');
        assert.deepEqual((await cells())[1], ['a1', 'b1', 'c1']);
        // whole rows: emptied, still picked, and Backspace again takes them out, the header row staying
        await drag(at(0, 0), at(2, 2));
        await p.waitForFunction(() => document.querySelectorAll('#doc [data-slop-picked]').length === 9);
        await p.keyboard.press('Backspace');
        assert.deepEqual(await cells(), [['', '', ''], ['', '', ''], ['', '', ''], ['a3', 'b3', 'c3']]);
        await p.waitForFunction(() => document.querySelectorAll('#doc [data-slop-picked]').length === 9, null, { timeout: 3000 });
        await p.keyboard.press('Backspace');
        assert.deepEqual(await cells(), [['', '', ''], ['a3', 'b3', 'c3']]);
        assert.ok((await src()).includes('\n\n|  |  |  |\n|---|---|---|\n| a3 |'));
        await p.keyboard.press('Meta+z');
        await p.keyboard.press('Meta+z');
        assert.deepEqual(await cells(), [['A', 'B', 'C'], ['a1', 'b1', 'c1'], ['a2', 'b2', 'c2'], ['a3', 'b3', 'c3']]);
    });
    await check('picked cells: typing goes into the first, − Row and − Column take out every row and column picked, Mark cells as marks them', async () => {
        await p.click(at(3, 2)); // a press inside the selection ⌘Z put back would drag it
        await drag(at(1, 0), at(2, 1));
        await p.waitForFunction(() => document.querySelectorAll('#doc [data-slop-picked]').length === 4);
        await p.keyboard.type('x');
        assert.deepEqual(await cells(), [['A', 'B', 'C'], ['x', '', 'c1'], ['', '', 'c2'], ['a3', 'b3', 'c3']]);
        await p.keyboard.type('y');
        assert.equal((await cells())[1][0], 'xy');
        await p.keyboard.press('Meta+z');
        await p.keyboard.press('Meta+z');
        assert.deepEqual((await cells())[2], ['a2', 'b2', 'c2']);
        // − Row: both rows
        await drag(at(1, 1), at(2, 1));
        await p.waitForFunction(() => document.querySelectorAll('#doc [data-slop-picked]').length === 2);
        await p.click('.slop-float .sp-tool:has-text("− Row")');
        assert.deepEqual(await cells(), [['A', 'B', 'C'], ['a3', 'b3', 'c3']]);
        await p.keyboard.press('Meta+z');
        // − Column: both columns
        await p.click(at(3, 2));
        await drag(at(1, 0), at(3, 1));
        await p.waitForFunction(() => document.querySelectorAll('#doc [data-slop-picked]').length === 6);
        await p.click('.slop-float .sp-tool:has-text("− Column")');
        assert.deepEqual(await cells(), [['C'], ['c1'], ['c2'], ['c3']]);
        await p.keyboard.press('Meta+z');
        assert.deepEqual((await cells())[1], ['a1', 'b1', 'c1']);
        // Mark cells as: the rectangle's cells, not the cells between them in the text
        await p.click(at(3, 0));
        await drag(at(1, 2), at(2, 2));
        await p.waitForFunction(() => document.querySelector('.slop-float .sp-assign-label')?.textContent === 'Mark cells as', null, { timeout: 3000 });
        await p.click('.slop-float .sp-as:has-text("Data & quotes")');
        const body = await get(p, 'doc.body');
        assert.deepEqual(body.filter((x) => typeof x === 'object' && x.data).map((x) => x.data), ['c1', 'c2']);
    });
    await check('picked cells: the row\'s slop switch covers them all, and they stay picked', async () => {
        await p.click(at(3, 2));
        await drag(at(1, 0), at(2, 1));
        await p.waitForFunction(() => document.querySelectorAll('#doc [data-slop-picked]').length === 4);
        await p.waitForFunction(() => /^These cells/.test(document.querySelector('.slop-float .sp-toggle').title));
        assert.equal(await p.getAttribute('.slop-float .sp-toggle', 'aria-checked'), 'true');
        await p.click('.slop-float .sp-toggle');
        const ok = async () => (await get(p, 'doc.body')).filter((x) => typeof x === 'object' && x.ok).map((x) => x.ok);
        assert.deepEqual(await ok(), ['a1', 'b1', 'a2', 'b2']);
        await p.waitForFunction(() => document.querySelectorAll('#doc [data-slop-picked]').length === 4);
        assert.equal(await p.getAttribute('.slop-float .sp-toggle', 'aria-checked'), 'false');
        assert.match(await p.textContent('.sp-status'), /Approved 4 cells/);
        await p.click('.slop-float .sp-toggle');
        assert.deepEqual(await ok(), []);
    });
    await check('words copied from a cell and pasted in another keep their markup and authors', async () => {
        // "b3" made bold and copied, then pasted at the end of c3
        const select = (cell, end) => p.$eval(cell, (y, e) => {
            y.closest('[contenteditable="true"]').focus();
            const r = document.createRange();
            if (e) { r.selectNodeContents(y); r.collapse(false); } else r.selectNodeContents(y);
            getSelection().removeAllRanges();
            getSelection().addRange(r);
        }, end);
        await select(at(3, 1));
        await p.keyboard.press('Meta+b');
        assert.ok((await src()).includes('| **b3** |'));
        const d = await p.evaluateHandle(() => {
            const dt = new DataTransfer();
            document.activeElement.dispatchEvent(new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true }));
            return dt;
        });
        assert.equal(await d.evaluate((dt) => dt.getData('text/plain')), 'b3');
        await select(at(3, 2), true);
        await p.evaluate((dt) => document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })), d);
        assert.ok((await src()).includes('| **b3** | c3**b3** |'));
        await p.keyboard.press('Meta+z');
        await p.keyboard.press('Meta+z');
        assert.ok((await src()).includes('| b3 | c3 |'));
    });
    await check('in a cell, Enter breaks the line (a <br>); at the end of a row\'s last cell it makes a row, and ⇧Enter there a line', async () => {
        await p.click(at(1, 0));
        await p.keyboard.press('End');
        await p.keyboard.press('Enter');
        await p.keyboard.type('more');
        assert.ok((await src()).includes('| a1<br>more | b1 |'));
        assert.equal(await p.$eval(at(1, 0), (x) => x.innerText), 'a1\nmore');
        assert.equal((await cells()).length, 4);
        // the last cell: Enter at its end is a new row; ⇧Enter, a line
        await p.click(at(1, 2));
        await p.keyboard.press('End');
        await p.keyboard.press('Shift+Enter');
        await p.keyboard.type('two');
        assert.ok((await src()).includes('| c1<br>two |'));
        await p.keyboard.press('Enter');
        assert.equal((await cells()).length, 5);
        // Backspace after a line break takes it
        await p.keyboard.press('Meta+z');
        await p.$eval(at(1, 0), (y) => { y.closest('[contenteditable]').focus(); const r = document.createRange(); r.selectNodeContents(y); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r); });
        for (let i = 0; i < 5; i++) await p.keyboard.press('Backspace');
        assert.ok((await src()).includes('| a1 | b1 |'), await src());
    });
    await check('a list in a cell: "- " typed makes a bullet, Enter the next item, Enter in an empty one ends it, Backspace takes a mark off', async () => {
        const bullets = () => p.$$eval(`${at(1, 1)} [data-slop-line]`, (ls) => ls.map((l) => [l.dataset.slopItem ?? '', l.innerText]));
        await p.click(at(1, 1));
        await p.keyboard.press('Home');
        await p.keyboard.type('- ');
        assert.ok((await src()).includes('| - b1 |'), await src());
        assert.deepEqual(await bullets(), [['•', 'b1']]);
        await p.keyboard.press('End');
        await p.keyboard.press('Enter');
        await p.keyboard.type('two');
        assert.ok((await src()).includes('| - b1<br>- two |'), await src());
        assert.deepEqual(await bullets(), [['•', 'b1'], ['•', 'two']]);
        await p.keyboard.press('Enter');
        await p.keyboard.press('Enter');
        await p.keyboard.type('after');
        assert.ok((await src()).includes('| - b1<br>- two<br>after |'), await src());
        assert.deepEqual(await bullets(), [['•', 'b1'], ['•', 'two'], ['', 'after']]);
        await p.keyboard.press('Home');
        await p.keyboard.press('Backspace');
        assert.ok((await src()).includes('| - b1<br>- twoafter |'), await src());
        await p.keyboard.press('Meta+z');
        // Backspace at an item's start: a plain line again
        await p.click(at(1, 1));
        await p.$eval(`${at(1, 1)} [data-slop-line]:nth-child(2)`, (y) => { const r = document.createRange(); r.setStart(y.lastChild.firstChild, 0); getSelection().removeAllRanges(); getSelection().addRange(r); });
        await p.keyboard.press('Backspace');
        assert.ok((await src()).includes('| - b1<br>two<br>after |'), await src());
        // • List in the row: every line an item, and again, none
        await p.click('.slop-float .sp-tool:has-text("• List")');
        assert.ok((await src()).includes('| - b1<br>- two<br>- after |'), await src());
        await p.click('.slop-float .sp-tool:has-text("• List")');
        assert.ok((await src()).includes('| b1<br>two<br>after |'), await src());
    });
    await p.close();

    // ---------- a markdown table of hundreds of rows ----------
    const big = `| n | words | more |\n|---|---|---|\n${Array.from({ length: 500 }, (_, i) => `| ${i} | some words in row ${i} | ${i % 3 ? 'x' : 'y'} |`).join('\n')}`;
    await writeFile(md, listsPage({ version: 1, doc: { body: ['# Big\n\n', { me: big.slice(0, 40) }, big.slice(40)] } })
        .replace(/<div id="auto">[\s\S]*?(?=<script)/, '<article id="doc" data-slop="doc.body" data-slop-md></article>\n'));
    await check('a table of 500 rows: typing in a cell near its end takes a few dozen milliseconds, not seconds', async () => {
        const t0 = Date.now();
        p = await open(`file://${md}`);
        await p.waitForSelector('#doc tr:nth-child(500)');
        assert.ok(Date.now() - t0 < 3000, `opened in ${Date.now() - t0}ms`);
        await p.click('#doc tr:nth-child(490) td:nth-child(2) [data-slop-cell]');
        await p.keyboard.press('End');
        await p.evaluate(() => { window.took = []; document.addEventListener('keydown', () => { const s = performance.now(); requestAnimationFrame(() => setTimeout(() => window.took.push(performance.now() - s))); }, true); });
        for (const k of 'abc') { await p.keyboard.press(k); await p.waitForTimeout(20); }
        await p.keyboard.press('Backspace');
        await p.waitForTimeout(100);
        const took = await p.evaluate(() => window.took);
        assert.ok(Math.max(...took) < 250, `each key took ${took.map(Math.round).join(', ')}ms`);
        assert.equal(await p.textContent('#doc tr:nth-child(490) td:nth-child(2) [data-slop-cell]'), 'some words in row 488ab');
        assert.ok((await src()).includes('| 488 | some words in row 488ab | x |\n| 489 |'));
        await p.close();
    });

    // ---------- a markdown list ----------
    await writeFile(md, listsPage({ version: 1, doc: { body: '# L\n\n- one\n- two\n\nAfter.' } })
        .replace(/<div id="auto">[\s\S]*?(?=<script)/, '<article id="doc" data-slop="doc.body" data-slop-md></article>\n'));
    p = await open(`file://${md}`);
    const items = () => p.$$eval('#doc li', (xs) => xs.map((x) => x.querySelector('[data-slop-cell]').innerText.replace(/\u00a0/g, ' ').replace(/\n$/, '')));
    // the caret at the start (or the end) of an element's words
    const caretIn = (sel, end) => p.$eval(sel, (y, atEnd) => {
        y.closest('[contenteditable="true"]').focus();
        const r = document.createRange();
        r.selectNodeContents(y);
        r.collapse(!atEnd);
        getSelection().removeAllRanges();
        getSelection().addRange(r);
    }, end);
    await check('"- " lines are a list: Enter makes an item, Enter in an empty one ends the list, Backspace takes a mark off', async () => {
        assert.deepEqual(await p.$$eval('#doc > *', (xs) => xs.map((x) => x.tagName)), ['H1', 'UL', 'P']);
        assert.deepEqual(await items(), ['one', 'two']);
        assert.equal(await p.$eval('#doc li [data-slop-hide]', (x) => getComputedStyle(x).display), 'none');
        await caretIn('#doc li:last-child [data-slop-cell]', true);
        await p.keyboard.type(' more');
        await p.keyboard.press('Enter');
        await p.keyboard.type('three');
        assert.deepEqual(await items(), ['one', 'two more', 'three']);
        assert.ok((await src()).includes('- one\n- two more\n- three\n\nAfter.'));
        // Enter in the middle of an item splits it
        await caretIn('#doc li:first-child [data-slop-cell]', true);
        await p.keyboard.press('ArrowLeft');
        await p.keyboard.press('Enter');
        assert.deepEqual(await items(), ['on', 'e', 'two more', 'three']);
        await p.keyboard.press('Meta+z');
        assert.deepEqual(await items(), ['one', 'two more', 'three']);
        // Enter twice at the end: the list ends in an empty paragraph
        await caretIn('#doc li:last-child [data-slop-cell]', true);
        await p.keyboard.press('Enter');
        assert.deepEqual(await items(), ['one', 'two more', 'three', '']);
        await p.keyboard.press('Enter');
        await p.keyboard.type('Para.');
        assert.deepEqual(await p.$$eval('#doc > *', (xs) => xs.map((x) => x.tagName)), ['H1', 'UL', 'P', 'P']);
        assert.deepEqual(await items(), ['one', 'two more', 'three']);
        assert.deepEqual(await p.$$eval('#doc > p', (xs) => xs.map((x) => x.textContent)), ['Para.', 'After.']);
        // Backspace at an item's start takes its mark off: a line of the item before
        await caretIn('#doc li:nth-child(2) [data-slop-cell]');
        await p.keyboard.press('Backspace');
        assert.deepEqual(await items(), ['one\ntwo more', 'three']);
        assert.ok((await src()).includes('- one\ntwo more\n- three'));
        await p.keyboard.press('Meta+z');
        assert.deepEqual(await items(), ['one', 'two more', 'three']);
        // "- " typed at a paragraph's start makes a list; "1. " a numbered one, and Enter counts on
        await caretIn('#doc > p:last-child');
        await p.keyboard.type('- ');
        await p.waitForFunction(() => document.querySelectorAll('#doc > ul').length === 2);
        assert.deepEqual(await p.$$eval('#doc > *', (xs) => xs.map((x) => x.tagName)), ['H1', 'UL', 'P', 'UL']);
        await caretIn('#doc > p');
        await p.keyboard.type('1. ');
        await p.keyboard.press('End');
        await p.keyboard.press('Enter');
        await p.keyboard.type('Next.');
        assert.deepEqual(await p.$$eval('#doc > ol li', (xs) => xs.map((x) => x.innerText)), ['Para.', 'Next.']);
        assert.ok((await src()).includes('1. Para.\n2. Next.'));
    });
    await p.close();

    // ---------- nested lists ----------
    await writeFile(md, listsPage({ version: 1, doc: { body: '- one\n- two\n\n| A |\n|---|\n| - a<br>- b |' } })
        .replace(/<div id="auto">[\s\S]*?(?=<script)/, '<article id="doc" data-slop="doc.body" data-slop-md></article>\n'));
    p = await open(`file://${md}`);
    await check('nested lists: Tab and ⇧Tab move an item a level, Enter keeps its level, and in an empty one (or Backspace) moves it out', async () => {
        const marks = () => p.$$eval('#doc li', (xs) => xs.map((x) => `${x.dataset.slopItem}${x.style.getPropertyValue('--slop-depth') || 0} ${x.innerText.trim()}`));
        await caretIn('#doc li:nth-child(2) [data-slop-cell]', true);
        await p.keyboard.press('Tab');
        assert.ok((await src()).startsWith('- one\n  - two\n'), await src());
        assert.deepEqual(await marks(), ['•0 one', '◦1 two']);
        await p.keyboard.type('!');
        assert.ok((await src()).startsWith('- one\n  - two!\n'), 'the caret stays in the words');
        await p.keyboard.press('Enter');
        await p.keyboard.type('three');
        assert.deepEqual(await marks(), ['•0 one', '◦1 two!', '◦1 three']);
        // Tab again: a level under "two!"; Enter twice: back out a level each, then the list ends
        await p.keyboard.press('Tab');
        assert.ok((await src()).includes('\n    - three'));
        await p.keyboard.press('Enter');
        await p.keyboard.press('Enter');
        assert.ok((await src()).includes('\n    - three\n  - \n'), await src());
        await p.keyboard.press('Backspace');
        assert.ok((await src()).includes('\n    - three\n- \n'), await src());
        await p.keyboard.type('four');
        assert.deepEqual(await marks(), ['•0 one', '◦1 two!', '▪2 three', '•0 four']);
        // ⇧Tab at the first level does nothing; Tab on the first item neither
        await p.keyboard.press('Shift+Tab');
        await caretIn('#doc li:first-child [data-slop-cell]');
        await p.keyboard.press('Tab');
        assert.ok((await src()).startsWith('- one\n  - two!\n    - three\n- four\n\n'), await src());
        // numbered: each level counts on its own
        await p.selectOption('.slop-float .sp-turn', 'OL');
        assert.ok((await src()).startsWith('1. one\n  1. two!\n    1. three\n2. four\n\n'), await src());
        assert.deepEqual(await marks(), ['1.0 one', '1.1 two!', '1.2 three', '2.0 four']);
    });
    await check('nested lists in a cell: Tab moves an item in (or to the next cell where it can\'t), ⇧Tab out', async () => {
        const lines = () => p.$$eval('#doc td [data-slop-line]', (xs) => xs.map((x) => `${x.dataset.slopItem}${x.style.getPropertyValue('--slop-depth') || 0} ${x.innerText.trim()}`));
        await caretIn('#doc td [data-slop-line]:nth-child(2) > :last-child', true);
        await p.keyboard.press('Tab');
        assert.ok((await src()).includes('| - a<br>  - b |'), await src());
        assert.deepEqual(await lines(), ['•0 a', '◦1 b']);
        await p.keyboard.press('Enter');
        await p.keyboard.type('c');
        assert.ok((await src()).includes('| - a<br>  - b<br>  - c |'), await src());
        await p.keyboard.press('Shift+Tab');
        assert.ok((await src()).includes('| - a<br>  - b<br>- c |'), await src());
        await p.keyboard.type('d');
        assert.ok((await src()).includes('<br>- cd |'), 'the caret stays in the words');
        // Backspace at a nested item's start moves it out
        await caretIn('#doc td [data-slop-line]:nth-child(2) > :last-child');
        await p.keyboard.press('Backspace');
        assert.ok((await src()).includes('| - a<br>- b<br>- cd |'), await src());
    });
    await p.close();

    // ---------- the row over a markdown text: its block's kind, and a table's rows and columns ----------
    await writeFile(md, listsPage({ version: 1, doc: { body: '# T\n\nWords here.\n\n| A | B |\n|---|---|\n| 1 | 2 |' } })
        .replace(/<div id="auto">[\s\S]*?(?=<script)/, '<article id="doc" data-slop="doc.body" data-slop-md></article>\n'));
    p = await open(`file://${md}`);
    const tags = () => p.$$eval('#doc > *', (xs) => xs.map((x) => x.tagName));
    await check('the row turns a block into a heading, a quote or a list, and adds a table, its rows and its columns', async () => {
        await caretIn('#doc > p', true);
        await p.waitForSelector('.slop-float .sp-turn');
        assert.equal(await p.$eval('.slop-float .sp-turn', (x) => x.value), 'P');
        await p.selectOption('.slop-float .sp-turn', 'H2');
        assert.equal(await src(), '# T\n\n## Words here.\n\n| A | B |\n|---|---|\n| 1 | 2 |');
        assert.deepEqual(await tags(), ['H1', 'H2', 'TABLE']);
        // the caret is back in the words, where it was
        await p.keyboard.type('!');
        assert.ok((await src()).includes('## Words here.!'));
        await p.selectOption('.slop-float .sp-turn', 'UL');
        assert.ok((await src()).includes('\n\n- Words here.!\n\n'));
        await p.selectOption('.slop-float .sp-turn', 'OL');
        assert.ok((await src()).includes('\n\n1. Words here.!\n\n'));
        await p.selectOption('.slop-float .sp-turn', 'P');
        assert.ok((await src()).includes('\n\nWords here.!\n\n'));
        await p.keyboard.press('Meta+z');
        assert.ok((await src()).includes('\n\n1. Words here.!\n\n'));
        assert.equal(await p.$eval('.slop-float .sp-turn', (x) => x.value), 'OL');
        // + Table: an empty one after the block, the caret in its first cell
        await p.click('.slop-float .sp-tool:has-text("+ Table")');
        await p.keyboard.type('Key');
        assert.ok((await src()).includes('1. Words here.!\n\n| Key |  |\n|---|---|\n|  |  |\n\n| A | B |'));
        // in a table: + Column after the caret's, the caret in it
        await caretIn('#doc table:last-of-type tr:last-child td:first-child [data-slop-cell]', true);
        await p.waitForSelector('.slop-float .sp-tool:has-text("+ Column")');
        await p.click('.slop-float .sp-tool:has-text("+ Column")');
        await p.keyboard.type('x');
        assert.ok((await src()).endsWith('| A |  | B |\n|---|---|---|\n| 1 | x | 2 |'));
        await p.click('.slop-float .sp-tool:has-text("− Column")');
        assert.ok((await src()).endsWith('| A | B |\n|---|---|\n| 1 | 2 |'));
        await p.click('.slop-float .sp-tool:has-text("+ Row")');
        await p.keyboard.type('3');
        assert.ok((await src()).endsWith('| 1 | 2 |\n| 3 |  |'));
        await p.click('.slop-float .sp-tool:has-text("− Row")');
        assert.ok((await src()).endsWith('|---|---|\n| 1 | 2 |'));
        await p.keyboard.press('Meta+z');
        assert.ok((await src()).endsWith('| 1 | 2 |\n| 3 |  |'));
    });
    await p.close();

    // ---------- block shortcuts, numbered lists, ⇧Enter in items, a column's alignment, a row's handle, an image ----------
    const tools = '# T\n\n1. one\n2. two\n  1. two-a\n3. three\n\n| A | B |\n|---|---|\n| - x<br>  - y | 1 |\n| 2 | 3 |\n| 4 | 5 |\n\n![A cat](cat.svg)';
    await writeFile(md, listsPage({ version: 1, doc: { body: tools } }).replace(/<div id="auto">[\s\S]*?(?=<script)/, '<article id="doc" data-slop="doc.body" data-slop-md></article>\n'));
    // the images it shows and changes to
    await Promise.all(['cat.svg', 'dog.svg'].map((f) => writeFile(path.join(path.dirname(md), f), '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"><rect width="60" height="40" fill="#bbb"/></svg>')));
    p = await open(`file://${md}`);
    await check('block shortcuts: ⌘⌥1 to 6 a heading, ⌘⌥0 a paragraph, ⌘⇧8 a list (again: a paragraph); in a cell, ⌘⇧8 and ⌘⇧7 its lines', async () => {
        await caretIn('#doc > h1', true);
        await p.keyboard.press('Meta+Alt+2');
        assert.ok((await src()).startsWith('## T\n\n1. one'), await src());
        await p.keyboard.press('Meta+Alt+0');
        assert.ok((await src()).startsWith('T\n\n1. one'), await src());
        await p.keyboard.press('Meta+Shift+8');
        assert.ok((await src()).startsWith('- T\n\n1. one'), await src());
        await p.keyboard.press('Meta+Shift+8');
        assert.ok((await src()).startsWith('T\n\n1. one'), await src());
        await p.keyboard.press('Meta+Alt+1');
        await p.keyboard.type('!');
        assert.ok((await src()).startsWith('# T!\n\n1. one'), 'the caret stays in the words');
        await p.keyboard.press('Backspace');
        await caretIn('#doc tr:nth-child(3) td:last-child [data-slop-cell]', true);
        await p.keyboard.press('Meta+Shift+8');
        assert.ok((await src()).includes('| 2 | - 3 |'), await src());
        await p.keyboard.press('Meta+Shift+7');
        assert.ok((await src()).includes('| 2 | 1. 3 |'), await src());
        await p.keyboard.press('Meta+Shift+7');
        assert.ok((await src()).includes('| 2 | 3 |'), await src());
        assert.equal(await src(), tools);
    });
    await check('a numbered list is numbered again in the text after Enter; Tab and ⇧Tab move an item with the items under it', async () => {
        await caretIn('#doc ol > li:first-child [data-slop-cell]', true);
        await p.keyboard.press('Enter');
        await p.keyboard.type('new');
        assert.ok((await src()).includes('1. one\n2. new\n3. two\n  1. two-a\n4. three\n'), await src());
        await caretIn('#doc ol > li:nth-child(3) [data-slop-cell]', true);
        await p.keyboard.press('Tab');
        assert.ok((await src()).includes('1. one\n2. new\n  1. two\n    1. two-a\n3. three\n'), await src());
        await p.keyboard.type('!');
        assert.ok((await src()).includes('  1. two!\n'), 'the caret stays in the words');
        await p.keyboard.press('Shift+Tab');
        assert.ok((await src()).includes('2. new\n3. two!\n  1. two-a\n4. three\n'), await src());
        await p.keyboard.press('Meta+z');
        await p.keyboard.press('Meta+z');
        await p.keyboard.press('Meta+z');
        assert.ok((await src()).includes('2. new\n3. two\n  1. two-a\n4. three\n'), await src());
    });
    await check('⇧Enter in a list\'s item is a line in it; in a cell\'s item, a line of the item, and Enter there the next item', async () => {
        await caretIn('#doc ol > li:first-child [data-slop-cell]', true);
        await p.keyboard.press('Shift+Enter');
        await p.keyboard.type('more');
        assert.ok((await src()).includes('1. one<br>more\n2. new\n'), await src());
        assert.equal(await p.$$eval('#doc ol > li', (xs) => xs.length), 5, 'no item more');
        const lines = () => p.$$eval('#doc tr:nth-child(2) td:first-child [data-slop-line]', (xs) => xs.map((x) => `${x.dataset.slopItem ?? (x.hasAttribute('data-slop-cont') ? '+' : '')}${x.style.getPropertyValue('--slop-depth') || 0} ${x.innerText.trim()}`));
        await caretIn('#doc tr:nth-child(2) td:first-child [data-slop-line]:first-child > :last-child', true);
        await p.keyboard.press('Shift+Enter');
        await p.keyboard.type('also');
        assert.ok((await src()).includes('| - x<br>  also<br>  - y | 1 |'), await src());
        assert.deepEqual(await lines(), ['•0 x', '+0 also', '◦1 y']);
        await p.keyboard.press('Enter');
        await p.keyboard.type('z');
        assert.ok((await src()).includes('| - x<br>  also<br>- z<br>  - y | 1 |'), await src());
        // Backspace at a line of an item's start joins it to the line before
        await caretIn('#doc tr:nth-child(2) td:first-child [data-slop-line]:nth-child(2) > :last-child');
        await p.keyboard.press('Backspace');
        assert.ok((await src()).includes('| - xalso<br>- z<br>  - y | 1 |'), await src());
    });
    await check('a column\'s alignment: picked in the row, written in the "|---|" row, and the cells drawn so', async () => {
        await caretIn('#doc tr:nth-child(3) td:last-child [data-slop-cell]', true);
        await p.waitForSelector('.slop-float .sp-align');
        assert.equal(await p.$eval('.slop-float .sp-align', (x) => x.value), '');
        await p.selectOption('.slop-float .sp-align', 'center');
        assert.ok((await src()).includes('| A | B |\n|---|:---:|\n'), await src());
        assert.deepEqual(await p.$$eval('#doc tr:nth-child(3) > *', (xs) => xs.map((x) => getComputedStyle(x).textAlign)), ['left', 'center']);
        await p.keyboard.type('!');
        assert.ok((await src()).includes('| 2 | 3! |'), 'the caret stays in the cell');
        await p.selectOption('.slop-float .sp-align', 'right');
        assert.ok((await src()).includes('|---|---:|'), await src());
        assert.equal(await p.$eval('#doc th:last-child', (x) => getComputedStyle(x).textAlign), 'right');
        await p.selectOption('.slop-float .sp-align', '');
        assert.ok((await src()).includes('|---|---|\n'), await src());
        await p.keyboard.press('Backspace');
    });
    await check('a row\'s handle: pointing at a row shows it, a click picks the row and Backspace takes it out; a drag picks several', async () => {
        const picked = () => p.$$eval('#doc [data-slop-picked]', (xs) => xs.map((x) => x.innerText.trim()));
        await p.hover('#doc tr:nth-child(3) td:first-child');
        await p.waitForSelector('.slop-grip:not([hidden])');
        const [g, row] = await p.evaluate(() => [document.querySelector('.slop-grip').getBoundingClientRect().toJSON(), document.querySelector('#doc tr:nth-child(3)').getBoundingClientRect().toJSON()]);
        assert.ok(g.right <= row.left + 1 && g.top >= row.top - 1 && g.top < row.bottom, 'at the row\'s left');
        await p.click('.slop-grip');
        await p.waitForFunction(() => document.querySelectorAll('#doc [data-slop-picked]').length === 2);
        assert.deepEqual(await picked(), ['2', '3']);
        await p.keyboard.press('Backspace');
        assert.ok(!(await src()).includes('| 2 | 3 |'), await src());
        assert.ok((await src()).includes('| 1 |\n| 4 | 5 |'), await src());
        await p.keyboard.press('Meta+z');
        assert.ok((await src()).includes('| 1 |\n| 2 | 3 |\n| 4 | 5 |'), await src());
        // a drag from one row's handle down to the next picks both
        await p.hover('#doc tr:nth-child(3) td:first-child');
        await p.waitForSelector('.slop-grip:not([hidden])');
        const at = await p.$eval('.slop-grip', (x) => { const r = x.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
        const down = await p.$eval('#doc tr:nth-child(4)', (x) => { const r = x.getBoundingClientRect(); return r.y + r.height / 2; });
        await p.mouse.move(...at);
        await p.mouse.down();
        await p.mouse.move(at[0], down, { steps: 4 });
        await p.mouse.up();
        await p.waitForFunction(() => document.querySelectorAll('#doc [data-slop-picked]').length === 4);
        assert.deepEqual(await picked(), ['2', '3', '4', '5']);
        await p.keyboard.press('Backspace');
        assert.ok((await src()).includes('| 1 |\n\n![A cat]'), await src());
        await p.keyboard.press('Meta+z');
    });
    await check('an image: a click selects it, and the row\'s fields change its alt text and its address, typed as mine', async () => {
        await p.click('#doc img');
        await p.waitForSelector('.slop-float .sp-image');
        assert.equal(await p.$eval('.sp-img-alt', (x) => x.value), 'A cat');
        assert.equal(await p.$eval('.sp-img-src', (x) => x.value), 'cat.svg');
        await p.fill('.sp-img-alt', 'A grey cat');
        assert.ok((await src()).endsWith('![A grey cat](cat.svg)'), await src());
        assert.ok(JSON.stringify(await get(p, 'doc.body')).includes('{"me":"grey "}'), 'what\'s typed is mine');
        assert.equal(await p.$eval('#doc img', (x) => x.alt), 'A grey cat');
        await p.fill('.sp-img-src', 'dog.svg');
        assert.ok((await src()).endsWith('![A grey cat](dog.svg)'), await src());
        assert.ok((await p.$eval('#doc img', (x) => x.getAttribute('src'))) === 'dog.svg');
        // an address can't be left empty
        await p.fill('.sp-img-src', '');
        assert.ok((await src()).endsWith('![A grey cat](dog.svg)'), await src());
        // Enter goes back to the image, selected
        await p.focus('.sp-img-alt');
        await p.keyboard.press('Enter');
        assert.equal(await p.evaluate(() => document.activeElement.id), 'doc');
        await p.waitForSelector('.slop-float .sp-image');
        // a click in the words takes the fields away
        await caretIn('#doc > h1', true);
        await p.waitForFunction(() => !document.querySelector('.slop-float .sp-image'));
    });
    await check('the row sits right above an image clicked; the handle stays while the pointer goes from a row to it', async () => {
        await p.click('#doc img');
        await p.waitForSelector('.slop-float .sp-image');
        await p.waitForTimeout(50);
        const [row, img] = await p.evaluate(() => [document.querySelector('.slop-float').getBoundingClientRect().toJSON(), document.querySelector('#doc img').getBoundingClientRect().toJSON()]);
        assert.ok(row.bottom <= img.top && img.top - row.bottom < 20, `${row.bottom} ${img.top}`);
        assert.ok(Math.abs(row.left - img.left) < 2);
        // from the middle of a row's first cell, left, a pixel at a time, onto the handle
        await caretIn('#doc > h1', true);
        const [x0, y, left] = await p.$eval('#doc tr:nth-child(3) td:first-child', (td) => { const r = td.getBoundingClientRect(); return [r.left + 20, r.top + r.height / 2, r.left]; });
        await p.mouse.move(x0, y);
        await p.waitForSelector('.slop-grip:not([hidden])');
        const g = await p.$eval('.slop-grip', (x) => x.getBoundingClientRect().toJSON());
        for (let x = x0; x > g.left + g.width / 2; x -= 2) {
            await p.mouse.move(x, y);
            assert.equal(await p.$eval('.slop-grip', (z) => z.hidden), false, `hidden at ${x} (the table starts at ${left})`);
        }
        assert.equal(await p.evaluate(([gx, gy]) => document.elementFromPoint(gx, gy)?.closest('.slop-grip') != null, [g.left + g.width / 2, y]), true);
        await p.mouse.move(5, 5);
    });
    await check('⌘A in a markdown text, then its slop switch: the whole text approved, one step', async () => {
        await caretIn('#doc > h1', true);
        await p.keyboard.press('Meta+a');
        await p.waitForFunction(() => /whole text/i.test(document.querySelector('.slop-float .sp-toggle')?.title ?? '') || document.querySelector('.slop-float .sp-toggle')?.getAttribute('aria-label')?.includes('doc'));
        await p.click('.slop-float .sp-toggle');
        const v = await get(p, 'doc.body');
        assert.ok(Array.isArray(v) && v.every((x) => typeof x !== 'string'), JSON.stringify(v).slice(0, 200));
        assert.ok(v.some((x) => 'ok' in x));
        await p.keyboard.press('Meta+z');
        assert.ok((await get(p, 'doc.body')).some((x) => typeof x === 'string'), 'undone');
    });
    await p.close();

    // ---------- a markdown text with no headings: the row stays over the box ----------
    await writeFile(md, listsPage({ version: 1, doc: { body: 'Just words.\n\nMore words, and more.' } })
        .replace(/<div id="auto">[\s\S]*?(?=<script)/, '<article id="doc" data-slop="doc.body" data-slop-md></article>\n'));
    p = await open(`file://${md}`);
    await check('in a markdown text with no heading before the caret, the row sits over the whole box', async () => {
        await caretIn('#doc > p:last-child', true);
        await p.waitForFunction(() => !document.querySelector('.slop-float').hidden);
        await p.waitForTimeout(50);
        const [row, want] = await p.evaluate(() => {
            const f = document.querySelector('.slop-float');
            return [Math.round(f.getBoundingClientRect().top), Math.round(Math.max(8, document.querySelector('#doc').getBoundingClientRect().top - f.offsetHeight - 10))];
        });
        assert.equal(row, want);
    });
    await p.close();

    // ---------- a markdown text taller than the screen, with the panel open ----------
    const long = Array.from({ length: 40 }, (_, i) => `## Part ${i + 1}\n\nWords of part ${i + 1}, long enough to take a line or two in the box.`).join('\n\n');
    await writeFile(md, listsPage({ version: 1, doc: { body: long } }).replace(/<div id="auto">[\s\S]*?(?=<script)/, '<article id="doc" data-slop="doc.body" data-slop-md></article>\n'));
    p = await open(`file://${md}`);
    await panel(p);
    await all(p);
    await check('a markdown text taller than the screen: a click on the page scrolls its box to that line, and one in the box scrolls the page there', async () => {
        // the page: a paragraph far down, clicked; the box shows its line
        await p.$eval('#doc > p:nth-of-type(30)', (x) => x.scrollIntoView({ block: 'center' }));
        await p.click('#doc > p:nth-of-type(30)');
        await p.waitForFunction(() => {
            const b = document.querySelector('.sp-body').getBoundingClientRect();
            const f = document.querySelector('.sp-field');
            const i = f.input.value.indexOf('Words of part 30,');
            const t = document.createTreeWalker(f.mirror, NodeFilter.SHOW_TEXT);
            let n = 0;
            for (let y = t.nextNode(); y; y = t.nextNode()) {
                if (i < n + y.length) { const r = document.createRange(); r.setStart(y, i - n); const q = r.getClientRects()[0]; return q.top > b.top && q.bottom < b.bottom; }
                n += y.length;
            }
            return false;
        }, null, { timeout: 3000 });
        // the box: a line far up, clicked; the page shows its paragraph
        const spot = await p.evaluate(() => {
            const f = document.querySelector('.sp-field');
            const i = f.input.value.indexOf('Words of part 5,');
            const t = document.createTreeWalker(f.mirror, NodeFilter.SHOW_TEXT);
            let n = 0;
            for (let y = t.nextNode(); y; y = t.nextNode()) {
                if (i < n + y.length) {
                    const r = document.createRange();
                    r.setStart(y, i - n);
                    const body = document.querySelector('.sp-body');
                    body.scrollTop += r.getClientRects()[0].top - body.getBoundingClientRect().top - 200;
                    const q = r.getClientRects()[0];
                    return { x: q.x + 2, y: q.y + q.height / 2 };
                }
                n += y.length;
            }
            return null;
        });
        await p.mouse.click(spot.x, spot.y);
        await p.waitForFunction(() => { const r = document.querySelector('#doc > p:nth-of-type(5)').getBoundingClientRect(); return r.top > 0 && r.bottom < innerHeight; }, null, { timeout: 3000 });
    });
    await p.close();

    // ---------- the Markdown view ----------
    await writeFile(md, listsPage({ version: 1, doc: { body: ['# T\n\nSome ', { me: '**bold**' }, ' words.\n\n- a\n- b\n\n| A | B |\n|---|---|\n| 1 | 2 |'], one: 'A [link](https://example.com) and `code`.' } })
        .replace(/<div id="auto">[\s\S]*?(?=<script)/, '<article id="doc" data-slop="doc.body" data-slop-md></article><p id="one" data-slop="doc.one"></p>\n'));
    p = await open(`file://${md}`);
    const asText = (sel) => p.$eval(sel, (x) => x.innerText.replace(/\u00a0/g, ' ').replace(/\n$/, ''));
    await check('the Markdown switch shows every text as it\'s written, typed into that way, and back', async () => {
        await caretIn('#doc > p', true);
        await p.keyboard.press('ArrowLeft'); // before the "."
        await p.keyboard.press('Meta+/');
        assert.equal(await p.getAttribute('.sp-source', 'aria-checked'), 'true');
        // the markdown text is one text as written: no blocks, its marks and pipes there (dimmed)
        assert.equal(await p.$$eval('#doc > p, #doc > ul, #doc > table', (xs) => xs.length), 0);
        assert.equal(await asText('#doc'), await src());
        assert.equal(await p.$eval('#doc [data-slop-mark]', (x) => x.textContent), '# ');
        assert.equal(await asText('#one'), 'A [link](https://example.com) and `code`.');
        // the caret is where it was in the words: before the "."
        await p.keyboard.type(' *new*');
        assert.ok((await src()).includes('Some **bold** words *new*.'));
        // a column is added by typing it
        await p.keyboard.press('Meta+ArrowDown');
        await p.keyboard.press('Enter');
        await p.keyboard.type('| 3 | 4 |');
        assert.ok((await src()).endsWith('| 1 | 2 |\n| 3 | 4 |'));
        // ⌘B makes the selection bold here too
        await p.$eval('#one', (x) => {
            x.focus();
            const t = [...x.querySelectorAll('span')].map((y) => y.firstChild).find((n) => n?.nodeType === 3 && n.data.includes('and'));
            const r = document.createRange();
            r.setStart(t, t.data.indexOf('and'));
            r.setEnd(t, t.data.indexOf('and') + 3);
            getSelection().removeAllRanges();
            getSelection().addRange(r);
        });
        await p.keyboard.press('Meta+b');
        assert.equal(await get(p, 'doc.one'), 'A [link](https://example.com) **and** `code`.');
        assert.equal(await p.evaluate(() => getSelection().toString()), 'and');
        // back: drawn as it reads again, with what was typed
        await p.click('.sp-source');
        assert.equal(await p.getAttribute('.sp-source', 'aria-checked'), 'false');
        assert.deepEqual(await p.$$eval('#doc > *', (xs) => xs.map((x) => x.tagName)), ['H1', 'P', 'UL', 'TABLE']);
        assert.equal(await p.$eval('#doc > p em', (x) => x.textContent), 'new');
        assert.equal(await p.$$eval('#doc tr', (xs) => xs.length), 3);
        assert.equal(await p.$eval('#one strong', (x) => x.textContent), 'and');
        // the words typed are mine; the bold that was mine stays mine
        const pieces = await get(p, 'doc.body');
        assert.ok(pieces.some((x) => x.me === '**bold**'));
        assert.ok(pieces.some((x) => x.me?.includes(' *new*')));
    });
    await p.close();

    // ---------- a page that names where its copy is saved (a host that gives each version its own address) ----------
    await check('with Slop.start({key}), edits saved in the browser follow the page to a new address', async () => {
        const named = (text) => listsPage(text).replace("Slop.start({ edit: 'local' })", "Slop.start({ edit: 'local', key: 'lists-page' })");
        const first = await fixture();
        await writeFile(first, named(LISTS));
        p = await open(`file://${first}`);
        await panel(p);
        await all(p);
        await p.click(`${field('auto.title')} .sp-toggle`);
        await p.click('.sp-save');
        assert.ok(await p.evaluate(() => localStorage.getItem('slop-text:lists-page') !== null));
        const moved = await fixture(); // another folder: another path, in the same browser
        await writeFile(moved, named({ ...LISTS, version: 2, auto: { ...LISTS.auto, p3: 'Three.' } }));
        await p.goto(`file://${moved}`);
        assert.deepEqual(await get(p, 'auto.title'), [{ ok: 'Unmarked' }]);
        assert.equal(await get(p, 'auto.p3'), 'Three.');
        await p.close();
    });

    // ---------- the file editor, under `slop-editor edit` ----------
    const file = await fixture();
    const server = spawn(process.execPath, [path.join(here, 'cli.mjs'), 'edit', file, '--no-open'], { stdio: ['ignore', 'pipe', 'inherit'] });
    const url = await new Promise((resolve, reject) => {
        server.stdout.on('data', (d) => { const m = /http:\/\/\S+/.exec(String(d)); if (m) resolve(m[0]); });
        server.on('exit', () => reject(new Error('the edit server stopped')));
    });
    try {
        p = await open(url);
        const other = await open(url);
        await check('Save writes the file and bumps its version; another tab on the page merges it in and saves its own', async () => {
            await panel(p);
            await all(p);
            await p.click(`${field('how.p1')} .sp-toggle`);
            assert.equal((await block(file)).version, 1); // nothing written before Save
            await p.keyboard.press('Meta+s');
            await p.waitForFunction(() => document.querySelector('.sp-save').textContent === 'Saved');
            const saved = await block(file);
            assert.equal(saved.version, 2);
            assert.deepEqual(saved.how.p1, [{ ok: 'The agent wrote this.' }]);
            await other.waitForFunction(() => JSON.stringify(Slop.get('how.p1')) === '[{"ok":"The agent wrote this."}]');
            await panel(other);
            await all(other);
            await other.click(`${field('how.title')} .sp-toggle`);
            await other.click('.sp-save');
            await other.waitForFunction(() => document.querySelector('.sp-save').textContent === 'Saved');
            const both = await block(file);
            assert.equal(both.version, 3);
            assert.deepEqual(both.how.p1, [{ ok: 'The agent wrote this.' }]);
            assert.deepEqual(both.how.title, [{ ok: 'How it works' }]);
            await p.waitForFunction(() => JSON.stringify(Slop.get('how.title')) === '[{"ok":"How it works"}]');
            await other.close();
        });

        await check('a paragraph added in a list is saved in its place, and drawn from the file', async () => {
            await p.click(`${field('list.p1')} .sp-insert`);
            await p.keyboard.insertText('Saved in the middle.');
            await p.keyboard.press('Meta+s');
            await p.waitForFunction(() => document.querySelector('.sp-save').textContent === 'Saved');
            const saved = await block(file);
            assert.deepEqual(Object.keys(saved.list), ['title', 'p1', 'p3', 'p2']);
            assert.deepEqual(saved.list.p3, [{ me: 'Saved in the middle.' }]);
            await p.reload();
            assert.deepEqual(await p.$$eval('#list > p', (xs) => xs.map((x) => x.textContent)), ['First item.', 'Saved in the middle.', 'Second, all mine.']);
        });

        await check('an agent writing in the file: the open page merges it in, keeps what was typed and the caret, and ⌘S on the page saves', async () => {
            await p.click('.sp-mode'); // the bar
            const x = await p.$('[data-slop="how.p1"]');
            const box = await x.boundingBox();
            await p.mouse.click(box.x + box.width - 2, box.y + box.height / 2);
            await p.keyboard.press('End');
            await p.keyboard.type(' Mine');
            const now = await block(file);
            const agent = { ...now, version: now.version + 1, list: { ...now.list, title: 'A list, by an agent' } };
            await writeFile(file, (await readFile(file, 'utf8')).replace(/(id="slop-text">)[\s\S]*?(<\/script>)/, `$1\n${JSON.stringify(agent, null, 2)}\n$2`));
            await p.waitForFunction(() => /The file changed/.test(document.querySelector('.sp-status').textContent));
            assert.equal(await get(p, 'list.title'), 'A list, by an agent');
            await p.keyboard.type('!');
            assert.deepEqual(await get(p, 'how.p1'), [{ ok: 'The agent wrote this.' }, { me: ' Mine!' }]);
            await p.keyboard.press('Meta+s');
            await p.waitForFunction(() => document.querySelector('.sp-save').textContent === 'Saved');
            const saved = await block(file);
            assert.equal(saved.version, agent.version + 1);
            assert.equal(saved.list.title, 'A list, by an agent');
            assert.deepEqual(saved.how.p1, [{ ok: 'The agent wrote this.' }, { me: ' Mine!' }]);
        });

        await check('the file and the page change the same text: words apart are both kept; the same words keep mine, said, until "Use the file\'s"', async () => {
            const agentWrites = async (value) => {
                const now = await block(file);
                await writeFile(file, (await readFile(file, 'utf8')).replace(/(id="slop-text">)[\s\S]*?(<\/script>)/, `$1\n${JSON.stringify({ ...now, version: now.version + 1, how: { ...now.how, p1: value } }, null, 2)}\n$2`));
            };
            const words = () => get(p, 'how.p1').then((v) => (typeof v === 'string' ? v : v.map((x) => (typeof x === 'string' ? x : Object.values(x)[0])).join('')));
            // the page types over "agent", the agent changes "this" in the file: one line, both changes
            await p.$eval('[data-slop="how.p1"]', (x) => {
                const t = [...x.querySelectorAll('*'), x].flatMap((y) => [...y.childNodes]).find((n) => n.nodeType === 3 && n.data.includes('agent'));
                x.focus();
                const r = document.createRange();
                r.setStart(t, t.data.indexOf('agent'));
                r.setEnd(t, t.data.indexOf('agent') + 5);
                getSelection().removeAllRanges();
                getSelection().addRange(r);
            });
            await p.keyboard.type('editor');
            await agentWrites([{ ok: 'The agent wrote that.' }, { me: ' Mine!' }]);
            await p.waitForFunction(() => /The file changed/.test(document.querySelector('.sp-status').textContent));
            assert.equal(await words(), 'The editor wrote that. Mine!');
            // the agent changes "editor"'s word too: mine stays, and the status says so
            await agentWrites([{ ok: 'The model wrote that.' }, { me: ' Mine!' }]);
            await p.waitForFunction(() => /yours are kept/.test(document.querySelector('.sp-status').textContent));
            assert.equal(await words(), 'The editor wrote that. Mine!');
            assert.equal(await p.getAttribute('.sp-status', 'data-kind'), 'warn');
            await p.keyboard.type('!');
            assert.match(await p.textContent('.sp-status'), /yours are kept/); // still said after typing
            // the file's word, over what was typed next to it since
            await p.click('.sp-status .sp-link:has-text("Use the file\'s")');
            assert.equal(await words(), 'The model wrote that. Mine!');
            assert.doesNotMatch(await p.textContent('.sp-status'), /yours are kept/);
            await p.keyboard.press('Meta+z');
            assert.equal(await words(), 'The editor! wrote that. Mine!');
        });
    } finally {
        server.kill();
    }

    assert.deepEqual(errors, [], 'no page errors or warnings');
    console.log(`\n${passed} passed`);
} finally {
    await browser.close();
}
