#!/usr/bin/env python3
"""Headless Firefox check of the font picker (src/font-picker.js), with real pointer and key input.

    FIREFOX=/path/to/firefox python3 tools/firefox_font_picker_check.py

Not part of `node --test`: run it by hand after changing the picker. It builds a page with a contents
column from src/ (the picker's automation guard taken out, since Marionette sets navigator.webdriver),
drives a headless Firefox over Marionette and checks that the picker sits in the contents column,
that a click on Settings and a font pick leave no focus behind, that the arrow keys then scroll the
page instead of changing the font, and that a tab switched away from and back to has nothing focused.
No window is shown. Exits 1 on a failure.
"""
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GUARD = "if (navigator.webdriver) return;"


def read(relative):
    with open(os.path.join(ROOT, relative)) as handle:
        return handle.read()


def page_html():
    picker = read("src/font-picker.js")
    if GUARD not in picker:
        raise SystemExit(f"src/font-picker.js no longer holds {GUARD!r}: update this check")
    css = read("src/styles/classless.css") + "\n" + read("src/styles/components.css")
    sections = "".join(f'<section id="s{i}"><h2>Section {i}</h2>' + "<p>Text. </p>" * 40 + "</section>"
                       for i in range(1, 7))
    toc = "".join(f'<li><a href="#s{i}">Section {i}</a></li>' for i in range(1, 7))
    return (f"<!DOCTYPE html><html><head><meta charset='utf-8'><style>{css}</style>"
            f"<script>{read('src/page.js')}\n{picker.replace(GUARD, '')}</script></head>"
            f'<body class="ws-doc"><nav class="ws-toc"><p class="ws-toc-title">Check</p><ul>{toc}</ul></nav>'
            f"<main><h1>Check</h1>{sections}</main></body></html>")


class Marionette:
    def __init__(self, port):
        self.sock = None
        for _ in range(60):
            try:
                self.sock = socket.create_connection(("127.0.0.1", port))
                break
            except OSError:
                time.sleep(0.5)
        if not self.sock:
            raise SystemExit("Firefox did not start")
        self.buf, self.n = b"", 0
        self.recv()

    def recv(self):
        while b":" not in self.buf:
            self.buf += self.sock.recv(65536)
        size, rest = self.buf.split(b":", 1)
        while len(rest) < int(size):
            rest += self.sock.recv(65536)
        self.buf = rest[int(size):]
        return json.loads(rest[:int(size)])

    def cmd(self, name, params=None):
        self.n += 1
        message = json.dumps([0, self.n, name, params or {}]).encode()
        self.sock.sendall(str(len(message)).encode() + b":" + message)
        reply = self.recv()
        if reply[2]:
            raise SystemExit(f"{name}: {reply[2]}")
        return reply[3]

    def js(self, code):
        return self.cmd("WebDriver:ExecuteScript", {"script": code, "args": []})["value"]

    def click(self, selector):
        x, y = self.js("var b=document.querySelector(%s).getBoundingClientRect();"
                       "return [b.x+b.width/2,b.y+b.height/2]" % json.dumps(selector))
        self.cmd("WebDriver:PerformActions", {"actions": [{"type": "pointer", "id": "m", "parameters": {"pointerType": "mouse"},
                 "actions": [{"type": "pointerMove", "x": int(x), "y": int(y), "origin": "viewport"},
                             {"type": "pointerDown", "button": 0}, {"type": "pointerUp", "button": 0}]}]})
        self.cmd("WebDriver:ReleaseActions")
        time.sleep(0.3)

    def keys(self, *values):
        steps = [step for value in values for step in ({"type": "keyDown", "value": value}, {"type": "keyUp", "value": value})]
        self.cmd("WebDriver:PerformActions", {"actions": [{"type": "key", "id": "k", "actions": steps}]})
        self.cmd("WebDriver:ReleaseActions")
        time.sleep(0.3)

    def focused(self):
        return self.js("var e=document.activeElement;return e?e.tagName.toLowerCase():'none'")

    def pick(self, value):
        """Choose an option the WebDriver way (an element click on the <option>): headless Firefox's
        dropdown takes no key input."""
        found = self.cmd("WebDriver:FindElement", {"using": "css selector", "value": f".ws-settings option[value={value}]"})
        self.cmd("WebDriver:ElementClick", {"id": found["value"][next(iter(found["value"]))]})
        time.sleep(0.3)

    def switch_tab_and_back(self):
        first = self.cmd("WebDriver:GetWindowHandle")["value"]
        other = self.cmd("WebDriver:NewWindow", {"type": "tab"})["handle"]
        self.cmd("WebDriver:SwitchToWindow", {"handle": other})
        time.sleep(0.3)
        self.cmd("WebDriver:CloseWindow")
        self.cmd("WebDriver:SwitchToWindow", {"handle": first})
        time.sleep(0.3)


