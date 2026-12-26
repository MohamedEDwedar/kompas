#!/usr/bin/env python3
"""Kompas on an Android emulator: update an older version with data in it, then walk the main pages. See README.md.

  python3 tools/emulator-smoke/smoke.py --old old.apk --new new.apk --out smoke-out [--serial emulator-5554]

It REMOVES the app and its data from the device first, so it refuses anything but an emulator.
"""
import argparse
import calendar
import json
import re
import sqlite3
import sys
import tempfile
import time
import traceback
from contextlib import contextmanager
from datetime import date, timedelta
from pathlib import Path

from device import PKG, Device, Failed, norm, troubles

DAY = date.today() + timedelta(days=3)
LIST, LIST_AH = 'Smoke list', 'Smoke list two'
REMINDER, FIXED, CASH_NOTE = 'Smoke reminder', 'Smoke gym', 'Smoke market'
AR, NL, EN = (json.loads((Path(__file__).resolve().parents[2] / f'i18n/{lang}.json').read_text('utf8')) for lang in ('ar', 'nl', 'en'))
in_cents = lambda shown: int(re.sub(r'\D', '', shown)) * (-1 if shown[0] in '−-' else 1)  # noqa: E731 - '−€1,234.56' as the app writes it
AMOUNT = re.compile(r'^[−-]? ?€[\d,]+(?:\.\d\d)?$')
euro = lambda cents: f'€{cents / 100:,.2f}'  # noqa: E731
DAY_TYPED = f'{DAY.day}-{DAY.month}-{DAY.year}'
DAY_SHOWN = f"{'Mon Tue Wed Thu Fri Sat Sun'.split()[DAY.weekday()]} {DAY.day} {'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split()[DAY.month - 1]}"


BALANCE, RENT, SAVING = 220000, 90000, 25000  # enough for the bills that are open, not for the rent once more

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
        if shots:
            self.row['shots'].append(self.shot(f'{shots}-end'))

    def left_to_spend(self):
        """Today's figure and the lines of "How is this calculated?" under it, as the screen shows them: {label: amount}."""
        d = self.d
        self.tab('Today', 'screen-today')
        self.top()
        d.tap(text='How is this calculated?')
        d.wait(id='sheet-panel')
        lines, before = {}, None
        for _ in range(6):
            s = d.dump()
            panel = s.find(id='sheet-panel')
            inside = [n for n in s.within(panel) if n.pkg == PKG and n.text and panel.y1 <= n.cy <= panel.y2]
            for n in inside:
                if AMOUNT.match(n.text):
                    label = [m.text for m in sorted(inside, key=lambda m: m.x1) if m is not n and not AMOUNT.match(m.text) and m.y1 < n.cy < m.y2 and m.x1 < n.x1]
                    if label:
                        lines.setdefault(' '.join(label), n.text)
            if 'Left to spend' in lines or s.shape() == before:
                break
            before = s.shape()
            d.swipe()
        self.row['shots'].append(self.shot('left-to-spend'))
        d.back()
        d.wait(gone=True, id='sheet-panel')
        if 'Left to spend' not in lines:
            raise Failed(f'the explanation has no Left to spend: {lines}')
        return lines

    def tile(self, kicker):
        """The amount of one of Today's tiles."""
        self.top()
        n = self.d.scroll_to(text=kicker)
        below = [m for m in self.d.dump() if AMOUNT.match(m.text) and m.y1 >= n.y1 and m.x1 < n.x2 and m.x2 > n.x1]
        if not below:
            raise Failed(f'no amount under "{kicker}"')
        return in_cents(min(below, key=lambda m: m.y1).text)

    def due(self, name):
        """The rows of Plan → Due from top to bottom, as the screen reads them out: [(row, left after)]."""
        d = self.d
        self.tab('Plan', 'screen-plan')
        d.scroll_to(text='Due')
        d.tap(text='Due')
        d.wait(30, id='screen-plan-due')
        rows, before = {}, None
        for i in range(8):
            s = d.dump()
            for n in sorted(s, key=lambda n: n.y1):
                m = re.search(r'Left after ([−-]?€[\d,.]+\d)', n.desc)
                if m and n.pkg == PKG:
                    rows.setdefault(n.desc, in_cents(m.group(1)))
            if s.shape() == before:
                break
            before = s.shape()
            self.row['shots'].append(self.shot(f'{name}-due-{i + 1}'))
            d.swipe()
        d.back()
        d.wait(30, id='screen-plan')
        if not rows:
            raise Failed('Due has no row with what is left after it')
        return list(rows.items())

    def inbox(self, name):
        """The notices, in pictures; what they are is read from the database."""
        d = self.d
        self.tab('Today', 'screen-today')
        self.top()
        d.tap(starts='Inbox')
        d.wait(30, id='screen-inbox')
        self.row['shots'].append(self.shot(f'{name}-inbox'))
        d.swipe()
        self.row['shots'].append(self.shot(f'{name}-inbox-2'))
        d.back()
        d.wait(30, id='screen-today')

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


def month_on(day, n):
    """The same day of the month `n` months on; the last day of a month that has no such day."""
    m = day.year * 12 + day.month - 1 + n
    y, mo = m // 12, m % 12 + 1
    return date(y, mo, min(day.day, calendar.monthrange(y, mo)[1]))


