#!/usr/bin/env python3
"""Kompas on an Android emulator: update an older version with data in it, then walk the main pages. See README.md.

  python3 tools/emulator-smoke/smoke.py --old old.apk --new new.apk --out smoke-out [--serial emulator-5554]

It REMOVES the app and its data from the device first, so it refuses anything but an emulator.
"""
import argparse
import json
import re
import sqlite3
import sys
import tempfile
import time
import traceback
from datetime import date, timedelta
from pathlib import Path

from device import PKG, Device, Failed, norm, troubles

DAY = date.today() + timedelta(days=3)
REMINDER, FIXED, CASH_NOTE = 'Smoke reminder', 'Smoke gym', 'Smoke market'
DAY_TYPED = f'{DAY.day}-{DAY.month}-{DAY.year}'
DAY_SHOWN = f"{'Mon Tue Wed Thu Fri Sat Sun'.split()[DAY.weekday()]} {DAY.day} {'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split()[DAY.month - 1]}"


BAD_END = r'reason=(?:4|5|6) \([^\n]*'  # crash, native crash, ANR (ApplicationExitInfo)


class Skip(Exception):
    """A step that cannot say anything because an earlier one failed."""


class Run:
    def __init__(self, d, out):
        self.d, self.out, self.steps, self.n, self.seen = d, out, [], 0, 0
        self.logs = []

    def shot(self, name):
        self.n += 1
        f = f'{self.n:02d}-{name}.png'
        self.d.shot(self.out / 'screenshots' / f)
        return f

    def new_troubles(self):
        """What the log gained since the last step. Every step has its own."""
        if not self.d.log:
            return []
        time.sleep(.5)
        text = self.d.log.read_text('utf8', 'replace')
        text, start = text[:text.rfind('\n') + 1], self.seen
        self.seen = len(text)
        return troubles(text[start:])

    def step(self, name, fn, needs=(), shot=True):
        """Runs one step. A failure is written down and the next step runs, unless it `needs` this one."""
        t0, row = time.time(), {'step': name, 'result': 'ok', 'note': '', 'shots': [], 'log': []}
        slug = re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')
        self.row = row
        try:
            missing = [s['step'] for s in self.steps if s['step'] in needs and s['result'] != 'ok']
            if missing:
                raise Skip(f"needs: {', '.join(missing)}")
            row['note'] = fn() or ''
        except Skip as e:
            row['result'], row['note'], shot = 'skipped', str(e), False
        except Exception as e:  # noqa: BLE001 - every failure is a result here
            row['result'], row['note'] = 'FAILED', str(e) if isinstance(e, Failed) else f'{type(e).__name__}: {e}'
            if not isinstance(e, Failed):
                traceback.print_exc()
            (self.out / f'{slug}.xml').write_text(getattr(self.d, 'xml', ''), 'utf8')
        if shot:
            try:
                row['shots'].append(self.shot(slug + ('-FAILED' if row['result'] == 'FAILED' else '')))
            except Exception as e:  # noqa: BLE001
                row['note'] += f' (no screenshot: {e})'
        found = self.new_troubles()
        row['log'] = [f'{k}: {line}' for k, line in found]
        bad = sorted({k for k, _ in found if k != 'logged error'})
        if bad:
            row['result'], row['note'] = 'FAILED', f"{', '.join(bad)} in the log. {row['note']}"
        row['seconds'] = round(time.time() - t0)
        self.steps.append(row)
        print(f"[{row['result']:>7}] {name} ({row['seconds']} s) {row['note']}", flush=True)
        for line in row['log']:
            print('          ' + line[:300], flush=True)
        if row['result'] == 'FAILED':
            self.recover()
        return row['result'] == 'ok'

    def recover(self):
        """After a failure: back to a screen with the tab bar and no sheet over it, by starting the app again if need be."""
        try:
            s = self.d.dump(15)
            if s.find(id='sheet-scrim'):
                self.d.back()
                s = self.d.dump(15)
            if s.find(id='tab-bar') and not s.find(id='sheet-scrim'):
                return
            self.d.stop()
            self.d.launch()
            self.d.wait(60, id='tab-bar')
        except Exception as e:  # noqa: BLE001
            print(f'          could not recover: {e}', flush=True)

    # --- what a step is made of ---------------------------------------------------------------------------------------
    def read(self, *texts, id=None, scroll=0, shots=None):
        """The screen `id` is there and shows every one of `texts`, looking down at most `scroll` thirds of a screen."""
        d = self.d
        if id:
            d.wait(30, id=id)
        want, have, before, end = [norm(t) for t in texts], set(), None, time.time() + 20
        for i in range(scroll + 1):
            while True:
                s = d.dump()
                have |= s.texts()
                left = [t for t in want if t not in have]
                # The first screenful may still be loading: it gets time while it shows none of the texts, and a page that
                # is not scrolled until it shows them all.
                if not left or i or (scroll and len(left) < len(want)) or time.time() > end:
                    break
            if not left or i == scroll or s.shape() == before:
                break
            before = s.shape()
            if shots:
                self.row['shots'].append(self.shot(f'{shots}-{i + 1}'))
            d.swipe()
        if left:
            raise Failed(f"does not show: {' | '.join(left)}")

    def tab(self, label, id):
        """A tab of the bar, by its name; an area left before comes back at its overview."""
        bar = self.d.wait(id='tab-bar')
        n = next((n for n in self.d.dump() if n.desc == label and n.y1 >= bar.y1 - 4), None)
        if not n:
            raise Failed(f'no tab "{label}"')
        self.d.sh(f'input tap {n.cx} {n.cy}')
        self.d.wait(30, id=id)

    def top(self):
        for _ in range(8):
            s = self.d.dump().shape()
            self.d.swipe(up=False)
            if self.d.dump().shape() == s:
                return


