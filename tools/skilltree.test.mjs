// node --test tools/skilltree.test.mjs  (needs Chrome; CHROME=<binary> to choose one)
// Drives src/skilltree.js on tools/fixtures/skilltree.html with real mouse and wheel input.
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
const mouse = (type, x, y, extra = {}) => send("Input.dispatchMouseEvent",
  { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...extra });
const wheel = (x, y, deltaY, modifiers = 0) => send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY, modifiers });
// The wheel's turn in degrees (0 to 360), the view box, how many names read upside down, and the page's scroll.
const state = () => evaluate(`(() => { const svg = document.querySelector(".ws-skilltree svg"), wheel = svg.querySelector(".ws-skilltree__wheel");
  const turn = ((parseFloat((wheel.getAttribute("transform") || "rotate(0").slice(7)) % 360) + 360) % 360;
  const down = [...wheel.querySelectorAll(".ws-skilltree__item text")].filter((t) => { const m = t.getScreenCTM();
    return Math.abs(Math.atan2(m.b, m.a) * 180 / Math.PI) > 90.5; }).length;
  return { live: svg.parentNode.hasAttribute("data-live"), turn, box: svg.getAttribute("viewBox").split(" ").map(Number), down,
    path: wheel.querySelector("textPath").getAttribute("href"), scroll: scrollY, hash: location.hash }; })()`);
async function load() {
  await send("Page.navigate", { url: pathToFileURL(join(here, "fixtures", "skilltree.html")).href });
  await sleep(600);
  [CX, CY, K] = await evaluate(`(() => { const r = document.querySelector(".ws-skilltree svg").getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2, r.width / 600]; })()`);
}