# The next payday lies in the coming week, when the app warns about bills it cannot pay, on a day that every month has.
NEXT = next(x for x in (date.today() + timedelta(days=n) for n in range(4, 8)) if x.day <= 28)


def database(d):
    """The real database as it is on the device (needs a rootable image): a copy, read here."""
    with tempfile.TemporaryDirectory() as tmp:
        for ext in ('', '-wal'):
            d.adb('pull', f'/data/data/{PKG}/files/SQLite/kompas.db{ext}', f'{tmp}/kompas.db{ext}', check=not ext)
        db = sqlite3.connect(f'{tmp}/kompas.db')
        try:
            one = lambda q: db.execute(q).fetchone()[0]  # noqa: E731
            cols = lambda t: {r[1] for r in db.execute(f'pragma table_info({t})')}  # noqa: E731
            synced = db.execute("select value from settings where key = 'lastSyncAt'").fetchone()
            return {
                'integrity': one('pragma integrity_check'), 'migrations': one('select count(*) from __drizzle_migrations'),
                '0043': 'owner_edited_at' in cols('receipts'), '0044': {'booking_ref', 'mail_at', 'moved_from'} <= cols('tasks'), '0045': 'reserve_since' in cols('commitments'),
                'tasks': db.execute('select title, due_at, due_time from tasks order by id').fetchall(),
                'cash': db.execute('select amount_cents, note from cash_log order by id').fetchall(),
                'fixed': db.execute('select label, amount_cents, due_day, reserve_cents from commitments order by id').fetchall(),
                'notices': db.execute('select kind, dedupe_key, payload_json from alerts where acknowledged_at is null order by id').fetchall(),
                'synced': synced and synced[0],
                'chat': db.execute('select role, content from chat_messages order by id').fetchall(), 'asked': db.execute("select task, ok, error from llm_calls where task = 'chat' order by id").fetchall(),
            }
        finally:
            db.close()


@contextmanager
def edited(d):
    """The database of the stopped app, to write in: it goes back as one file with the owner and the rights it had."""
    d.stop()
    folder = f'/data/data/{PKG}/files/SQLite'
    with tempfile.TemporaryDirectory() as tmp:
        for ext in ('', '-wal'):
            d.adb('pull', f'{folder}/kompas.db{ext}', f'{tmp}/kompas.db{ext}', check=not ext)
        db = sqlite3.connect(f'{tmp}/kompas.db')
        yield db
        db.commit()
        db.execute('pragma wal_checkpoint(truncate)')
        db.close()
        owner = d.sh(f"stat -c '%u:%g' {folder}/kompas.db").strip()
        d.sh(f'rm -f {folder}/kompas.db-wal {folder}/kompas.db-shm')
        d.adb('push', f'{tmp}/kompas.db', f'{folder}/kompas.db')
        d.sh(f'chown {owner} {folder}/kompas.db && chmod 660 {folder}/kompas.db && restorecon {folder}/kompas.db')


def adder(db):
    return lambda table, **row: db.execute(f"insert into {table} ({', '.join(row)}) values ({', '.join('?' * len(row))})", list(row.values())).lastrowid


# What Lidl and PLUS asked ten days ago, in cents: neither shop is asked anything on an emulator, so these receipts are their prices. PLUS has no eggs.
GOODS = (('Halfvolle melk', 'l', 1, 109, 139), ('Volkoren brood', 'pc', 1, 139, 179), ('Jong belegen kaas', 'kg', .5, 449, 599), ('Filterkoffie', 'kg', .5, 549, 699), ('Eieren', 'pc', 10, 249, None))


def put_lists(d):
    """Two shopping lists of five products and the two receipts behind their prices. The first compares Lidl and PLUS, the second Lidl and Albert Heijn, which is really asked."""
    today, now = date.today(), f'{date.today()}T08:00:00.000Z'
    with edited(d) as db:
        add, sub = adder(db), db.execute('select min(id) from subcategories').fetchone()[0]
        product = {name: add('products', subcategory_id=sub, canonical_name=name, unit=unit, created_at=now) for name, unit, *_ in GOODS}
        for shop, at in (('Lidl', 3), ('PLUS', 4)):
            lines = [g for g in GOODS if g[at]]
            receipt = add('receipts', source='photo', merchant=shop, purchased_at=str(today - timedelta(days=10)), total_cents=sum(g[at] for g in lines), status='confirmed', created_at=now)
            for g in lines:
                add('receipt_items', receipt_id=receipt, name=g[0].upper(), name_norm=g[0].lower(), qty=1, unit_price_cents=g[at], line_total_cents=g[at], product_id=product[g[0]], subcategory_id=sub, quantity_norm=g[2], unit_norm=g[1])
        monday = today - timedelta(days=today.weekday())
        for name, stores in ((LIST, '["lidl","plus"]'), (LIST_AH, '["lidl","ah"]')):
            one = add('shopping_lists', name=name, rhythm='week', starts_on=str(monday), ends_on=str(monday + timedelta(days=6)), stores=stores, created_at=now, updated_at=now)
            for n, g in enumerate(GOODS):
                add('shopping_items', list_id=one, text=g[0], product_id=product[g[0]], origin='typed', sort=n, updated_at=now)
    return 'two lists of five products; receipts of Lidl for €14.95 and of PLUS for €16.16, without eggs'


