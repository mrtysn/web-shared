#!/usr/bin/env node
// Check a rendered page for the layout mistakes a person sees at once, in headless Chrome:
//   moves    hovering or focusing a control moves other elements (a state that changes size)
//   overflow the page scrolls sideways, or an element sticks out of the viewport
//   clipped  text cut off inside a box, with no ellipsis or line clamp to say so
//   headings a lower heading renders larger than a higher one (an h2 bigger than the h1)
//   targets  a control smaller than 24 x 24 px, or a field's text under 16 px, at a phone width
//   contrast text below WCAG AA against its background (4.5:1, 3:1 for large text), light and dark
//   tints    a hover background within 1.15:1 of the colour behind it, light and dark
//   nav      (only with --only nav, given two or more pages of one app) the navigation bar sits at a
//            different place or size on one page than on the first
// Each page is loaded at every width (375 and 1280 by default) with device emulation, since headless
// Chrome's window never goes below 500 px. Elements inside [data-check-skip] are not checked.
//
// Looks (one page at one width) run up to four at a time, each in its own Chrome: nearly all of a look is
// waiting for the browser to draw a frame, so they overlap. Each look has a time limit (--limit, seconds);
// one that reaches it is reported as a failure, with the control it had got to, and its Chrome is killed.
// Chrome is driven over a pipe, so it also exits when this process is killed. Waits are timed here, not
// with timers in the page, which an idle headless renderer runs up to 150 ms late.
//
// usage: node tools/check-page.mjs [--widths 375,1280] [--shots DIR] [--json] [--only a,b] [--limit S] URL|FILE ...
// CHROME=<Chrome binary> overrides the browser.
// Exit 0: no findings; 1: findings; 2: could not check (a look that reached its limit included).
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

const CHECKS = ["moves", "overflow", "clipped", "headings", "targets", "contrast", "tints", "nav"];
const DEFAULT_CHECKS = CHECKS.filter((c) => c !== "nav");
const args = process.argv.slice(2);
const opt = { widths: [375, 1280], shots: "", json: false, only: DEFAULT_CHECKS, limit: 300 };
const JOBS = 4;
const urls = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--widths") opt.widths = args[++i].split(",").map(Number);
  else if (a === "--shots") opt.shots = args[++i];
  else if (a === "--json") opt.json = true;
  else if (a === "--only") opt.only = args[++i].split(",");
  else if (a === "--limit") opt.limit = Number(args[++i]);
  else if (a.startsWith("--")) usage(`unknown option ${a}`);
  else urls.push(/^[a-z]+:/i.test(a) ? a : pathToFileURL(resolve(a)).href);
}
if (!urls.length) usage("no page given");
for (const c of opt.only) if (!CHECKS.includes(c)) usage(`unknown check ${c}; checks: ${CHECKS.join(", ")}`);
if (opt.widths.some((w) => !(w >= 200 && w <= 4000))) usage("--widths takes numbers like 375,1280");
if (!(opt.limit > 0 && opt.limit <= 86400)) usage("--limit takes a number of seconds, up to 86400");

function usage(msg) {
  console.error(`check-page: ${msg}\nusage: node tools/check-page.mjs [--widths 375,1280] [--shots DIR] [--json] ` +
    `[--only ${CHECKS.join(",")}] [--limit SECONDS] URL|FILE ...`);
  process.exit(2);
}

