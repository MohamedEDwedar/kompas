"""The device through adb: what is on the screen (uiautomator), taps, typing, and what the log says about our app."""
import os
import re
import shutil
import subprocess
import time
import xml.etree.ElementTree as ET

PKG = 'nl.kompas.app'
MARKS = dict.fromkeys(map(ord, '\u200e\u200f\u061c\u2066\u2067\u2068\u2069\u202a\u202b\u202c'))


class Failed(Exception):
    """A check that did not hold."""


def norm(s):
    """Text without bidi marks, with every kind of space as one."""
    return re.sub(r'\s+', ' ', (s or '').translate(MARKS)).strip()


class Node:
    def __init__(self, el):
        a, self.el = el.attrib, el
        self.text, self.desc, self.id = norm(a.get('text')), norm(a.get('content-desc')), a.get('resource-id', '')
        self.cls, self.pkg = a.get('class', ''), a.get('package', '')
        self.checked = a.get('checked') == 'true'
        self.x1, self.y1, self.x2, self.y2 = map(int, re.findall(r'-?\d+', a.get('bounds', '[0,0][0,0]')))
        self.box = (self.x1, self.y1, self.x2, self.y2)
        self.cx, self.cy = (self.x1 + self.x2) // 2, (self.y1 + self.y2) // 2
        self.area = (self.x2 - self.x1) * (self.y2 - self.y1)

    def is_(self, text=None, desc=None, id=None, cls=None, starts=None):
        return ((text is None or self.text == norm(text)) and (desc is None or self.desc == norm(desc)) and (id is None or self.id == id)
                and (cls is None or self.cls.endswith(cls)) and (starts is None or self.text.startswith(norm(starts)) or self.desc.startswith(norm(starts))))


class Screen(list):
    def find(self, **want):
        """The smallest match: a row carries its own texts joined as a description, the text itself lies inside it."""
        hits = [n for n in self if n.area > 0 and n.is_(**want)]
        return min(hits, key=lambda n: n.area) if hits else None

    def within(self, node):
        """What lies in `node`. Not by place or order: the page behind a sheet is in the dump too, after the sheet."""
        own = {id(e) for e in node.el.iter()}
        return [n for n in self if id(n.el) in own]

    def texts(self):
        return {t for n in self if n.pkg == PKG for t in (n.text, n.desc) if t}

    def shape(self):
        return [(n.text, n.box) for n in self if n.pkg == PKG]


