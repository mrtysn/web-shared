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
   and data-low, the ids of the two paths its name runs along in the upper and lower half. */
(function () {
  if (window.wsSkilltree) return;
  window.wsSkilltree = true;

  var MAX_ZOOM = 5;
  // A pointer that has moved less than this is a click, not a drag.
  var DRAG_PX = 4;

  function mount(box) {
    var svg = box.querySelector("svg"), wheel = svg && svg.querySelector(".ws-skilltree__wheel");
    if (!wheel || box.hasAttribute("data-live")) return;
    var base = svg.viewBox.baseVal;
    var X = base.x, Y = base.y, W = base.width, H = base.height, cx = X + W / 2, cy = Y + H / 2;
    var turn = 0, zoom = 1, vx = cx, vy = cy, drag = null, suppress = false;
    var labels = [].slice.call(wheel.querySelectorAll(".ws-skilltree__item text[data-angle]"));
    var areas = [].slice.call(wheel.querySelectorAll("text.ws-skilltree__area[data-angle]"));

    function seen(element) {
      return ((+element.getAttribute("data-angle") + turn) % 360 + 360) % 360;
    }
    function draw() {
      wheel.setAttribute("transform", "rotate(" + turn.toFixed(2) + " " + cx + " " + cy + ")");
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
    function reset() {
      turn = 0;
      zoom = 1;
      vx = cx;
      vy = cy;
      draw();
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
      var href = link.getAttribute("href"), on = !link.hasAttribute("data-picked");
      [].forEach.call(wheel.querySelectorAll("a"), function (a) {
        if (a.getAttribute("href") === href) a.toggleAttribute("data-picked", on);
      });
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
    draw();
  }

  function mountAll() {
    [].forEach.call(document.querySelectorAll(".ws-skilltree"), mount);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountAll);
  else mountAll();
})();
