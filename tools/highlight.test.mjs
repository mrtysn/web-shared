// node --test tools/highlight.test.mjs  (needs Chrome; CHROME=<binary> to choose one)
// Loads tools/fixtures/highlight.html in headless Chrome, dumps the DOM after src/highlight.js ran, and checks it.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const chrome = process.env.CHROME || ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => existsSync(p));
let dom;
const block = (id) => new RegExp(`<code id="${id}"[^>]*>([\\s\\S]*?)</code>`).exec(dom)[1];
// A block's text as a reader copies it: the tags dropped, the entities undone.
const text = (html) => html.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const spans = (html, cls) => [...html.matchAll(new RegExp(`<span class="ws-hl-${cls}">([^<]*)</span>`, "g"))].map((m) => m[1]);
const lines = (html, kind) => [...html.matchAll(new RegExp(`<span class="ws-dl ws-dl--${kind}">([\\s\\S]*?)\\n?</span>(?=<span class="ws-dl|$)`, "g"))].map((m) => m[1]);

before(() => {
  assert.ok(chrome, "no Chrome found; set CHROME to the Chrome binary");
  dom = execFileSync(chrome, ["--headless=new", "--disable-gpu", "--no-first-run", `--user-data-dir=${mkdtempSync(join(tmpdir(), "highlight-test-"))}`,
    "--dump-dom", pathToFileURL(join(here, "fixtures", "highlight.html")).href], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
});

test("a diff keeps its text, marker included", () => {
  assert.ok(text(block("py")).startsWith("diff --git a/app/billing.py b/app/billing.py\nindex 1111111"));
  assert.ok(text(block("py")).includes("\n-        # old comment\n-        return sum("));
  assert.ok(text(block("tsx")).endsWith("\\ No newline at end of file\n"));
});

test("diff lines are told apart as added, removed, context, hunk and file", () => {
  const html = block("py");
  assert.equal((html.match(/ws-dl--add/g) || []).length, 3);
  assert.equal((html.match(/ws-dl--del/g) || []).length, 2);
  assert.equal((html.match(/ws-dl--hunk/g) || []).length, 1);
  assert.equal((html.match(/ws-dl--file/g) || []).length, 4);
  assert.equal((html.match(/ws-dl--ctx/g) || []).length, 5);
  assert.match(html, /ws-dl--add"><span class="ws-dm">\+<\/span>/);
  assert.match(html, /ws-dl--del"><span class="ws-dm">-<\/span>/);
});

test("the language comes from the file header: Python in a .py diff, TSX in a .tsx diff", () => {
  const py = block("py"), tsx = block("tsx");
  assert.deepEqual(spans(py, "k").slice(0, 3), ["def", "return", "for"]);
  assert.ok(spans(py, "m").includes("@property"));
  assert.ok(spans(py, "n").includes("1.5"));
  assert.ok(spans(tsx, "g").includes("&lt;Heading"), "a JSX tag is a tag in .tsx");
  assert.ok(spans(tsx, "k").includes("export"));
});

test("a triple-quoted string and a block comment stay one token across added lines", () => {
  const py = block("py"), tsx = block("tsx");
  assert.ok(spans(py, "s").some((s) => s.includes("with the rate.\"\"\"") && s.startsWith("        with")));
  assert.ok(spans(tsx, "c").some((s) => s.includes("comment */")));
});

test("a diff of a file whose language is unknown, or named by a second class, is read the same way", () => {
  const hint = block("hint");
  assert.ok(spans(hint, "l").includes("None"));
  assert.ok(spans(hint, "s").includes("\"a\""));
  assert.equal(text(hint), "@@ -1,2 +1,2 @@\n-x = None\n+x = \"a\"\n y = 2\n");
});

test("each other language colours its own tokens", () => {
  assert.deepEqual(spans(block("sql"), "k").slice(0, 3), ["select", "from", "where"]);
  assert.ok(spans(block("sql"), "s").includes("'open'"));
  assert.ok(spans(block("sql"), "c").includes("-- open ones"));
  assert.ok(spans(block("json"), "p").includes("\"name\""));
  assert.ok(spans(block("json"), "l").includes("true"));
  assert.ok(spans(block("yaml"), "p").includes("name"));
  assert.ok(spans(block("yaml"), "c").includes("# the job"));
  assert.ok(spans(block("bash"), "k").includes("if"));
  assert.ok(spans(block("bash"), "m").includes("$HOME"));
  assert.ok(spans(block("bash"), "p").includes("--flag"));
});

test("a block with no language, or one it does not know, is left untouched", () => {
  assert.equal(block("plain"), "select 1 from nowhere");
  assert.equal(block("unknown"), "DISPLAY \"HI\".");
});

test("the Copy button still copies the written text", () => {
  assert.equal(text(block("sql")), "select id, count(*) from invoices where state = 'open' -- open ones\norder by id limit 10;");
});
