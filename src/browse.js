/* The left side of a list-and-detail app: every item, in folding groups, with a filter, a choice of
   grouping and order, one selection and keys to walk it. The app draws the other side from the
   selection, so its views change what is shown and the list and its actions stay. Styles:
   styles/browse.css, whose class it puts on the list. Loaded as a plain script; it defines window.wsBrowse.

   wsBrowse({
     list,                 element the groups are drawn in; it scrolls on its own
     filter, groupBy,      an <input> and a <select> the app places; sortBy is an optional <select>
     store,                localStorage key for the grouping, the order and the folds; none: forgotten
     field,                name of an item in a selection and in data-<field> on its row ("item")
     items(),              every item
     key(item), label(item), words(item),   id, row text, and what the filter reads (default label)
     note(item, group),    text beside the label, or ""
     groupings,            [{id, name, groups(items) -> [{key, name, items, pinned, open}]}]
     sorts,                [{id, name, compare(a, b)}] over groups; pinned groups stay first
     empty, unmatched,     what an empty list says
     onSelect(selection, from)
   })

   A selection is {<field>: id}, {group: key, mode: grouping id}, anything else the app selects for
   its own things, or null. A group's triangle folds it; its name selects it. */
(function () {
  "use strict";

  window.wsBrowse = function (options) {
    var list = options.list, filter = options.filter, groupBy = options.groupBy, sortBy = options.sortBy;
    var field = options.field || "item", words = options.words || options.label;
    var kept = {};
    try { if (options.store) kept = JSON.parse(localStorage.getItem(options.store)) || {}; } catch (error) { /* forgotten */ }
    var folds = kept.folds || {};
    list.classList.add("ws-browse");
    var browse = { selection: null, mode: kept.group, sort: kept.sort };

    function save() {
      if (!options.store) return;
      try { localStorage.setItem(options.store, JSON.stringify({ group: browse.mode, sort: browse.sort, folds: folds })); } catch (error) { /* forgotten */ }
    }
    function make(tag, text, className) {
      var node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== null && text !== undefined) node.textContent = text;
      return node;
    }
    function button(text, className) { var node = make("button", text, className); node.type = "button"; return node; }
    function grouping() { return options.groupings.filter(function (g) { return g.id === browse.mode; })[0] || options.groupings[0]; }
    function sorting() { return (options.sorts || []).filter(function (s) { return s.id === browse.sort; })[0] || (options.sorts || [])[0]; }

    function choose(select, entries, prefix) {
      if (!select) return;
      select.replaceChildren.apply(select, entries.map(function (e) { var o = make("option", prefix + e.name); o.value = e.id; return o; }));
    }

    browse.groups = function (items) {
      var out = grouping().groups(items || options.items()), by = sorting();
      if (by) out.sort(function (a, b) { return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (a.pinned ? 0 : by.compare(a, b)); });
      return out;
    };
    browse.group = function (key) { return browse.groups().filter(function (g) { return g.key === key; })[0] || null; };

    // A fold is remembered per grouping; a group starts closed unless it says `open`.
    function isOpen(group) { var was = folds[grouping().id + " " + group.key]; return was === undefined ? !!group.open : was; }
    function setOpen(group, open) { folds[grouping().id + " " + group.key] = open; save(); }

    function headOf(key) { return [].filter.call(list.querySelectorAll(".fold"), function (n) { return n.getAttribute("data-group") === key; })[0] || null; }
    function rowOf(id) { return [].filter.call(list.querySelectorAll(".row"), function (n) { return n.getAttribute("data-" + field) === id; })[0] || null; }

    function mark() {
      var sel = browse.selection || {};
      [].forEach.call(list.querySelectorAll(".fold, .row"), function (node) {
        var on = node.classList.contains("fold") ? sel.group !== undefined && node.getAttribute("data-group") === sel.group
          : sel[field] !== undefined && node.getAttribute("data-" + field) === sel[field];
        if (on) node.setAttribute("aria-current", "true"); else node.removeAttribute("aria-current");
      });
    }

    browse.render = function () {
      var typed = filter.value.trim().toLocaleLowerCase(), scroll = list.scrollTop, all = options.items();
      if (typed) all = all.filter(function (item) { return words(item).toLocaleLowerCase().indexOf(typed) >= 0; });
      var nodes = [];
      browse.groups(all).forEach(function (group) {
        if (typed && !group.items.length) return;
        var open = !!typed || isOpen(group), line = make("div", null, "grouphead"), twist = button(null, "twist"), head = button(group.name, "fold");
        twist.setAttribute("aria-label", (open ? "Fold " : "Unfold ") + group.name);
        twist.setAttribute("aria-expanded", String(open));
        twist.tabIndex = -1;
        head.setAttribute("data-group", group.key);
        head.appendChild(make("span", String(group.items.length), "count"));
        twist.addEventListener("click", function () { fold(group, !isOpen(group), false); });
        head.addEventListener("click", function () { browse.select({ group: group.key, mode: grouping().id }, "list"); });
        line.appendChild(twist);
        line.appendChild(head);
        nodes.push(line);
        if (open) group.items.forEach(function (item) {
          var row = button(options.label(item), "row"), note = options.note ? options.note(item, group) : "";
          row.setAttribute("data-" + field, options.key(item));
          row.setAttribute("data-in", group.key);
          row.title = options.label(item) + (note ? " (" + note + ")" : "");
          if (note) row.appendChild(make("span", note, "why"));
          row.addEventListener("click", function () { var sel = {}; sel[field] = options.key(item); browse.select(sel, "list"); });
          nodes.push(row);
        });
      });
      if (!nodes.length) nodes.push(make("p", typed ? options.unmatched || "Nothing holds those words" : options.empty || "Nothing here", "empty"));
      list.replaceChildren.apply(list, nodes);
      list.scrollTop = scroll;
      mark();
    };

    function fold(group, open, focus) {
      setOpen(group, open);
      browse.render();
      var head = focus && headOf(group.key);
      if (head) head.focus();
    }

    // `from` is "list" for a press in the list; any other caller has the selected thing shown.
    browse.select = function (selection, from) {
      browse.selection = selection || null;
      if (selection && selection[field] !== undefined && from !== "list") browse.reveal(selection[field]); else mark();
      if (options.onSelect) options.onSelect(browse.selection, from);
    };

    // Opens a group that holds the item, unless one is open already, and scrolls to it.
    browse.reveal = function (id) {
      var holds = browse.groups().filter(function (g) { return g.items.some(function (item) { return options.key(item) === id; }); });
      if (!holds.length) return;
      if (!holds.some(isOpen)) { setOpen(holds[holds.length - 1], true); browse.render(); }
      mark();
      var row = rowOf(id);
      if (row) row.scrollIntoView({ block: "nearest" });
    };

    function walk(by) {
      var rows = [].slice.call(list.querySelectorAll(".fold, .row"));
      var at = rows.indexOf(document.activeElement);
      if (at < 0) at = rows.indexOf(list.querySelector("[aria-current]"));
      var next = rows[at < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, at + by))];
      if (!next) return;
      // The same item can stand in two groups, so the walk keeps its place by position.
      var index = rows.indexOf(next);
      next.click();
      var again = list.querySelectorAll(".fold, .row")[index];
      if (again) { again.focus(); again.scrollIntoView({ block: "nearest" }); }
    }

    // Keys: up and down (or k and j) walk, left and right fold, / goes to the filter. True when taken.
    browse.onKey = function (event) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return false;
      var at = document.activeElement, inList = list.contains(at);
      if (at && /^(INPUT|SELECT|TEXTAREA)$/.test(at.tagName)) return false;
      var key = event.key, done = true;
      if (key === "/") filter.focus();
      else if (key === "j" || (inList && key === "ArrowDown")) walk(1);
      else if (key === "k" || (inList && key === "ArrowUp")) walk(-1);
      else if (inList && (key === "ArrowLeft" || key === "ArrowRight")) {
        var group = browse.group(at.getAttribute("data-group") || at.getAttribute("data-in"));
        if (group) fold(group, key === "ArrowRight", true);
      } else done = false;
      if (done) event.preventDefault();
      return done;
    };

    choose(groupBy, options.groupings, "Group by ");
    browse.mode = grouping().id;
    groupBy.value = browse.mode;
    if (sortBy && options.sorts) {
      choose(sortBy, options.sorts, "");
      browse.sort = sorting().id;
      sortBy.value = browse.sort;
      sortBy.addEventListener("change", function () { browse.sort = sortBy.value; save(); browse.render(); });
    }
    groupBy.addEventListener("change", function () {
      browse.mode = groupBy.value;
      save();
      browse.render();
      var sel = browse.selection;
      if (sel && sel[field] !== undefined) browse.reveal(sel[field]);
      else if (sel && sel.group !== undefined && sel.mode !== browse.mode) browse.select(null, "grouping");
      if (options.onGrouping) options.onGrouping(browse.mode);
    });
    filter.addEventListener("input", function () { browse.render(); });
    filter.addEventListener("keydown", function (event) {
      if (event.key !== "Enter") return;
      var row = list.querySelector(".row");
      if (row) row.click();
    });
    return browse;
  };
})();
