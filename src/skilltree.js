/* Skill tree. Makes a .ws-skilltree picture (see components.css) turn, zoom and move:
   a drag turns the wheel about its centre, a pinch or a scroll with Ctrl or Cmd zooms about the
   pointer, a plain scroll or a drag with Shift moves the picture while it is zoomed, and a
   double click puts it back. With the picture focused, the left and right arrows turn it, + and -
   zoom, and 0 or Esc resets. The names stay upright as the wheel turns. A click turns nothing: it
   is left to the picture's own links, except the click that ends a drag, which opens none. A
   clicked link is also marked (data-picked, on every link in the picture with the same href) until
   it is clicked again; the link is followed both times. The marks last as long as the page is open. A plain scroll over a
   picture that is not zoomed scrolls the page, and a touch is left to the page, so a phone still
   scrolls past it. The picture's generator supplies: one <g class="ws-skilltree__wheel"> around
   everything that turns, data-angle (degrees clockwise from the top) on each item's <text> and
   on each text.ws-skilltree__area, and on that last one data-high
   and data-low, the ids of the two paths its name runs along in the upper and lower half.

   A box written <div class="ws-skilltree" data-minimap="Back to the tree"> also gets a small copy
   of the picture (a.ws-skilltree-map, named by that text) fixed in a corner while the picture
   itself is out of view. The copy has no names, turns with the picture, carries its marks and
   hides what a filter hides in the picture (the hidden attribute on an item). It
   lights (data-current) every thing whose link leads to a place on the page that is on screen now,
   and that thing's branch; a click on it leads back to the picture. For the copy, each
   .ws-skilltree__arc is a circular arc about the picture's centre: it is drawn in closer, just
   outside the outermost node.

   A box that holds <script type="application/json" class="ws-skilltree__history"> also gets two
   views of the picture through time, and three buttons above the picture that switch between
   them (data-view="disc", "stack" or "tubes" on the box). The script's JSON is
   {"start": "YYYY-MM", "months": N, "unit": "commits", "items": {name: [[month, count], …]},
   "other": [[month, count], …], "otherLabel": "…"}: a count for each month a thing was active,
   months counted from start, keyed by the text of the item's name; "other" is what belongs to no
   item and stands at the centre. Both views are one canvas the size of the picture: the wheel lies
   flat and time runs up from it. Tubes: each thing is a tube of one slab per month, as wide as that
   month's count on one linear scale. Stack: the picture itself is drawn once per month, one layer
   over the other, every spoke faintly, and a thing's spoke and lit nodes in its colour on the
   layers of the months it was active, the nodes as large as the month's count on the same scale. A drag turns it (sideways) and tilts it (up and down), the
   zoom, move and reset gestures are the picture's own, and the up and down arrows tilt. A click on a
   tube or a name marks that thing exactly as a click in the picture does (the same data-picked),
   without following its link; while anything is marked the rest is dimmed. The slider under the
   view picks one month: that slice is lit, its things named with their counts, the rest dimmed,
   until "Every month" is pressed. The span buttons beside it stand all of time in the view, or only
   its last five, two or one years, stretched to the same height. The line under it reads out what the pointer is on, else the
   slice, else what is marked. What a filter hides in the picture has no tube. box.wsTubeAt(name)
   gives the window position of a tube's top, for a script that points at one. */
