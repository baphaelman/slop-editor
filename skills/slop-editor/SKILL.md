---
name: slop-editor
description: >-
  Track who wrote each word on an HTML page or in a React app, add a Slop-o-meter
  for readers, and open an editor for reviewing AI text. Use when asked to add
  Slop Editor, "track what's AI", or "slopify" a page, when editing a page with
  id="slop-text", or when drafting a Markdown document together.
---

# Slop editor

Run the commands below in the project with Node.js 18+ and npm. The [README](https://github.com/baphaelman/slop-editor#readme) is the full reference.

When loaded by the Claude Code plugin, use its bundled `node "${CLAUDE_PLUGIN_ROOT}/cli.mjs"` in place of `npx slop-editor` if that file exists. The standalone skill needs no plugin.

## Setting it up in a page

1. Run `npx slop-editor install --auto <page.html>` (drop `--auto` to do the marking by hand). In a React app on Vite, add the dependency with `npm install slop-editor` if missing, then run it on a file or folder (`install --auto src`) instead: it adds the `slop-editor/vite` plugin and `Slop.start()`, moves each component's prose into `src/slopText.json` and swaps it for `<SlopText>`, with `--dry-run` to see first. It's AI text. Pass `--author me` only when the user has said the words are their own writing, never on your own. It moves the page's static prose (paragraphs, headings, list items) into the block as AI text, marks those elements and adds `Slop.start()`; do steps 2–6 only for what it reports it couldn't carry (spans, text the code builds, text shown only sometimes). Without `--auto` this inlines `slop.css` and `slop.js` and adds an empty `<script type="application/json" id="slop-text">` block. The page stays one file.
2. Move every word a reader sees into the block, **as AI text**. Mark each element with `data-slop="group.key"`. For text the page's code builds, use `Slop.html('group.key')` (HTML) or `Slop.words('group.key')` (plain), and put `data-slop-ref="group.key"` on the element so the editor can find it. Alt text, tooltips and aria-labels go in the block too, with `data-slop-attr="alt:group.key"`. In a React app, use `slop-editor/react` (`SlopText`, `SlopMeter`, `slopAttrs`). Obvious labels such as buttons, axis labels, table headers and pills can stay in the code. Where a group's paragraphs (`p1`, `p2`…) all sit in one element (an article's body, a card), the user can add and remove paragraphs there in the editor. Two or more alike `data-slop` elements (same tag and attributes) with one parent are found without marking. Mark the element `data-slop-list="group"` when there's only one paragraph so far, or `data-slop-list-ref` (with `slopList` in React) when the code draws them. Its title, captions and other children can stay in it. Where paragraphs are tied to code by position (scroll steps, animation beats) and their elements look alike, put `data-slop-list="off"` on the parent; ones told apart by an attribute (`data-b="0"`, `"1"`…) are skipped anyway.
3. Keep computed numbers computed. The text says `{name}` and the code sets `Slop.vars.name` (a string or number is a fact, shown as data).
4. Add `<div data-slop-meter></div>` at the top of the page. It shows readers nothing unless the user chooses otherwise: ask whether readers should see nothing, a pie chart, or the full colored text, and set `"_show": "pie"` or `"colors"` in the block if so (they can also pick it in the editor). Leave it out for nothing, the default.
5. Call `Slop.start()` once `Slop.vars` is set and before anything reads the text. Register `Slop.onChange(fn)` to redo anything built from the text (layout, titles, charts) after an edit.
6. For any text the page shows only some of the time (after an interaction, in a hidden tab or state), register `Slop.reveal('group.key', () => { /* show it */ return () => { /* undo */ }; })` so the editor can show it while it's edited. Keep it shown through the page's own redraws while revealed.
7. Run `npx slop-editor check <page.html>`. It reports texts the page uses that the block lacks, repeated text, and how much is the user's.
8. Tell the user how to edit: `npx slop-editor edit <page.html>`. It opens the page with the editor, which saves into the file. Note it in the project's README.

**Converting a page that already has text:** everything that isn't obviously a label becomes AI text. If the user has already written or edited some of it, record their words as `{"me": ...}` pieces, with a word-level diff, and tell them what you attributed to them.

## A page in two languages

The other language is a second block, `slop-text-fr`, with the same paths (README, "A second language"). Your translation of the user's words is never `me`: use a category such as `translated`. After translating or updating texts, bump that block's `version` and run `npx slop-editor translated <page.html> fr <path …>` for the ones you did. When you change the first language's words, update their translations too, or tell the user which `check` lists as outdated.

## A markdown box to work in together

When the user wants a document to work on with you (a plan, an outline, notes, a draft), give them a markdown box: a page that's one box of markdown filling the window, colored by who wrote what, which they type into where it is.

1. Run `npx slop-editor md <folder>/<name>.html` in the background: it keeps running, as the editor's server. It makes the page if it isn't there (`--title "…"` names it; the file's name otherwise), opens it in the browser (`--no-open` doesn't) and prints its address: give the user that address. If a server already edits that page (`ps aux | grep -E '(slop-editor|cli.mjs) (edit|md)'`), use its address instead of starting another. Never stop one you didn't start.
2. Write in `page.body` of the page's block, as AI text, in markdown: `#` headings, `- ` and `1. ` lists (two spaces of indent a level), `|` tables (`<br>` for a line break in a cell, `- ` or `1. ` after one for a list in it, `<br>` and two spaces for another line of an item; `:---:` or `---:` in the `|---|` row centers a column or aligns it right), `![alt](path)` images (paths from the page's folder). The open page takes in each edit as you save the file, keeping what the user typed since.
3. Everything under "Writing text" below applies: what the user types is theirs, never reword it, and read the file right before each edit.
4. The page is an ordinary file in the project: ask before committing it.

## Writing text in a page that has it

- A text is a plain string (AI) or a list mixing strings (AI), `{"me": "..."}` (the user's), `{"ok": "..."}` (AI words the user approved), `{"data": "..."}` (facts, or other people's words quoted) and `{"<id>": "..."}` for the page's own categories. A list is one text, never a list of paragraphs: put a blank line in a text to split it into paragraphs on the page, or give each paragraph its own key (`p1`, `p2`…). Inline markup: `[label](url)`, `**bold**`, `*italic*`, `` `code` ``, `[[key]]`, `{name}`, and `\` to escape. Code in backticks is shown and counted as data: use it only for what's typed or read literally (commands, file names, code), never to set off prose. In an element with `data-slop-md`, a paragraph that starts with `# ` to `###### ` is a heading and `> ` a quote, lines that start with `- ` (or `* `, `+ `) or `1. ` are a list, and a paragraph of `|` lines with a `|---|` second line is a table. Those marks and pipes don't count as anyone's letters.
- Write as AI text. Only what the user dictates word for word goes in as `{"me": ...}`.
- **Categories:** when the user wants someone else's words tracked (a co-author, an editor, a source), add `"_categories": {"<id>": {"label": "...", "color": "#rrggbb"}}` at the top level of the block, and mark their words `{"<id>": "..."}`. When they ask you to mark text as a category, change only who wrote it, never the words. Slop is only ever the AI's words.
- **Never put a category on your own words.** A category (other than AI) goes only on words that came from that person or source: a quote, something pasted, something dictated, as the category's `about` describes. Your own writing is AI text.
- **Categories to find.** A category with `"find": true` in `_categories` asks you to find its words in the existing text (a category of the page's own, or `data`; never `me` or `ok`). Read its `about`, then mark the words that match it as `{"<id>": "..."}`: change who wrote them, never the words. Mark only what clearly fits; list anything you're unsure about for the user instead. Then record what you changed as `"found": {"on": "<YYYY-MM-DD>", "before": {"<path>": <the text's value before>, …}}`, remove `"find"`, bump `version`, and tell the user what you marked (they can Keep or Undo it in the editor). `npx slop-editor pending` lists what's waiting; the optional Claude Code plugin also reports them at session start.
- **Repeated text** (a heading that's also in the nav, a tagline in the hero and the footer): give each copy the same words, so the editor recognizes the copies and can unslopify them together. A copy you place is AI text, even when it repeats the user's words. It stays slop until they approve it.
- Never reword the user's words without asking. Point out typos instead of fixing them.
- AI text is terse: about half the words you'd naturally use.
- Don't approve AI text (`ok`) or take approval back unless the user asks. The editor's slop switches do both.
- If you edit the block by hand while the user might have the editor open: read the file right before each edit, bump `version`, and check that every `"me"` and `"ok"` piece survives word for word (compare the lists of their strings before and after). Under `slop-editor edit`, the open page merges your edit in as you save it, keeping what the user typed since their last save (which you can't see). Without the edit server (Vite, or an older version), the tab gets an error on its next save: tell the user to reload it.