function chromePath() {
  if (process.env.CHROME) return process.env.CHROME;
  const known = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"];
  const found = known.find((p) => existsSync(p));
  if (!found) usage("no Chrome found; set CHROME to the Chrome binary");
  return found;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = chromePath();
const running = new Set();

// One headless Chrome with one page, spoken to over --remote-debugging-pipe (messages end in a zero byte).
// Chrome exits when the pipe closes, so it cannot outlive this process however this process ends.
async function launch() {
  const profile = mkdtempSync(join(tmpdir(), "check-page-"));
  const proc = spawn(chrome, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--remote-debugging-pipe",
    "--no-first-run", "--no-default-browser-check", `--user-data-dir=${profile}`, "about:blank"],
    { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const [, , , input, output] = proc.stdio;
  let seq = 0, gone = "", session, chunks = [];
  const waiting = new Map();
  const events = new Map();
  const lost = (why) => {
    gone ||= why;
    for (const { fail } of waiting.values()) fail(new Error(gone));
    waiting.clear();
  };
  const close = () => {
    lost("Chrome was closed");
    proc.kill("SIGKILL");
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch {}
    running.delete(close);
  };
  running.add(close);
  proc.on("error", (e) => lost(`Chrome did not start: ${e.message}`));
  proc.on("exit", () => lost("Chrome exited"));
  input.on("error", () => lost("Chrome closed its pipe"));
  output.on("data", (data) => {
    let start = 0;
    for (let end; (end = data.indexOf(0, start)) >= 0; start = end + 1) {
      chunks.push(data.subarray(start, end));
      const m = JSON.parse(Buffer.concat(chunks).toString());
      chunks = [];
      if (m.id && waiting.has(m.id)) {
        const { ok, fail } = waiting.get(m.id);
        waiting.delete(m.id);
        m.error ? fail(new Error(`${m.error.message}`)) : ok(m.result);
      } else if (m.method && events.has(m.method)) events.get(m.method)(m.params);
    }
    if (start < data.length) chunks.push(data.subarray(start));
  });
  function send(method, params = {}) {
    return new Promise((ok, fail) => {
      if (gone) return fail(new Error(gone));
      const id = ++seq;
      const timer = setTimeout(() => waiting.delete(id) && fail(new Error(`${method} timed out`)), 20000);
      waiting.set(id, { ok: (v) => { clearTimeout(timer); ok(v); }, fail: (e) => { clearTimeout(timer); fail(e); } });
      input.write(JSON.stringify({ id, method, params, sessionId: session }) + "\0");
    });
  }
  async function evaluate(expression) {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  const once = (method) => new Promise((r) => events.set(method, (p) => { events.delete(method); r(p); }));
  const attach = async () => {
    let target;
    for (let i = 0; i < 50 && !target; i++) {
      target = (await send("Target.getTargets")).targetInfos.find((t) => t.type === "page");
      if (!target) await sleep(100);
    }
    if (!target) throw new Error("Chrome opened no page");
    session = (await send("Target.attachToTarget", { targetId: target.targetId, flatten: true })).sessionId;
    await send("Page.enable");
  };
  // `at` is where this look has got to, for the report of a look that reaches its limit.
  return { send, evaluate, once, attach, close, at: "" };
}

function quit(code) {
  for (const close of [...running]) close();
  process.exit(code);
}
for (const [signal, code] of [["SIGHUP", 129], ["SIGINT", 130], ["SIGTERM", 143]]) process.on(signal, () => quit(code));

// The name of each page's pictures, without the width and theme: a local file by its name, a served page by
// its path, both with the query. Addresses that would share a name get parent folders, then a number.
function shotNames(list) {
  const unique = [...new Set(list)];
  const parts = new Map(unique.map((u) => {
    const url = new URL(u);
    const path = url.protocol === "file:" ? fileURLToPath(url) : url.pathname.replace(/\/$/, "/index");
    const segments = path.split("/").filter(Boolean);
    if (!segments.length) segments.push("index");
    segments.push(segments.pop().replace(/\.html?$/, ""));
    return [u, { segments, query: url.search.slice(1), depth: url.protocol === "file:" ? 1 : segments.length }];
  }));
  const name = (u) => {
    const { segments, query, depth } = parts.get(u);
    let n = segments.slice(-depth).join("-");
    if (query) n += "-" + query.replace(/[^A-Za-z0-9._=&%-]+/g, "-");
    return n.length > 150 ? `${n.slice(0, 140)}-${createHash("sha1").update(u).digest("hex").slice(0, 8)}` : n;
  };
  for (let again = true; again;) {
    again = false;
    const count = new Map();
    for (const u of unique) count.set(name(u), (count.get(name(u)) || 0) + 1);
    for (const u of unique) {
      const p = parts.get(u);
      if (count.get(name(u)) > 1 && p.depth < p.segments.length) { p.depth++; again = true; }
    }
  }
  const names = new Map(), taken = new Set();
  for (const u of unique) {
    let n = name(u);
    for (let k = 2; taken.has(n); k++) n = `${name(u)}-${k}`;
    taken.add(n);
    names.set(u, n);
  }
  return names;
}

// Runs in the page: measures, and the checks that need only the DOM.
const PAGE_LIB = String.raw`(() => {
  const skip = (el) => !!el.closest("[data-check-skip]");
  // checkVisibility is false for what a closed <details> holds, which still has a box of its own.
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    return el.checkVisibility() && r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.opacity !== "0"; };
  const describe = (el) => { let d = el.tagName.toLowerCase();
    if (el.id) d += "#" + el.id;
    if (el.classList.length) d += "." + [...el.classList].slice(0, 3).join(".");
    if (el.type && el.tagName === "INPUT") d += "[type=" + el.type + "]";
    const t = (el.innerText || el.value || el.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ");
    return t ? d + ' "' + t.slice(0, 40) + '"' : d; };
  const CONTROLS = "a[href], button, input:not([type=hidden]), select, textarea, summary, label, [tabindex]:not([tabindex='-1']), [role=button]";
  const lib = { describe };
  lib.controls = () => { const els = [...document.querySelectorAll(CONTROLS)].filter((el) => !skip(el) && visible(el));
    window.__ck_controls = els; return els.length; };
  const outOfFlow = (el) => { for (let e = el; e && e !== document.body; e = e.parentElement) {
    const p = getComputedStyle(e).position; if (p === "absolute" || p === "fixed" || p === "sticky") return true; } return false; };
  const near = (el) => { const r = el.getBoundingClientRect(); return r.bottom > -innerHeight && r.top < 2 * innerHeight; };
  lib.prepare = (i) => { const c = window.__ck_controls[i];
    c.scrollIntoView({ block: "center", inline: "nearest" });
    window.__ck_watch = [...document.body.querySelectorAll("*")].filter((el) => el !== c && !c.contains(el) && !el.contains(c)
      && !skip(el) && !outOfFlow(el) && near(el));
    const r = c.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, what: describe(c) }; };
  lib.snap = () => window.__ck_watch.map((el) => { const r = el.getBoundingClientRect();
    return [r.left + scrollX, r.top + scrollY, r.width, r.height]; });
  lib.rest = () => { window.__ck_last = lib.snap(); };
  lib.still = () => { const b = lib.snap(); const still = !lib.moved(window.__ck_last, b).n;
    if (still) window.__ck_base = b; else window.__ck_last = b;
    return still; };
  lib.since = () => lib.moved(window.__ck_base, lib.snap());
  lib.focus = (i) => { window.__ck_controls[i].focus({ preventScroll: true }); };
  lib.blur = (i) => { window.__ck_controls[i].blur(); };
  lib.moved = (a, b) => { let n = 0, worst = 0, example = "";
    for (let k = 0; k < a.length; k++) { const d = Math.max(...a[k].map((v, j) => Math.abs(v - b[k][j])));
      if (d > 0.5) { n++; if (d > worst) { worst = d; example = describe(window.__ck_watch[k]); } } }
    return { n, worst: Math.round(worst * 10) / 10, example }; };
  const scrollsX = (el) => { for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
    const o = getComputedStyle(e).overflowX; if (o !== "visible") return true; } return false; };
  lib.overflow = () => { const out = []; const vw = document.documentElement.clientWidth;
    const sw = document.scrollingElement.scrollWidth;
    if (sw > vw + 1) out.push({ check: "overflow", what: "page", detail: "scrolls sideways: " + sw + " px wide in a " + vw + " px viewport" });
    for (const el of document.body.querySelectorAll("*")) { if (skip(el) || !visible(el) || scrollsX(el)) continue;
      const r = el.getBoundingClientRect(); if (r.right > vw + 1 && r.left < vw) {
        out.push({ check: "overflow", what: describe(el), detail: "right edge at " + Math.round(r.right) + " px, viewport " + vw + " px" });
        if (out.length > 6) break; } }
    if (out.length === 1) { // text that cannot break spills out of its box: name the deepest such box
      const spill = [...document.body.querySelectorAll("*")].filter((el) => !skip(el) && visible(el)
        && getComputedStyle(el).overflowX === "visible" && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0
        && ![...el.children].some((c) => c.scrollWidth > c.clientWidth + 1 && getComputedStyle(c).overflowX === "visible"));
      for (const el of spill.slice(0, 3)) out.push({ check: "overflow", what: describe(el), detail: "its content is " + el.scrollWidth + " px wide in a " + el.clientWidth + " px box (a word or URL that cannot break)" }); }
    if (out.length === 1) { // the page overflows but no single element sticks out: name the furthest
      const far = [...document.querySelectorAll("*")].filter((el) => !skip(el))
        .map((el) => [el.getBoundingClientRect().right, el]).sort((a, b) => b[0] - a[0]).slice(0, 3);
      for (const [right, el] of far) out.push({ check: "overflow", what: describe(el), detail: "reaches " + Math.round(right) + " px (inside a box that clips or scrolls)" }); }
    return out; };
  const pen = document.createElement("canvas").getContext("2d");
  const ink = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  lib.clipped = () => { const out = [];
    for (const el of document.querySelectorAll("input[placeholder], textarea[placeholder]")) {
      if (skip(el) || !visible(el) || el.value || el.tagName === "TEXTAREA") continue;
      const s = getComputedStyle(el), ph = getComputedStyle(el, "::placeholder");
      pen.font = ph.font || s.font;
      const room = el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
      const need = pen.measureText(el.placeholder).width;
      if (need > room + 1) out.push({ check: "clipped", what: describe(el), detail: "placeholder \"" + el.placeholder.slice(0, 40) + "\" needs " + Math.round(need) + " px, the field shows " + Math.round(room) });
    }
    for (const el of document.body.querySelectorAll("*")) { if (skip(el) || !visible(el)) continue;
      if (["INPUT", "SELECT", "TEXTAREA", "IMG", "VIDEO", "CANVAS", "IFRAME", "svg"].includes(el.tagName)) continue;
      const s = getComputedStyle(el);
      const hidesX = ["hidden", "clip"].includes(s.overflowX), hidesY = ["hidden", "clip"].includes(s.overflowY);
      if (!hidesX && !hidesY) continue;
      if (s.textOverflow === "ellipsis" || s.webkitLineClamp !== "none" && s.webkitLineClamp) continue;
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      const cutX = hidesX && el.scrollWidth > el.clientWidth + 1, cutY = hidesY && el.scrollHeight > el.clientHeight + 1;
      if (cutX || cutY) out.push({ check: "clipped", what: describe(el), detail: "text cut off " + (cutX ? "at the side" : "at the bottom") + " with no ellipsis" });
      if (out.length > 10) break; }
    return out; };
  lib.headings = () => { const hs = [...document.querySelectorAll("h1,h2,h3,h4")].filter((h) => !skip(h) && visible(h))
      .map((h) => ({ level: +h.tagName[1], size: parseFloat(getComputedStyle(h).fontSize), what: describe(h) }));
    const out = []; const seen = new Set();
    for (const lo of hs) for (const hi of hs) if (hi.level < lo.level && lo.size > hi.size + 0.5) {
      const key = hi.level + ">" + lo.level; if (seen.has(key)) continue; seen.add(key);
      out.push({ check: "headings", what: lo.what, detail: "h" + lo.level + " renders at " + lo.size + " px, larger than h" + hi.level + " " + hi.what + " at " + hi.size + " px" }); }
    return out; };
  lib.targets = () => { const out = [];
    const els = document.querySelectorAll("button, select, summary, input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=range]), a.button, [role=button]");
    for (const el of els) { if (skip(el) || !visible(el)) continue; const r = el.getBoundingClientRect();
      if (r.width < 24 || r.height < 24) out.push({ check: "targets", what: describe(el), detail: Math.round(r.width) + " x " + Math.round(r.height) + " px, under 24 x 24" });
      if (out.length > 10) break; }
    for (const el of document.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]):not([type=color]), select, textarea")) {
      if (skip(el) || !visible(el)) continue; const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 16) out.push({ check: "targets", what: describe(el), detail: "text at " + fs + " px: iOS zooms into a field under 16 px" });
      if (out.length > 14) break; }
    return out; };
  const parse = (c) => { let m = c.match(/^rgba?\(([\d.]+),?\s*([\d.]+),?\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\)/);
    if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : +m[4]];
    m = c.match(/^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.]+))?\)/);
    if (m) return [m[1] * 255, m[2] * 255, m[3] * 255, m[4] === undefined ? 1 : +m[4]];
    // Any other colour the browser computes (oklab() from a color-mix, lab(), ...) is read by
    // painting it on a canvas pixel.
    if (!CSS.supports("color", c)) return null;
    ink.clearRect(0, 0, 1, 1); ink.fillStyle = c; ink.fillRect(0, 0, 1, 1);
    const d = ink.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (top, under) => { const a = top[3]; return [0, 1, 2].map((k) => top[k] * a + under[k] * (1 - a)).concat(1); };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const backdrop = (el) => { const layers = []; let opacity = 1;
    for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e);
      opacity *= parseFloat(s.opacity);
      if (s.backgroundImage !== "none") return null;
      const c = parse(s.backgroundColor); if (c === null) return null;
      if (c[3] > 0) { layers.push(c); if (c[3] >= 1) break; } }
    let bg = parse(getComputedStyle(document.documentElement).backgroundColor) || [255, 255, 255, 1];
    if (bg[3] < 1) bg = over(bg, [255, 255, 255, 1]);
    for (const l of layers.reverse()) bg = over(l, bg);
    return { bg, opacity }; };
  lib.contrast = () => { const groups = new Map(); let unknown = 0;
    for (const el of document.body.querySelectorAll("*")) { if (skip(el) || !visible(el) || el.disabled) continue;
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      const s = getComputedStyle(el); const fg = parse(s.color); const b = backdrop(el);
      if (!fg || !b) { unknown++; continue; }
      const text = over([fg[0], fg[1], fg[2], fg[3] * b.opacity], b.bg);
      const size = parseFloat(s.fontSize), bold = parseInt(s.fontWeight) >= 700;
      const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
      const r = ratio(text, b.bg);
      if (r + 0.005 < need) { const key = s.color + "|" + b.opacity.toFixed(2) + "|" + b.bg.map(Math.round).join(",");
        const g = groups.get(key) || { n: 0, r, need, what: describe(el) }; g.n++; groups.set(key, g); } }
    return [...groups.values()].sort((a, b) => a.r - b.r).slice(0, 8).map((g) => ({ check: "contrast", what: g.what,
      detail: "contrast " + g.r.toFixed(2) + ":1, needs " + g.need + ":1" + (g.n > 1 ? " (" + g.n + " elements like it)" : "") })); };
  // The bar of a page: the first nav inside a header or banner, else a nav directly under body.
  lib.nav = () => { const el = [...document.querySelectorAll("header nav, [role=banner] nav, body > nav")].find((e) => !skip(e) && visible(e));
    if (!el) return null; const r = el.getBoundingClientRect();
    return { what: describe(el), box: [r.left, r.top + scrollY, r.width, r.height].map((v) => Math.round(v * 2) / 2) }; };
  lib.fill = (i) => getComputedStyle(window.__ck_controls[i]).backgroundColor;
  // A hover that paints a background must show against what is behind the control. A hover that
  // takes a background away, or leaves it as it was, is not a tint.
  lib.tint = (i, rest) => { const el = window.__ck_controls[i]; const now = getComputedStyle(el).backgroundColor;
    if (now === rest) return null; const c = parse(now); if (!c || c[3] === 0) return null;
    const b = el.parentElement && backdrop(el.parentElement); if (!b) return null;
    const r = ratio(over(c, b.bg), b.bg);
    return r + 0.005 < 1.15 ? { check: "tints", what: describe(el), detail: "hover background " + now + " is " + r.toFixed(2) + ":1 against the colour behind it, needs 1.15:1" } : null; };
  window.__ck = lib;
})()`;

async function load({ send, evaluate, once }, url, width, scheme) {
  await send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: width < 600 ? 2 : 1, mobile: width < 600 });
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme },
    { name: "prefers-reduced-motion", value: "reduce" }] });
  const loaded = once("Page.loadEventFired");
  const nav = await send("Page.navigate", { url });
  if (nav.errorText) throw new Error(`could not load ${url}: ${nav.errorText}`);
  // The same address with a "#" is a move within the page: no load event, and the last look's state stays.
  if (!nav.loaderId) await send("Page.reload");
  await Promise.race([loaded, sleep(15000)]);
  const type = await evaluate("document.contentType");
  if (!/html/.test(type)) throw new Error(`${url} answered ${type}, not an HTML page`);
  await evaluate("document.fonts.ready.then(() => true)");
  await evaluate(`(() => { const s = document.createElement("style"); s.setAttribute("data-check-skip", "");
    s.textContent = "*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; }";
    document.head.appendChild(s); })()`);
  await sleep(150);
  await evaluate(PAGE_LIB);
}