def database(d):
    """The real database as it is on the device (needs a rootable image): a copy, read here."""
    with tempfile.TemporaryDirectory() as tmp:
        for ext in ('', '-wal'):
            d.adb('pull', f'/data/data/{PKG}/files/SQLite/kompas.db{ext}', f'{tmp}/kompas.db{ext}', check=not ext)
        db = sqlite3.connect(f'{tmp}/kompas.db')
        try:
            one = lambda q: db.execute(q).fetchone()[0]  # noqa: E731
            cols = lambda t: {r[1] for r in db.execute(f'pragma table_info({t})')}  # noqa: E731
            return {
                'integrity': one('pragma integrity_check'), 'migrations': one('select count(*) from __drizzle_migrations'),
                '0043': 'owner_edited_at' in cols('receipts'), '0044': {'booking_ref', 'mail_at', 'moved_from'} <= cols('tasks'),
                'tasks': db.execute('select title, due_at, due_time from tasks order by id').fetchall(),
                'cash': db.execute('select amount_cents, note from cash_log order by id').fetchall(),
                'fixed': db.execute('select label, amount_cents, due_day from commitments order by id').fetchall(),
            }
        finally:
            db.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--old', required=True), ap.add_argument('--new', required=True)
    ap.add_argument('--out', default='smoke-out'), ap.add_argument('--serial')
    a = ap.parse_args()
    out = Path(a.out)
    (out / 'screenshots').mkdir(parents=True, exist_ok=True)
    d = Device(a.serial)
    if d.sh('getprop ro.boot.qemu').strip() != '1':
        sys.exit('Not an emulator: this test removes the app and its data first.')
    d.adb('root', check=False)
    time.sleep(2)
    d.adb('wait-for-device')
    # No keyboard over the sheets, no dialog of another app over ours (our own ANR is read from the log), a lit screen.
    for s in ('secure show_ime_with_hard_keyboard 0', 'global hide_error_dialogs 1', 'system screen_off_timeout 1800000'):
        d.sh(f'settings put {s}')
    d.sh('input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard')
    d.wh = d.size()
    d.adb('uninstall', PKG, check=False)
    d.start_log(out / 'logcat.txt')
    r = Run(d, out)
    try:
        walk(r, a)
    finally:
        finish(r)
    return 1 if any(s['result'] != 'ok' for s in r.steps) else 0


