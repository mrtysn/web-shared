# web-shared

Mert's house web style and a small set of generic React components, shared across
projects. Consumed as a **git submodule**, not an npm install.

## What's in it

- `src/styles/classless.css` — the base/theme stylesheet (light + dark via
  `prefers-color-scheme`; no other themes).
- `src/styles/components.css` — styles for the components below (an `<img>` opening a table cell becomes a small picture card), and the `ws-doc` page layout:
  `<body class="ws-doc"><nav class="ws-toc">…</nav><main>…</main></body>` puts a sticky contents
  column on the left (stacked above the text under 55rem, hidden in print). `project-lifecycle
  page-new` writes such a page.
- `src/browse.js` + `src/styles/browse.css` — the left side of a list-and-detail app (`window.wsBrowse`):
  folding groups, filter, grouping and order, one selection, keys (j/k and arrows walk, left and right fold,
  / filters). The app draws the other side from the selection, and may draw the rows and headings itself and keep
  the list's behaviour. The top of `browse.js` lists its options.
- `src/styles/house-font.css` + `src/fonts/` — Ubuntu (300, 400, 700) as the default `--font-p`/`--font-h`,
  self-hosted; `page-new` inlines the files as data URIs. A palette's own `--font-p` wins over it.
- `src/page.js` — the runtime every page needs: theme from the reader's preference, links in a new tab, a Copy button on every code block in `<main>` (`.ws-no-copy` opts out),
  contents highlight, a button that puts the contents column away, a width floor for each column of a
  `.ws-table--wrap` table, and sortable headers plus a row filter on every table in `<main>` (`.ws-static` opts out).
  On a page whose `<html>` carries `data-ws-tasks="tick"` (`page-new --tickable`), task-list boxes can be
  ticked: ticks are kept in `localStorage` under the page's path and the line's text, and the contents
  column shows "N of M done". A box ticked in the page's source stays ticked and read-only.
- `src/font-picker.js` — a font menu that swaps those two properties for a system font and remembers
  the choice in `localStorage`. It sits in a closed "Settings" disclosure (`.ws-settings`) at the foot
  of the contents column, or at the end of a page without one, so it never covers the text; it lets go
  of focus once used, and when its tab is hidden, so a tab switched back to never has the arrow keys
  changing the font. `page-vendor` appends it to `page.js`; deck pages and app pages (`ws-app`) get no
  menu. After changing it, run `FIREFOX=<a Firefox binary> python3 tools/firefox_font_picker_check.py`:
  headless Firefox with real pointer and key input checks its place, its focus and a tab switch.
- `src/highlight.js` — code colouring, offline, no library: a `<pre><code class="language-NAME">` block (python, ts, tsx,
  js, jsx, sql, json, bash, yaml) is coloured in place with the `--ws-tone-N` tokens, and `language-diff` reads a
  unified diff: green added lines, red removed, muted context, set-apart file and hunk headers, the `+`/`-` kept in
  the text, and the code inside coloured by the language of the file the header names (or a second class,
  `class="language-diff language-python"`). A block with no `language-*` class is left alone, and a page with none adds
  no style. `page-vendor` appends it to `page.js`. Tests: `node --test tools/highlight.test.mjs` (Chrome).
