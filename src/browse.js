/* The left side of a list-and-detail app: every item, in folding groups, with a filter, a choice of
   grouping and order, one selection and keys to walk it. The app draws the other side from the
   selection, so its views change what is shown and the list and its actions stay. Styles:
   styles/browse.css, whose class it puts on the list. Loaded as a plain script; it defines window.wsBrowse.

   wsBrowse({
     list,                 element the groups are drawn in; it scrolls on its own
     groupBy, filter,      a <select> and an <input> the app places; sortBy is an optional <select>.
                           A <select> with options of its own keeps them; an empty one is filled
     store,                localStorage key for the grouping, the order and the folds, or {read() ->
                           {group, sort, folds}, write(state, what changed)}; none: forgotten
     field,                name of an item in a selection and in data-<field> on its row ("item")
     items(),              every item
     key(item), label(item), words(item),   id, row text, and what the filter reads (default label)
     match(items, typed),  the items a filter keeps, in place of looking for the words as typed
     openMatches,          false: typing leaves the folds as they are; else it opens every group
     note(item, group),    text beside the label, or ""
     groupings,            [{id, name, groups(items) -> [{key, name, items, count, pinned, last, open, parts}]}];
                           a group with no name has no heading and is always open. A group with `parts`, a list
                           of groups of its own, shows their headings and rows inside it; `items` still holds all
                           of them. A part starts open unless it says `open: false`; its key is its own in the grouping
     sorts,                [{id, name, compare(a, b)}] over groups; pinned groups stay first, last ones last
     empty, unmatched,     what an empty list says: text, or a function that returns an element
     redraw(),             what a fold, a typed word, a grouping or an order runs, for an app that
                           paints more with the list; it calls render(). Default: render()
     onSelect(selection, from)
   })

   An app with a look of its own draws the parts, and the list keeps their behaviour:
     drawRow(item, group, id)    a row; the app calls pick(id) on a press
     drawHead(group, open)       a heading; the element in it with data-group selects the group
     drawRows(group)             the element that holds a group's rows
     groupClass, currentClass    a class on each group (and "folded" on a closed one), and on the selected row
     oneRow         true: an item that stands in two groups is marked only where it was picked
     walkGroups     false: the walk goes from row to row and skips the headings
     twistTab       true: Tab stops at the triangles
     nextHead       true: the heading below the last one in sight waits at the list's foot

   A selection is {<field>: id}, {group: key, mode: grouping id}, anything else the app selects for
   its own things, or null. A group's triangle folds it; its name selects it. `cursor` is the id of the
   picked row: the group and the item, so a redraw keeps it in place. `rows` lists the rows in sight,
   {id, base, node, item, group}, and `drawn` the groups. */