// The wait is timed here: a timer in the page fires late while the renderer idles.
async function settle({ evaluate }) {
  await evaluate("__ck.rest()");
  for (let t = 0; t < 10; t++) {
    await sleep(100);
    if (await evaluate("__ck.still()")) return true;
  }
  return false;
}

async function moves(tab) {
  const { send, evaluate } = tab;
  const out = [];
  const n = await evaluate("__ck.controls()");
  const limit = Math.min(n, 250);
  let unsettled = 0;
  const away = () => send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
  for (let i = 0; i < limit; i++) {
    tab.at = `at control ${i + 1} of ${n} (${tab.scheme}, moves)`;
    const c = await evaluate(`__ck.prepare(${i})`);
    await away();
    if (!(await settle(tab))) { unsettled++; continue; }
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: c.x, y: c.y });
    // A move counts only when it undoes itself once the state ends; one that stays was the
    // page moving on its own (rendering on scroll, late content), not the hover.
    const hovered = await evaluate("__ck.since()");
    await away();
    if (hovered.n && (await evaluate("__ck.since()")).n) { unsettled++; continue; }
    await evaluate(`__ck.focus(${i})`);
    const focused = await evaluate("__ck.since()");
    await evaluate(`__ck.blur(${i})`);
    if (focused.n && (await evaluate("__ck.since()")).n) { unsettled++; continue; }
    for (const [state, m] of [["hover", hovered], ["focus", focused]]) {
      if (m.n) out.push({ check: "moves", what: c.what, detail: `${state} moves ${m.n} other element${m.n > 1 ? "s" : ""} by up to ${m.worst} px (e.g. ${m.example})` });
    }
  }
  if (unsettled) out.push({ check: "note", what: "page", detail: `${unsettled} control${unsettled > 1 ? "s" : ""} not hovered: the page kept moving on its own (late images, rendering on scroll, animation)` });
  if (n > limit) out.push({ check: "note", what: "page", detail: `only the first ${limit} of ${n} controls were hovered` });
  return out;
}

