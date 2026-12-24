# Slop editor

It tracks who wrote every word on a page: the AI, you, or nobody (facts and quotes). Readers get a **Slop-o-meter** switch that colors the words by author. You get an editor where you read what your agent wrote, fix it, and sign off on what you agree with.

Every text starts as AI-generated: slop. What you type becomes yours. Switch a text's **slop** off and the AI's words are approved as they are, in a color of their own. Switch it back on to take that back. The point isn't detection. It's owning what you publish.

It's honest, not proven. The record is the author's own account, like a byline: nothing can tell AI text someone retyped from words they wrote. What the slop editor makes easy is telling the truth about it, and `slop-editor history` shows the account commit by commit.

It's two files (`slop.js` and `slop.css`) with no dependencies and no build step in the page, and works in any HTML page.

**[Try it on the demo page](https://baphaelman.github.io/slop-editor/)**, which is itself tracked by the slop editor. To write together with an agent, `playground.html` is one empty box of markdown that fills the window: open it with `npx slop-editor edit playground.html`, type or paste, save, and ask your agent to write in it. **Copy markdown** in its bar copies the whole box. It works on a site as it is: link `slop.js` and `slop.css` where the site serves them, and each visitor's words save in their own browser.

## Install

Use Slop Editor on your own or with any coding agent that can run terminal commands. Both use [Node.js](https://nodejs.org/) 18+ and npm. No account or plugin required.

**With an agent**, tell it which HTML page to edit and paste this prompt.

> Add Slop Editor to my HTML page with `npx slop-editor install --auto`. Keep the wording intact, tell me what it skipped, and open the page with `npx slop-editor edit`.

**On your own**, replace `page.html` with your file and run both commands in its folder.

```sh
npx slop-editor install --auto page.html
npx slop-editor edit page.html
```

The first command moves static text into the page’s authorship record and marks it as AI text. Add `--author me` only if you wrote all of it. The second opens the editor in your browser. **Save** writes your changes back to the file.

For a blank draft, run `npx slop-editor md notes.html`. For React on Vite, see [In a React app](#in-a-react-app).

### Optional agent setup

For repeated use, install the [skill](https://github.com/baphaelman/slop-editor/blob/main/skills/slop-editor/SKILL.md) in your project. It teaches agents such as Codex, Cursor and Gemini CLI how to preserve authorship when they edit your page.

```sh
npx skills add baphaelman/slop-editor --skill slop-editor
```

If your agent doesn’t load skills, give it the [rules for agents](#rules-for-agents) directly.

**Claude Code** also has an optional plugin. It bundles the skill and the editor, and flags pending category requests and outdated copies when a session starts.

```
/plugin marketplace add baphaelman/slop-editor
/plugin install slop-editor@slop-editor
```

### Command reference

```sh
npx slop-editor install page.html  # inline slop.css and slop.js, add the text block
npx slop-editor install --auto page.html  # the same, and move the page's paragraphs, headings and list items into the block
npx slop-editor install --auto --author me page.html  # the same, with the moved text marked as yours (the default is the AI's)
npx slop-editor install --auto src          # a React app on Vite: the plugin, Slop.start(), and each component's text (see below)
npx slop-editor edit page.html     # open the page with the editor; it saves into the file (and re-inlines the current code)
npx slop-editor md notes.html      # a markdown box to write in with your agent: makes the page (from playground.html) if needed, then edits it
npx slop-editor check page.html    # how much is yours, repeated text, texts the block lacks
npx slop-editor translated page.html fr  # say the French matches the original as it is now (or only some paths)
npx slop-editor history page.html  # what each git commit did to who wrote what (a page, or a block kept as .json)
npx slop-editor sync page.html     # re-inline the current slop.css and slop.js
npx slop-editor pending            # categories you asked an agent to find, in the pages under this folder
npx slop-editor outdated           # pages with older code inlined, and projects with an older package than npm's
```

Or link the files instead of inlining them: `<link rel="stylesheet" href="slop.css">` and `<script src="slop.js"></script>`. A site that installs `slop-editor` from npm can serve `node_modules/slop-editor/slop.js` and `slop.css` itself, so `npm update slop-editor` updates every page. Under `slop-editor edit`, a page that links a `slop.js` or `slop.css` its folder doesn't have gets the CLI's own.

## The text block

The words live in the page, in `<script type="application/json" id="slop-text">`:

```json
{
  "version": 3,
  "intro": {
    "title": "How it works",
    "p1": ["The agent wrote this. ", { "me": "I wrote this. " }, "Then ", { "data": "\"a quote\"" }, "."]
  }
}
```

A **text** is a plain string (AI) or a list mixing strings (AI), `{"me": "..."}` (yours), `{"ok": "..."}` (the AI's, approved), `{"data": "..."}` (facts, or other people's words) and `{"<category>": "..."}` for a category of the page's own. Groups are objects, in reading order. Top-level keys starting with `_` aren't text.

**Categories.** Co-authors, editors and sources can have categories of their own, with a label and a color, in `_categories`. The same object holds colors picked for the built-in ones:

```json
"_categories": {
  "bob": { "label": "Bob", "color": "#2b9fc0" },
  "ai": { "color": "#d01f4a" }
}
```

Slop is only ever the AI's words. Other categories are other people's.

**Categories an agent finds.** A category can say whose words it means (`"about"`), and ask an agent to find them in the page's existing text (`"find": true`). In the editor, a new category asks **Whose words are …?**, with **Ask an agent to find them**; select any category to edit its description. Built-ins have one too, and an agent can be asked to find facts and quotes (`data`), never your words or what you approved. Use **Copy a prompt** to hand one to any agent, or run `npx slop-editor pending` to list them all. The optional Claude Code plugin also reports them at session start. It marks the words (never changing them), records what it changed in `"found": {"on": "2026-11-25", "before": {"<path>": <old value>}}`, and removes `"find"`. The editor then shows **An agent marked 12 texts as Bob · Keep · Undo**. An agent never puts a category on its own words: only on words that came from that person or source (a quote, a paste, a dictation), as `about` describes.

```json
"bob": { "label": "Bob", "about": "My co-author: the methods section, and quotes from his thesis", "find": true }
```

Inline markup: `[label](url)`, `**bold**`, `*italic*`, `` `code` `` (a fact: shown and counted as data, whoever wrote it), `[[key]]` for a key cap, `{name}` for a value the page fills in, and `\` to escape. A `* ` that starts a line is a list item's mark, not italics.

**Paragraphs.** A blank line in a text shown in a `<p>`, `<li>` or `<dd>` starts a paragraph of its own: the element shows the first, and a copy of it after it shows each of the others (`data-slop-more` instead of `data-slop`). Markup doesn't carry across a blank line. Anywhere else a line break is a `<br>`. An element whose text is empty is hidden (`.slop-empty`), except while the editor is open.

**Markdown blocks.** An element with `data-slop-md` (an `<article>`, a `<div>`) shows its text as a document: each paragraph in an element of its own inside it, an `<h1>` to `<h6>` when it starts with `# ` to `###### `, a `<blockquote>` when it starts with `> `, and a `<p>` otherwise. As in markdown, a heading's line is a block of its own even with no blank line around it. The mark isn't shown. While the editor is open, it's typed into as one box, like a document: select across paragraphs, or ⌘A, and type or paste over them. While you type in it, every paragraph shows its mark (dimmed), so `## ` typed at the start of a paragraph or a line makes it a heading, and a `#` more or less changes it after the fact. The row with its slop switch sits over the section the caret is in, at its heading, and its switch, pie and **Mark all as** cover that section: from the heading before the caret to the next heading as big or bigger. With no heading before the caret, it sits over the whole box. With a selection across blocks (⌘A selects the whole box), the switch and pie cover what's selected, so one switch approves the whole box. In a table, it sits over the table, and its switch and pie, like **Mark cell as**, cover just the cell the caret is in. It stays at the top of the screen while the section's (or the table's) top is scrolled away. Markdown pasted there keeps its headings, bold, italic, code and links. A paragraph of lines that start with `|`, its second line `|---|---|`, is a table: its cells are typed into where they are (the pipes stay hidden), Tab and ⇧Tab move between cells, Enter at the end of a row's last cell adds a row, Enter anywhere else in a cell (and ⇧Enter) breaks the line there (written `<br>`), Backspace in an empty row takes it out, and a `|` typed in a cell is a letter. In the `|---|` row, `:---:` centers a column and `---:` aligns it right. A cell's lines that start with `- ` (or `+ `) are a bulleted list in it and `1. ` a numbered one: Enter in an item makes the next, Enter in an empty one ends the list, ⇧Enter starts a line of the item (written `<br>` and two spaces: a line after an item that starts with two spaces is part of it), Backspace at an item's start takes its mark off, and **• List** in the row makes every line of the cell an item (or plain lines again). They nest as other lists do (`<br>  - ` is a level in), and Tab moves an item in where it can, or else to the next cell. A selection from one cell into another picks every cell in the rectangle between them, as in a spreadsheet (so does selecting all of one cell's words): the cells are shaded, Backspace empties them, and Backspace again takes out the rows they make up once they're empty; typing goes into the first; copying gives the cells as lines of tab-separated words; and the row's switch and pie, like its **Mark cells as**, cover just those cells (they stay picked, to switch back). A table of hundreds of rows types as fast as a short one. Lines that start with `- ` (or `* `, `+ `) are a bulleted list and `1. ` a numbered one, from where they start in a paragraph to its end; a line without a mark is part of the item before it. Lists nest: two spaces of indent before a mark are a level (`- a`, then `  - b`), and each level has its own bullet (•, ◦, ▪) or its own count. In a list, Enter makes an item at the same level, ⇧Enter a line in the item (`<br>`), Enter in an empty item moves it out a level (at the first level, it ends the list), Backspace at an item's start does the same (at the first level, it takes its mark off), and Tab and ⇧Tab move an item a level in or out, with the items under it. After each, a numbered list is numbered again in the text as the page shows it: the first number at each level as written, the rest counting on. `![alt](path)` is an image, in any text: it's one block on the page, like a `{name}`, and its alt text is what it reads as. Click it on the page and the row, right above it, has its alt text and its address, to change there (what you type is yours); Enter or Escape goes back to it. `<br>` is a line break, in any text (outside code).

The row over a markdown text also says what the block the caret is in is, and turns it into a paragraph, a heading (1 to 6), a quote or a list; **+ Table** puts an empty table after it. From the keyboard: ⌘⌥1 to ⌘⌥6 make it a heading, ⌘⌥0 a paragraph, ⌘⇧8 a bulleted list, ⌘⇧7 a numbered one and ⌘⇧9 a quote (a list or a quote, again, makes it a paragraph); in a table, ⌘⇧8 and ⌘⇧7 make the cell's lines a list. In a table, the row has **+ Row**, **+ Column**, **− Row** and **− Column**, at the cell the caret is in, and the column's alignment (**Left**, **Center**, **Right**); with cells picked, **− Row**, **− Column** and the alignment take every row or column they're in. Pointing at a table's row shows a handle at its left (with the caret in a row, it's there too): a click picks the whole row, ⇧-click every row from the one picked to it, and a drag over the handles the rows it goes over; Backspace then takes them out. A block's mark, a list item's (in a cell too) and a table's pipes and `|---|` row don't count as anyone's letters.

```html
<article data-slop="page.body" data-slop-md></article>
```

In the page:

```html
<div data-slop-meter></div>          <!-- what readers see, if anything -->
<h2 data-slop="intro.title"></h2>    <!-- filled from the block -->
<p data-slop="intro.p1"></p>
<script>
  Slop.vars.count = 42;              // {count} in a text: a fact, shown as data
  Slop.onChange(() => relayout());   // after an edit: redo anything built from the text (returns an unsubscribe)
  Slop.start();
</script>
```

Code can render texts itself with `Slop.html('intro.p1')` (HTML), `Slop.paragraphs('intro.p1')` (HTML, one string per paragraph) or `Slop.words('intro.p1')` (plain text). Put `data-slop-ref="intro.p1"` on the element that shows them (a button or link the page builds) and the editor can still find, highlight and scroll to it. Unlike `data-slop`, nothing fills it.

With `edit: 'local'`, a page can offer its own way back: `Slop.reset()` puts the whole page back as published and drops the visitor's saved copy (⌘Z brings the edits back, unsaved), and `Slop.edited()` says whether anything differs from it. The demo's **Restore original** button uses both.

**Lists.** Where the page shows a group's paragraphs (`p1`, `p2`, …) in one element, the editor can add and remove paragraphs there. That's found without marking when two or more of them are `data-slop` elements with the same parent, the same tag and the same other attributes (so `<p data-b="0">`, `<p data-b="1">` scroll steps aren't a list). Put `data-slop-list="off"` on the parent to opt out. Or say so:

```html
<div data-slop-list="intro">            <!-- a copy of the first paragraph for each p<n> in "intro", in order -->
  <h2 data-slop="intro.title"></h2>     <!-- the group's other texts and other children stay where they are -->
  <p data-slop="intro.p1"></p>
  <p data-slop="intro.p2"></p>
</div>
```

All of the group's paragraphs have to be in that element; the ones the page has no element for are drawn after the others. A new one goes after the paragraph before it. A page that draws them itself (React and the like) puts `data-slop-list-ref="intro"` on the element around them instead, draws one per paragraph key, in order, and redraws after an edit.

**Words the page doesn't show as words** (alt text for an image that doesn't load, a tooltip, a label for screen readers, a placeholder) go in attributes: `<img data-slop-attr="alt:hero.photo">`, or several at once, `data-slop-attr="alt:hero.photo title:hero.tip"`. They're filled as plain text. The editor gives them a tab of their own, **Hidden**, since readers' colors can't show them.

`[data-slop]` elements and meters the page adds after `Slop.start()` (a single-page app's) are filled and built as they appear. `Slop.meter(el)` builds a meter by hand.

For code that draws its own view of who wrote what: `Slop.entries()` lists every `[path, value]`; `Slop.makeup(values)` counts their letters and words by category (`{counts, letters, words, allWords}`); `Slop.categories()` gives each category's `id`, `label` and `color`, in the order the meter shows them; `Slop.percent(fraction)` rounds a share the way the meter does.

A text the page shows only some of the time (after a click, in another tab, once something's been pasted) is tagged **not on the page** in the editor. To let the editor show it while it's being edited, tell it how:

```js
Slop.reveal('intro.note', () => {
  showNote = true; render();                    // put the page in a state that shows it
  return () => { showNote = false; render(); }; // and undo that afterwards
});
```

A group's key (`'intro'`) covers all its texts. While shown, the page's own redraws must keep it shown (here, `render()` checks `showNote`).

### In a React app

**On Vite, one command does it** (`npm i slop-editor` first):

```sh
npx slop-editor install --auto src/components/Article.jsx   # a file, or a folder of .jsx and .tsx files
npx slop-editor install --auto --dry-run src                # what it would do, without doing it
```

It reads each file with Babel and edits its source in place, so formatting and comments stay. It moves the prose (`p`, `h1`–`h6`, `li`, `dd`, `dt`, `figcaption`, `blockquote` holding plain words, links, bold, italic and code) into `src/slopText.json` (`--text words.json` to put it elsewhere) under the file's name (`ArticleOne.jsx` is `articleOne`), and swaps each text for `<SlopText path="…" />`. A link component (`<ExternalLink href="https://…">`) becomes `[label](url)`, and `alt`, `title`, `placeholder` and `aria-label` become `slopAttrs`, with `useSlop()` added to the component. Imports it leaves unused are dropped. It also adds the `slopEditor()` plugin to `vite.config` and `Slop.start()` to the file `index.html` loads, unless they're there. What it can't carry (words with a `<span>` or `<br>` in them, text built from variables, words in an element that isn't prose) it lists by line, for you or an agent to do by hand. As with a page, the moved text is AI text unless you say `--author me`. Running it again moves nothing twice.

The plugin, `slop-editor/vite`, is what runs the editor:

```js
import slopEditor from 'slop-editor/vite';
export default defineConfig({ plugins: [react(), slopEditor()] });  // slopEditor({ text: 'content/words.json' }) to move the file
```

It puts the words in the page as its text block, with `slop.js` and `slop.css`. Under `vite` the page opens with the editor, and saves go into the words file, version-checked: the file changes under an open page and the page reloads. A build has no editor. Other build tools aren't set up for you yet: put the block, `slop.js` and `slop.css` in the page yourself.

By hand, `slop-editor/react` wraps it, with no JSX and no build. slop.js still goes in the page first, as a plain `<script>`.

```jsx
import Slop, { SlopText, SlopMeter, slopAttrs, slopList, useSlop } from 'slop-editor/react';

<SlopMeter path="games.othello" />            // a meter (no path: the page's)
<SlopText path="intro.p1" as="p" />           // a text, redrawn after each edit; as a p, li or dd, one per paragraph
<img src="hero.png" {...slopAttrs({ alt: 'hero.photo' })} />
<div {...slopList('intro')}>                  // a list: the editor can add and remove texts in it
  {Object.keys(Slop.text.intro).map((k) => <SlopText key={k} path={`intro.${k}`} as="p" />)}
</div>
```

`useSlop()` makes any component render again after an edit; `SlopText` already does. Call it in a component that uses `slopAttrs` or `Slop.words`.

`<SlopText editable path="intro.p1" as="p" />` also lets you type directly on the page when the editor is open. Use a native element for `as`; Slop owns that element's contents, so don't pass children, `dangerouslySetInnerHTML`, or render a second copy into the same element. React still owns the element itself and can redraw the rest of the app. Without `editable`, `SlopText` continues to render through React and is editable from the panel.

## The editor

`slop-editor edit page.html` serves the page's folder on 127.0.0.1 and opens the page with the editor on: every text can be typed into where it is, and a bar in the corner has Save, Colors and **Panel**. Published, the page shows no sign of the editor. `Slop.start({edit: 'local'})` gives every visitor an editor that saves in their browser instead (the demo page uses it). When the page's author publishes a new version, a visitor's saved edits carry over: the author's changes win, text by text, and the visitor's stay everywhere else. They're kept under the page's path; on a host that gives each version an address of its own, name the page instead: `Slop.start({edit: 'local', key: 'my-page'})`. To keep them somewhere other than this browser (a host's store, so they follow the visitor to other devices), pass `store: {get, set, drop}`.

- **All** shows every text, grouped by section. An open section's name stays at the top while you scroll its texts, so you can close it from anywhere in it. **Slop left** shows only the texts that aren't all yours yet; work through it until it's empty. **Repeats** shows the repeated text. **Hidden** (on pages that have some) shows alt text, tooltips and labels.
- Each text box shows its words in their authors' colors, as readers see them with the Slop-o-meter on.
- Each text and section has a pie of what it's made of, by its name, and a **slop** switch at the right. Off approves the AI's words; on takes back what that switch approved, so words approved before stay approved (if its words changed since, it makes every approved word slop again). Your typed words are never touched. Every switch can be undone from the status line.
- At the top: every category with its share of the page, the biggest first (as in the meters' legends). Click a category's dot for its color picker, laid out like the browser's (a rectangle of shades; the eyedropper, the color and a hue bar; RGB, HEX or HSL numbers). Its eyedropper, or dragging the dot onto any color on the page, takes a color from the page: the point is a ring, and a magnifier beside it (not over it, so you can see where you are) shows the page around the point three times bigger, rimmed in the color, joined to the ring by a line (Escape drops it). **Revert colors** puts every category back to its default. Rename a category by editing its name. **+ Category** adds one; × deletes it (its words become AI-generated).
- Focus a text and a row of categories appears under it: **Mark all as** (or **Mark selection as**, as soon as you start selecting) gives the text, or just the selection, to a category. The words stay selected, to give them to another. Its **+** makes a new category there: a name, whose words it means, and **Add and mark** gives it the selection.
- Words copied (or cut) from a text, in its box or on the page, keep their authors when pasted into a text: AI words stay AI, approved stay approved. Copied on the page, their bold, italics, code and links come too (pasted elsewhere, they're the words as they read). Words pasted from anywhere else are yours, as if typed.
- On the page, **+ Paragraph** adds a paragraph below the current one and puts the caret there. The trash button removes the current paragraph in one click. In a fixed field, it clears the words and leaves the field in place. **Undo** or ⌘Z brings the words and their authors back. In a Markdown document, removing a heading leaves its section intact. Tables and lists keep their own row and item controls. **Revert doc** restores the entire Markdown document to its last save. Press ⌘J to focus the page actions, Tab to move between them, Enter to act and Escape to return to the text.
- In the panel, in a list, a **+** under the text you're on adds an empty paragraph after it; pointing at the + draws a line on the page where it would go. The trash can before its slop switch outlines the text on the page in dashed red; a text with words takes a second click (it asks **Remove?**), and stays red until then. A removed text stays in **All** as a row with **Restore** until the next save. New texts get new keys (`p7` between `p2` and `p3` is still called Paragraph 3 in the editor), so a key never moves to other words.
- While the editor is open, every text on the page can be typed into where it is: click it and type. Your letters are yours, as in a text box, and the caret is your color; bold, links and `{name}` values stay as they are (a `{name}` is deleted whole), and what you type is plain words: `**` is two asterisks. For markup, use the shortcuts below, or type it in the text's box in the panel. Enter breaks the line, as in the text's box, and Enter twice (a blank line) starts a paragraph, at a paragraph's start one before it; Backspace at a paragraph's start joins it to the one before (in a `<p>`, `<li>` or `<dd>`, and in `data-slop-md`, where `## ` and a space at a paragraph's start make it a heading). A row over the focused text has its slop switch, **Mark as** and **+**. Over a heading (`<h1>`–`<h6>`), the switch covers its whole section: the heading and every text after it, up to the next heading as big or bigger, in the heading's group. The panel scrolls to the text's box, which follows along; in a box taller than the panel (a markdown text), to the line you clicked. Clicking in a box scrolls the page to the text, or, in a text taller than the screen, to the place clicked. Alt text, tooltips, texts inside a button and texts the page builds itself are edited in the panel; clicking one there jumps to its box. Focus a text in the editor to find it on the page.
- **Markdown** in the bar (or ⌘/ while you type on the page) shows every text on the page as it's written: `**`, links' addresses, `{name}`s, headings' and list items' marks, and a markdown text as one text in monospace, its table as pipes. The marks are dimmed and the words keep their colors. You type into it as into the text's box: `*` is a mark, Enter a line break, and a column is added by typing it. ⌘B, ⌘I, ⌘E and ⌘K still work, and words copied there keep their authors. Switch it off to see the page as it reads again; the caret stays where it was.
- The editor starts as the bar. **Panel** opens the full panel, and the icon left of **Colors** shrinks it back. The editor remembers which you used last. Drag the bar by its title to move it; held against the left or right edge of the window, it stands on end there. Double-click its title to put it back in the corner. On a phone it stays along the bottom.
- On the page, ⌘B, ⌘I and ⌘E make the selection bold, italic or code (again to undo it), and ⌘K links it (it asks where to, in the row over the text) or takes its link off. With just the caret in the middle of bold words (italic, code, a link), the same keys take that off the words around it. Anywhere else (the end of a text, the edge of a bold) ⌘B, ⌘I and ⌘E are for what you type next: bold, or not bold right after a bold. The bar says what the next letters will be; moving the caret cancels it. The words and who wrote them stay; only the markup around them changes.
- Drag the header to move the editor anywhere, and drag any edge or corner to resize it. It stays where you leave it; double-click the header to put it back. On a phone it's a sheet along the bottom, and dragging changes its height.
- Nothing is written until you click **Save** (or press ⌘S). The button counts the texts changed since the last save. Each changed text has a **Revert** link that takes its words and authorship back to the last save. Saves are versioned: a tab whose copy of the file is out of date gets an error instead of overwriting newer edits. Under `slop-editor edit`, the open page takes in the file's changes as they're saved (an agent writing in it, or another tab): texts only the file changed take its words, texts you changed keep yours, and where you both changed one text it's merged line by line, and a line you both changed cell by cell (a table's row) and word by word. Lines you both added in one place are both kept. Where you both changed the same words (or words right next to each other), yours are kept and the status line says so, in orange, until you save: **Show** selects each place, and **Use the file's** puts the file's words there instead. Your unsaved edits and the caret stay, the status line says what changed, and ⌘Z undoes it. Leaving with unsaved changes asks first, and a reload keeps them in that tab, still unsaved, with **Discard** (a page in a frame can't ask).
- What you type is yours, every letter, even one typed over a selection that starts with the same letter.
- ⌘Z undoes the last change, wherever the focus is: typing (on the page or in a box), a switch, a mark, a revert, an added or removed text, a category deleted. The restored words come back with whoever wrote them, and an undone mark selects its words again. ⌘⇧Z redoes it. The history lasts until the page is reloaded.

### Repeated text

Agents repeat things: a heading that's also in the nav, a tagline in the hero and the footer. When several texts have the same words, the editor treats them as copies of one text:

- Each copy keeps its own authorship. A copy is slop until it's approved, even if it repeats your words.
- On the page, the toolbar shows how many copies match. Edit one and choose **Update 1 more** (or the number shown) to apply the new wording to copies that still have the old words. A switch that covers just one copy also lets you apply the approval change to the others.
- In the panel, each copy has a **2×** badge. In **All**, a copy's switch changes that copy only, and says so: "Only this copy changed. 1 other copy didn't. Change it too".
- The **Repeats** tab has one card per repeated text. Its switch and its text change every copy, and it lists where each copy is.
- Edit one copy on its own and the editor offers to change the others too.

## Colors

Slop is purple, approved AI text is green, data is amber, and your words keep the page's own color, until you pick others in the editor (they're saved in `_categories`). The defaults follow the page's background (light or dark). A page can also set them in CSS with `--slop-ai`, `--slop-ok`, `--slop-data` and `--slop-me`, and the editor's fonts with `--slop-font` and `--slop-mono`.

## What readers see

It's the page's choice, made in the editor (**Readers see**) and saved in the block as `"_show"`:

- **Nothing** (the default): no sign of the slop editor. The safe choice for a page or project you don't know.
- **Pie chart**: a pie of who wrote what, and a legend: each category in its color, with its share of the page's text.
- **Colors**: the Slop-o-meter, the pie and legend plus a switch that colors every word by who wrote it.

It shows where the page puts `<div data-slop-meter></div>`. While the editor is open, you see the colors whatever readers get; its **Colors** switch (or the page's Slop-o-meter) turns them off to compare.

A meter can cover one part of the page: `<div data-slop-meter="games.othello"></div>` measures only the texts under `games.othello`, and its switch colors only its section, the closest `[data-slop-section]` or else its parent. A section's switch starts the way the page's is and is its own once flipped. Only the page's is remembered.

Pointing at a category in a legend dims everyone else's words, in the meter's section or the whole page.

The colors apply inside `.slop-on` (on `<html>` while the page's switch is on, or a section switched on) and not inside `.slop-off` (a section switched off). Pointing at a category sets `data-slop-only="<id>"` on the section.

## A second language

Give the page's other language a block of its own, with the same paths:

```html
<script type="application/json" id="slop-text-fr">{"version": 1, "intro": {"p1": "Bonjour."}}</script>
<span data-slop-lang></span>   <!-- EN FR, a button each -->
```

- **Who gets it:** a reader gets the first of their browser's languages the page has. The switch overrides that, and their choice is remembered. `?lang=fr` opens one language, and so does a copy of the page with `<html lang="fr">`. With `<link rel="alternate" hreflang="fr">` tags, the switch also changes the address.
- **Translations are written ahead**, never made in the browser. A text without one shows the original.
- **Authorship is per language.** An AI's translation of your words isn't yours: give it a category of its own in the `fr` block (`"_categories": {"translated": {"label": "My words, translated by AI"}}`). `_categories` also names the built-in ones in that language.
- **Editing:** `slop-editor edit` has a button per language. In a translation it shows the original over each text, outlines the ones whose original changed since, and lists them under **Outdated**. Changing one, or **Still right**, clears that.
- **For agents:** after translating, run `slop-editor translated page.html fr [path …]`, which records what each text was translated from. `slop-editor check` lists what's missing or outdated.

In a Vite app, only the first language is read for now.

## Rules for agents

Any agent can read the [full instructions](https://github.com/baphaelman/slop-editor/blob/main/skills/slop-editor/SKILL.md). The main rules are below.

- Write everything as AI text to start. Only what the user dictates word for word goes in as `{"me": ...}`.
- Other people's words go in their category (`{"data": ...}` for quotes, or one of the page's own).
- Never reword the user's words without asking.
- Don't approve anything (`ok`) or take approval back unless asked.
- When editing the block by hand while the editor is open: read the file first, bump `version`, and keep every `"me"` and `"ok"` piece word for word.

## License

MIT