before(async () => {
  assert.ok(chrome, "no Chrome found; set CHROME to the Chrome binary");
  profile = mkdtempSync(join(tmpdir(), "skilltree-test-"));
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

// The picture's centre and the page pixels per picture unit, read after each load: the stylesheet
// gives the picture a least width, so neither is fixed by the fixture.
let CX, CY, K;

test("a drag turns the wheel and the names stay upright", async () => {
  await load();
  assert.equal((await state()).live, true);
  await mouse("mouseMoved", CX + 200, CY, { buttons: 0 });
  await mouse("mousePressed", CX + 200, CY);
  for (let a = 5; a <= 90; a += 5) await mouse("mouseMoved", CX + 200 * Math.cos(a * Math.PI / 180), CY + 200 * Math.sin(a * Math.PI / 180));
  await mouse("mouseReleased", CX, CY + 200);
  const s = await state();
  assert.ok(Math.abs(s.turn - 90) < 2, `turned ${s.turn}, not 90`);
  assert.equal(s.down, 0, "a name reads upside down");
  assert.equal(s.path, "#area-high", "the branch's name did not move to its upper path");
});

test("a drag that starts on a name opens nothing; a click on it does", async () => {
  await load();
  const at = await evaluate(`(() => { const r = document.querySelector(".ws-skilltree a text").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  await mouse("mouseMoved", at[0], at[1], { buttons: 0 });
  await mouse("mousePressed", at[0], at[1]);
  for (let i = 1; i <= 6; i++) await mouse("mouseMoved", at[0] + i * 3, at[1] + i * 6);
  await mouse("mouseReleased", at[0] + 18, at[1] + 36);
  await sleep(50);
  assert.equal((await state()).hash, "", "the drag opened the link");
  const now = await evaluate(`(() => { const r = document.querySelector(".ws-skilltree a text").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  await mouse("mouseMoved", now[0], now[1], { buttons: 0 });
  await mouse("mousePressed", now[0], now[1]);
  await mouse("mouseReleased", now[0], now[1]);
  await sleep(50);
  assert.equal((await state()).hash, "#opened", "a plain click did not open the link");
});

test("Ctrl-scroll zooms, a scroll then moves the picture, a double click resets, and an unzoomed scroll goes to the page", async () => {
  await load();
  await wheel(CX + 100, CY + 50, -20, 2);
  let s = await state();
  assert.ok(s.box[2] < 600, "Ctrl-scroll did not zoom");
  const top = s.box[1];
  await wheel(CX, CY, 30);
  s = await state();
  assert.ok(s.box[1] > top, "a scroll did not move the zoomed picture");
  assert.equal(s.scroll, 0, "the page scrolled while the picture could still move");
  await mouse("mousePressed", CX + 40, CY - 120);
  await mouse("mouseReleased", CX + 40, CY - 120);
  await mouse("mousePressed", CX + 40, CY - 120, { clickCount: 2 });
  await mouse("mouseReleased", CX + 40, CY - 120, { clickCount: 2 });
  s = await state();
  assert.deepEqual(s.box, [0, 0, 600, 600], "a double click did not reset the view");
  await wheel(CX, CY, 120);
  await sleep(300);
  s = await state();
  assert.deepEqual(s.box, [0, 0, 600, 600]);
  assert.ok(s.scroll > 0, "a scroll over the unzoomed picture did not scroll the page");
});

test("a click on a spoke leads to its row, clearing a filter that hides it, and marks the row", async () => {
  await load();
  await evaluate(`(() => { const input = document.querySelector(".ws-filter input"); input.value = "filler";
    input.dispatchEvent(new Event("input")); })()`);
  assert.equal(await evaluate(`document.getElementById("opened").hidden`), true, "the filter did not hide the row");
  await mouse("mouseMoved", CX + 80 * K, CY, { buttons: 0 });
  await mouse("mousePressed", CX + 80 * K, CY);
  await mouse("mouseReleased", CX + 80 * K, CY);
  await sleep(300);
  const s = await state();
  assert.equal(s.hash, "#opened", "a click on the spoke, off its name and node, did not follow its link");
  assert.equal(s.turn, 0);
  const row = await evaluate(`(() => { const row = document.getElementById("opened"), r = row.getBoundingClientRect();
    return { hidden: row.hidden, filter: document.querySelector(".ws-filter input").value, top: r.top,
      marked: getComputedStyle(row.cells[0]).backgroundColor !== getComputedStyle(row.nextElementSibling.cells[0]).backgroundColor }; })()`);
  assert.equal(row.hidden, false, "the row stayed hidden");
  assert.equal(row.filter, "", "the filter box was not emptied");
  assert.ok(row.top >= 60 && row.top < 800, `the row is at ${row.top}, not in view clear of the top`);
  assert.equal(row.marked, true, "the row is not marked");
  const picked = () => evaluate(`[...document.querySelectorAll(".ws-skilltree a[data-picked]")].map((a) => a.getAttribute("href")).join(" ")`);
  assert.equal(await picked(), "#opened", "the clicked spoke is not marked");
  await evaluate(`(() => { history.replaceState(null, "", location.pathname); scrollTo(0, 0); })()`);
  await mouse("mousePressed", CX + 80 * K, CY);
  await mouse("mouseReleased", CX + 80 * K, CY);
  await sleep(300);
  assert.equal(await picked(), "", "a second click did not take the mark off");
  assert.equal((await state()).hash, "#opened", "the second click did not follow the link");
});

test("the small copy shows while the picture is out of view, lights what is on screen, keeps a mark and leads back", async () => {
  await load();
  const map = () => evaluate(`(() => { const map = document.querySelector(".ws-skilltree-map"), on = (sel) => !!map.querySelector(sel);
    return { hidden: map.hidden, links: map.querySelectorAll("a[href]").length, names: map.querySelectorAll("text").length,
      current: on("a[data-current] > .ws-skilltree__item"), branch: on("g[data-current] > .ws-skilltree__arc"),
      picked: on("a[data-picked]"), turn: map.querySelector(".ws-skilltree__wheel").getAttribute("transform"), scroll: scrollY }; })()`);
  let m = await map();
  assert.equal(m.hidden, true, "the copy shows while the picture is in view");
  assert.equal(m.links + m.names, 0, "the copy kept links or names of its own");
  await mouse("mouseMoved", CX + 80 * K, CY, { buttons: 0 });
  await mouse("mousePressed", CX + 80 * K, CY);
  await mouse("mouseReleased", CX + 80 * K, CY);
  await sleep(500);
  m = await map();
  assert.equal(m.hidden, false, "the copy does not show once the picture is out of view");
  assert.equal(m.current, true, "the thing whose row is on screen is not lit");
  assert.equal(m.branch, true, "its branch is not lit");
  assert.equal(m.picked, true, "the copy does not carry the mark");
  assert.ok(m.scroll > 0);
  const at = await evaluate(`(() => { const r = document.querySelector(".ws-skilltree-map").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  await mouse("mouseMoved", at[0], at[1], { buttons: 0 });
  await mouse("mousePressed", at[0], at[1]);
  await mouse("mouseReleased", at[0], at[1]);
  await sleep(500);
  m = await map();
  assert.equal(m.hidden, true, "a click on the copy did not lead back to the picture");
  assert.equal(m.current, false, "a row that is off screen stays lit");
  const shown = await evaluate(`(async () => { const item = document.querySelector('.ws-skilltree a[href="#opened"] .ws-skilltree__item');
    const twin = () => getComputedStyle(document.querySelector(".ws-skilltree-map .ws-skilltree__item")).display;
    item.setAttribute("hidden", ""); await new Promise((r) => setTimeout(r, 50));
    const off = [getComputedStyle(item).display, twin()];
    item.removeAttribute("hidden"); await new Promise((r) => setTimeout(r, 50));
    return off.concat(getComputedStyle(item).display === "none" ? "none" : "shown", twin() === "none" ? "none" : "shown"); })()`);
  assert.deepEqual(shown, ["none", "none", "shown", "shown"], "an item a filter hides is not hidden in the picture and its copy, or does not come back");
});

test("a click on a hub turns nothing and leads to its card", async () => {
  await load();
  await mouse("mouseMoved", CX, CY + 60 * K, { buttons: 0 });
  await mouse("mousePressed", CX, CY + 60 * K);
  await mouse("mouseReleased", CX, CY + 60 * K);
  await sleep(400);
  const s = await state();
  assert.equal(s.turn, 0, "the click turned the wheel");
  assert.equal(s.hash, "#branch", "the click did not follow the hub's link");
  assert.equal(await evaluate(`document.querySelector(".ws-skilltree__hub").parentNode.hasAttribute("data-picked")`), true, "the clicked hub is not marked");
  assert.equal(s.down, 0);
});