async function tints(tab) {
  const { send, evaluate } = tab;
  const out = [];
  const n = Math.min(await evaluate("__ck.controls()"), 250);
  const away = () => send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
  for (let i = 0; i < n; i++) {
    tab.at = `at control ${i + 1} of ${n} (${tab.scheme}, tints)`;
    const c = await evaluate(`__ck.prepare(${i})`);
    await away();
    const rest = await evaluate(`__ck.fill(${i})`);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: c.x, y: c.y });
    const found = await evaluate(`__ck.tint(${i}, ${JSON.stringify(rest)})`);
    if (found) out.push(found);
  }
  await away();
  return out;
}

// One page at one width, in both themes.
async function look(tab, url, width, lines) {
  const { send, evaluate } = tab;
  const found = [];
  for (const scheme of ["dark", "light"]) {
    tab.scheme = scheme;
    tab.at = `while loading (${scheme})`;
    await load(tab, url, width, scheme);
    tab.at = `while checking (${scheme})`;
    if (opt.only.includes("contrast")) found.push(...(await evaluate("__ck.contrast()")).map((f) => ({ ...f, detail: `${scheme}: ${f.detail}` })));
    if (opt.only.includes("tints")) found.push(...(await tints(tab)).map((f) => ({ ...f, detail: `${scheme}: ${f.detail}` })));
    if (opt.shots) {
      tab.at = `while taking the picture (${scheme})`;
      mkdirSync(opt.shots, { recursive: true });
      // The tint check scrolls controls into view; a sticky element (the contents column) is drawn where
      // the scroll left it, so the shot starts from the top as a reader's first view does. The same check
      // scrolls a wide table sideways to reach its last sortable header, so every scrolled box goes back too.
      await evaluate("window.scrollTo(0, 0); for (const el of document.querySelectorAll('*')) { if (el.scrollLeft || el.scrollTop) el.scrollTo(0, 0); }");
      const { cssContentSize } = await send("Page.getLayoutMetrics");
      const full = Math.ceil(cssContentSize.height);
      const h = Math.min(full, 6000);
      const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: h, scale: 1 } });
      const file = join(opt.shots, `${names.get(url)}-${width}-${scheme}.png`);
      writeFileSync(file, Buffer.from(shot.data, "base64"));
      if (!opt.json) lines.push(`shot ${file}${h < full ? ` (the top ${h} of ${full} px; the rest is not in the shot)` : ""}`);
    }
    if (scheme === "light") continue;
    tab.at = `while checking (${scheme})`;
    for (const check of ["overflow", "clipped", "headings"]) if (opt.only.includes(check)) found.push(...await evaluate(`__ck.${check}()`));
    // Compared with the first page's bar once every look is in.
    if (opt.only.includes("nav")) found.push({ check: "bar", bar: await evaluate("__ck.nav()") });
    if (width < 600 && opt.only.includes("targets")) found.push(...await evaluate("__ck.targets()"));
    if (opt.only.includes("moves")) found.push(...await moves(tab));
  }
  return found;
}

