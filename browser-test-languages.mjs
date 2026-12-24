// node browser-test-languages.mjs: a page with a second language, as readers and its editor see it. Set up like
// browser-test.mjs, and apart from it so the two can run at the same time.
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, readFile, copyFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const here = path.dirname(new URL(import.meta.url).pathname);
const require = createRequire(process.env.PLAYWRIGHT_CORE ? path.join(process.env.PLAYWRIGHT_CORE, 'x') : import.meta.url);
const { chromium } = require('playwright-core');
const Slop = new Function(`${await readFile(path.join(here, 'slop.js'), 'utf8')}\nreturn Slop;`)();

const EN = { version: 4, _show: 'colors', a: { title: 'Hello', p1: ['The agent wrote this. ', { me: 'I wrote this.' }], p2: 'Only in English.' } };
const FR = {
    version: 4, _show: 'colors', _categories: { me: { label: 'Mes mots' }, ai: { label: 'IA' } },
    _from: { 'a.title': Slop.sign(EN.a.title), 'a.p1': Slop.sign(EN.a.p1) },
    a: { title: 'Bonjour', p1: ['L’agent a écrit ceci. ', { me: 'J’ai écrit ceci.' }] },
};
const script = (id, text) => `<script type="application/json" id="${id}">\n${JSON.stringify(text, null, 2)}\n</script>`;
const page = (lang = 'en') => `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>Languages</title><link rel="icon" href="data:,">
<link rel="stylesheet" href="slop.css"></head><body style="font: 16px Georgia; max-width: 600px; margin: 120px auto">
<div data-slop-meter></div><h1 data-slop="a.title"></h1><span data-slop-lang></span><p data-slop="a.p1"></p><p data-slop="a.p2"></p>
${script('slop-text', EN)}\n${script('slop-text-fr', FR)}
<script src="slop.js"></script><script>Slop.start();</script></body></html>`;
const dir = await mkdtemp(path.join(tmpdir(), 'slop-languages-'));
await Promise.all(['slop.js', 'slop.css'].map((f) => copyFile(path.join(here, f), path.join(dir, f))));
const file = path.join(dir, 'page.html');
await writeFile(file, page());
await writeFile(path.join(dir, 'fr.html'), page('fr'));
const block = async (id) => JSON.parse(new RegExp(`id="${id}">([\\s\\S]*?)</script>`).exec(await readFile(file, 'utf8'))[1]);

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const errors = [];
async function open(url, languages) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    await context.addInitScript((l) => Object.defineProperty(navigator, 'languages', { get: () => l }), languages);
    const p = await context.newPage();
    p.setDefaultTimeout(5000);
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url);
    return p;
}
const h1 = (p) => p.innerText('h1');
let passed = 0;
async function check(name, fn) { await fn(); passed++; console.log(`ok - ${name}`); }
const PORT = 5391;
const url = `http://127.0.0.1:${PORT}/page.html`;
const server = spawn(process.execPath, [path.join(here, 'cli.mjs'), 'edit', file, '--port', String(PORT), '--no-open'], { stdio: 'ignore' });
try {
    await check('a reader gets the first of their browser\'s languages the page has', async () => {
        for (const [langs, want] of [[['fr-FR', 'en'], 'Bonjour'], [['fr-CA'], 'Bonjour'], [['en-US', 'fr'], 'Hello'], [['de', 'fr', 'en'], 'Bonjour'], [['de'], 'Hello']]) {
            const p = await open(`file://${file}`, langs);
            assert.equal(await h1(p), want, langs.join());
            assert.equal(await p.evaluate(() => document.documentElement.lang), want === 'Hello' ? 'en' : 'fr');
            await p.context().close();
        }
    });
    await check('the switch changes every word, its meter too, and is remembered', async () => {
        const p = await open(`file://${file}`, ['en']);
        const top = () => p.$eval('.slop-lang', (x) => x.getBoundingClientRect().top);
        const was = await top();
        await p.click('.slop-lang button[lang="fr"]');
        await p.waitForFunction(() => document.querySelector('h1').innerText === 'Bonjour');
        assert.equal(await top(), was);
        assert.match(await p.innerText('.slop-legend'), /Mes mots\s*\d+\s%/);
        assert.equal(await p.innerText('[data-slop="a.p2"]'), 'Only in English.'); // not translated yet
        await p.reload();
        assert.equal(await h1(p), 'Bonjour');
        await p.click('.slop-lang button[lang="en"]');
        await p.waitForFunction(() => document.querySelector('h1').innerText === 'Hello');
        await p.context().close();
    });
    await check('a page of its own in the other language opens in it, whatever the browser says', async () => {
        const p = await open(`file://${path.join(dir, 'fr.html')}`, ['en']);
        assert.equal(await h1(p), 'Bonjour');
        await p.context().close();
    });
    for (let i = 0; i < 50 && !(await fetch(url).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 100));
    const p = await open(`${url}?lang=fr`, ['en']);
    await p.waitForSelector('.slop-panel');
    await check('editing the translation shows the original, and saves only the translation', async () => {
        const before = await block('slop-text');
        await p.click('h1');
        assert.match(await p.innerText('.slop-float .sp-from'), /EN\s*Hello/);
        await p.keyboard.press('End');
        await p.keyboard.type(' toi');
        await p.keyboard.press('Meta+s');
        await p.waitForFunction(() => /version 5/.test(document.querySelector('.sp-status').textContent));
        assert.deepEqual(await block('slop-text'), before);
        assert.deepEqual((await block('slop-text-fr')).a.title, ['Bonjour', { me: ' toi' }]);
    });
    await check('a change to the original marks its translation outdated, until it\'s edited or said to be right', async () => {
        const html = await readFile(file, 'utf8');
        const en = await block('slop-text');
        await writeFile(file, html.replace(/(id="slop-text">)[\s\S]*?(<\/script>)/, (_, a, b) => a + JSON.stringify({ ...en, version: 5, a: { ...en.a, title: 'Hello there', p1: 'The agent rewrote this.' } }) + b));
        await p.waitForFunction(() => document.querySelectorAll('.slop-old').length === 2);
        await p.click('h1');
        assert.match(await p.innerText('.slop-float .sp-from'), /Hello there[\s\S]*Changed since/);
        await p.click('.slop-float .sp-from button');
        await p.waitForFunction(() => document.querySelectorAll('.slop-old').length === 1);
        await p.click('[data-slop="a.p1"]');
        await p.keyboard.type('X');
        await p.keyboard.press('Meta+s');
        await p.waitForFunction(() => !document.querySelector('.slop-old'));
        assert.equal((await block('slop-text')).a.title, 'Hello there');
        assert.equal((await block('slop-text-fr'))._from['a.title'], Slop.sign('Hello there'));
    });
    await check('changing language with unsaved words keeps them as that language\'s draft', async () => {
        await p.click('h1');
        await p.keyboard.type('Z');
        const words = await h1(p);
        await p.click('.sp-lang button[lang="en"]');
        await p.waitForFunction(() => document.querySelector('h1').innerText === 'Hello there' && document.querySelector('.slop-panel'));
        await p.click('.sp-lang button[lang="fr"]');
        await p.waitForFunction((w) => document.querySelector('h1').innerText === w && document.querySelector('.slop-panel'), words);
        assert.equal(await p.textContent('.sp-save'), 'Save 1');
        assert.equal((await block('slop-text')).a.title, 'Hello there');
    });
    assert.deepEqual(errors, []);
    console.log(`${passed} language checks passed`);
} finally {
    server.kill();
    await browser.close();
}