def started(d, before):
    """Starts the app and waits for the end of its first sync, which works out the notices: `before` is the time of the last one."""
    d.launch()
    d.wait(60, id='screen-today')
    end = time.time() + 90
    while time.time() < end:
        time.sleep(3)
        try:
            now = database(d)
        except sqlite3.DatabaseError:  # copied while the app was writing
            continue
        if now['synced'] and now['synced'] != before:
            return now
    raise Failed('the first sync did not end in 90 s')


def put_data(d):
    """
    A household written into the older version's database, because nothing on an emulator can bring it in: a bank account with its payments, a salary that came five days
    early, a rent of payday that went off the day before, savings with what was moved filed under Savings, a quarterly bill, a yearly bill still due in this period, two
    yearly costs that are only set aside for, and an order paid later.
    """
    today, now = date.today(), f'{date.today()}T08:00:00.000Z'
    with edited(d) as db:
        add = adder(db)
        cat = dict(db.execute('select key, id from categories').fetchall())
        for key, value in (('payday', str(NEXT.day)), ('payday.source', '"manual"')):
            db.execute('insert or replace into settings (key, value, updated_at) values (?, ?, ?)', (key, value, now))
        account = add('accounts', provider='camt', iban='NL00SMOK0000000001', name='Smoke account', balance_cents=BALANCE, balance_as_of=str(today), created_at=now)
        n = 0

        def paid(day, cents, name, category, **more):
            nonlocal n
            if day <= today:
                n += 1
                add('transactions', account_id=account, booking_date=str(day), amount_cents=cents, description_raw=name, counterparty_name=name, merchant_key=f'name:{name.upper()}', display_name=name,
                    category_id=cat[category], category_source='rule', source='camt', dedupe_hash=f'smoke:{n}', created_at=now, **more)

        def found(label, cents, cadence, day, key, dates=(), **more):
            seen = {'last_seen': str(dates[0]), 'detected_json': json.dumps({'seen': len(dates), 'lastSeen': str(dates[0]), 'dates': [str(x) for x in dates]})} if dates else {}
            return add('commitments', **{'label': label, 'amount_cents': cents, 'cadence': cadence, 'due_day': day.day, 'due_month': None if cadence == 'monthly' else day.month, 'category_id': cat['wonen'],
                                         'confirmed': 1, 'active': 1, 'merchant_key': key, **seen, **more})

        paydays = [month_on(NEXT, -k) for k in range(1, 9)]  # this period's first, then back
        salary = add('income_sources', label='Smoke salary', amount_cents=300000, cadence='monthly', day_of_month=NEXT.day, is_primary=1, confirmed=1, active=1, merchant_key='name:SMOKE SALARY')
        rents = [paydays[0] - timedelta(days=1), *paydays[1:]]
        rent = found('Smoke rent', RENT, 'monthly', NEXT, 'name:SMOKE RENT', rents)
        water_due = paydays[0] + timedelta(days=3)
        waters = [month_on(water_due, -3 * k) for k in range(4)]
        water = found('Smoke water', 9000, 'quarterly', water_due, 'name:SMOKE WATER', waters)
        car_due = today + timedelta(days=3)
        found('Smoke car', 60000, 'yearly', car_due, 'name:SMOKE CAR', [car_due.replace(year=car_due.year - y, day=min(car_due.day, 28)) for y in (1, 2, 3)])
        for i, (label, year, a_month) in enumerate((('Smoke holiday', 120000, 10000), ('Smoke insurance', 38500, 3000)), 1):  # the second one is not a twelfth: the owner's own
            found(label, year, 'yearly', month_on(today.replace(day=1), 5), f'provision:{i}', category_id=cat['sparen'], reserve_cents=a_month, detected_json='{"origin":"provision"}')
        db.execute('update goals set active = 0 where is_buffer = 1')
        add('goals', label='Smoke buffer', target_cents=300000, monthly_contribution_cents=SAVING, manual_balance_cents=50000, is_buffer=1, active=1)
        for k, day in enumerate(paydays):
            paid(day - timedelta(days=0 if k else 5), 300000, 'Smoke salary', 'inkomen', income_source_id=salary)
            paid(rents[k], -RENT, 'Smoke rent', 'wonen', commitment_id=rent)
            for after in (2, 9, 16):
                paid(day + timedelta(days=after), -5500, 'Smoke grocer', 'boodschappen')
        for day in waters:
            paid(day, -9000, 'Smoke water', 'wonen', commitment_id=water)
        paid(paydays[0] + timedelta(days=2), -SAVING, 'Smoke savings', 'sparen')  # to an account the bank does not show
        klarna = add('liabilities', label='Klarna', provider='klarna', opening_balance_cents=7500, current_balance_cents=7500, updated_at=now)
        add('liability_purchases', liability_id=klarna, merchant='Smoke shop', amount_cents=7500, plan='pay_later_30', first_due=str(today + timedelta(days=9)), instalments=1, remaining_cents=7500, source='mail', created_at=now)
    return (f'{n} payments, payday {NEXT}, the last salary on {paydays[0] - timedelta(days=5)}, the last rent on {rents[0]}, {euro(SAVING)} filed under Savings, '
            f'a yearly bill of €600 due on {car_due}, a quarterly bill, two yearly costs and an order paid later')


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
    d, step = r.d, r.step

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

    figures = {}
    said = lambda lines: ', '.join(f'{k} {v}' for k, v in lines.items())  # noqa: E731

    def look(name):
        """Today, Due and the Inbox at this moment: the figures from the screen, the notices from the database."""
        seen = {'left': r.left_to_spend(), 'open': r.tile('Fixed costs still to pay')}
        r.row['shots'].append(r.shot(f'{name}-today'))
        seen['due'] = r.due(name)
        r.inbox(name)
        return seen

    kinds = lambda state: sorted({k for k, *_ in state['notices']})  # noqa: E731

    def bank_data():
        before = database(d)['synced']
        note = put_data(d)
        figures['old'] = started(d, before)
        figures['before'] = look('old')
        return f"{note}. Notices: {', '.join(kinds(figures['old']))}. {said(figures['before']['left'])}"

    def update():
        d.sh('input keyevent KEYCODE_HOME')
        time.sleep(3)
        before = database(d)
        if not before['0045']:
            raise Failed(f'the older version is from before Clarity C6: {before}')
        d.adb('install', '-r', a.new, timeout=180)
        started(d, before['synced'])
        if not d.pid():
            raise Failed('the app is not running')
        d.sh('input keyevent KEYCODE_HOME')
        time.sleep(2)
        after = figures['new'] = database(d)
        d.launch()
        d.wait(30, id='screen-today')
        if after['integrity'] != 'ok' or not (after['0043'] and after['0044'] and after['0045']) or after['migrations'] < before['migrations']:
            raise Failed(f'the migrations did not land: {after}')
        if any(after[t] != before[t] for t in ('tasks', 'cash', 'fixed')):
            raise Failed(f'the rows changed: {before} -> {after}')
        return f"migrations {before['migrations']} to {after['migrations']}, integrity ok, unchanged in the database: {len(after['tasks'])} task, {len(after['fixed'])} fixed costs, {len(after['cash'])} cash payment"

    FALSE = ('commitment_risk', 'income_missing', 'savings_not_moved')

    def compare():
        """The older version is main, with known problems part two in it. A shopping list touches no money, so every figure, every row of Due and the notices stay as they are."""
        old, before, after = figures['old'], figures['before'], look('new')
        note = f"BEFORE {before}, notices {kinds(old)}. AFTER {after}, notices {kinds(figures['new'])}"
        print(note, flush=True)
        wrong = [f'{what} is not the same' for what, key in (('Left to spend or a line of it', 'left'), ('Fixed costs still to pay', 'open'), ('Due', 'due')) if before[key] != after[key]]
        if not before['due']:
            wrong.append('Due lists nothing')
        if not set(kinds(old)) <= set(kinds(figures['new'])) or set(FALSE) & set(kinds(figures['new'])):
            wrong.append('the notices are not the same, or one is false')
        if wrong:
            raise Failed('; '.join(wrong) + '. ' + note)
        return f"Left to spend {after['left']['Left to spend']}, still to pay {euro(after['open'])}, {len(after['due'])} rows of Due and the notices {kinds(figures['new'])}: all the same"

    database_time = lambda: database(d)['synced']  # noqa: E731

    def fresh():
        """A better rule does not take a notice away. With all of them gone, the new version gives its own."""
        with edited(d) as db:
            db.execute('delete from alerts')
        now = started(d, figures['new']['synced'])
        r.inbox('fresh')
        if set(FALSE) & set(kinds(now)):
            raise Failed(f"a false notice: {[x for x in now['notices'] if x[0] in FALSE]}")
        return f'its own notices: {kinds(now)}'

    step('Old version: install and start', install_old)
    step('Old version: add a reminder with a date', add_reminder)
    step('Old version: add a fixed cost', add_fixed)
    step('Old version: add a cash payment', add_cash)
    step('Old version: a household in its database, and Today, Due and the Inbox', bank_data)
    old = [s['step'] for s in r.steps]
    updated = 'Update: install over it and start'
    step(updated, update, needs=old)

    step('Update: the reminder is still in the Agenda', lambda: (r.tab('Agenda', 'screen-agenda'), see_reminder())[1], needs=(updated,))
    step('Update: the fixed cost is still there', see_fixed, needs=(updated,))
    compared = 'Update: Today, Due and the Inbox, before and after'
    step(compared, compare, needs=(updated,))
    step('Update: no false notice comes back', fresh, needs=(updated,))

    def yearly(chip='Yearly and quarterly'):
        drawer('fixed', 'screen-plan-fixed')
        d.tap(text=chip)
        d.wait(id='screen-plan-fixed-yearly')

    def assistant():
        """
        The codes for the names of people run in the phone's own engine: a question goes as far as the network, where nobody answers. Without them it would stop before that.
        What the request holds is tested in chatNames.test.ts: a release build talks to no server on this machine.
        """
        question = 'What did I pay Smoke this month'
        with edited(d) as db:
            db.execute("insert or replace into settings (key, value, updated_at) values ('ai.default', ?, ?)", (json.dumps({'providerId': 'custom', 'baseUrl': 'https://127.0.0.1:9/v1', 'model': 'none'}), f'{date.today()}T08:00:00.000Z'))
        started(d, database_time())
        r.top()
        d.tap(desc='Assistant')
        d.wait(30, id='screen-chat')
        d.type(question)
        d.tap(desc='Send')
        end = time.time() + 60
        while not (now := database(d))['asked']:
            if time.time() > end:
                raise Failed(f"no request was made in 60 s: {now['chat']}")
            time.sleep(3)
        r.row['shots'].append(r.shot('assistant-asked'))
        with edited(d) as db:
            for q in ("delete from settings where key = 'ai.default'", 'delete from chat_messages', 'delete from llm_calls'):
                db.execute(q)
        started(d, database_time())
        if now['chat'] != [('user', question)] or [x[:2] for x in now['asked']] != [('chat', 0)]:
            raise Failed(f"the thread {now['chat']}, the requests {now['asked']}")
        return f"kept as it was typed; the request ended with: {now['asked'][0][2]}"

    step('Assistant: a question goes as far as the network', assistant, needs=(updated,))
    step('Update: the yearly costs are fixed costs', lambda: (r.tab('Plan', 'screen-plan'), yearly(), r.read(
        'Smoke holiday', '€1,200.00', '€100 per month set aside', 'Smoke insurance', '€385.00', '€30 per month set aside', 'Smoke water', 'quarterly', 'Smoke car', '€600.00', scroll=2))[2], needs=(updated,))

    # ------------------------------------------------------------------------------------------ 2. shopping lists on real data
    # Clarity C11, without an AI key: what the receipts say, the page's words about it, and what the owner can say. Lidl and PLUS are asked nothing.
    def follow(**want):
        def run():
            d.scroll_to(**want)
            d.tap(**want)
        return run

    def open_list(name=LIST, tab='Shopping'):
        r.tab(tab, 'screen-shopping')
        r.top()
        follow(text=name)()

    def lists():
        note = put_lists(d)
        d.launch()
        d.wait(60, id='screen-today')
        return note

    def close_sheet():
        d.back()
        d.wait(gone=True, id='sheet-panel')

    def whole_list(words, id='screen-list-detail-prices', shots=None):
        """The card with the shops: Lidl is the cheapest found for the five products; PLUS has a guess for the eggs."""
        r.top()
        r.read(words['suggested-plan'], words['the-whole-list-per-shop'], 'Lidl', words['cheapest-found'], words['from-the-prices-kompas-found'], id=id, scroll=6, shots=shots)

    said_no = 'Albert Heijn prices are not available right now.'

    def ask_ah():
        """
        Albert Heijn is really asked, as the app does it without an account. What it says is not up to this test: either its products are there and
        nobody judged them, or the page names it. Lidl's prices are known from the first list, so the page is there already and says "Check again".
        """
        open_list(LIST_AH)
        follow(text='Check again')()
        time.sleep(2)
        d.wait(90, gone=True, text='Checking prices')
        d.wait(30, text='Check again')
        if norm(said_no) in d.dump().texts():
            r.read(said_no, scroll=1, shots='list-no-answer')
            return 'Albert Heijn did not answer: the page says so'
        figures['ah'] = True
        r.read('Without an AI key, Kompas counts few prices.', 'Add a key', 'alternative?', scroll=5, shots='list-no-key')
        return 'Albert Heijn answered: the page says that without a key few of its prices count'

    def this_is_it():
        if not figures.get('ah'):
            return 'not tried: Albert Heijn did not answer'
        r.top()
        follow(text=GOODS[0][0])()
        r.read('Is this it?', 'This is it', 'Not this', scroll=4, shots='item-question')
        follow(text='This is it')()
        # the wrong tap is put right: it is a question again, and is answered once more
        d.wait(10, text='Change')
        follow(text='Change')()
        d.wait(10, gone=True, text='Change')
        follow(text='This is it')()
        r.read('Other products found', 'Change', scroll=4, shots='item-answered')
        with edited(d) as db:
            kept = db.execute("select title_norm, verdict from price_verdicts where prompt_version = 'owner'").fetchall()
        d.launch()
        d.wait(60, id='tab-bar')
        if len(kept) != 1 or kept[0][1] != 'use':
            raise Failed(f"the owner's answer is not in the database: {kept}")
        return f'kept: {kept[0][0]}'

    ready = 'Lists: two lists and two receipts in the database'
    step(ready, lists, needs=(updated,))
    checked = 'Lists: check prices without a key'
    step(checked, lambda: (open_list(), follow(text='Check prices')(), d.wait(60, text='Check again'), whole_list(EN, shots='list-real'), r.read('€14.95', '1 estimated', scroll=1))[4], needs=(ready,))

    def guessed():
        """Milk has a price at both shops. The eggs have one at Lidl only: beside a guess nothing is called the cheapest (S-61)."""
        follow(text=GOODS[0][0])()
        r.read('Cheapest found: Lidl', scroll=1)
        close_sheet()
        follow(text='Eieren')()
        r.read('Estimated', 'based on the other shops', 'An estimate is never the cheapest price.', scroll=3)
        if any(x.startswith('Cheapest found:') for x in d.dump().texts()):
            raise Failed('a shop is called the cheapest beside a guess')

    step('Lists: the cheapest shop of an item, and a guess', guessed, needs=(checked,))
    step('Lists: the plans, choose one, and back to the prices', lambda: (close_sheet(), r.top(), follow(text='Suggested plan')(), r.read('Plans', 'One shop', 'From the prices Kompas found.', scroll=3), d.tap(text='Use this plan'),
                                                                           r.read('One shop', 'Change plan', id='screen-list-detail-plan'), follow(text='Back to prices')(), whole_list(EN))[7], needs=(checked,))

    def change():
        """Two packs of eggs instead of one: what was checked is another list by now."""
        r.top()
        follow(text='Eieren')()
        follow(text='Edit item')()
        d.tap(desc=EN['more'])
        d.tap(text='Save')
        d.wait(gone=True, id='sheet-panel')
        r.top()
        r.read('The list or the day changed after this check. Check again to compare the shops.', scroll=4)
        if d.dump().find(text='Cheapest found'):
            raise Failed('a shop is still called the cheapest')

    step('Lists: after a change nothing is named until the next check', lambda: (change(), follow(text='Check again')(), d.wait(60, text='Cheapest found'), whole_list(EN))[3], needs=(checked,))
    step('Lists: the Shopping page has the cheapest shop found', lambda: (d.back(), r.read(LIST, 'cheapest found', 'Lidl', id='screen-shopping', scroll=3))[1], needs=(checked,))
    step('Lists: Albert Heijn, without a key', ask_ah, needs=(ready,))
    step('Lists: "This is it"', this_is_it, needs=('Lists: Albert Heijn, without a key',))

    # --------------------------------------------------------------------------------------------------------- 3. demo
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

    page('Today', tab('Today', 'screen-today'),
         read('Left to spend', '€309.30', 'Balance', '€2,052.55', 'Fixed costs still to pay', '€1,150.00', 'Outstanding', '€412.00', 'Coming up', 'Odido', 'Budgets', 'Latest transactions', scroll=8, shots='today-scroll'))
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
    page('Plan', tab('Plan', 'screen-plan'), read('Your plan', 'Left to spend', '€309.30', 'Due', '€27 this period', 'Income', 'Fixed costs', 'Outstanding', 'Budgets', 'Savings', 'Wishes', '€384 in wishes', scroll=2))
    due = read('Due this period', '€27.00', 'Odido', 'Certain', 'Left after €1,969.31', 'Rent', '€1,150.00', 'Left after €3,616.23', id='screen-plan-due', scroll=5, shots='due-scroll')
    fixed_yearly = read('€165 per month set aside', 'Holiday', 'yearly, July', '€1,200.00', '€100 per month set aside', id='screen-plan-fixed-yearly', scroll=3, shots='yearly-scroll')
    page('Due', follow(text='Due'), due)
    page('Back returns from Due to Plan', back_to('screen-plan'))
    page('Savings', follow(text='Savings'), read('Buffer', '€960', 'After buffer', 'New laptop', 'Health', 'Savings rate', 'Discretionary', id='screen-plan-savings', scroll=5, shots='savings-scroll'))
    page('Back returns from Savings to Plan', back_to('screen-plan'))
    page('Yearly and quarterly fixed costs', yearly, fixed_yearly)
    page('Back returns from Fixed costs to Plan', back_to('screen-plan'))

    def text_size(scale):
        """Android's own setting; the app reads it when it starts. Demo mode and, on real data, the language are kept over a start."""
        d.sh(f'settings put system font_scale {scale}')
        d.stop()
        d.launch()
        d.wait(60, id='tab-bar')

    page('Agenda', tab('Agenda', 'screen-agenda'), read('Overdue', 'Rent', '€1,150.00', 'Tandarts — controle', 'Klarna', '€47.50', scroll=3))
    page('Shopping', tab('Shopping', 'screen-shopping'), read('3 open lists', 'Bakker en markt', '€11.80', 'Finished', 'Browse', 'Shops', scroll=6))
    # Clarity C11: a list, where the prices of its shops come from, and its prices after a check (the demo asks no shop).
    # The demo stays in the state "prices" until the app starts again, and that is in the id of other pages: so the largest text comes after it.
    page('A list', r.top, follow(id='list-card-1'), read('0 of 12', 'Check prices', id='screen-list-detail', scroll=2))
    page('The shops of a list', follow(text='Shops'), read('Shops for this list', 'shop app signed in · offers included', 'Lidl Plus offers · prices from your own receipts', 'from your receipts only', scroll=2))
    page('Back closes the shops of the list', back_to('screen-list-detail'), lambda: d.wait(gone=True, id='sheet-panel'))
    whole = ('Suggested plan', 'The whole list per shop', 'Jumbo', '€40.70', 'Cheapest found', '1 estimated', '€34.46', '1 item without a price', 'Cheaper at two shops: Lidl + Albert Heijn', 'From the prices Kompas found.', 'Check again')
    page('Check prices', follow(text='Check prices'), read(*whole, id='screen-list-detail-prices', scroll=5, shots='list-prices'))
    page('Where an item is cheapest', follow(id='item-4'), read('Cheapest found: Albert Heijn with the offer', 'Edit item', scroll=2))
    page('Back returns from the item to the list, and to Shopping', back_to('screen-list-detail-prices'), lambda: d.wait(gone=True, id='sheet-panel'), back_to('screen-shopping'))

    # What only a phone shows: the longest rows of Clarity C6 at the largest text of Android's own settings.
    big = 'Largest text: start the app at 200 %'
    step(big, lambda: (text_size('2.0'), r.read('Left to spend'))[1], needs=(on,))
    # K-15: every part of Today, to be looked at: no amount or name breaks, and nothing is cut off.
    step('Largest text: Today', lambda: (r.tab('Today', 'screen-today'), r.top(), r.read('How is this calculated?', '€1,150.00', EN['latest-transactions'], id='screen-today', scroll=12, shots='large-today'))[2], needs=(big,))
    step('Largest text: Due', lambda: (r.tab('Plan', 'screen-plan'), follow(text='Due')(), due())[2], needs=(big,))
    step('Largest text: Yearly and quarterly', lambda: (r.tab('Plan', 'screen-plan'), yearly(), fixed_yearly())[2], needs=(big,))
    step("Largest text: a list's prices", lambda: (r.tab('Shopping', 'screen-shopping'), follow(id='list-card-1')(), follow(text='Check prices')(), r.read(*whole, id='screen-list-detail-prices', scroll=9, shots='large-list'))[3], needs=(big,))
    step('Largest text: the plans of a list', lambda: (r.top(), follow(text='Suggested plan')(), r.read('Two shops', 'cheaper than your usual shop', 'Cheapest per item', 'One shop', 'Use this plan', scroll=8, shots='large-plans'))[2], needs=(big,))
    step('Largest text: back to the normal size', lambda: text_size('1.0'), needs=(on,))
    page('Inbox with alerts', tab('Today', 'screen-today'), tap(starts='Inbox'), read('Energy ends on 1 Mar', 'bol.com receipt recorded', '€23 today', id='screen-inbox', scroll=2))
    page('Back returns from the Inbox to Today', back_to('screen-today'))
    page('Settings Sources', settings, tap(text='Sources'), read('Bank', 'Statement import', 'Shop apps', 'E-mail', 'Scan', id='screen-settings-sources', scroll=2))
    page('Settings Banks', tap(text='Bank'), read('ABN AMRO', 'connected', 'bunq', 'expires in 3 days', 'Imported statements', 'Add bank', id='screen-settings-banks'))
    page('Back returns from Banks step by step to Today', back_to('screen-settings-sources'), back_to('screen-settings'), back_to('screen-today'))
    sent = 'your-ai-model-sees-a-code-instead-of-the-names-o'  # below the fold of its frame, so no comparison of pictures sees it
    page('Settings Assistant says what is sent', settings, follow(text='Assistant'), read('What is sent', EN[sent], id='screen-settings-ai', scroll=4, shots='what-is-sent'))
    page('Back returns from the Assistant to Today', back_to('screen-settings'), back_to('screen-today'))

    # ------------------------------------------------------------------------------------------- 4. Dutch and Arabic on real data
    # Demo mode does not keep the language over the start that the text size needs, so both read the real list.
    def dutch():
        demo_switch()
        d.wait(gone=True, text='€309.30')
        settings()
        d.tap(text='Language')
        d.tap(id='lang-nl')
        d.wait(text=NL['language'])
        text_size('2.0')

    def list_prices(words, prefix):
        """The Shopping page, the list, an item with a guess, a question and the plans, at the largest text: the pictures show whether anything is cut off."""
        r.tab(words['shopping'], 'screen-shopping')
        r.top()
        d.scroll_to(text=words['cheapest-found-2'])
        r.read(LIST, words['cheapest-found-2'], 'Lidl', shots=f'{prefix}-shopping')
        follow(text=LIST)()
        whole_list(words, shots=f'{prefix}-list')
        follow(text='Eieren')()
        r.read(words['estimated'], words['based-on-the-other-shops'], words['an-estimate-is-never-the-cheapest-price'], scroll=6, shots=f'{prefix}-item')
        close_sheet()
        r.top()
        follow(text=words['suggested-plan'])()
        r.read(words['one-shop'], words['from-the-prices-kompas-found'], scroll=6, shots=f'{prefix}-plans')
        close_sheet()
        if figures.get('ah'): # another product of the second list, which nobody answered about
            open_list(LIST_AH, tab=words['shopping'])
            follow(text=GOODS[1][0])()
            r.read(words['is-this-it'], words['this-is-it'], words['not-this'], scroll=8, shots=f'{prefix}-question')
            close_sheet()

    nl_big = 'Dutch, largest text: switch the language and start the app at 200 %'
    step(nl_big, dutch, needs=(updated,))
    step("Dutch, largest text: a list's prices, an item and the plans", lambda: list_prices(NL, 'dutch-large'), needs=(nl_big, checked))
    step('Dutch, largest text: back to the normal size, and to demo mode', lambda: (text_size('1.0'), demo_switch(NL['settings'], NL['diagnostics'], NL['demo-data'], NL['today']))[1], needs=(updated,))

    # Real data first: there the language is kept over the restart that the mirrored layout needs. Then the demo, in Arabic.
    def arabic():
        demo_switch(NL['settings'], NL['diagnostics'], NL['demo-data'], NL['today'])
        d.wait(gone=True, text='€ 309,30')
        settings(NL['settings'])
        d.tap(text=NL['language'])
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
    # On the real data, because demo mode does not keep the language over the start that the text size needs.
    ar_big = 'Arabic, largest text: start the app at 200 %'
    step(ar_big, lambda: (text_size('2.0'), mirrored())[1], needs=(ar,))
    step('Arabic, largest text: Today', lambda: (r.tab('اليوم', 'screen-today'), r.top(), r.read(AR['how-is-this-calculated'], AR['latest-transactions'], id='screen-today', scroll=12, shots='arabic-large-today'))[2], needs=(ar_big,))
    step('Arabic, largest text: Due', lambda: (r.tab('الخطة', 'screen-plan'), follow(text=AR['due'])(), r.read(AR['due'], 'Klarna', 'Smoke rent', id='screen-plan-due', scroll=5, shots='arabic-large-due'))[2], needs=(ar_big,))
    step('Arabic, largest text: Yearly and quarterly', lambda: (r.tab('الخطة', 'screen-plan'), yearly(AR['yearly-and-quarterly']), r.read(
        'Smoke holiday', 'Smoke insurance', 'Smoke water', scroll=5, shots='arabic-large-yearly'))[2], needs=(ar_big,))
    step("Arabic, largest text: a list's prices, an item and the plans", lambda: list_prices(AR, 'arabic-large'), needs=(ar_big, checked))
    step('Arabic, largest text: back to the normal size', lambda: (text_size('1.0'), mirrored())[1], needs=(ar,))
    ar_on = 'Arabic: switch demo mode on'
    step(ar_on, lambda: (demo_switch('الإعدادات', 'التشخيص', 'بيانات تجريبية', 'اليوم'), mirrored(), r.read('المتاح للإنفاق'))[2], needs=(ar,))
    for name, label, id, texts in (
        ('Money', 'المال', 'screen-money', ('الوارد', 'الصادر', 'المتبقي', 'حسب الفئة', 'السكن')),
        ('Plan', 'الخطة', 'screen-plan', ('خطتك',)),
        ('Agenda', 'الأجندة', 'screen-agenda', ('المهام',)),
        ('Shopping', 'التسوق', 'screen-shopping', ('مفتوحة', 'Bakker en markt')),
    ):
        step(f'Arabic: {name}', lambda label=label, id=id, texts=texts: (r.tab(label, id), r.read(*texts, scroll=3))[1], needs=(ar_on,))
    step('Arabic: Due', lambda: (r.tab('الخطة', 'screen-plan'), follow(text=AR['due'])(), r.read(AR['due-this-period'], 'Klarna', id='screen-plan-due', scroll=3))[2], needs=(ar_on,))
    step('Arabic: Savings', lambda: (r.tab('الخطة', 'screen-plan'), follow(text=AR['savings'])(), r.read(AR['after-buffer'], AR['health'], id='screen-plan-savings', scroll=4))[2], needs=(ar_on,))
    step('Arabic: Yearly and quarterly', lambda: (r.tab('الخطة', 'screen-plan'), yearly(AR['yearly-and-quarterly']))[1], needs=(ar_on,))
    step('Arabic: What changed, and back', lambda: (r.tab('المال', 'screen-money'), follow(text='ما الذي تغيّر')(), r.read('التسريبات', id='screen-money-changed'),
                                                   r.row['shots'].append(r.shot('arabic-changed')), back_to('screen-money')())[4], needs=(ar_on,))
    step('Arabic: Settings, what is sent', lambda: (r.tab('اليوم', 'screen-today'), settings('الإعدادات'), follow(text=AR['assistant'])(), r.read(AR['what-is-sent'], AR[sent], id='screen-settings-ai', scroll=4, shots='arabic-what-is-sent'))[3], needs=(ar_on,))
    # Last: the demo stays in the state "prices" after a check, and that is in the id of other pages.
    step('Arabic: the shops of a list', lambda: (r.tab('التسوق', 'screen-shopping'), r.top(), follow(id='list-card-1')(), d.wait(30, id='screen-list-detail'), follow(text=AR['shops'])(), r.read(
        AR['shops-for-this-list'], AR['lidl-plus-offers-prices-from-your-own-receipts'], AR['from-your-receipts-only'], scroll=2))[5], needs=(ar_on,))
    step('Arabic: Check prices', lambda: (back_to('screen-list-detail')(), d.wait(gone=True, id='sheet-panel'), follow(text=AR['check-prices'])(), r.read(
        AR['suggested-plan'], AR['the-whole-list-per-shop'], AR['cheapest-found'], AR['check-again'], id='screen-list-detail-prices', scroll=5, shots='arabic-list-prices'))[3], needs=('Arabic: the shops of a list',))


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