(function () {
  "use strict";

  window.wsBrowse = function (options) {
    var list = options.list, filter = options.filter, groupBy = options.groupBy, sortBy = options.sortBy;
    var field = options.field || "item", words = options.words || options.label;
    var store = options.store && options.store.read ? options.store : !options.store ? null : {
      read: function () { return JSON.parse(localStorage.getItem(options.store)); },
      write: function (state) { localStorage.setItem(options.store, JSON.stringify(state)); }
    };
    var kept = {};
    try { if (store) kept = store.read() || {}; } catch (error) { /* forgotten */ }
    var folds = kept.folds || {};
    list.classList.add("ws-browse");
    var browse = { selection: null, cursor: null, mode: kept.group, sort: kept.sort, rows: [], drawn: [] };
    var stops = [];   // the headings and rows in sight, in order: {node, group} or a row

    function save(what) {
      if (!store) return;
      try { store.write({ group: browse.mode, sort: browse.sort, folds: folds }, what); } catch (error) { /* forgotten */ }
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
    function redraw() { (options.redraw || browse.render)(); }
    function countOf(group) { return String(group.count === undefined ? group.items.length : group.count); }

    function choose(select, entries, prefix) {
      if (!select || select.options.length) return;
      select.replaceChildren.apply(select, entries.map(function (e) { var o = make("option", prefix + e.name); o.value = e.id; return o; }));
    }

    function rank(group) { return group.pinned ? 0 : group.last ? 2 : 1; }
    browse.groups = function (items) {
      var out = grouping().groups(items || options.items()), by = sorting();
      if (by) out.sort(function (a, b) { return rank(a) - rank(b) || (a.pinned ? 0 : by.compare(a, b)); });
      return out;
    };
    // A group or a part of one.
    browse.group = function (key) {
      var all = browse.groups().reduce(function (out, g) { return out.concat(g, g.parts || []); }, []);
      return all.filter(function (g) { return g.key === key; })[0] || null;
    };

    // A fold is remembered per grouping; a group starts closed unless it says `open`.
    function isOpen(group) {
      var was = folds[grouping().id + " " + group.key];
      return !group.name || (was === undefined ? !!group.open : was);
    }
    function setOpen(group, open) { folds[grouping().id + " " + group.key] = open; save("folds"); }

    function partOf(part) { return part.open === undefined ? Object.assign({}, part, { open: true }) : part; }

    function first(things, test) { return things.filter(test)[0] || null; }
    function stopOfGroup(key) { return first(stops, function (s) { return !s.id && s.group.key === key; }); }
    function rowAt(id) { return first(browse.rows, function (r) { return r.id === id; }); }
    function rowOf(key) { return first(browse.rows, function (r) { return options.key(r.item) === key; }); }
    function picked() { return rowAt(browse.cursor) || (browse.selection && browse.selection[field] !== undefined ? rowOf(browse.selection[field]) : null); }

    function mark() {
      var sel = browse.selection || {}, one = options.oneRow && picked();
      stops.forEach(function (stop) {
        var on = !stop.id ? sel.group !== undefined && stop.group.key === sel.group
          : one ? stop === one : sel[field] !== undefined && options.key(stop.item) === sel[field];
        if (on) stop.node.setAttribute("aria-current", "true"); else stop.node.removeAttribute("aria-current");
        if (stop.id && options.currentClass) stop.node.classList.toggle(options.currentClass, on);
      });
    }

    function drawHead(group, open) {
      if (options.drawHead) return options.drawHead(group, open);
      var line = make("div", null, "grouphead"), head = button(group.name, "fold");
      head.setAttribute("data-group", group.key);
      head.appendChild(make("span", countOf(group), "count"));
      line.appendChild(head);
      return line;
    }
    function drawRow(item, group, id) {
      if (options.drawRow) return options.drawRow(item, group, id);
      var note = options.note ? options.note(item, group) : "", row = button(note ? null : options.label(item), note ? "row noted" : "row");
      row.title = options.label(item) + (note ? " (" + note + ")" : "");
      if (note) row.append(make("span", options.label(item), "name"), make("span", note, "why"));
      row.addEventListener("click", function () { browse.pick(id, true); });
      return row;
    }

    browse.render = function () {
      var typed = filter ? filter.value.trim() : "", scroll = list.scrollTop, all = options.items();
      if (typed && options.match) all = options.match(all, typed);
      else if (typed) {
        var low = typed.toLocaleLowerCase();
        all = all.filter(function (item) { return words(item).toLocaleLowerCase().indexOf(low) >= 0; });
      }
      var nodes = [], seen = new Map();
      browse.rows = [];
      stops = [];
      browse.drawn = browse.groups(all).filter(function (group) { return !typed || group.items.length; });
      function section(group, top) {
        var open = (!!typed && options.openMatches !== false) || isOpen(group);
        var box = make("section", null, options.groupClass), rows = options.drawRows ? options.drawRows(group) : make("div");
        box.setAttribute("data-key", group.key);
        box.classList.toggle("folded", !open);
        if (group.name) {
          var head = drawHead(group, open), name = head.querySelector("[data-group]"), twist = button(null, "twist");
          if (top !== group) head.classList.add("parthead");
          twist.title = (open ? "Fold " : "Unfold ") + group.name;
          twist.setAttribute("aria-label", twist.title);
          twist.setAttribute("aria-expanded", String(open));
          if (!options.twistTab) twist.tabIndex = -1;
          twist.addEventListener("click", function () { fold(group, !isOpen(group), document.activeElement === twist ? "twist" : ""); });
          if (name) {
            name.addEventListener("click", function () { browse.select({ group: group.key, mode: grouping().id }, "list"); });
            stops.push({ node: name, group: group, twist: twist });
          }
          head.insertBefore(twist, head.firstChild);
          box.appendChild(head);
        }
        if (open && group.parts) group.parts.forEach(function (part) { rows.appendChild(section(partOf(part), top)); });
        else if (open) group.items.forEach(function (item) {
          var base = group.key + " " + options.key(item), n = seen.get(base) || 0, id = base + (n ? " #" + n : "");
          seen.set(base, n + 1);
          var node = drawRow(item, group, id), row = { id: id, base: base, node: node, item: item, group: group, top: top };
          node.setAttribute("data-" + field, options.key(item));
          node.setAttribute("data-in", group.key);
          browse.rows.push(row);
          stops.push(row);
          rows.appendChild(node);
        });
        box.appendChild(rows);
        return box;
      }
      browse.drawn.forEach(function (group) { nodes.push(section(group, group)); });
      if (!nodes.length) {
        var says = typed ? options.unmatched || "Nothing holds those words" : options.empty || "Nothing here";
        nodes.push(typeof says === "function" ? says() : make("p", says, "empty"));
      }
      if (next) nodes.push(next);
      list.replaceChildren.apply(list, nodes);
      list.scrollTop = scroll;
      var at = picked();
      browse.cursor = at ? at.id : null;
      mark();
      browse.drawNextHead();
    };

    function fold(group, open, focus) {
      setOpen(group, open);
      redraw();
      var stop = focus && stopOfGroup(group.key);
      if (stop) (focus === "twist" ? stop.twist : stop.node).focus();
    }

    // Puts the selection on a row and tells nobody: the next render or pick shows it.
    browse.aim = function (id) {
      var row = rowAt(id);
      browse.cursor = row ? id : null;
      browse.selection = null;
      if (row) { browse.selection = {}; browse.selection[field] = options.key(row.item); }
      return row;
    };

    // Selects a row by its id; `still` leaves the list where it is scrolled.
    browse.pick = function (id, still) {
      var row = browse.aim(id);
      mark();
      if (row && !still) row.node.scrollIntoView({ block: "nearest" });
      if (options.onSelect) options.onSelect(browse.selection, "list");
    };

    // `from` is "list" for a press in the list; any other caller has the selected thing shown.
    browse.select = function (selection, from) {
      browse.selection = selection || null;
      browse.cursor = null;
      if (selection && selection[field] !== undefined && from !== "list") browse.reveal(selection[field]); else mark();
      if (options.onSelect) options.onSelect(browse.selection, from);
    };

    // Opens a group that holds the item, unless one is open already, and scrolls to it. Returns its row.
    browse.reveal = function (key) {
      if (!rowOf(key)) {
        var has = function (g) { return g.items.some(function (item) { return options.key(item) === key; }); };
        var holds = browse.groups().filter(has);
        if (!holds.length) return null;
        var top = first(holds, isOpen) || holds[holds.length - 1], parts = (top.parts || []).filter(has).map(partOf);
        if (!isOpen(top)) setOpen(top, true);
        if (parts.length && !parts.some(isOpen)) setOpen(parts[0], true);
        redraw();
      }
      mark();
      var at = picked(), row = at && options.key(at.item) === key ? at : rowOf(key);
      if (row) row.node.scrollIntoView({ block: "nearest" });
      return row;
    };

    function go(stop, focus) {
      if (stop.id) browse.pick(stop.id);
      else {
        stop.node.scrollIntoView({ block: "nearest" });
        browse.select({ group: stop.group.key, mode: grouping().id }, "list");
      }
      // The press may have redrawn the list: the focus goes to what stands there now.
      var now = focus && (stop.id ? rowAt(stop.id) : stopOfGroup(stop.group.key));
      if (now) now.node.focus();
    }

    function place() {
      var sel = browse.selection;
      return stops.indexOf(picked() || (sel && sel.group !== undefined ? stopOfGroup(sel.group) : null));
    }

    // One row (or heading) up or down; `focus` starts at the focused one and moves the focus along.
    browse.walk = function (by, focus) {
      var nodes = stops.map(function (s) { return s.node; }), at = focus ? nodes.indexOf(document.activeElement) : -1;
      if (at < 0) at = place();
      var to = at < 0 ? (by > 0 ? 0 : stops.length - 1) : at + by;
      while (stops[to] && !stops[to].id && options.walkGroups === false) to += by;
      if (stops[to]) go(stops[to], focus);
    };

    // To the first row of the next group that has rows in sight, or of this one at the end.
    browse.walkGroup = function (by) {
      var at = picked(), sel = browse.selection, key = at ? at.top.key : sel && sel.group;
      var here = -1;
      browse.drawn.forEach(function (g, i) { if (g.key === key || (g.parts || []).some(function (p) { return p.key === key; })) here = i; });
      function head(i) { return first(browse.rows, function (r) { return r.top === browse.drawn[i]; }); }
      var to = here < 0 ? (by > 0 ? 0 : browse.drawn.length - 1) : here + by;
      while (browse.drawn[to] && !head(to)) to += by;
      var row = browse.drawn[to] ? head(to) : head(here);
      if (row) browse.pick(row.id);
    };

    // Keys: up and down (or k and j) walk, left and right fold, / goes to the filter. True when taken.
    browse.onKey = function (event) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return false;
      var at = document.activeElement, inList = list.contains(at);
      if (at && /^(INPUT|SELECT|TEXTAREA)$/.test(at.tagName)) return false;
      var key = event.key, done = true;
      if (key === "/" && filter) filter.focus();
      else if (key === "j" || (inList && key === "ArrowDown")) browse.walk(1, true);
      else if (key === "k" || (inList && key === "ArrowUp")) browse.walk(-1, true);
      else if (inList && (key === "ArrowLeft" || key === "ArrowRight")) {
        var group = browse.group(at.getAttribute("data-group") || at.getAttribute("data-in"));
        if (group) fold(group, key === "ArrowRight", "head");
      } else done = false;
      if (done) event.preventDefault();
      return done;
    };

    // The heading that waits at the foot: a copy, until the real one scrolls up to that spot.
    var next = null, nextAt = null, frame = 0;
    browse.drawNextHead = function () {
      if (!next) return;
      var bottom = list.scrollTop + list.clientHeight;
      nextAt = first([].slice.call(list.children), function (box) {
        var head = box.tagName === "SECTION" && box.querySelector("[data-group]") && box.firstChild;
        return head && box.offsetTop + head.offsetHeight > bottom;
      });
      next.hidden = !nextAt;
      if (!nextAt) return;
      var group = first(browse.drawn, function (g) { return g.key === nextAt.getAttribute("data-key"); });
      next.replaceChildren(make("span", group.name, "name"), make("span", countOf(group), "count"));
      next.title = "Next: " + group.name;
    };
    if (options.nextHead) {
      next = button(null, "next-head");
      next.hidden = true;
      next.addEventListener("click", function () { if (nextAt) list.scrollTo({ top: nextAt.offsetTop, behavior: "smooth" }); });
      list.classList.add("ws-next-head");
      list.addEventListener("scroll", function () { cancelAnimationFrame(frame); frame = requestAnimationFrame(browse.drawNextHead); }, { passive: true });
    }

    choose(groupBy, options.groupings, "Group by ");
    browse.mode = grouping().id;
    groupBy.value = browse.mode;
    if (sortBy && options.sorts) {
      choose(sortBy, options.sorts, "");
      browse.sort = sorting().id;
      sortBy.value = browse.sort;
      sortBy.addEventListener("change", function () { browse.sort = sortBy.value; save("sort"); redraw(); });
    }
    groupBy.addEventListener("change", function () {
      browse.mode = groupBy.value;
      save("group");
      redraw();
      var sel = browse.selection;
      if (sel && sel[field] !== undefined) browse.reveal(sel[field]);
      else if (sel && sel.group !== undefined && sel.mode !== browse.mode) browse.select(null, "grouping");
      if (options.onGrouping) options.onGrouping(browse.mode);
    });
    if (filter) {
      filter.addEventListener("input", redraw);
      filter.addEventListener("keydown", function (event) {
        if (event.key === "Enter" && browse.rows.length) browse.pick(browse.rows[0].id);
      });
    }
    return browse;
  };
})();