def walk(r, a):
    d, step, kept = r.d, r.step, {}

    # ------------------------------------------------------------------------------------------------------- 1. update
    def install_old():
        d.adb('install', a.old, timeout=180)
        d.sh(f'pm grant {PKG} android.permission.POST_NOTIFICATIONS')  # else Android's own question covers the app
        d.launch()
        r.read('Welcome to Kompas', id='screen-today')

    def plus(row):
        d.tap(id='plus-fab')
        d.tap(text=row)

    def add_reminder():
        r.tab('Agenda', 'screen-agenda')
        plus('Reminder or to-do')
        d.wait(text='New reminder')
        d.type(REMINDER, desc='Title')
        d.type(DAY_TYPED, desc='Date')
        d.type('10:30', desc='Time (optional)')
        r.row['shots'].append(r.shot('old-reminder-sheet'))
        d.tap(text='Save')
        d.wait(gone=True, id='sheet-panel')
        see_reminder()

    def see_reminder():
        r.read(DAY_SHOWN, REMINDER, '10:30', 'Added by hand', id='screen-agenda')

    def add_fixed():
        r.tab('Plan', 'screen-plan')
        plus('Fixed cost or income')
        d.tap(text='Fixed cost')
        d.type(FIXED, desc='Name')
        d.type('25.00', desc='Amount')
        d.scroll_to(cls='EditText', desc='Day')
        d.type('15', desc='Day')
        r.row['shots'].append(r.shot('old-fixed-cost-sheet'))
        d.tap(text='Save')
        d.wait(gone=True, id='sheet-panel')
        see_fixed()

    def drawer(key, id):
        d.tap(id='header-menu')
        d.tap(id=f'drawer-row-{key}')
        d.wait(30, id=id)

    def see_fixed():
        r.tab('Plan', 'screen-plan')
        drawer('fixed', 'screen-plan-fixed')
        r.read(FIXED, '€25.00', id='screen-plan-fixed')

    def add_cash():
        r.tab('Today', 'screen-today')
        plus('Cash payment')
        d.type('12.34', desc='Amount')
        d.type(CASH_NOTE, desc='Note')
        d.tap(text='Save')
        d.wait(gone=True, id='sheet-panel')
        # No page lists a cash payment (it only counts in a budget and in Left to spend): the database shows that it was kept.
        d.sh('input keyevent KEYCODE_HOME')
        time.sleep(2)
        rows = database(d)['cash']
        d.launch()
        if rows != [(1234, CASH_NOTE)]:
            raise Failed(f'the cash payment is not in the database: {rows}')

    def update():
        d.sh('input keyevent KEYCODE_HOME')
        time.sleep(3)
        before = database(d)
        if before['0043'] or before['0044']:
            raise Failed(f'the older version has the new columns already: {before}')
        d.adb('install', '-r', a.new, timeout=180)
        kept.update(before)
        d.launch()
        d.wait(60, id='screen-today')
        time.sleep(5)  # the start's own sync, and the logger's file
        if not d.pid():
            raise Failed('the app is not running')
        d.sh('input keyevent KEYCODE_HOME')
        time.sleep(2)
        after = database(d)
        d.launch()
        d.wait(30, id='screen-today')
        if after['integrity'] != 'ok' or not after['0043'] or not after['0044'] or after['migrations'] <= before['migrations']:
            raise Failed(f'the migrations did not land: {after}')
        if any(after[t] != before[t] for t in ('tasks', 'fixed', 'cash')):
            raise Failed(f'the rows changed: {before} -> {after}')
        return f"migrations {before['migrations']} to {after['migrations']}, integrity ok, unchanged in the database: {len(after['tasks'])} task, {len(after['fixed'])} fixed cost, {len(after['cash'])} cash payment"

    step('Old version: install and start', install_old)
    step('Old version: add a reminder with a date', add_reminder)
    step('Old version: add a fixed cost', add_fixed)
    step('Old version: add a cash payment', add_cash)
    old = [s['step'] for s in r.steps]
    updated = 'Update: install over it and start'
    step(updated, update, needs=old)

    step('Update: the reminder is still in the Agenda', lambda: (r.tab('Agenda', 'screen-agenda'), see_reminder())[1], needs=(updated,))
    step('Update: the fixed cost is still there', see_fixed, needs=(updated,))

    # --------------------------------------------------------------------------------------------------------- 2. demo
    def settings(label='Settings'):
        d.tap(desc=label)
        d.wait(id='screen-settings')

    def demo_switch(settings_label='Settings', diagnostics='Diagnostics', demo='Demo data', today='Today'):
        r.tab(today, 'screen-today')
        settings(settings_label)
        d.scroll_to(text=diagnostics)
        d.tap(text=diagnostics)
        d.wait(id='screen-settings-diagnostics')
        d.scroll_to(text=demo)
        r.row['shots'].append(r.shot('demo-switch'))
        d.tap(text=demo)
        d.wait(60, id='screen-today')

    def demo_on():
        demo_switch()
        r.read('€309.30')

    on = 'Demo: switch it on in Diagnostics'
    step(on, demo_on, needs=(updated,))

    def page(name, *fns):
        def run():
            for f in fns:
                f()
        return step(f'Demo: {name}', run, needs=(on,))

    def back_to(id, **see):
        def run():
            d.back()
            d.wait(30, id=id)
            if see:
                d.wait(**see)
        return run

    read = lambda *t, **k: lambda: r.read(*t, **k)  # noqa: E731
    tap = lambda **k: lambda: d.tap(**k)  # noqa: E731
    tab = lambda label, id: lambda: r.tab(label, id)  # noqa: E731

    def follow(**want):
        def run():
            d.scroll_to(**want)
            d.tap(**want)
        return run

    page('Today', tab('Today', 'screen-today'),
         read('Left to spend', '€309.30', 'Balance', '€2,052.55', 'Fixed costs still to pay', '€1,150.00', 'Outstanding', '€412.00', 'Budgets', 'Latest transactions', scroll=8, shots='today-scroll'))
    page('Money by category', tab('Money', 'screen-money'),
         read('24 Aug – 23 Sep', 'In', '€3,300.00', 'Out', '€2,472.70', 'Kept', '€827.30', 'By category', 'Housing', '€1,436.67', 'Groceries', '€312.00', scroll=4))
    page('Money period sheet', r.top, follow(text='24 Aug – 23 Sep'), read('Choose a period', 'This period', 'Last period', '24 Jul – 23 Aug', 'Earlier periods', 'Custom range', 'Apply'))
    page('Back closes the period sheet', back_to('screen-money'), lambda: d.wait(gone=True, id='sheet-panel'))
    page('Money Explain sheet', follow(text='Kept'), read('How is this calculated?', '€3,300.00', '€1,830.00', '€642.70', '€827.30', 'Saved to your own savings', scroll=2))
    page('Close closes the Explain sheet', tap(text='Close'), lambda: d.wait(gone=True, id='sheet-panel'))
    page('Money by shop', follow(text='By shop'), read('Albert Heijn', '€168.20', 'Lidl', '€112.45', 'bol.com', '€103.00', scroll=4))
    page('Money by product', follow(text='By product'), read('T-shirt', '€50.00', 'Coffee beans', '€17.98', 'Milk', '€7.46', scroll=6))
    page("A product's prices", follow(text='Milk'), read('Price per shop', '€0.86', '€1.15', '€1.59', 'Price over time', '4× per period', id='screen-money-product', scroll=2))
    page('Back returns from the product to Money', back_to('screen-money'))
    page('What changed', follow(text='What changed'), read('Leaks', 'Lunchroom De Markt', '€49.00', 'Rising', 'Compare', 'Where did the money go?', id='screen-money-changed', scroll=9, shots='changed-scroll'))
    page('Back returns from What changed to Money', back_to('screen-money'))
    page('Receipts', follow(text='Receipts'), read('Search receipts', 'Lidl', '€34.18', 'Thuisbezorgd', '€30.95', 'Coolblue', id='screen-money-receipts', scroll=2))
    page('Back returns from Receipts to Money', back_to('screen-money'))
    page('Plan', tab('Plan', 'screen-plan'), read('Your plan', 'Income', 'Fixed costs', 'Outstanding', 'Budgets', 'Savings', 'Wishes', '€384 in wishes', scroll=2))
    page('Agenda', tab('Agenda', 'screen-agenda'), read('Overdue', 'Rent', '€1,150.00', 'Tandarts — controle', 'Klarna', '€47.50', scroll=3))
    page('Shopping', tab('Shopping', 'screen-shopping'), read('3 open lists', 'Bakker en markt', '€11.80', 'Finished', 'Browse', 'Shops', scroll=6))
    page('Inbox with alerts', tab('Today', 'screen-today'), tap(starts='Inbox'), read('Energy ends on 1 Mar', 'bol.com receipt recorded', '€23 today', id='screen-inbox', scroll=2))
    page('Back returns from the Inbox to Today', back_to('screen-today'))
    page('Settings Sources', settings, tap(text='Sources'), read('Bank', 'Statement import', 'Shop apps', 'E-mail', 'Scan', id='screen-settings-sources', scroll=2))
    page('Settings Banks', tap(text='Bank'), read('ABN AMRO', 'connected', 'bunq', 'expires in 3 days', 'Imported statements', 'Add bank', id='screen-settings-banks'))
    page('Back returns from Banks step by step to Today', back_to('screen-settings-sources'), back_to('screen-settings'), back_to('screen-today'))

    # ------------------------------------------------------------------------------------------------------- 3. Arabic
    # Real data first: there the language is kept over the restart that the mirrored layout needs. Then the demo, in Arabic.
    def arabic():
        demo_switch()
        d.wait(gone=True, text='€309.30')
        settings()
        d.tap(text='Language')
        old = d.pid()
        d.tap(id='lang-ar')
        time.sleep(5)
        d.wait(60, id='tab-bar')
        mirrored()
        return f"the app {'started again by itself' if d.pid() != old else 'loaded again in the same process'}"

    def mirrored():
        """Arabic, from right to left: Today is the first tab, so it stands at the right."""
        n = d.wait(30, desc='اليوم')
        if n.cx < d.wh[0] / 2:
            raise Failed('the text is Arabic but the layout is not mirrored: the first tab stands at the left')

    ar = 'Arabic: switch the language on real data'
    step(ar, arabic, needs=(updated,))
    step('Arabic: the reminder in the Agenda', lambda: (r.tab('الأجندة', 'screen-agenda'), r.read(REMINDER))[1], needs=(ar,))
    ar_on = 'Arabic: switch demo mode on'
    step(ar_on, lambda: (demo_switch('الإعدادات', 'التشخيص', 'بيانات تجريبية', 'اليوم'), mirrored(), r.read('المتاح للإنفاق'))[2], needs=(ar,))
    for name, label, id, texts in (
        ('Money', 'المال', 'screen-money', ('الوارد', 'الصادر', 'المتبقي', 'حسب الفئة', 'السكن')),
        ('Plan', 'الخطة', 'screen-plan', ('خطتك',)),
        ('Agenda', 'الأجندة', 'screen-agenda', ('المهام',)),
        ('Shopping', 'التسوق', 'screen-shopping', ('مفتوحة', 'Bakker en markt')),
    ):
        step(f'Arabic: {name}', lambda label=label, id=id, texts=texts: (r.tab(label, id), r.read(*texts, scroll=3))[1], needs=(ar_on,))
    step('Arabic: What changed, and back', lambda: (r.tab('المال', 'screen-money'), follow(text='ما الذي تغيّر')(), r.read('التسريبات', id='screen-money-changed'),
                                                   r.row['shots'].append(r.shot('arabic-changed')), back_to('screen-money')())[4], needs=(ar_on,))