const names = shotNames(urls);
const looks = urls.flatMap((url) => opt.widths.map((width) => ({ url, width, lines: [], found: null, gaveUp: false })));
let next = 0, printed = 0;
async function worker() {
  let tab;
  while (next < looks.length) {
    const job = looks[next++];
    let timer;
    try {
      const limit = new Promise((_, fail) => { timer = setTimeout(() => { job.gaveUp = true; fail(new Error("limit")); }, opt.limit * 1000); });
      const run = async () => {
        if (!tab) { tab = await launch(); tab.at = "while starting Chrome"; await tab.attach(); }
        return look(tab, job.url, job.width, job.lines);
      };
      job.found = await Promise.race([run(), limit]);
    } catch (err) {
      if (!job.gaveUp) { console.error(`check-page: ${job.url} at ${job.width} px: ${err.message}`); quit(2); }
      job.found = [{ check: "limit", what: "page", detail: `gave up on ${job.url} at ${job.width} px after ${opt.limit} s, ${tab?.at || "while starting Chrome"}` }];
      tab?.close();
      tab = undefined;
    }
    clearTimeout(timer);
    // Picture lines come out in the order the pages were given, whichever look ends first.
    for (; printed < looks.length && looks[printed].found; printed++) for (const line of looks[printed].lines) console.log(line);
  }
  tab?.close();
}
await Promise.all(Array.from({ length: Math.min(JOBS, looks.length) }, worker));