class Device:
    def __init__(self, serial=None):
        adb = shutil.which('adb') or os.path.join(os.environ.get('ANDROID_HOME', ''), 'platform-tools', 'adb')
        self.base = [adb, *(['-s', serial] if serial else [])]
        self.log = None

    def adb(self, *args, timeout=60, check=True, binary=False):
        r = subprocess.run([*self.base, *args], capture_output=True, timeout=timeout)
        if check and r.returncode:
            raise Failed(f"adb {' '.join(args[:4])}: {(r.stderr or r.stdout).decode('utf8', 'replace').strip()[:400]}")
        return r.stdout if binary else r.stdout.decode('utf8', 'replace').replace('\r', '')

    def sh(self, cmd, **kw):
        return self.adb('shell', cmd, **kw)

    # --- the screen ---------------------------------------------------------------------------------------------------
    def dump(self, timeout=40):
        """uiautomator waits for half a second without changes; while something moves it gives up, and it is asked again."""
        end, said = time.time() + timeout, ''
        while time.time() < end:
            out = self.sh('rm -f /data/local/tmp/ui.xml; uiautomator dump /data/local/tmp/ui.xml >/dev/null 2>&1; cat /data/local/tmp/ui.xml', check=False, timeout=60)
            if out.lstrip().startswith('<?xml'):
                self.xml = out
                return Screen(Node(e) for e in ET.fromstring(out.strip().encode('utf8')).iter('node'))
            said = out.strip()[:200]
            time.sleep(1)
        raise Failed(f'the screen could not be read ({said})')

    def wait(self, timeout=20, gone=False, **want):
        """The node, once it is there and stands still (two readings at the same place); with `gone`, once it is not there."""
        end, last = time.time() + timeout, None
        while True:
            n = self.dump().find(**want)
            if gone and n is None:
                return None
            if not gone and n is not None and last is not None and n.box == last.box:
                return n
            last = n
            if time.time() > end:
                if n is not None and not gone:
                    return n
                raise Failed(f"{'still' if gone else 'not'} on the screen after {timeout} s: {want}")

    def tap(self, timeout=20, **want):
        n = self.wait(timeout, **want)
        self.sh(f'input tap {n.cx} {n.cy}')
        return n

    def back(self):
        self.sh('input keyevent KEYCODE_BACK')

    def type(self, value, **field):
        """Types into the input with this description and checks what it then holds."""
        n = self.wait(cls='EditText', **field)
        self.sh(f'input tap {n.cx} {n.cy}')
        self.sh("input text '%s'" % value.replace(' ', '%s'))
        got = self.wait(cls='EditText', **field).text
        if got != norm(value):
            raise Failed(f'{field}: typed "{value}", the field holds "{got}"')

    def size(self):
        w, h = re.search(r'(\d+)x(\d+)', self.sh('wm size')).groups()
        return int(w), int(h)

    def swipe(self, up=True):
        """A slow drag of a third of the screen, so that it does not fling."""
        w, h = self.wh
        a, b = int(h * .68), int(h * .35)
        y1, y2 = (a, b) if up else (b, a)
        self.sh(f'input swipe {w // 2} {y1} {w // 2} {y2} 700')

    def scroll_to(self, limit=14, **want):
        """Brings a node of the page clear of the tab bar and the + button: down to the end first, then up to the top."""
        for up in (True, False):
            before = None
            for _ in range(limit):
                s = self.dump()
                n, fab = s.find(**want), s.find(id='plus-fab')
                shape = s.shape()
                if n and (n.cy < self.wh[1] * .8 or shape == before) and not (fab and fab.x1 < n.cx < fab.x2 and fab.y1 < n.cy < fab.y2):
                    return n
                if shape == before:
                    break
                before = shape
                self.swipe(up)
        raise Failed(f'not on the page, scrolled to both ends: {want}')

    def shot(self, path):
        data = self.adb('exec-out', 'screencap', '-p', binary=True)
        path.write_bytes(data)

    # --- the app ------------------------------------------------------------------------------------------------------
    def launch(self):
        self.sh(f'am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n {PKG}/.MainActivity', timeout=90)

    def pid(self):
        return self.sh(f'pidof {PKG}', check=False).strip()

    def stop(self):
        self.sh(f'am force-stop {PKG}')

    def start_log(self, path):
        self.adb('logcat', '-c', check=False)
        self.log = path
        self._out = open(path, 'wb')
        self._cat = subprocess.Popen([*self.base, 'logcat', '-b', 'main,system,crash', '-v', 'threadtime'], stdout=self._out, stderr=subprocess.DEVNULL)

    def stop_log(self):
        if self.log:
            self._cat.terminate()
            self._cat.wait(10)
            self._out.close()


# The app's own logger writes "<iso time> ERROR <what>" through console.error: an error the app caught and handled.
HANDLED = re.compile(r"^'?\d{4}-\d\d-\d\dT[\d:.]+Z ERROR ")


def troubles(text):
    """What the log says went wrong in our app: (kind, line). Kinds: crash, native crash, anr, js error, logged error."""
    out = []
    for line in text.splitlines():
        m = re.match(r'^\d\d-\d\d [\d:.]+\s+\d+\s+\d+ ([VDIWEFA]) (.*?)\s*: (.*)$', line)
        if not m:
            continue
        level, tag, msg = m.groups()
        if tag == 'AndroidRuntime' and re.search(rf'Process: {re.escape(PKG)}\b', msg):
            out.append(('crash', line))
        elif f'>>> {PKG}' in msg and tag == 'DEBUG':
            out.append(('native crash', line))
        elif f'ANR in {PKG}' in msg:
            out.append(('anr', line))
        elif tag == 'ReactNativeJS' and level in 'EF':
            out.append(('logged error' if HANDLED.match(msg) else 'js error', line))
    return out