- `src/view-width.js` — on a local page (localhost or `file://`), a "Mobile view" switch in the Settings box
  (a corner button on a page without one) that switches between the window's width and the page in a
  390 px frame, so the phone layout is one click away. It does nothing on a deployed site.
  `page-vendor` appends it to `page.js`. A Vite site imports it: `import "<web-shared>/src/view-width.js"`.

  **Screen-only controls.** The font menu and the width button are tools for the person at the screen,
  never part of the page. Each carries `data-ws-screen-only`, adds one print rule that hides that
  attribute (the script brings it, since a site may import the script without these stylesheets), and
  does not mount at all when `navigator.webdriver` is set, so a PDF render, a screenshot or a page check
  sees the page alone. A new floating control follows the same three rules. (Nov 2026: a CV printed to
  PDF from a local build carried "switch to phone width" into its text, fused with an employer's name.)
- `src/viewer.js` — a picture viewer for galleries: a click on a picture inside `.ws-gallery` or any
  element with `data-ws-viewer` opens it large over the page (the href of the link around it, else
  the picture), captioned, with ←/→, swipes and side buttons stepping through that gallery; Esc or a
  click beside it closes. A picture outside a gallery whose link points at an image file opens
  the same way, stepping through its section's other linked pictures. Its styles come with it. A Vite site imports it:
  `import "<web-shared>/src/viewer.js"`.
- `src/components/` — domain-agnostic primitives: `Card`, `Grid`, `Toolbar`,
  `Stats`, `Tag`, `Badge`.
- `tsconfig.base.json` — shared TypeScript defaults for consumer apps to extend.

## Design rules and the page check

`DESIGN.md` holds the house design rules: states that change colour never size, nothing scrolls
sideways at 375 px, headings in scale, secondary text in `--cdark`, AA contrast in both themes,
24 px targets, and the rest. `tools/check-page.mjs` enforces the measurable ones in headless
Chrome at 375 and 1280 px, light and dark:

    node tools/check-page.mjs [--widths 375,1280] [--shots DIR] [--only CHECK,...] [--json] [--limit SECONDS] URL|FILE ...

(`project-lifecycle page-check` runs it from `web_shared_root`.) Node 22 or later and Chrome;
`CHROME=` picks the binary. Exit 0 clean, 1 findings, 2 could not check. Up to four looks (a page at a
width) run at once, each in its own Chrome, which also exits if the checker is killed. A look that takes
more than `--limit` seconds (300 by default) is given up on and reported as a failure naming the control it
had reached. `--shots` names each picture by the file's name or the served path, with the query. Tests:
`node --test tools/check-page.test.mjs`, against a page with every mistake and one with none.
`node --test tools/browse.test.mjs` drives `src/browse.js` on `tools/fixtures/browse.html`.

`node --test tools/skilltree.test.mjs` drives `src/skilltree.js` (the script that lets a
`.ws-skilltree` picture turn, zoom and move) with real mouse and wheel input. A picture whose box also
holds its history (`<script type="application/json" class="ws-skilltree__history">`, counts by month for each
named thing) gets two more views from the same script, the wheel laid flat with time rising from it: Stack
draws the picture once a month, lit where a thing was active, and Tubes draws each thing as a tube. In both a
thing can be marked and a slider lights one month. The script's opening comment has the format.

## Using it in a project

Add as a submodule (public https in `.gitmodules`; override to the SSH alias
locally in `.git/config`):

```bash
git submodule add https://github.com/mrtysn/web-shared.git web/web-shared
git config --file .git/config submodule.web/web-shared.url git@github-personal:mrtysn/web-shared.git
```

Point a Vite/TS alias at it, then:

```ts
import "@shared/styles/classless.css";
import "@shared/styles/house-font.css"; // after classless.css, which it overrides
import "@shared/styles/components.css";
import { Card, Grid, Toolbar, Stats } from "@shared";
```

Consumers: **atlas**, **mertyas.in**.

## Updating consumers

This is a submodule, so bumping a consumer = `git submodule update --remote` in
that repo and committing the new pointer.

## Editing the house style

Edit in a standalone clone (`git clone git@github.com:mrtysn/web-shared.git` beside the other
repos), not inside a consumer's submodule. That clone is also what `project-lifecycle
page-new` inlines into the pages agents write (its `web_shared_root` setting), so a change
there reaches new pages at once and reaches each site when the site bumps its pointer.

## How agent-written pages get this

`project-lifecycle page-vendor` writes `ws/page.css` (the stylesheets above, fonts as data URIs) and
`ws/page.js` (`page.js`, `font-picker.js`, `view-width.js`, then the other scripts) at the root of each repo that holds pages; the pages link
them by a relative path and keep only their content and palette. A style change here reaches a repo
when its `ws/` is refreshed, and no page is rebuilt: after changing anything under `src/`, run
`project-lifecycle page-vendor --all <the folder holding the repos>` (it refreshes every repo's `ws/`,
commits and pushes the files in repos the owner has, and reports a hand-edited copy as failed;
`--check` lists what is behind). `page-restyle` and `page-new` also refresh the `ws/` of the repo they
write into. The `/sync-repos` skill runs the same command whenever it pulls this repo.

## Palettes

`src/styles/palettes/<name>.css` recolours the house style for one page: custom properties
only (`--cbg`, `--cfg`, `--clink`, `--cemph`, the `--ws-tone-N` category colours, `--font-p`),
on `html[data-theme="light"]` and `html[data-theme="dark"]`. `project-lifecycle page-new
--palette <name>` lays one over the stylesheets; a repo can keep its own as `page-palette.css`.
