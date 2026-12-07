/* Font picker: a menu that swaps --font-p and --font-h for a system font and remembers the choice.
   It sits in a closed "Settings" disclosure at the foot of the contents column (or at the end of a
   page without one), so it never covers the text, and it lets go of focus once used, so returning to
   the tab never leaves the arrow keys changing the font. page-vendor appends this file to page.js. */
(function () {
  var KEY = "ws-font";
  var CHOICES = [
    ["default", "Page default", null],
    ["new-york", "New York", 'ui-serif, "New York", Charter, Georgia, serif'],
    ["charter", "Charter", 'Charter, "Iowan Old Style", Georgia, serif'],
    ["georgia", "Georgia", "Georgia, serif"],
    ["sf-pro", "SF Pro", "-apple-system, BlinkMacSystemFont, system-ui, sans-serif"],
    ["avenir", "Avenir Next", '"Avenir Next", Avenir, system-ui, sans-serif'],
    ["rounded", "SF Rounded", 'ui-rounded, "SF Pro Rounded", system-ui, sans-serif'],
    ["mono", "SF Mono", 'ui-monospace, "SF Mono", Menlo, monospace']
  ];
  var root = document.documentElement;
  function sizeOf(name) {
    var value = getComputedStyle(root).getPropertyValue(name).trim();
    return value.split(/\s+/)[0];
  }
  var size = { "--font-p": sizeOf("--font-p"), "--font-h": sizeOf("--font-h") };
  function find(id) {
    for (var i = 0; i < CHOICES.length; i++) if (CHOICES[i][0] === id) return CHOICES[i];
    return CHOICES[0];
  }
  function apply(id) {
    var stack = find(id)[2];
    ["--font-p", "--font-h"].forEach(function (name) {
      if (stack && size[name]) root.style.setProperty(name, size[name] + " " + stack);
      else root.style.removeProperty(name);
    });
  }
  function stored() {
    try { return localStorage.getItem(KEY) || "default"; } catch (e) { return "default"; }
  }
  function remember(id) {
    try { localStorage.setItem(KEY, id); } catch (e) {}
  }
  apply(stored());
  function build() {
    // A deck, and an app page (which keeps its own controls at the top), get no menu.
    if (document.body.classList.contains("ws-deck") || document.body.classList.contains("ws-app")) return;
    // A screen-only control (README, "Screen-only controls"): an automated browser (a PDF render, a
    // screenshot, a page check) gets no menu, and print hides it.
    if (navigator.webdriver) return;
    if (!document.getElementById("ws-screen-only")) {
      var style = document.createElement("style");
      style.id = "ws-screen-only";
      style.textContent = "@media print{[data-ws-screen-only]{display:none!important}}";
      document.head.appendChild(style);
    }
    var box = document.createElement("details");
    box.className = "ws-settings";
    box.setAttribute("data-ws-screen-only", "");
    var summary = document.createElement("summary");
    summary.textContent = "Settings";
    // A mouse click leaves no focus behind (keyboard activation, detail 0, keeps it).
    summary.addEventListener("click", function (event) {
      if (event.detail > 0) setTimeout(function () { summary.blur(); }, 0);
    });
    var label = document.createElement("label");
    label.textContent = "Font ";
    var select = document.createElement("select");
    CHOICES.forEach(function (choice) {
      var option = document.createElement("option");
      option.value = choice[0];
      option.textContent = choice[1];
      select.appendChild(option);
    });
    select.value = find(stored())[0];
    select.addEventListener("change", function () {
      apply(select.value);
      remember(select.value);
      select.blur();
    });
    label.appendChild(select);
    box.appendChild(summary);
    box.appendChild(label);
    var toc = document.querySelector(".ws-toc");
    (toc || document.body).appendChild(box);
    // The menu opened and closed without a pick keeps focus; leaving the tab lets go of it, so the
    // browser has nothing to put focus back on when the tab is shown again.
    document.addEventListener("visibilitychange", function () {
      if (document.hidden && box.contains(document.activeElement)) document.activeElement.blur();
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build);
  else build();
})();