const report = [];
const firstNav = new Map(); // width -> the first page's bar, which the others are compared with
let failed = false;
for (const { url, width, found } of looks) {
  const all = found.flatMap((f) => {
    if (f.check !== "bar") return [f];
    const bar = f.bar;
    if (!bar) return [{ check: "note", what: "page", detail: "nav: this page has no navigation bar (a nav inside a header, or directly under body)" }];
    if (!firstNav.has(width)) { firstNav.set(width, bar); return []; }
    const was = firstNav.get(width);
    const d = Math.max(...bar.box.map((v, j) => Math.abs(v - was.box[j])));
    return d > 1 ? [{ check: "nav", what: bar.what, detail: `bar at ${bar.box.join(", ")} (x, y, width, height); the first page's is at ${was.box.join(", ")}: one bar, in one place, on every page` }] : [];
  });
  const notes = all.filter((f) => f.check === "note");
  const findings = all.filter((f) => f.check !== "note");
  report.push({ url, width, findings, notes });
  if (findings.length) failed = true;
}
if (opt.json) console.log(JSON.stringify(report, null, 2));
else for (const r of report) {
  console.log(`${r.findings.length ? "FAIL" : "ok  "} ${r.url} at ${r.width} px${r.findings.length ? `: ${r.findings.length} finding${r.findings.length > 1 ? "s" : ""}` : ""}`);
  for (const f of r.findings) console.log(`  ${f.check.padEnd(8)} ${f.what}: ${f.detail}`);
  for (const f of r.notes) console.log(`  note     ${f.detail}`);
}
// Written out before the exit: a long report on a pipe is otherwise cut.
process.stdout.write("", () => quit(looks.some((l) => l.gaveUp) ? 2 : failed ? 1 : 0));
