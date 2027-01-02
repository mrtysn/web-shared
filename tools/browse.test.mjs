// node --test tools/browse.test.mjs  (needs Chrome; CHROME=<binary> to choose one)
// Drives src/browse.js on tools/fixtures/browse.html.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const chrome = process.env.CHROME || ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let proc, profile, ws, seq = 0;
const waiting = new Map();
const send = (method, params = {}) => new Promise((ok, fail) => {
  const id = ++seq;
  waiting.set(id, { ok, fail });
  ws.send(JSON.stringify({ id, method, params }));
});
async function evaluate(expression) {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
before(async () => {
  assert.ok(chrome, "no Chrome found; set CHROME to the Chrome binary");
  profile = mkdtempSync(join(tmpdir(), "browse-test-"));
  proc = spawn(chrome, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--remote-debugging-port=0", "--no-first-run",
    "--no-default-browser-check", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
  let port, target;
  for (let i = 0; i < 100 && !port; i++) {
    await sleep(100);
    try { port = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]; } catch {}
  }
  for (let i = 0; i < 50 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page"); } catch {}
    if (!target) await sleep(100);
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (!m.id || !waiting.has(m.id)) return;
    const { ok, fail } = waiting.get(m.id);
    waiting.delete(m.id);
    m.error ? fail(new Error(m.error.message)) : ok(m.result);
  });
  await send("Emulation.setDeviceMetricsOverride", { width: 1000, height: 800, deviceScaleFactor: 1, mobile: false });
  await send("Page.enable");
});
after(() => {
  proc?.kill();
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
});

