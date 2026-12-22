"""Record assets/demo.gif by driving the real full-screen app in a pseudo terminal.

    python tools/make_demo.py            writes assets/demo.gif

Needs: node, pyte and pillow (pip install pyte pillow), and the built UI in myshell/ui.
The terminal is rendered from the screen state, so the GIF shows what the app draws."""
import fcntl
import os
import pty
import select
import shutil
import struct
import sys
import tempfile
import termios
import threading
import time
import urllib.error
import urllib.request

import pyte
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
COLS, ROWS = 80, 24  # narrow enough that the side panels stay hidden
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
FONT_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"
CELL_W, CELL_H, SIZE = 9, 18, 15
BG, FG = "#1e1e2e", "#cdd6f4"
NAMED = {
    "default": None, "black": "#45475a", "red": "#f38ba8", "green": "#a6e3a1", "brown": "#f9e2af",
    "yellow": "#f9e2af", "blue": "#89b4fa", "magenta": "#cba6f7", "cyan": "#94e2d5", "white": "#bac2de",
    "brightblack": "#585b70", "brightred": "#f38ba8", "brightgreen": "#a6e3a1", "brightbrown": "#f9e2af",
    "brightyellow": "#f9e2af", "brightblue": "#89b4fa", "brightmagenta": "#cba6f7", "brightcyan": "#94e2d5",
    "brightwhite": "#ffffff",
}


def colour(value, fallback):
    if value in NAMED:
        return NAMED[value] or fallback
    if len(value) == 6:
        try:
            int(value, 16)
            return "#" + value
        except ValueError:
            pass
    return fallback


class Recorder:
    def __init__(self, home, cwd):
        self.screen = pyte.Screen(COLS, ROWS)
        self.stream = pyte.ByteStream(self.screen)
        self.frames = []  # (image, seconds)
        self.font = ImageFont.truetype(FONT, SIZE)
        self.bold = ImageFont.truetype(FONT_BOLD, SIZE)
        pid, fd = pty.fork()
        if pid == 0:
            os.chdir(cwd)
            os.environ.update(MYSHELL_HOME=home, TERM="xterm-256color", PYTHONPATH=ROOT, MYSHELL_FRESH="1")
            os.execvp("node", ["node", os.path.join(ROOT, "myshell", "ui", "myshell-ui.mjs")])
        self.pid, self.fd = pid, fd
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", ROWS, COLS, 0, 0))

    def pump(self, seconds):
        end = time.time() + seconds
        while time.time() < end:
            ready, _, _ = select.select([self.fd], [], [], 0.05)
            if ready:
                try:
                    self.stream.feed(os.read(self.fd, 65536))
                except OSError:
                    return

    def settle(self, quiet=0.15, limit=3.0):
        """Wait until the app stops drawing, so a frame never shows a half-drawn screen."""
        end = time.time() + limit
        last = time.time()
        while time.time() < end and time.time() - last < quiet:
            ready, _, _ = select.select([self.fd], [], [], 0.03)
            if ready:
                try:
                    self.stream.feed(os.read(self.fd, 65536))
                except OSError:
                    return
                last = time.time()

    def render(self):
        img = Image.new("RGB", (COLS * CELL_W, ROWS * CELL_H), BG)
        draw = ImageDraw.Draw(img)
        for y in range(ROWS):
            row = self.screen.buffer[y]
            for x in range(COLS):
                ch = row[x]
                fg, bg = colour(ch.fg, FG), colour(ch.bg, BG)
                if ch.reverse:
                    fg, bg = bg, fg
                if bg != BG:
                    draw.rectangle([x * CELL_W, y * CELL_H, (x + 1) * CELL_W - 1, (y + 1) * CELL_H - 1], fill=bg)
                if ch.data.strip():
                    draw.text((x * CELL_W, y * CELL_H), ch.data, fill=fg, font=self.bold if ch.bold else self.font)
        return img

    def snap(self, seconds):
        img = self.render()
        if self.frames and self.frames[-1][0].tobytes() == img.tobytes():
            self.frames[-1] = (self.frames[-1][0], self.frames[-1][1] + seconds)
        else:
            self.frames.append((img, seconds))

    def type(self, text, pause=0.9, per_key=0.045):
        for ch in text:
            os.write(self.fd, ch.encode())
            self.settle(0.06, 0.6)
            self.snap(per_key)
        os.write(self.fd, b"\r")
        self.settle(0.3, 4.0)
        self.snap(0.2)
        self.hold(pause)

    def key(self, data, pause=0.9):
        os.write(self.fd, data.encode())
        self.settle(0.3, 4.0)
        self.snap(0.2)
        self.hold(pause)

    def hold(self, seconds):
        self.settle(0.3, 4.0)
        self.snap(seconds)

    def save(self, path):
        frames = [(im.convert("P", palette=Image.ADAPTIVE, colors=48), s) for im, s in self.frames]
        frames[0][0].save(path, save_all=True, append_images=[f for f, _ in frames[1:]],
                          duration=[max(20, int(s * 1000)) for _, s in frames], loop=0, optimize=True, disposal=1)

    def close(self):
        try:
            os.close(self.fd)
        except OSError:
            pass


def main():
    work = tempfile.mkdtemp(prefix="demo-")
    site = os.path.join(work, "site")
    os.makedirs(site)
    open(os.path.join(site, "index.html"), "w").write("<h1>hello from myshell</h1>")
    open(os.path.join(work, "old.txt"), "w").write("red\ngreen\nblue\n")
    open(os.path.join(work, "new.txt"), "w").write("red\ngreen\nyellow\nblue\n")
    rec = Recorder(os.path.join(work, "home"), work)
    try:
        rec.settle(0.6, 8.0)
        rec.snap(1.2)
        rec.type("a=(red green blue); echo \"${#a[@]} colors, second is ${a[1]}\"")
        rec.type("for f in old new; do wc -l < $f.txt; done | paste -sd+ | bc")
        rec.type("diff <(sort old.txt) <(sort new.txt) | head -n 4", pause=1.3)
        rec.type("diffview old.txt new.txt", pause=2.2)
        rec.key("\x1b", pause=0.5)
        rec.type("serve site -p 18911", pause=0.8)

        def fetch():
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))  # skip any proxy
            for path in ("/", "/missing", "/"):
                for _ in range(20):  # the server needs a moment to start
                    try:
                        opener.open("http://127.0.0.1:18911" + path, timeout=3).read()
                        break
                    except urllib.error.HTTPError:
                        break  # a 404 is a reply too
                    except Exception:
                        time.sleep(0.25)
                time.sleep(0.4)
        threading.Thread(target=fetch).start()
        rec.hold(2.5)
        rec.key("\x1b", pause=0.4)
        rec.type("sim", pause=2.0)
        rec.key("\x1b", pause=0.6)
        rec.snap(1.0)
        out = os.path.join(ROOT, "assets", "demo.gif")
        rec.save(out)
        print(f"wrote {out}: {len(rec.frames)} frames, {os.path.getsize(out) // 1024} KB")
    finally:
        rec.close()
        shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