ARROW_DOWN = ""


def main():
    firefox = os.environ.get("FIREFOX") or shutil.which("firefox")
    if not firefox:
        raise SystemExit("set FIREFOX to a Firefox binary")
    if socket.socket().connect_ex(("127.0.0.1", 2828)) == 0:
        raise SystemExit("port 2828 is in use: another Firefox is running with Marionette")
    work = tempfile.mkdtemp()
    page = os.path.join(work, "picker.html")
    with open(page, "w") as handle:
        handle.write(page_html())
    os.makedirs(os.path.join(work, "profile"))
    browser = subprocess.Popen([firefox, "--headless", "--no-remote", "--marionette", "--profile",
                                os.path.join(work, "profile")], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    failures = []

    def expect(label, got, want):
        print(("ok   " if got == want else "FAIL ") + label + ": " + json.dumps(got))
        if got != want:
            failures.append(label)

    try:
        m = Marionette(2828)
        m.cmd("WebDriver:NewSession", {"capabilities": {}})
        m.cmd("WebDriver:SetWindowRect", {"width": 1280, "height": 800})
        m.cmd("WebDriver:Navigate", {"url": "file://" + page})
        expect("the picker is the contents column's last child",
               m.js("var n=document.querySelector('nav.ws-toc');return !!n&&n.lastElementChild.className"), "ws-settings")
        expect("nothing of it sits over the text",
               m.js("var s=document.querySelector('.ws-settings').getBoundingClientRect(),"
                    "t=document.querySelector('main').getBoundingClientRect();return s.right<=t.left"), True)
        expect("it starts closed", m.js("return document.querySelector('.ws-settings').open"), False)
        expect("nothing is focused on load", m.focused(), "body")
        m.click(".ws-settings summary")
        expect("a click on Settings opens it", m.js("return document.querySelector('.ws-settings').open"), True)
        expect("and leaves no focus behind", m.focused(), "body")
        m.click(".ws-settings select")
        m.keys("")  # Escape: the menu closes with no pick, and the select keeps focus
        expect("a menu closed with no pick keeps focus", m.focused(), "select")
        m.switch_tab_and_back()
        expect("which a tab switched away from and back to lets go of", m.focused(), "body")
        m.pick("new-york")
        expect("a pick changes the font", m.js("return document.querySelector('.ws-settings select').value"), "new-york")
        expect("the pick is applied", "New York" in m.js("return document.documentElement.style.getPropertyValue('--font-p')"), True)
        expect("and leaves no focus behind", m.focused(), "body")
        before = m.js("return scrollY")
        m.keys(ARROW_DOWN, ARROW_DOWN, ARROW_DOWN)
        expect("the arrow keys then scroll the page", m.js("return scrollY") > before, True)
        expect("and leave the font as picked", m.js("return document.querySelector('.ws-settings select').value"), "new-york")
        m.switch_tab_and_back()
        expect("a tab switched back to has nothing focused", m.focused(), "body")
        m.cmd("WebDriver:Navigate", {"url": "file://" + page})
        expect("the pick is remembered across a reload",
               m.js("return document.querySelector('.ws-settings select').value"), "new-york")
    finally:
        browser.terminate()
        browser.wait(10)
        shutil.rmtree(work, ignore_errors=True)
    if failures:
        print(f"{len(failures)} failed")
        return 1
    print("all passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