const load = async (fresh = true, query = "") => {
  await send("Page.navigate", { url: pathToFileURL(join(here, "fixtures", "browse.html")).href + query });
  await sleep(400);
  if (fresh) { await evaluate("localStorage.clear()"); await send("Page.reload"); await sleep(400); }
};
const heads = () => evaluate(`[...document.querySelectorAll("#list .fold")].map((n) => n.firstChild.textContent)`);
const rows = () => evaluate(`[...document.querySelectorAll("#list .row")].map((n) => n.getAttribute("data-item"))`);
const press = (selector) => evaluate(`document.querySelector('${selector}').click()`);
const selection = () => evaluate("JSON.stringify(browse.selection)").then(JSON.parse);
const key = (k) => evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "${k}", bubbles: true }))`);
const type = (words) => evaluate(`(() => { const q = document.getElementById("q"); q.value = "${words}"; q.dispatchEvent(new Event("input")); })()`);
const change = (id, value) => evaluate(`(() => { const s = document.getElementById("${id}"); s.value = "${value}"; s.dispatchEvent(new Event("change")); })()`);

test("the list takes the stylesheet by itself", async () => {
  await load();
  assert.equal(await evaluate(`getComputedStyle(document.querySelector("#list .fold")).borderTopWidth`), "0px");
});

test("a pinned group leads, the rest follow the chosen order", async () => {
  await load();
  assert.deepEqual(await heads(), ["Due", "Home", "Garden"]);
  await change("sort", "name");
  assert.deepEqual(await heads(), ["Due", "Garden", "Home"]);
});

test("a group's name selects it and folds nothing; its triangle folds it and selects nothing", async () => {
  await load();
  const before = await rows();
  await press('#list .fold[data-group="Home"]');
  assert.deepEqual(await selection(), { group: "Home", mode: "place" });
  assert.deepEqual(await rows(), before);
  await evaluate(`document.querySelector('#list .fold[data-group="Home"]').previousElementSibling.click()`);
  assert.deepEqual(await rows(), ["a1", "b1", "b2", "b3"]);
  assert.deepEqual(await selection(), { group: "Home", mode: "place" });
});

test("a selection from elsewhere opens its group and is marked", async () => {
  await load();
  await evaluate(`browse.select({ item: "b2" })`);
  assert.equal(await evaluate(`document.querySelector("#list .row[aria-current]").getAttribute("data-item")`), "b2");
});

test("the filter keeps the groups that hold the words, open", async () => {
  await load();
  await type("lamp");
  assert.deepEqual(await heads(), ["Home"]);
  assert.deepEqual(await rows(), ["b1"]);
  await type("zzz");
  assert.equal(await evaluate(`document.querySelector("#list .empty").textContent`), "Nothing holds those words");
});

test("keys walk the rows and fold a group", async () => {
  await load();
  await evaluate("document.activeElement.blur()");
  await key("j");
  assert.deepEqual(await selection(), { group: "due", mode: "place" });
  await key("ArrowDown");
  assert.deepEqual(await selection(), { item: "a1" });
  await key("k");
  await key("j");
  await key("j");
  await key("ArrowRight");
  assert.deepEqual(await selection(), { group: "Home", mode: "place" });
  assert.deepEqual(await rows(), ["a1", "b1", "b2", "b3"]);
});

test("the grouping, the order and the folds are remembered", async () => {
  await load();
  await evaluate(`document.querySelector('#list .fold[data-group="Garden"]').previousElementSibling.click()`);
  await change("sort", "name");
  await load(false);
  assert.deepEqual(await heads(), ["Due", "Garden", "Home"]);
  assert.deepEqual(await rows(), ["a1", "a1", "a2"]);
  await change("by", "letter");
  await load(false);
  assert.equal(await evaluate("browse.mode"), "letter");
});

test("changing the grouping lets go of a selected group", async () => {
  await load();
  await press('#list .fold[data-group="Home"]');
  await change("by", "letter");
  assert.equal(await selection(), null);
});

test("an app draws its own parts, and a group with no name has no heading", async () => {
  await load(true, "?own");
  assert.equal(await evaluate(`[...document.querySelectorAll("#list > .part")].map((g) => g.dataset.key + (g.classList.contains("folded") ? " folded" : "") + " " + g.querySelectorAll("ul > li").length).join()`),
    "Home 3,Garden folded 0,due 1", "a last group stays last, and the app's own store holds the folds");
  assert.equal(await evaluate(`document.querySelector("#list h2").textContent`), "Home3 things");
  assert.equal(await evaluate(`[...document.getElementById("by").options].map((o) => o.textContent).join()`), "By place,By letter", "a filled select keeps its options");
  await change("by", "letter");
  assert.equal(await evaluate(`document.querySelectorAll("#list h2").length + " " + browse.rows.length`), "0 5");
  assert.deepEqual(await evaluate("[wrote[0], wrote[1].group, redraws]"), ["group", "letter", 1]);
});

test("the walk skips headings, leaves a picked one for its rows, and jumps by group", async () => {
  await load(true, "?own");
  const at = () => evaluate("browse.cursor");
  await evaluate("browse.walk(1)");
  assert.equal(await at(), "Home b1");
  await evaluate("browse.walkGroup(1)");
  assert.equal(await at(), "due a1", "a folded group is passed over");
  await evaluate("browse.walk(-1)");
  assert.equal(await at(), "Home b3");
  await press('#list [data-group="Garden"]');
  assert.deepEqual(await selection(), { group: "Garden", mode: "place" });
  assert.equal(await at(), null);
  await evaluate("browse.walk(1)");
  assert.equal(await at(), "due a1");
});

test("an item in two groups is marked where it was picked, and stays picked in another grouping", async () => {
  await load(true, "?own");
  await evaluate(`document.querySelector('#list [data-key="Garden"] .twist').click()`);
  assert.deepEqual(await evaluate("[wrote[0], wrote[1].folds['place Garden']]"), ["folds", true]);
  await evaluate(`browse.pick("Garden a1")`);
  const marked = () => evaluate(`[...document.querySelectorAll("#list .here")].map((n) => n.getAttribute("data-in") + " " + n.dataset.item + " " + n.getAttribute("aria-current")).join()`);
  assert.equal(await marked(), "Garden a1 true");
  await change("by", "letter");
  assert.equal(await marked(), " a1 true");
  assert.equal(await evaluate("browse.cursor"), " a1");
});

test("the app's own filter can leave the folds alone, and an empty list takes its element", async () => {
  await load(true, "?own");
  await type("a2");
  assert.equal(await evaluate(`[...document.querySelectorAll("#list > section")].map((g) => g.className).join()`), "part folded");
  await evaluate(`document.querySelector("#list .twist").click()`);
  assert.equal(await evaluate("browse.rows.length"), 1);
  await type("zzz");
  assert.equal(await evaluate(`document.querySelector("#list h3").textContent`), "No such thing");
});

test("a group with parts shows them inside it, and each is a group of its own", async () => {
  await load();
  await evaluate(`(() => { const list = document.createElement("div"), by = document.createElement("select"); list.id = "nest"; document.body.append(list, by);
    const things = [{ id: "a", in: "x" }, { id: "b", in: "y" }];
    window.nest = wsBrowse({ list, groupBy: by, items: () => things, key: (t) => t.id, label: (t) => t.id,
      groupings: [{ id: "g", name: "g", groups: (all) => [{ key: "top", name: "Top", items: all, parts: ["x", "y"].map((p) => ({ key: "top/" + p, name: p, items: all.filter((t) => t.in === p) })) }] }] });
    window.nest.render(); })()`);
  const rows = () => evaluate(`[...document.querySelectorAll("#nest .row")].map((n) => n.dataset.in + " " + n.dataset.item).join()`);
  assert.equal(await rows(), "", "a group starts closed");
  await evaluate(`nest.select({ item: "b" })`);
  assert.equal(await rows(), "top/x a,top/y b");
  assert.equal(await evaluate(`document.querySelector("#nest [aria-current]").dataset.item`), "b");
  await evaluate(`document.querySelector('#nest [data-key="top/x"] .twist').click()`);
  assert.equal(await rows(), "top/y b", "a part folds on its own");
  await evaluate(`nest.walk(-1)`);
  assert.deepEqual(await evaluate("nest.selection"), { group: "top/y", mode: "g" });
  assert.equal(await evaluate(`nest.group("top/y").items.length`), 1);
  await evaluate(`nest.select({ item: "a" })`);
  assert.equal(await rows(), "top/x a,top/y b", "a folded part opens for what is picked elsewhere");
});

test("a long label gives way to the row's note", async () => {
  await load();
  const shown = await evaluate(`(() => { const list = document.getElementById("list"); list.style.width = "220px";
    const row = list.querySelector(".row.noted"), name = row.querySelector(".name");
    name.textContent = "Sow the beans along the whole of the south wall before the frost comes";
    const why = row.querySelector(".why").getBoundingClientRect(), box = row.getBoundingClientRect();
    return [name.scrollWidth > name.clientWidth, why.width > 0, why.right <= box.right + 0.5]; })()`);
  assert.deepEqual(shown, [true, true, true]);
});

test("the next heading waits at the foot of the list and leads there", async () => {
  await load(true, "?own");
  await evaluate(`document.getElementById("list").style.height = "120px"; browse.render()`);
  assert.equal(await evaluate(`document.querySelector("#list .next-head").textContent`), "Garden2 things");
  await evaluate(`document.getElementById("list").style.height = "600px"; browse.render()`);
  assert.equal(await evaluate(`document.querySelector("#list .next-head").hidden`), true);
});