(function () {
  if (window.wsSkilltree) return;
  window.wsSkilltree = true;

  var made = 0;
  // The strip at the top of the window that a bar stuck there may cover: a place under it is not on screen.
  var COVERED_PX = 56;

  var MAX_ZOOM = 5;
  // A pointer that has moved less than this is a click, not a drag.
  var DRAG_PX = 4;
  // The time view: its tilt at rest in degrees (0 looks from the side, 90 from above), and the months' names.
  var TILT = 30;
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function mount(box) {
    var svg = box.querySelector("svg"), wheel = svg && svg.querySelector(".ws-skilltree__wheel");
    if (!wheel || box.hasAttribute("data-live")) return;
    var base = svg.viewBox.baseVal;
    var X = base.x, Y = base.y, W = base.width, H = base.height, cx = X + W / 2, cy = Y + H / 2;
    var turn = 0, zoom = 1, vx = cx, vy = cy, drag = null, suppress = false;
    // The small copy's wheel, and its links by the href of the link each was copied from.
    var mini = null, twins = {};
    // The time view, when the box holds a history.
    var time = null;
    var labels = [].slice.call(wheel.querySelectorAll(".ws-skilltree__item text[data-angle]"));
    var areas = [].slice.call(wheel.querySelectorAll("text.ws-skilltree__area[data-angle]"));

    function seen(element) {
      return ((+element.getAttribute("data-angle") + turn) % 360 + 360) % 360;
    }
    function draw() {
      wheel.setAttribute("transform", "rotate(" + turn.toFixed(2) + " " + cx + " " + cy + ")");
      if (mini) mini.setAttribute("transform", wheel.getAttribute("transform"));
      labels.forEach(function (text) {
        var flip = seen(text) > 180;
        if (text.wsFlip === flip) return;
        text.wsFlip = flip;
        text.setAttribute("transform", "rotate(" + (+text.getAttribute("data-angle") + (flip ? 90 : -90)).toFixed(1) +
          " " + text.getAttribute("x") + " " + text.getAttribute("y") + ")");
        text.setAttribute("text-anchor", flip ? "end" : "start");
      });
      areas.forEach(function (text) {
        var at = seen(text), low = at > 90 && at < 270, path = text.querySelector("textPath");
        if (!path || text.wsLow === low) return;
        text.wsLow = low;
        path.setAttribute("href", "#" + text.getAttribute(low ? "data-low" : "data-high"));
      });
      var w = W / zoom, h = H / zoom;
      vx = Math.min(X + W - w / 2, Math.max(X + w / 2, vx));
      vy = Math.min(Y + H - h / 2, Math.max(Y + h / 2, vy));
      svg.setAttribute("viewBox", [vx - w / 2, vy - h / 2, w, h].map(function (n) { return n.toFixed(2); }).join(" "));
      if (time) time.schedule();
    }
    // Mark, or unmark, every link in the picture and its small copy that leads where this one does.
    function pick(link) {
      var href = link.getAttribute("href"), on = !link.hasAttribute("data-picked");
      [].forEach.call(wheel.querySelectorAll("a"), function (a) {
        if (a.getAttribute("href") === href) a.toggleAttribute("data-picked", on);
      });
      (twins[href] || []).forEach(function (a) { a.toggleAttribute("data-picked", on); });
    }
    // Where the pointer is, in the picture's own units.
    function point(event) {
      var matrix = svg.getScreenCTM();
      return matrix ? new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()) : null;
    }
    function bearing(p) {
      return Math.atan2(p.x - cx, cy - p.y) * 180 / Math.PI;
    }
    function zoomAbout(p, next) {
      next = Math.min(MAX_ZOOM, Math.max(1, next));
      vx = p.x - (p.x - vx) * zoom / next;
      vy = p.y - (p.y - vy) * zoom / next;
      zoom = next;
      draw();
    }
    function minimap(label) {
      var copy = wheel.cloneNode(true), far = 0, groups = [];
      var map = document.createElement("a"), view = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      if (!box.id) box.id = "ws-skilltree-" + (++made);
      [].forEach.call(copy.querySelectorAll("text, title, .ws-skilltree__next"), function (el) { el.remove(); });
      [].forEach.call(copy.querySelectorAll("[id]"), function (el) { el.removeAttribute("id"); });
      [].forEach.call(copy.querySelectorAll(".ws-skilltree__node"), function (dot) {
        far = Math.max(far, Math.hypot(dot.getAttribute("cx") - cx, dot.getAttribute("cy") - cy));
      });
      far = far || W / 2 - 46;
      [].forEach.call(copy.querySelectorAll(".ws-skilltree__arc"), function (arc) {
        var radius = /A\s*([\d.]+)/.exec(arc.getAttribute("d") || "");
        if (radius) arc.setAttribute("transform", "translate(" + cx + " " + cy + ") scale(" +
          ((far + 16) / radius[1]).toFixed(4) + ") translate(" + -cx + " " + -cy + ")");
      });
      // The copy's links are not links: the whole copy is one, back to the picture.
      [].forEach.call(copy.querySelectorAll("a[href]"), function (a) {
        var href = a.getAttribute("href");
        a.removeAttribute("href");
        (twins[href] = twins[href] || []).push(a);
        if (groups.indexOf(a.parentNode) < 0) groups.push(a.parentNode);
      });
      map.className = "ws-skilltree-map";
      map.href = "#" + box.id;
      map.title = label;
      map.setAttribute("aria-label", label);
      map.hidden = true;
      view.setAttribute("viewBox", [cx - far - 30, cy - far - 30, 2 * far + 60, 2 * far + 60].join(" "));
      view.setAttribute("aria-hidden", "true");
      view.appendChild(copy);
      map.appendChild(view);
      document.body.appendChild(map);
      mini = copy;
      var seen = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          (twins["#" + entry.target.id] || []).forEach(function (a) { a.toggleAttribute("data-current", entry.isIntersecting); });
        });
        groups.forEach(function (group) { group.toggleAttribute("data-current", !!group.querySelector(":scope > a[data-current]")); });
      }, { rootMargin: -COVERED_PX + "px 0px 0px 0px" });
      Object.keys(twins).forEach(function (href) {
        var place = href.charAt(0) === "#" && document.getElementById(href.slice(1));
        if (place) seen.observe(place);
      });
      new IntersectionObserver(function (entries) {
        map.hidden = entries[entries.length - 1].isIntersecting;
      }).observe(box);
      // What a filter hides in the picture is hidden in the copy.
      new MutationObserver(function (changes) {
        changes.forEach(function (change) {
          var link = change.target.closest("a");
          (link && twins[link.getAttribute("href")] || []).forEach(function (a) {
            var twin = a.querySelector(".ws-skilltree__item");
            if (twin) twin.toggleAttribute("hidden", change.target.hasAttribute("hidden"));
          });
        });
      }).observe(wheel, { attributes: true, attributeFilter: ["hidden"], subtree: true });
    }
    function reset() {
      turn = 0;
      zoom = 1;
      vx = cx;
      vy = cy;
      if (time) time.rest();
      draw();
    }
    function timeView(data) {
      var N = Math.max(1, data.months | 0), year0 = +data.start.slice(0, 4), month0 = +data.start.slice(5, 7) - 1;
      var unit = data.unit || "commits";
      var tilt = TILT, tz = 1, tpx = 0, tpy = 0, slice = -1, from = 0, hover = null, on = false, kind = "tubes", queued = false, tdrag = null;
      // Marks on tubes that have no link of their own, by name.
      var own = {};
      var tubes = [], branches = [], most = 1, all = 0, first = N, spots = [];

      function make(tag, name, text) {
        var el = document.createElement(tag);
        if (name) el.className = name;
        if (text) el.textContent = text;
        return el;
      }
      function monthName(m) {
        var k = month0 + m;
        return MONTHS[k % 12] + " " + (year0 + Math.floor(k / 12));
      }
      function count(n) {
        return n.toLocaleString("en-US");
      }
      function tube(name, angle, radius, cells, item, link, branch) {
        var total = 0, peak = 0, peakAt = -1, by = {};
        cells.forEach(function (c) {
          total += c[1];
          by[c[0]] = c[1];
          if (c[1] > peak) { peak = c[1]; peakAt = c[0]; }
        });
        most = Math.max(most, peak);
        all += total;
        if (cells.length) first = Math.min(first, cells[0][0]);
        tubes.push({ name: name, angle: angle, radius: radius, cells: cells, by: by, total: total, peak: peak, peakAt: peakAt,
                     item: item, link: link, branch: branch });
      }
      [].forEach.call(wheel.children, function (g) {
        var arc = g.querySelector(":scope > .ws-skilltree__arc");
        if (!arc) return;
        var title = g.querySelector("text.ws-skilltree__area");
        var branch = { g: g, arc: arc, name: title ? title.textContent.trim() : "", angle: title ? +title.getAttribute("data-angle") : 0,
                       link: title && title.closest("a"), low: Infinity, high: -Infinity };
        branches.push(branch);
        [].forEach.call(g.querySelectorAll(".ws-skilltree__item"), function (item) {
          var text = item.querySelector("text[data-angle]");
          if (!text) return;
          var angle = +text.getAttribute("data-angle"), name = text.textContent.trim();
          branch.low = Math.min(branch.low, angle);
          branch.high = Math.max(branch.high, angle);
          tube(name, angle, Math.hypot(text.getAttribute("x") - cx, text.getAttribute("y") - cy), (data.items || {})[name] || [],
               item, item.closest("a"), branch);
          // For the stack: the spoke as the picture draws it, a curve from the hub and then its nodes.
          var t = tubes[tubes.length - 1], curve = item.querySelector(".ws-skilltree__link");
          var numbers = curve ? (curve.getAttribute("d").match(/-?[\d.]+/g) || []).map(Number) : [];
          t.curve = numbers.length === 8 ? numbers : null;
          t.nodes = [].map.call(item.querySelectorAll(".ws-skilltree__node"), function (dot) {
            return { x: +dot.getAttribute("cx"), y: +dot.getAttribute("cy"), on: dot.hasAttribute("data-on") };
          });
          var far = t.nodes[t.nodes.length - 1];
          t.reach = far ? Math.hypot(far.x - cx, far.y - cy) : t.radius;
        });
        var hub = g.querySelector(".ws-skilltree__hub");
        branch.hub = hub ? { x: +hub.getAttribute("cx"), y: +hub.getAttribute("cy") } : { x: cx, y: cy };
        branch.by = {};
        if (branch.low > branch.high) branch.low = branch.high = branch.angle;
      });
      tubes.forEach(function (t) {
        if (t.branch) t.cells.forEach(function (c) { t.branch.by[c[0]] = (t.branch.by[c[0]] || 0) + c[1]; });
      });
      var widest = tubes.reduce(function (r, t) { return Math.max(r, t.radius); }, 0) || W * 0.28;
      if (data.other && data.other.length) {
        tube(data.otherLabel || "Everything else", 0, 0, data.other, null, null, null);
        tubes[tubes.length - 1].nodes = [{ x: cx, y: cy, on: true }];
        tubes[tubes.length - 1].reach = 0;
      }
      // The ring the years are drawn on, the rim the branches' arcs run along, how tall the whole
      // of time stands, and the radius of a slab at the largest count.
      var ring = widest + 16, rim = ring + 16, tall = H * 0.6, wide = W * 0.045;

      var views = make("div", "ws-skilltree__views"), discButton = make("button", "ws-chip", "Disc"), stackButton = make("button", "ws-chip", "Stack"), timeButton = make("button", "ws-chip", "Tubes");
      var canvas = make("canvas", "ws-skilltree__time"), ctx = canvas.getContext("2d");
      var bar = make("div", "ws-skilltree__timebar"), label = make("label", "", "Month "), slider = make("input");
      var shown = make("output", "", "Every month"), allButton = make("button", "ws-chip", "Every month"), readout = make("p", "ws-skilltree__readout");
      // How much of time stands in the cage: all of it, or its last years.
      var spans = make("div", "ws-skilltree__spans"), spanButtons = [];
      spans.setAttribute("role", "group");
      spans.setAttribute("aria-label", "Span");
      [[N, "All years"], [60, "5 years"], [24, "2 years"], [12, "1 year"]].forEach(function (pair) {
        if (pair[0] > N || (pair[0] === N && pair[1] !== "All years")) return;
        var button = make("button", "ws-chip", pair[1]);
        button.type = "button";
        button.addEventListener("click", function () { span(pair[0]); });
        spanButtons.push([pair[0], button]);
        spans.appendChild(button);
      });
      views.setAttribute("role", "group");
      views.setAttribute("aria-label", "View");
      discButton.type = stackButton.type = timeButton.type = allButton.type = "button";
      canvas.tabIndex = 0;
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", "Each thing as a tube through time, one slab a month, as wide as that month's " + unit);
      canvas.style.aspectRatio = W + " / " + H;
      slider.type = "range";
      slider.min = 0;
      slider.max = N - 1;
      slider.step = 1;
      slider.value = N - 1;
      label.appendChild(slider);
      bar.appendChild(spans);
      bar.appendChild(label);
      bar.appendChild(shown);
      bar.appendChild(allButton);
      readout.setAttribute("aria-live", "polite");
      views.appendChild(discButton);
      views.appendChild(stackButton);
      views.appendChild(timeButton);
      box.insertBefore(views, svg);
      box.appendChild(canvas);
      box.appendChild(bar);
      box.appendChild(readout);

      function marked(t) {
        if (!t.link) return !!own[t.name];
        return t.link.hasAttribute("data-picked") || (t.branch && t.branch.picked);
      }
      function place(angle, radius, z) {
        var a = (angle + turn) * Math.PI / 180, e = tilt * Math.PI / 180;
        var y = -radius * Math.cos(a);
        return { x: cx + radius * Math.sin(a), y: cy + y * Math.sin(e) - (z - tall / 2) * Math.cos(e), depth: y };
      }
      function summary(t) {
        if (!t.cells.length) return t.name + ": no " + unit + " on record";
        var text = t.name + (t.branch && t.branch.name ? " · " + t.branch.name : "") + " · " + monthName(t.cells[0][0]) +
          " to " + monthName(t.cells[t.cells.length - 1][0]) + " · " + count(t.total) + " " + unit + " · busiest " +
          monthName(t.peakAt) + " (" + count(t.peak) + ")";
        return slice < 0 ? text : text + " · " + count(t.by[slice] || 0) + " in " + monthName(slice);
      }
      function tell(live) {
        var text, focus = live.filter(marked);
        if (hover) text = summary(hover);
        else if (slice >= 0) {
          var active = live.filter(function (t) { return t.by[slice]; }).sort(function (a, b) { return b.by[slice] - a.by[slice]; });
          var sum = active.reduce(function (n, t) { return n + t.by[slice]; }, 0);
          text = monthName(slice) + ": " + (active.length ? count(sum) + " " + unit + " in " + active.length + (active.length === 1 ? " thing: " : " things: ") +
            active.slice(0, 8).map(function (t) { return t.name + " " + count(t.by[slice]); }).join(", ") +
            (active.length > 8 ? " and " + (active.length - 8) + " more" : "") : "nothing on record");
        } else if (focus.length === 1) text = summary(focus[0]);
        else if (focus.length) text = focus.length + " marked: " + count(focus.reduce(function (n, t) { return n + t.total; }, 0)) + " " + unit +
          " · " + focus.slice().sort(function (a, b) { return b.total - a.total; }).slice(0, 6).map(function (t) { return t.name + " " + count(t.total); }).join(", ") +
          (focus.length > 6 ? " and " + (focus.length - 6) + " more" : "");
        else text = "All time: " + count(all) + " " + unit + (first < N ? ", " + monthName(first) + " to " + monthName(N - 1) : "") +
          ". Point at a thing to read it, click it to mark it, or move the slider to light one month.";
        if (readout.textContent !== text) readout.textContent = text;
      }
      function paint() {
        queued = false;
        if (!on) return;
        var rect = canvas.getBoundingClientRect(), ratio = window.devicePixelRatio || 1;
        var pw = Math.max(1, Math.round(rect.width * ratio)), ph = Math.max(1, Math.round(rect.width * H / W * ratio));
        if (canvas.width !== pw || canvas.height !== ph) {
          canvas.width = pw;
          canvas.height = ph;
        }
        var k = pw / W, px = 1 / (k * tz), style = getComputedStyle(box), fg = style.color;
        var faint = style.getPropertyValue("--cmed").trim() || fg, family = style.fontFamily;
        var e = tilt * Math.PI / 180, squash = Math.sin(e), rise = Math.cos(e), slab = tall / (N - from);
        var live = tubes.filter(function (t) { return !t.item || !t.item.hasAttribute("hidden"); });
        branches.forEach(function (b) {
          b.colour = getComputedStyle(b.arc).stroke;
          b.picked = !!b.g.querySelector(":scope > a[data-picked] > .ws-skilltree__hub, :scope > a[data-picked] > .ws-skilltree__area");
        });
        var focused = live.some(marked);
        spots = [];
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, pw, ph);
        ctx.setTransform(k * tz, 0, 0, k * tz, k * (W / 2 + tpx - tz * (X + W / 2)), k * (H / 2 + tpy - tz * (Y + H / 2)));
        ctx.lineCap = "round";
        ctx.textBaseline = "middle";

        function oval(z, radius) {
          ctx.beginPath();
          ctx.ellipse(cx, cy - (z - tall / 2) * rise, radius, Math.max(radius * squash, px / 2), 0, 0, 2 * Math.PI);
        }
        // One ring a year, each January, with the year beside it; the floor and the top close the cage.
        ctx.font = "11px " + family;
        ctx.lineWidth = px;
        ctx.strokeStyle = faint;
        ctx.fillStyle = fg;
        ctx.textAlign = "right";
        var taken = [];
        for (var m = from; m <= N; m++) {
          var january = (month0 + m) % 12 === 0;
          if (!january && m !== from && m !== N) continue;
          ctx.globalAlpha = m === from || m === N ? 0.9 : 0.45;
          oval((m - from) * slab, ring);
          ctx.stroke();
          if (january && m < N && rise > 0.2) {
            var year = String(year0 + Math.floor((month0 + m) / 12)), yy = cy - ((m - from) * slab - tall / 2) * rise;
            ctx.globalAlpha = 0.8;
            ctx.fillText(year, cx - ring - 8, yy);
            taken.push({ x0: cx - ring - 12 - ctx.measureText(year).width, y0: yy - 7, x1: cx - ring - 4, y1: yy + 7 });
          }
        }
        live.forEach(function (t) {
          var foot = place(t.angle, t.radius, 0);
          t.nx = foot.x;
          t.ntop = foot.y - tall * rise;
          if (kind === "stack") foot = place(t.angle, t.reach, 0);
          t.sx = foot.x;
          t.depth = foot.depth;
          t.bottom = foot.y;
          t.top = foot.y - tall * rise;
          t.colour = t.branch ? t.branch.colour : fg;
          t.dim = focused && !marked(t);
        });
        var order = live.slice().sort(function (a, b) { return a.depth - b.depth; });
        function slabAt(t, cell, alpha) {
          if (cell[0] < from) return;
          var r = Math.max(px * 0.75, cell[1] / most * wide), low = t.bottom - (cell[0] - from) * slab * rise, high = low - slab * rise;
          ctx.fillStyle = t.colour;
          ctx.globalAlpha = alpha * 0.6;
          ctx.fillRect(t.sx - r, high, 2 * r, Math.max(low - high, px));
          ctx.beginPath();
          ctx.ellipse(t.sx, low, r, r * squash, 0, 0, Math.PI);
          ctx.fill();
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.ellipse(t.sx, high, r, Math.max(r * squash, px / 2), 0, 0, 2 * Math.PI);
          ctx.fill();
        }
        // A point of the picture, on the layer of month m.
        var turned = turn * Math.PI / 180, cosT = Math.cos(turned), sinT = Math.sin(turned);
        function lay(x, y, m) {
          var dx = x - cx, dy = y - cy;
          return [cx + dx * cosT - dy * sinT, cy + (dx * sinT + dy * cosT) * squash - ((m - from + 0.5) * slab - tall / 2) * rise];
        }
        function spoke(t, m) {
          var b = t.branch, start = b ? lay(b.hub.x, b.hub.y, m) : lay(cx, cy, m), end;
          ctx.moveTo(start[0], start[1]);
          if (t.curve) {
            var c1 = lay(t.curve[2], t.curve[3], m), c2 = lay(t.curve[4], t.curve[5], m), c3 = lay(t.curve[6], t.curve[7], m);
            ctx.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], c3[0], c3[1]);
          }
          if (t.nodes.length) {
            end = lay(t.nodes[t.nodes.length - 1].x, t.nodes[t.nodes.length - 1].y, m);
            ctx.lineTo(end[0], end[1]);
          }
        }
        // One layer of the stack: the whole picture faintly, then what was active that month in its
        // colour, each lit node as large as the month's count on the one linear scale.
        function layer(m, strength) {
          var centre = lay(cx, cy, m);
          ctx.lineWidth = px;
          // The faint picture is plainer the fewer layers share the view.
          ctx.globalAlpha = (0.09 + 0.26 * Math.max(0, 1 - (N - from - 12) / 48)) * strength;
          ctx.strokeStyle = faint;
          ctx.beginPath();
          branches.forEach(function (b) {
            var hub = lay(b.hub.x, b.hub.y, m);
            ctx.moveTo(centre[0], centre[1]);
            ctx.lineTo(hub[0], hub[1]);
          });
          live.forEach(function (t) { spoke(t, m); });
          ctx.stroke();
          branches.forEach(function (b) {
            if (!b.by[m]) return;
            var hub = lay(b.hub.x, b.hub.y, m);
            ctx.globalAlpha = 0.8 * strength;
            ctx.strokeStyle = ctx.fillStyle = b.colour;
            ctx.beginPath();
            ctx.moveTo(centre[0], centre[1]);
            ctx.lineTo(hub[0], hub[1]);
            ctx.stroke();
            ctx.beginPath();
            ctx.ellipse(hub[0], hub[1], 4, Math.max(4 * squash, px), 0, 0, 2 * Math.PI);
            ctx.fill();
          });
          order.forEach(function (t) {
            var n = t.by[m];
            if (!n) return;
            var alpha = (t.dim ? 0.12 : 1) * strength, r = Math.max(1.6, n / most * wide * 0.5);
            ctx.strokeStyle = ctx.fillStyle = t.colour;
            ctx.globalAlpha = alpha * 0.8;
            ctx.lineWidth = Math.max(px, 1);
            ctx.beginPath();
            spoke(t, m);
            ctx.stroke();
            ctx.globalAlpha = alpha;
            t.nodes.forEach(function (dot) {
              if (!dot.on) return;
              var at = lay(dot.x, dot.y, m);
              ctx.beginPath();
              ctx.ellipse(at[0], at[1], r, Math.max(r * squash, px), 0, 0, 2 * Math.PI);
              ctx.fill();
            });
          });
        }
        if (kind === "stack") {
          for (var month = from; month < N; month++) layer(month, slice >= 0 && month !== slice ? 0.3 : 1);
        }
        if (kind !== "stack") order.forEach(function (t) {
          var alpha = t.dim ? 0.1 : 1;
          if (t.cells.length && t.cells[t.cells.length - 1][0] >= from) {
            // A hairline over the thing's whole life, so a quiet stretch still reads as one tube.
            ctx.globalAlpha = alpha * 0.35;
            ctx.strokeStyle = t.colour;
            ctx.lineWidth = px;
            ctx.beginPath();
            ctx.moveTo(t.sx, t.bottom - (Math.max(from, t.cells[0][0]) - from) * slab * rise);
            ctx.lineTo(t.sx, t.bottom - (t.cells[t.cells.length - 1][0] + 1 - from) * slab * rise);
            ctx.stroke();
          }
          t.cells.forEach(function (cell) { slabAt(t, cell, slice >= 0 && cell[0] !== slice ? alpha * 0.18 : alpha); });
        });
        if (slice >= 0) {
          // The picked month: a plane through the cage, and its slabs again on top of everything.
          ctx.globalAlpha = 0.07;
          ctx.fillStyle = fg;
          oval((slice - from + 0.5) * slab, ring);
          ctx.fill();
          ctx.globalAlpha = 0.9;
          ctx.strokeStyle = fg;
          ctx.lineWidth = 1.5 * px;
          ctx.stroke();
          if (kind === "stack") layer(slice, 1);
          else order.forEach(function (t) {
            if (t.by[slice]) slabAt(t, [slice, t.by[slice]], t.dim ? 0.25 : 1);
          });
        }
        // The top: each branch's arc and name, a dot where each tube ends, and the names that fit.
        // A name is drawn over a rim of the page's colour, so it reads on top of a slab.
        var ground = style.getPropertyValue("--cbg").trim() || "transparent";
        function write(text, x, y, colour) {
          ctx.globalAlpha = 1;
          ctx.textAlign = "left";
          ctx.lineJoin = "round";
          ctx.lineWidth = 3;
          ctx.strokeStyle = ground;
          ctx.strokeText(text, x, y);
          ctx.fillStyle = colour;
          ctx.fillText(text, x, y);
        }
        function fits(x, y, width, height) {
          var box = { x0: x, y0: y - height / 2, x1: x + width, y1: y + height / 2 };
          if (taken.some(function (o) { return box.x0 < o.x1 && box.x1 > o.x0 && box.y0 < o.y1 && box.y1 > o.y0; })) return null;
          taken.push(box);
          return box;
        }
        branches.forEach(function (b) {
          ctx.globalAlpha = 1;
          ctx.strokeStyle = b.colour;
          ctx.lineWidth = b.picked ? 6 : 3;
          ctx.beginPath();
          for (var a = b.low - 2; a <= b.high + 2.01; a += Math.min(3, Math.max(0.5, b.high - b.low + 4))) {
            var p = place(a, rim, tall);
            if (a === b.low - 2) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
          }
          ctx.stroke();
          if (!b.name) return;
          ctx.font = "700 12px " + family;
          var at = place((b.low + b.high) / 2, rim + 14, tall), width = ctx.measureText(b.name).width;
          var side = at.x > cx + 1 ? 0 : at.x < cx - 1 ? -width : -width / 2;
          var held = fits(at.x + side - 3, at.y + (at.depth < 0 ? -9 : 9), width + 6, 16);
          if (!held) return;
          write(b.name, at.x + side, at.y + (at.depth < 0 ? -9 : 9), b.colour);
          if (b.link) spots.push({ box: held, link: b.link });
        });
        order.forEach(function (t) {
          ctx.globalAlpha = t.dim ? 0.25 : 1;
          ctx.fillStyle = ctx.strokeStyle = t.colour;
          ctx.lineWidth = px;
          ctx.beginPath();
          ctx.arc(t.nx, t.ntop, 2.5, 0, 2 * Math.PI);
          if (t.cells.length) ctx.fill(); else ctx.stroke();
        });
        var rank = function (t) {
          return (t === hover ? 4e9 : 0) + (marked(t) ? 2e9 : 0) + (slice >= 0 ? (t.by[slice] || 0) * 1e3 : 0) + t.total;
        };
        live.slice().sort(function (a, b) { return rank(b) - rank(a); }).forEach(function (t) {
          var chosen = t === hover || marked(t);
          if (!chosen && (focused || (slice >= 0 ? !t.by[slice] : !t.total))) return;
          var text = slice >= 0 && t.by[slice] ? t.name + " " + count(t.by[slice]) : t.name;
          ctx.font = (chosen ? "700 " : "") + "12px " + family;
          var width = ctx.measureText(text).width, left = t.nx >= cx, x = left ? t.nx + 7 : t.nx - 7 - width;
          var held = fits(x - 2, t.ntop - 9, width + 4, 14);
          if (!held && t === hover) held = { x0: x - 2, y0: t.ntop - 16, x1: x + width + 2, y1: t.ntop - 2 };
          if (!held) return;
          if (t === hover) {
            // The pointed-at name is always drawn, on a patch of the page's colour, over whatever is there.
            ctx.globalAlpha = 1;
            ctx.fillStyle = ground;
            ctx.fillRect(held.x0, held.y0, held.x1 - held.x0, held.y1 - held.y0);
          }
          write(text, x, t.ntop - 9, fg);
          spots.push({ box: held, tube: t });
        });
        ctx.globalAlpha = 1;
        canvas.setAttribute("data-tilt", tilt.toFixed(1));
        canvas.setAttribute("data-slice", slice);
        canvas.setAttribute("data-from", from);
        tell(live);
      }
      function schedule() {
        if (!on || queued) return;
        queued = true;
        requestAnimationFrame(paint);
      }
      // Where the pointer is: in the canvas's own units (lx, ly) and in the picture's (x, y).
      function spot(event) {
        var r = canvas.getBoundingClientRect(), lx = (event.clientX - r.left) / r.width * W, ly = (event.clientY - r.top) / r.height * H;
        return { lx: lx, ly: ly, x: (lx - W / 2 - tpx) / tz + X + W / 2, y: (ly - H / 2 - tpy) / tz + Y + H / 2 };
      }
      // What is under the pointer: a name, else the nearest tube it is on.
      function under(p) {
        for (var i = spots.length - 1; i >= 0; i--) {
          var b = spots[i].box;
          if (p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1) return spots[i];
        }
        var best = null, reach = Math.max(6, 6 / tz);
        tubes.forEach(function (t) {
          if (t.sx === undefined || (t.item && t.item.hasAttribute("hidden"))) return;
          var rise = Math.cos(tilt * Math.PI / 180), slab = tall / (N - from);
          var low = t.cells.length ? t.bottom - Math.max(0, t.cells[0][0] - from) * slab * rise : t.top;
          var off = Math.abs(p.x - t.sx);
          if (off > reach || p.y < t.top - 6 || p.y > low + 6) return;
          if (!best || off < best.off - 0.5 || (Math.abs(off - best.off) <= 0.5 && t.depth > best.tube.depth)) best = { tube: t, off: off };
        });
        return best;
      }
      function hold() {
        var most = (tz - 1) / 2;
        tpx = Math.min(most * W, Math.max(-most * W, tpx));
        tpy = Math.min(most * H, Math.max(-most * H, tpy));
      }
      function zoomTime(p, next) {
        next = Math.min(MAX_ZOOM, Math.max(1, next));
        tpx = p.lx - W / 2 - (p.x - X - W / 2) * next;
        tpy = p.ly - H / 2 - (p.y - Y - H / 2) * next;
        tz = next;
        hold();
        schedule();
      }
      function show(view) {
        on = view !== "disc";
        if (on) kind = view;
        box.setAttribute("data-view", view);
        [[discButton, "disc"], [stackButton, "stack"], [timeButton, "tubes"]].forEach(function (pair) {
          pair[0].classList.toggle("ws-chip--active", pair[1] === view);
          pair[0].setAttribute("aria-pressed", String(pair[1] === view));
        });
        canvas.setAttribute("aria-label", kind === "stack" ?
          "The picture stacked once a month through time, lit where a thing had " + unit + " that month" :
          "Each thing as a tube through time, one slab a month, as wide as that month's " + unit);
        schedule();
      }
      discButton.addEventListener("click", function () { show("disc"); });
      stackButton.addEventListener("click", function () { show("stack"); });
      timeButton.addEventListener("click", function () { show("tubes"); });
      slider.addEventListener("input", function () {
        slice = +slider.value;
        shown.textContent = monthName(slice);
        schedule();
      });
      allButton.addEventListener("click", function () {
        slice = -1;
        shown.textContent = "Every month";
        schedule();
      });
      function span(months) {
        from = N - months;
        slider.min = from;
        if (slice >= 0 && slice < from) {
          slice = -1;
          shown.textContent = "Every month";
        }
        if (slice < 0) slider.value = N - 1;
        spanButtons.forEach(function (pair) {
          pair[1].classList.toggle("ws-chip--active", pair[0] === months);
          pair[1].setAttribute("aria-pressed", String(pair[0] === months));
        });
        schedule();
      }
      span(N);
      canvas.addEventListener("pointerdown", function (event) {
        if (event.button !== 0 || event.pointerType === "touch") return;
        var p = spot(event);
        tdrag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, move: event.shiftKey,
                  turn: turn, tilt: tilt, px: tpx, py: tpy, scale: W / canvas.getBoundingClientRect().width, at: p };
      });
      canvas.addEventListener("pointermove", function (event) {
        if (!tdrag) {
          var hit = under(spot(event)), next = hit && hit.tube || null;
          canvas.style.cursor = hit ? "pointer" : "";
          if (next !== hover) {
            hover = next;
            schedule();
          }
          return;
        }
        if (event.pointerId !== tdrag.id) return;
        var dx = event.clientX - tdrag.x, dy = event.clientY - tdrag.y;
        if (!tdrag.moved) {
          if (Math.abs(dx) + Math.abs(dy) < DRAG_PX) return;
          tdrag.moved = true;
          canvas.setPointerCapture(tdrag.id);
          box.setAttribute("data-dragging", "");
        }
        if (tdrag.move) {
          tpx = tdrag.px + dx * tdrag.scale;
          tpy = tdrag.py + dy * tdrag.scale;
          hold();
        } else {
          turn = tdrag.turn + dx * 0.4;
          tilt = Math.min(90, Math.max(0, tdrag.tilt + dy * 0.3));
        }
        draw();
      });
      function letGo(event) {
        if (!tdrag || event.pointerId !== tdrag.id) return;
        var was = tdrag;
        tdrag = null;
        if (was.moved) {
          box.removeAttribute("data-dragging");
          return;
        }
        if (event.type !== "pointerup") return;
        // A press that did not move is a click: it marks what it is on.
        var hit = under(was.at);
        if (!hit) return;
        var link = hit.link || hit.tube.link;
        if (link) pick(link);
        else own[hit.tube.name] = !own[hit.tube.name];
        schedule();
      }
      canvas.addEventListener("pointerup", letGo);
      canvas.addEventListener("pointercancel", letGo);
      canvas.addEventListener("pointerleave", function () {
        if (!hover || tdrag) return;
        hover = null;
        schedule();
      });
      canvas.addEventListener("dblclick", function (event) {
        if (under(spot(event))) return;
        event.preventDefault();
        reset();
      });
      canvas.addEventListener("wheel", function (event) {
        var unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
        if (event.ctrlKey || event.metaKey) {
          event.preventDefault();
          zoomTime(spot(event), tz * Math.exp(-Math.max(-25, Math.min(25, event.deltaY * unit)) * 0.01));
        } else if (tz > 1) {
          var scale = W / canvas.getBoundingClientRect().width, beforeX = tpx, beforeY = tpy;
          tpx -= event.deltaX * unit * scale;
          tpy -= event.deltaY * unit * scale;
          hold();
          schedule();
          if (tpx !== beforeX || tpy !== beforeY) event.preventDefault();
        }
      }, { passive: false });
      canvas.addEventListener("keydown", function (event) {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        var key = event.key, middle = { lx: W / 2, ly: H / 2, x: (-tpx) / tz + X + W / 2, y: (-tpy) / tz + Y + H / 2 };
        if (key === "ArrowLeft" || key === "ArrowRight") turn += key === "ArrowLeft" ? -5 : 5;
        else if (key === "ArrowUp" || key === "ArrowDown") tilt = Math.min(90, Math.max(0, tilt + (key === "ArrowUp" ? -5 : 5)));
        else if (key === "+" || key === "=") return event.preventDefault(), zoomTime(middle, tz * 1.25);
        else if (key === "-") return event.preventDefault(), zoomTime(middle, tz / 1.25);
        else if (key === "0" || (key === "Escape" && (tz !== 1 || turn !== 0 || tilt !== TILT))) return event.preventDefault(), reset();
        else return;
        event.preventDefault();
        draw();
      });
      // A mark made in the picture, a filter and a change of theme all show here too.
      new MutationObserver(schedule).observe(wheel, { attributes: true, attributeFilter: ["hidden", "data-picked"], subtree: true });
      new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
      if (window.ResizeObserver) new ResizeObserver(schedule).observe(canvas);
      box.wsTubeAt = function (name) {
        var t = tubes.filter(function (o) { return o.name === name; })[0], r = canvas.getBoundingClientRect();
        if (!t || t.sx === undefined) return null;
        return { x: r.left + ((t.sx - X - W / 2) * tz + W / 2 + tpx) / W * r.width, y: r.top + ((t.top - Y - H / 2) * tz + H / 2 + tpy) / H * r.height };
      };
      show("disc");
      return {
        schedule: schedule,
        rest: function () {
          tilt = TILT;
          tz = 1;
          tpx = tpy = 0;
        }
      };
    }

    svg.addEventListener("pointerdown", function (event) {
      if (event.button !== 0 || event.pointerType === "touch") return;
      var p = point(event);
      if (!p) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, move: event.shiftKey,
               bearing: bearing(p), turn: turn, px: p.x, py: p.y };
    });
    svg.addEventListener("pointermove", function (event) {
      if (!drag || event.pointerId !== drag.id) return;
      if (!drag.moved) {
        if (Math.abs(event.clientX - drag.x) + Math.abs(event.clientY - drag.y) < DRAG_PX) return;
        drag.moved = true;
        svg.setPointerCapture(drag.id);
        box.setAttribute("data-dragging", "");
      }
      var p = point(event);
      if (!p) return;
      if (drag.move) {
        // Keep the grabbed spot under the pointer.
        vx += drag.px - p.x;
        vy += drag.py - p.y;
      } else {
        turn = drag.turn + bearing(p) - drag.bearing;
      }
      draw();
    });
    function release(event) {
      if (!drag || event.pointerId !== drag.id) return;
      if (drag.moved) {
        box.removeAttribute("data-dragging");
        // The click that ends a drag opens nothing.
        suppress = true;
        setTimeout(function () { suppress = false; }, 0);
      }
      drag = null;
    }
    svg.addEventListener("pointerup", release);
    svg.addEventListener("pointercancel", release);
    svg.addEventListener("click", function (event) {
      if (suppress) {
        event.preventDefault();
        event.stopPropagation();
        suppress = false;
        return;
      }
      var link = event.target.closest("a");
      if (!link || !wheel.contains(link)) return;
      pick(link);
    }, true);
    // A drag that starts on a link turns the wheel like any other; the browser's own drag of the link never starts.
    svg.addEventListener("dragstart", function (event) { event.preventDefault(); });
    svg.addEventListener("dblclick", function (event) {
      if (event.target.closest("a")) return;
      event.preventDefault();
      reset();
    });
    svg.addEventListener("wheel", function (event) {
      var unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      if (event.ctrlKey || event.metaKey) {
        var p = point(event);
        if (!p) return;
        event.preventDefault();
        // A pinch sends small steps; a mouse wheel's notch is capped to about a quarter each.
        zoomAbout(p, zoom * Math.exp(-Math.max(-25, Math.min(25, event.deltaY * unit)) * 0.01));
      } else if (zoom > 1) {
        var matrix = svg.getScreenCTM(), scale = matrix ? 1 / matrix.a : 1, beforeX = vx, beforeY = vy;
        vx += event.deltaX * unit * scale;
        vy += event.deltaY * unit * scale;
        draw();
        // At the picture's edge the scroll goes on to the page.
        if (vx !== beforeX || vy !== beforeY) event.preventDefault();
      }
    }, { passive: false });
    svg.addEventListener("keydown", function (event) {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      var key = event.key;
      if (key === "ArrowLeft" || key === "ArrowRight") {
        turn += key === "ArrowLeft" ? -5 : 5;
        draw();
      } else if (key === "+" || key === "=") zoomAbout({ x: vx, y: vy }, zoom * 1.25);
      else if (key === "-") zoomAbout({ x: vx, y: vy }, zoom / 1.25);
      else if (key === "0" || (key === "Escape" && (zoom !== 1 || turn !== 0))) reset();
      else return;
      event.preventDefault();
    });
    if (!svg.hasAttribute("tabindex")) svg.setAttribute("tabindex", "0");
    box.setAttribute("data-live", "");
    if (box.hasAttribute("data-minimap") && window.IntersectionObserver) minimap(box.getAttribute("data-minimap") || "Back to the picture");
    var history = box.querySelector("script.ws-skilltree__history");
    if (history) {
      try { time = timeView(JSON.parse(history.textContent)); } catch (error) { console.error("skilltree: the history is not readable", error); }
    }
    draw();
  }

  function mountAll() {
    [].forEach.call(document.querySelectorAll(".ws-skilltree"), mount);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountAll);
  else mountAll();
})();
