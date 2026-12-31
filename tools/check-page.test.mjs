// node --test tools/check-page.test.mjs  (needs Chrome; CHROME=<binary> to choose one)
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
function check(page) {
  try {
    return { code: 0, report: JSON.parse(execFileSync("node", [join(here, "check-page.mjs"), "--json", join(here, "fixtures", page)], { encoding: "utf8" })) };
  } catch (err) {
    return { code: err.status, report: err.stdout ? JSON.parse(err.stdout) : null, stderr: String(err.stderr) };
  }
}

test("a page with every mistake fails each check", () => {
  const { code, report } = check("bad.html");
  assert.equal(code, 1);
  const narrow = report.find((r) => r.width === 375).findings;
  const kinds = new Set(narrow.map((f) => f.check));
  for (const k of ["moves", "overflow", "clipped", "headings", "targets", "contrast", "tints"]) assert.ok(kinds.has(k), `no ${k} finding`);
  assert.ok(narrow.some((f) => f.check === "tints" && /Pale hover/.test(f.what) && /^light: .* 1\.0\d:1/.test(f.detail)));
  assert.ok(narrow.some((f) => f.check === "moves" && /hover/.test(f.detail) && /Hover me/.test(f.what)));
  assert.ok(narrow.some((f) => f.check === "moves" && /focus/.test(f.detail)));
  assert.ok(narrow.some((f) => f.check === "clipped" && /placeholder/.test(f.detail)));
  assert.ok(narrow.some((f) => f.check === "clipped" && /div\.cut/.test(f.what)));
});

test("a page with none passes at both widths", () => {
  const { code, report, stderr } = check("good.html");
  assert.equal(code, 0, JSON.stringify(report ?? stderr));
  assert.deepEqual(report.map((r) => r.width), [375, 1280]);
});

test("an address with a # is loaded afresh for each look, without waiting for a load that never comes", () => {
  const url = `file://${join(here, "fixtures", "good.html")}#part`;
  const start = Date.now();
  execFileSync("node", [join(here, "check-page.mjs"), "--json", url], { encoding: "utf8" });
  assert.ok(Date.now() - start < 14000, `took ${Date.now() - start} ms`);
});

test("a page that is not HTML cannot be checked", () => {
  const { code } = check("../check-page.mjs");
  assert.equal(code, 2);
});

function checkNav(...pages) {
  try {
    return { code: 0, report: JSON.parse(execFileSync("node", [join(here, "check-page.mjs"), "--json", "--only", "nav", ...pages.map((p) => join(here, "fixtures", p))], { encoding: "utf8" })) };
  } catch (err) {
    return { code: err.status, report: err.stdout ? JSON.parse(err.stdout) : null, stderr: String(err.stderr) };
  }
}

test("pages whose navigation bar sits in the same place pass the nav check", () => {
  const { code, report, stderr } = checkNav("nav-a.html", "nav-b.html");
  assert.equal(code, 0, JSON.stringify(report ?? stderr));
});

test("a page whose navigation bar differs from the first page's fails the nav check", () => {
  const { code, report } = checkNav("nav-a.html", "nav-c.html");
  assert.equal(code, 1);
  assert.ok(report.every((r) => r.url.endsWith("nav-c.html") ? r.findings.some((f) => f.check === "nav") : r.findings.length === 0));
});

test("the nav check is not part of a default run", () => {
  const out = execFileSync("node", [join(here, "check-page.mjs"), "--json", join(here, "fixtures", "nav-a.html"), join(here, "fixtures", "nav-c.html")], { encoding: "utf8" });
  assert.ok(JSON.parse(out).every((r) => r.findings.length === 0));
});

// A temporary folder of pages: { "a/index.html": body, ... }.
function pages(t, files) {
  const dir = mkdtempSync(join(tmpdir(), "check-page-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), `<!doctype html><meta charset="utf-8"><title>t</title>${body}`);
  }
  return dir;
}
const script = join(here, "check-page.mjs");

test("pictures are named by the file or the path, with the query, and never overwrite each other", (t) => {
  const dir = pages(t, { "a/index.html": "<p>a</p>", "b/index.html": "<p>b</p>", "list.html": "<p>list</p>" });
  const list = `file://${join(dir, "list.html")}`;
  const shots = join(dir, "shots");
  execFileSync("node", [script, "--widths", "375", "--shots", shots, `${list}?page=1`, `${list}?page=2`,
    join(dir, "a/index.html"), join(dir, "b/index.html")], { encoding: "utf8" });
  assert.deepEqual(readdirSync(shots).filter((f) => f.endsWith("-dark.png")).sort(),
    ["a-index-375-dark.png", "b-index-375-dark.png", "list-page=1-375-dark.png", "list-page=2-375-dark.png"]);
});

test("what a closed <details> holds is not measured, and what an open one holds is", (t) => {
  const inner = `<summary style="min-height:32px">More</summary><input style="width:40px;font-size:16px" placeholder="a placeholder far wider than its field">`;
  const dir = pages(t, { "closed.html": `<details>${inner}</details>`, "open.html": `<details open>${inner}</details>` });
  const out = (name) => {
    try { return execFileSync("node", [script, "--json", "--only", "clipped", "--widths", "375", join(dir, name)], { encoding: "utf8" }); }
    catch (err) { return err.stdout; }
  };
  assert.deepEqual(JSON.parse(out("closed.html"))[0].findings, []);
  assert.equal(JSON.parse(out("open.html"))[0].findings[0].check, "clipped");
});

test("a look that reaches the limit is a failure that says where it stopped", () => {
  try {
    execFileSync("node", [script, "--limit", "0.05", "--widths", "375", join(here, "fixtures", "good.html")], { encoding: "utf8" });
    assert.fail("passed");
  } catch (err) {
    assert.equal(err.status, 2);
    assert.match(err.stdout, /^FAIL .*\n  limit    page: gave up on .*good\.html at 375 px after 0\.05 s, (while|at control) /);
  }
});

test("Chrome ends when the checker is killed outright", async (t) => {
  const dir = pages(t, { "slow.html": "<button>b</button>".repeat(200) });
  const chromes = () => {
    try { return execFileSync("pgrep", ["-f", `user-data-dir=${dir}`], { encoding: "utf8" }).trim().split("\n"); }
    catch { return []; }
  };
  const until = async (done) => {
    for (let i = 0; i < 200 && !done(); i++) await new Promise((r) => setTimeout(r, 100));
    return done();
  };
  const child = spawn("node", [script, "--widths", "375", join(dir, "slow.html")], { env: { ...process.env, TMPDIR: dir }, stdio: "ignore" });
  assert.ok(await until(() => chromes().length > 0), "Chrome did not start");
  child.kill("SIGKILL");
  assert.ok(await until(() => chromes().length === 0), `still running: ${chromes()}`);
});