def finish(r):
    """The log of the app, what Android itself remembers of how it ended, and the summary."""
    d, out = r.d, r.out

    def crash_check():
        info = d.sh(f'dumpsys activity exit-info {PKG}')
        (out / 'exit-info.txt').write_text(info, 'utf8')
        bad = re.findall(BAD_END, info)
        found = troubles(d.log.read_text('utf8', 'replace'))
        bad += [f'{k}: {line}' for k, line in found if k != 'logged error']
        if bad:
            raise Failed(f'{len(bad)} found: ' + ' / '.join(bad)[:1500])
        logged = [line for k, line in found if k == 'logged error']
        return f'no crash, no ANR, no unhandled JavaScript error in either version; {len(logged)} error(s) the app itself logged and handled' + (': ' + ' / '.join(logged)[:1000] if logged else '')

    r.step('No crash in either version', crash_check, shot=False)
    d.adb('pull', f'/data/data/{PKG}/files/logs', str(out / 'app-log'), check=False)
    d.stop_log()

    def control():
        """The crash check is worth something only if it sees a crash: one is made here, last, in a log of its own."""
        d.start_log(out / 'logcat-control.txt')
        r.seen = 0
        d.launch()
        d.wait(60, id='tab-bar')
        d.sh(f'am crash {PKG}')
        time.sleep(4)
        d.stop_log()
        kinds = {k for k, _ in troubles(d.log.read_text('utf8', 'replace'))}
        info = d.sh(f'dumpsys activity exit-info {PKG}')
        d.log = None
        if 'crash' not in kinds or not re.search(BAD_END, info):
            raise Failed(f'a crash made on purpose was not seen: log {kinds or "nothing"}')
        return 'a crash made on purpose, after everything else, is seen in the log and in what Android recorded'

    r.step('Control: the crash check sees a crash', control, shot=False)
    (out / 'results.json').write_text(json.dumps(r.steps, indent=1, ensure_ascii=False), 'utf8')
    ok = sum(s['result'] == 'ok' for s in r.steps)
    cell = lambda s: s.replace('|', '\\|').replace('\n', ' ').replace('<', '&lt;')[:700]  # noqa: E731
    (out / 'summary.md').write_text('\n'.join([
        f'## Kompas on the Android emulator: {ok} of {len(r.steps)} steps ok', '', '| Step | Result | Seconds | Note |', '|---|---|---|---|',
        *(f"| {cell(s['step'])} | {s['result']} | {s['seconds']} | {cell(s['note'])} |" for s in r.steps), '',
        'Screenshots, logcat and the app log are in the artifact `emulator-smoke`.', '']), 'utf8')


if __name__ == '__main__':
    sys.exit(main())
