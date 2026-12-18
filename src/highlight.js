/* Code highlighting. A <pre><code class="language-NAME"> block is coloured in place; nothing is
   fetched. NAME is python, typescript or ts, tsx, javascript or js, jsx, sql, json, bash or sh,
   yaml or yml, or diff. A block with no language-* class is left alone, and a page with no such
   block does no work and adds no style. The block's text never changes (only spans are added around
   it), so the Copy button and a text search see what was written.

   A diff block (class language-diff) is read as a unified diff, the output of git diff or a
   pasted hunk. Each line becomes one band: added lines green, removed red, context muted, file
   headers (diff, index, ---, +++) and hunk headers (@@) set apart. The +, - or space that opens
   a line stays in the text. The code inside a line is coloured by the language of the file the
   diff names in its header (its extension), else by a second class on the block
   (class="language-diff language-python"), else not at all. The old and the new side of a hunk are
   followed apart, so a string or comment that runs over several lines stays one.

   Colours are the page's tone tokens (--ws-tone-N), so both themes and every palette follow.
   Not a parser: a line it cannot read is left plain. A Vite site imports it:
   import "<web-shared>/src/highlight.js". */
(function () {
  if (window.wsHighlight) return;
  window.wsHighlight = true;

  function words(list) { return "\\b(?:" + list.split(" ").join("|") + ")\\b"; }
  var NUMBER = "\\b0[xX][\\da-fA-F_]+\\b|\\b\\d[\\d_]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?\\b";
  var DQ = '"(?:[^"\\\\]|\\\\.)*(?:"|$)';
  var SQ = "'(?:[^'\\\\]|\\\\.)*(?:'|$)";

  /* A rule is [class, source] or, for text that can run over several lines, [class, source, close]:
     the match opens the token and it lasts through the first match of close. Sources hold no
     capturing group. The class letters: k keyword, s string, c comment, n number, f function name,
     t type or class name, l literal (true, null), m meta (decorator, variable, parameter),
     p property or key, g markup tag. */
  var JS_KEYWORDS = words("break case catch class const continue debugger default delete do else enum export " +
    "extends finally for from function if implements import in instanceof interface let new package " +
    "private protected public readonly return static super switch this throw try typeof var void while " +
    "with yield async await as satisfies namespace declare abstract keyof infer");
  var JS = [
    ["c", "//.*"],
    ["c", "/\\*", "\\*/"],
    ["s", "`", "`"],
    ["s", DQ],
    ["s", SQ],
    ["k", JS_KEYWORDS],
    ["k", "\\btype(?=\\s+[A-Za-z_$])"],
    ["l", words("true false null undefined NaN Infinity")],
    ["t", words("string number boolean unknown any never object bigint symbol")],
    ["n", NUMBER],
    ["f", "[A-Za-z_$][\\w$]*(?=\\()"],
    ["t", "\\b[A-Z][\\w$]*\\b"]
  ];
  var JSX = [["g", "(?<![\\w)\\]])</?(?=[A-Za-z])[\\w.]*"]];
  var PY = [
    ["c", "#.*"],
    ["s", "[rRbBfFuU]{0,2}\"\"\"", "\"\"\""],
    ["s", "[rRbBfFuU]{0,2}'''", "'''"],
    ["s", "[rRbBfFuU]{0,2}" + DQ],
    ["s", "[rRbBfFuU]{0,2}" + SQ],
    ["m", "@[A-Za-z_][\\w.]*"],
    ["k", words("and as assert async await break class continue def del elif else except finally for from " +
      "global if import in is lambda nonlocal not or pass raise return try while with yield match case")],
    ["l", words("True False None")],
    ["t", words("int str float bool bytes list dict set tuple object")],
    ["n", NUMBER],
    ["f", "[A-Za-z_]\\w*(?=\\()"],
    ["t", "\\b[A-Z][A-Za-z0-9_]*\\b"]
  ];
  var SQL = [
    ["c", "--.*"],
    ["c", "/\\*", "\\*/"],
    ["s", "'(?:[^']|'')*(?:'|$)"],
    ["p", '"[^"]*(?:"|$)'],
    ["m", "\\$\\d+|:[A-Za-z_]\\w*|%\\(\\w+\\)s"],
    ["k", words("select from where and or not in is as on join left right inner outer full cross using group by " +
      "order having limit offset union all distinct insert into values update set delete create alter drop " +
      "table index view schema column add constraint primary key foreign references unique default check " +
      "with recursive case when then else end exists between like ilike asc desc returning begin commit " +
      "rollback grant revoke trigger function replace if cascade over partition filter")],
    ["l", words("null true false")],
    ["t", words("int integer bigint smallint text varchar char numeric decimal real boolean bool timestamp " +
      "timestamptz date time uuid json jsonb serial bigserial bytea")],
    ["n", NUMBER],
    ["f", "[A-Za-z_]\\w*(?=\\()"]
  ];
  var JSON_RULES = [
    ["p", DQ + "(?=\\s*:)"],
    ["s", DQ],
    ["l", words("true false null")],
    ["n", "-?" + NUMBER]
  ];
  var BASH = [
    ["c", "(?<!\\S)#.*"],
    ["s", DQ],
    ["s", "'[^']*(?:'|$)"],
    ["m", "\\$\\{[^}]*\\}|\\$[A-Za-z_]\\w*|\\$[0-9@#?!*$-]"],
    ["k", words("if then else elif fi for while until do done case esac in function select return exit export " +
      "local readonly set unset source alias")],
    ["p", "(?<=\\s)--?[A-Za-z][\\w-]*"],
    ["n", NUMBER]
  ];
  var YAML = [
    ["c", "(?<!\\S)#.*"],
    ["p", "(?:\"[^\"]*\"|'[^']*'|[A-Za-z_][\\w.-]*)(?=\\s*:(?:\\s|$))"],
    ["s", DQ],
    ["s", SQ],
    ["m", "[&*][\\w-]+"],
    ["l", words("true false null yes no") + "|~"],
    ["n", NUMBER]
  ];

  var LANGUAGES = {
    python: { rules: PY }, py: "python",
    typescript: { rules: JS }, ts: "typescript",
    tsx: { rules: JS.concat(JSX) },
    javascript: { rules: JS }, js: "javascript", mjs: "javascript", cjs: "javascript",
    jsx: { rules: JS.concat(JSX) },
    sql: { rules: SQL, flags: "gi" },
    json: { rules: JSON_RULES },
    bash: { rules: BASH }, sh: "bash", shell: "bash", zsh: "bash",
    yaml: { rules: YAML }, yml: "yaml"
  };
  function language(name) {
    var entry = LANGUAGES[String(name || "").toLowerCase()];
    if (typeof entry === "string") entry = LANGUAGES[entry];
    if (!entry) return null;
    if (!entry.matcher) {
      entry.matcher = new RegExp(entry.rules.map(function (rule) { return "(" + rule[1] + ")"; }).join("|"),
        entry.flags || "g");
    }
    return entry;
  }

  function escape(text) {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function span(cls, text) { return text ? '<span class="ws-hl-' + cls + '">' + escape(text) + "</span>" : ""; }

  /* One line of code as HTML. `open` is the multi-line token the previous line left open
     ({cls, close: RegExp}) or null; returns {html, open} for the next line. */
  function line(entry, text, open) {
    var out = "", position = 0;
    function close(cls, closer, from) {
      closer.lastIndex = from;
      var end = closer.exec(text);
      if (!end) { out += span(cls, text.slice(position)); position = text.length; return { cls: cls, close: closer }; }
      out += span(cls, text.slice(position, end.index + end[0].length));
      position = end.index + end[0].length;
      return null;
    }
    if (open) open = close(open.cls, open.close, 0);
    var matcher = entry.matcher, rules = entry.rules;
    while (!open && position < text.length) {
      matcher.lastIndex = position;
      var found = matcher.exec(text);
      if (!found) break;
      if (found[0] === "") { matcher.lastIndex++; continue; }
      var which = 0;
      while (found[which + 1] === undefined) which++;
      out += escape(text.slice(position, found.index));
      position = found.index;
      var rule = rules[which];
      if (rule[2]) {
        var closer = new RegExp(rule[2], "g");
        var after = found.index + found[0].length;
        closer.lastIndex = after;
        var end = closer.exec(text);
        var stop = end ? end.index + end[0].length : text.length;
        out += span(rule[0], text.slice(found.index, stop));
        position = stop;
        if (!end) open = { cls: rule[0], close: closer };
      } else {
        out += span(rule[0], found[0]);
        position = found.index + found[0].length;
      }
    }
    out += escape(text.slice(position));
    return { html: out, open: open };
  }

  function plainBlock(code, entry) {
    var lines = code.textContent.split("\n"), open = null, out = [];
    lines.forEach(function (text) {
      var done = line(entry, text, open);
      open = done.open;
      out.push(done.html);
    });
    code.innerHTML = out.join("\n");
  }

  var EXTENSIONS = {
    py: "python", pyi: "python", ts: "typescript", mts: "typescript", cts: "typescript", tsx: "tsx",
    js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "jsx", sql: "sql", json: "json",
    sh: "bash", bash: "bash", zsh: "bash", yaml: "yaml", yml: "yaml"
  };
  function languageOfPath(path) {
    var match = /\.([A-Za-z0-9]+)$/.exec((path || "").trim().split(/\s/)[0]);
    return match ? EXTENSIONS[match[1].toLowerCase()] || null : null;
  }

  var FILE_HEADER = /^(?:diff |index |--- |\+\+\+ |new file mode|deleted file mode|old mode|new mode|similarity index|rename from|rename to|Binary files )/;
  var HUNK = /^@@+ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

  function diffBlock(code, fallback) {
    var lines = code.textContent.split("\n");
    var endsWithBreak = lines.length > 1 && lines[lines.length - 1] === "";
    if (endsWithBreak) lines.pop();
    var entry = fallback ? language(fallback) : null;
    var oldLeft = 0, newLeft = 0, inHunk = false;
    var oldOpen = null, newOpen = null;
    var out = [];
    lines.forEach(function (text, number) {
      var kind, body = null;
      var lineEnd = number < lines.length - 1 || endsWithBreak ? "\n" : "";
      var hunk = HUNK.exec(text);
      if (hunk) {
        kind = "hunk";
        oldLeft = hunk[2] === undefined ? 1 : +hunk[2];
        newLeft = hunk[4] === undefined ? 1 : +hunk[4];
        inHunk = true;
        oldOpen = newOpen = null;
      } else if (inHunk && (oldLeft > 0 || newLeft > 0) && !/^\\/.test(text)) {
        var mark = text.charAt(0);
        if (mark === "+") { kind = "add"; newLeft--; }
        else if (mark === "-") { kind = "del"; oldLeft--; }
        else { kind = "ctx"; oldLeft--; newLeft--; }
        body = text.slice(1);
      } else if (FILE_HEADER.test(text)) {
        kind = "file";
        inHunk = false;
        var path = /^(?:\+\+\+ b\/|\+\+\+ |--- a\/|--- )(.*)$/.exec(text);
        var named = path && path[1] !== "/dev/null" ? languageOfPath(path[1]) :
          (/^diff --git a\/\S+ b\/(\S+)/.exec(text) ? languageOfPath(/^diff --git a\/\S+ b\/(\S+)/.exec(text)[1]) : null);
        if (named && (!fallback || /^\+\+\+ |^--- |^diff /.test(text))) entry = language(named) || entry;
      } else if (/^\\/.test(text)) {
        kind = "note";
      } else if (inHunk) {
        // a line outside the counts a hunk header gave: a hand-edited diff; read it by its first character
        var first = text.charAt(0);
        kind = first === "+" ? "add" : first === "-" ? "del" : first === " " || text === "" ? "ctx" : "note";
        if (kind !== "note") body = text.slice(1);
      } else {
        kind = "note";
      }
      var html;
      if (body !== null) {
        var marker = text.charAt(0);
        var inner = escape(body);
        if (entry) {
          if (kind === "add") { var added = line(entry, body, newOpen); newOpen = added.open; inner = added.html; }
          else if (kind === "del") { var removed = line(entry, body, oldOpen); oldOpen = removed.open; inner = removed.html; }
          else {
            var oldSide = line(entry, body, oldOpen), newSide = line(entry, body, newOpen);
            oldOpen = oldSide.open; newOpen = newSide.open; inner = newSide.html;
          }
        }
        html = '<span class="ws-dl ws-dl--' + kind + '"><span class="ws-dm">' + escape(marker) + "</span>" + inner + lineEnd + "</span>";
      } else {
        html = '<span class="ws-dl ws-dl--' + kind + '">' + escape(text) + lineEnd + "</span>";
      }
      out.push(html);
    });
    code.innerHTML = out.join("");
    code.classList.add("ws-hl-diff");
  }

  function highlight(code) {
    if (code.hasAttribute("data-ws-highlighted")) return;
    var names = [].filter.call(code.classList, function (name) { return /^language-/.test(name); })
      .map(function (name) { return name.slice(9); });
    if (!names.length) return;
    var text = code.textContent;
    if (names.indexOf("diff") >= 0) {
      var other = names.filter(function (name) { return name !== "diff" && language(name); })[0];
      diffBlock(code, other || null);
    } else {
      var entry = names.map(language).filter(Boolean)[0];
      if (!entry) return;
      plainBlock(code, entry);
    }
    code.setAttribute("data-ws-highlighted", "");
    if (code.textContent !== text) {
      code.textContent = text; // never leave a block whose text differs from what was written
      code.removeAttribute("data-ws-highlighted");
    }
  }

  function ink(n) { return "color-mix(in oklab, var(--ws-tone-" + n + ") 52%, var(--cfg))"; }
  var CSS = [
    "pre > code.ws-hl-diff { display: block; }",
    ".ws-dl { display: block; }",
    // A band reaches the block's edges: the block pads 0.8em, a band takes it back and puts it inside.
    ".ws-hl-diff .ws-dl { margin: 0 -0.8em; padding: 0 0.8em; }",
    // A long line wraps under its code, not under its + or -.
    ".ws-dl--add, .ws-dl--del, .ws-dl--ctx { padding-left: calc(0.8em + 1ch); text-indent: -1ch; }",
    ".ws-dl--add { background: color-mix(in oklab, var(--ws-good) 24%, var(--clight)); }",
    ".ws-dl--del { background: color-mix(in oklab, var(--ws-bad) 24%, var(--clight)); }",
    ".ws-dl--ctx { color: var(--cdark); }",
    ".ws-dl--hunk { color: color-mix(in oklab, var(--cdark) 60%, var(--cfg)); background: color-mix(in oklab, var(--clink) 14%, var(--clight)); }",
    ".ws-dl--file { color: var(--cfg); font-weight: 700; background: color-mix(in oklab, var(--cfg) 12%, var(--clight)); }",
    ".ws-dl--note { color: var(--cdark); font-style: italic; }",
    // The tone colours are measured on the page; a band tints what sits under them, so each is pulled
    // toward the text colour until it reads on the tinted band as well.
    ".ws-dl--add .ws-dm { color: color-mix(in oklab, var(--ws-good) 55%, var(--cfg)); font-weight: 700; }",
    ".ws-dl--del .ws-dm { color: color-mix(in oklab, var(--ws-bad) 55%, var(--cfg)); font-weight: 700; }",
    ".ws-hl-k { color: " + ink("5") + "; }",
    ".ws-hl-s { color: " + ink("4") + "; }",
    ".ws-hl-c { color: color-mix(in oklab, var(--cdark) 70%, var(--cfg)); font-style: italic; }",
    ".ws-hl-n, .ws-hl-f, .ws-hl-p { color: " + ink("3") + "; }",
    ".ws-hl-t { color: " + ink("7") + "; }",
    ".ws-hl-l, .ws-hl-m { color: " + ink("6") + "; }",
    ".ws-hl-g { color: " + ink("1") + "; }"
  ].join("\n");

  function start() {
    var blocks = [].slice.call(document.querySelectorAll('pre > code[class*="language-"]'));
    if (!blocks.length) return;
    var style = document.createElement("style");
    style.setAttribute("data-ws", "highlight");
    style.textContent = CSS;
    document.head.appendChild(style);
    blocks.forEach(highlight);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
