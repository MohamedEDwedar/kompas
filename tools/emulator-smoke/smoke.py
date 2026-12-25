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
AR = json.loads((Path(__file__).resolve().parents[2] / 'i18n/ar.json').read_text('utf8'))
in_cents = lambda shown: int(re.sub(r'\D', '', shown)) * (-1 if shown[0] in '−-' else 1)  # noqa: E731 - '−€1,234.56' as the app writes it
AMOUNT = re.compile(r'^[−-]? ?€[\d,]+(?:\.\d\d)?$')
euro = lambda cents: f'€{cents / 100:,.2f}'  # noqa: E731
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
                '0045': 'reserve_cents' in cols('commitments'),
                '0046': {'fits_on', 'your_cents', 'goal_id', 'saved_cents'} <= cols('wishlist') and 'starts_on' in cols('goals'),
                'plans': db.execute('select g.label, g.target_cents, g.monthly_contribution_cents, g.starts_on, g.deadline, g.active, w.status, w.fits_on, w.goal_id is not null from wishlist w join goals g on g.label = w.label order by g.id').fetchall() if 'goal_id' in cols('wishlist') else [],
                # What is set aside a month: the old yearly costs' own column, else each quarterly or yearly fixed cost's reserve or its share.
                'provisions': dict(db.execute('select label, monthly_set_aside_cents from provisions where active = 1').fetchall()),
                'reserves': dict(db.execute("select label, coalesce(reserve_cents, round(amount_cents / case cadence when 'quarterly' then 3.0 else 12.0 end)) from commitments where cadence <> 'monthly' and active = 1").fetchall())
                if 'reserve_cents' in cols('commitments') else {},
                'since': dict(db.execute("select label, reserve_since from commitments where cadence <> 'monthly'").fetchall()) if 'reserve_since' in cols('commitments') else {},
                'months': dict(db.execute("select label, due_month from commitments where cadence <> 'monthly'").fetchall()),
            }
        finally:
            db.close()


def day_in(n, day):
    """The `day` of the month `n` months from this one; 0 is the last day of the month before it."""
    m = date.today().year * 12 + date.today().month - 1 + n
    first = date(m // 12, m % 12 + 1, 1)
    return first - timedelta(days=1) if day == 0 else first.replace(day=day)


def put_data(d):
    """
    A bank account with its payments, a salary and payday, a rent, a quarterly bill, a yearly bill still due in this period, two yearly costs with
    their set-aside and an order paid later: written into the older version's database, because nothing on an emulator can bring them in. Only columns every version has.
    """
    d.stop()
    folder = f'/data/data/{PKG}/files/SQLite'
    today, now = date.today(), f'{date.today()}T08:00:00.000Z'
    with tempfile.TemporaryDirectory() as tmp:
        for ext in ('', '-wal'):
            d.adb('pull', f'{folder}/kompas.db{ext}', f'{tmp}/kompas.db{ext}', check=not ext)
        db = sqlite3.connect(f'{tmp}/kompas.db')

        def add(table, **row):
            return db.execute(f"insert into {table} ({', '.join(row)}) values ({', '.join('?' * len(row))})", list(row.values())).lastrowid

        cat = dict(db.execute('select key, id from categories').fetchall())
        for key, value in (('payday', '24'), ('payday.source', '"manual"')):
            db.execute('insert or replace into settings (key, value, updated_at) values (?, ?, ?)', (key, value, now))
        account = add('accounts', provider='camt', iban='NL00SMOK0000000001', name='Smoke account', balance_cents=500000, balance_as_of=str(today), created_at=now)
        n = 0

        def paid(day, cents, name, category, **more):
            nonlocal n
            if day <= today:
                n += 1
                add('transactions', account_id=account, booking_date=str(day), amount_cents=cents, description_raw=name, counterparty_name=name, merchant_key=f'name:{name.upper()}', display_name=name,
                    category_id=cat[category], category_source='rule', source='camt', dedupe_hash=f'smoke:{n}', created_at=now, **more)

        salary = add('income_sources', label='Smoke salary', amount_cents=300000, cadence='monthly', day_of_month=24, is_primary=1, confirmed=1, active=1, merchant_key='name:SMOKE SALARY')
        rent = add('commitments', label='Smoke rent', amount_cents=90000, cadence='monthly', due_day=1, category_id=cat['wonen'], confirmed=1, active=1, merchant_key='name:SMOKE RENT', last_seen=str(day_in(0, 1)))
        # A bill of the 1st, the last one booked a day early: on the last day of the month before. It is this month's all the same.
        seen = [day_in(-9, 1), day_in(-6, 1), day_in(-3, 1), day_in(0, 0)]
        water = add('commitments', label='Smoke water', amount_cents=9000, cadence='quarterly', due_day=1, category_id=cat['wonen'], confirmed=1, active=1, merchant_key='name:SMOKE WATER',
                    last_seen=str(seen[-1]), detected_json=json.dumps({'seen': 4, 'lastSeen': str(seen[-1]), 'dates': [str(x) for x in reversed(seen)]}))
        # A yearly bill found by the bank that falls due in the period of the update, and is still to be paid.
        due = min(today + timedelta(days=5), day_in(1 if today.day >= 24 else 0, 23))
        paid_on = [str(due.replace(year=due.year - y, day=min(due.day, 28))) for y in (1, 2, 3)]
        add('commitments', label='Smoke car', amount_cents=60000, cadence='yearly', due_day=due.day, due_month=due.month, category_id=cat['wonen'], confirmed=1, active=1, merchant_key='name:SMOKE CAR',
            last_seen=paid_on[0], detected_json=json.dumps({'seen': 3, 'lastSeen': paid_on[0], 'dates': paid_on}))
        for back in range(7, -1, -1):
            paid(day_in(-back, 24), 300000, 'Smoke salary', 'inkomen', income_source_id=salary)
            paid(day_in(-back, 1), -90000, 'Smoke rent', 'wonen', commitment_id=rent)
            for day in (6, 13, 27):
                paid(day_in(-back, day), -5500, 'Smoke grocer', 'boodschappen')
        for day in seen:
            paid(day, -9000, 'Smoke water', 'wonen', commitment_id=water)
        for label, year, month in (('Smoke holiday', 120000, 10000), ('Smoke insurance', 38500, 3000)):  # the second one is not a twelfth: the owner's own
            add('provisions', label=label, annual_amount_cents=year, monthly_set_aside_cents=month, next_due=str(day_in(5, 1)), category_id=cat['sparen'], active=1)
        klarna = add('liabilities', label='Klarna', provider='klarna', opening_balance_cents=7500, current_balance_cents=7500, updated_at=now)
        add('liability_purchases', liability_id=klarna, merchant='Smoke shop', amount_cents=7500, plan='pay_later_30', first_due=str(today + timedelta(days=9)), instalments=1, remaining_cents=7500, source='mail', created_at=now)
        db.commit()
        db.execute('pragma wal_checkpoint(truncate)')
        db.close()
        owner = d.sh(f"stat -c '%u:%g' {folder}/kompas.db").strip()
        d.sh(f'rm -f {folder}/kompas.db-wal {folder}/kompas.db-shm')
        d.adb('push', f'{tmp}/kompas.db', f'{folder}/kompas.db')
        d.sh(f'chown {owner} {folder}/kompas.db && chmod 660 {folder}/kompas.db && restorecon {folder}/kompas.db')
    return f'{n} payments, a salary, a rent, a quarterly bill, a yearly bill of €600 due on {due}, two yearly costs and an order paid later'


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

    def bank_data():
        note = put_data(d)
        d.launch()
        d.wait(60, id='screen-today')
        time.sleep(5)  # the start's own sync
        figures['before'] = r.left_to_spend()
        return f"{note}. {said(figures['before'])}"

    def update():
        d.sh('input keyevent KEYCODE_HOME')
        time.sleep(3)
        before = figures['old'] = database(d)
        if before['0045'] or before['0046']:
            raise Failed(f'the older version has the new columns already: {before}')
        d.adb('install', '-r', a.new, timeout=180)
        d.launch()
        d.wait(60, id='screen-today')
        time.sleep(5)  # the start's own sync, and the logger's file
        if not d.pid():
            raise Failed('the app is not running')
        d.sh('input keyevent KEYCODE_HOME')
        time.sleep(2)
        after = figures['new'] = database(d)
        d.launch()
        d.wait(30, id='screen-today')
        if after['integrity'] != 'ok' or not (after['0043'] and after['0044'] and after['0045'] and after['0046']) or after['migrations'] <= before['migrations']:
            raise Failed(f'the migrations did not land: {after}')
        # The fixed costs that were there stay as they were; the yearly costs of the older version join them.
        if any(after[t] != before[t] for t in ('tasks', 'cash')) or after['fixed'][:len(before['fixed'])] != before['fixed']:
            raise Failed(f'the rows changed: {before} -> {after}')
        return f"migrations {before['migrations']} to {after['migrations']}, integrity ok, unchanged in the database: {len(after['tasks'])} task, {len(before['fixed'])} fixed costs, {len(after['cash'])} cash payment; {len(after['fixed']) - len(before['fixed'])} yearly costs joined the fixed costs"

    def set_aside():
        """Clarity C6: what the older version set aside for its yearly costs is still set aside, and every quarterly or yearly fixed cost now is."""
        old, new, term = figures['old'], figures['new'], '− Yearly fixed costs'
        after = r.left_to_spend()
        note = f"BEFORE {said(figures['before'])}. AFTER {said(after)}. Set aside in the database: {old['provisions']} -> {new['reserves']}"
        lost = {k: v for k, v in old['provisions'].items() if new['reserves'].get(k) != v}
        if lost or new['provisions']:
            raise Failed(f'not set aside any more: {lost}, still a yearly cost of the old kind: {new["provisions"]}. {note}')
        for lines, cents in ((figures['before'], sum(old['provisions'].values())), (after, sum(new['reserves'].values()))):
            if lines.get(term) != euro(cents):
                raise Failed(f'{term} is {lines.get(term)} on the screen, {euro(cents)} in the database. {note}')
        if new['months'].get('Smoke water') != date.today().month:
            raise Failed(f"the quarterly bill of the 1st, booked a day early, is due in month {new['months'].get('Smoke water')}. {note}")
        # Set aside from today on, but for the two yearly costs that were before. What could not be set aside yet still counts in the bill's own period, so the
        # yearly bill of €600 takes off as much as it did. Only the quarterly one is new: it had no month, and counted in no period.
        day = d.sh('date +%F').strip()
        if new['since'] != {'Smoke water': day, 'Smoke car': day, 'Smoke holiday': None, 'Smoke insurance': None}:
            raise Failed(f"set aside since {new['since']}. {note}")
        water = 3000 + (6000 if date.today().day < 24 else 0)
        fell = in_cents(figures['before']['Left to spend']) - in_cents(after['Left to spend'])
        if fell != water or after.get('Smoke car') != euro(55000):
            raise Failed(f"Left to spend fell by {euro(fell)}, not by the quarterly bill's {euro(water)}; the yearly bill of €600 counts {after.get('Smoke car')} under Fixed costs, not {euro(55000)}. {note}")
        return f"Left to spend {figures['before']['Left to spend']} -> {after['Left to spend']}: less {euro(water)}, the quarterly bill that counted nowhere. {note}"

    step('Old version: install and start', install_old)
    step('Old version: add a reminder with a date', add_reminder)
    step('Old version: add a fixed cost', add_fixed)
    step('Old version: add a cash payment', add_cash)
    step('Old version: a bank account and yearly costs in its database, and Left to spend', bank_data)
    old = [s['step'] for s in r.steps]
    updated = 'Update: install over it and start'
    step(updated, update, needs=old)

    step('Update: the reminder is still in the Agenda', lambda: (r.tab('Agenda', 'screen-agenda'), see_reminder())[1], needs=(updated,))
    step('Update: the fixed cost is still there', see_fixed, needs=(updated,))
    step('Update: Left to spend and what is set aside, before and after', set_aside, needs=(updated,))

    def yearly(chip='Yearly and quarterly'):
        drawer('fixed', 'screen-plan-fixed')
        d.tap(text=chip)
        d.wait(id='screen-plan-fixed-yearly')

    step('Update: the yearly costs are fixed costs', lambda: (r.tab('Plan', 'screen-plan'), yearly(), r.read(
        'Smoke holiday', '€1,200.00', '€100 per month set aside', 'Smoke insurance', '€385.00', '€30 per month set aside', 'Smoke water', 'quarterly', 'Smoke car', '€600.00', scroll=2))[2], needs=(updated,))
    step('Update: Due', lambda: (r.tab('Plan', 'screen-plan'), d.scroll_to(text='Due'), d.tap(text='Due'), r.read('Due this period', 'Klarna', '€75.00', 'Smoke rent', '€900.00', 'Smoke car', '€600.00', id='screen-plan-due', scroll=3))[3], needs=(updated,))

    # Clarity C7, on the real data: the sheet starts from Today's own amount, and what it stores is written and read by the phone's SQLite.
    SOFA = 'Smoke sofa'

    def stored():
        d.sh('input keyevent KEYCODE_HOME')
        time.sleep(2)
        plans = database(d)['plans']
        d.launch()
        d.wait(30, id='tab-bar')
        return plans

    def afford():
        left = r.left_to_spend()['Left to spend']
        d.tap(text='Can I afford it?')
        d.wait(id='sheet-panel')
        r.read('What is it?', 'How much?', 'When? (optional)', 'Close')
        if d.dump().find(id='verdict'):
            raise Failed('there is an answer before an amount was typed')
        d.type(SOFA, desc='What is it?')
        d.type('5000', desc='How much?')
        r.read('No, not now.', 'Save as a savings goal', scroll=3)
        d.scroll_to(starts=f'Left to spend {left} − this €5,000.00 = ')
        r.row['shots'].append(r.shot('afford-real'))
        d.tap(text='Save as a savings goal')
        d.wait(gone=True, id='sheet-panel')
        plans = stored()
        if len(plans) != 1 or plans[0][:2] != (SOFA, 500000) or plans[0][5:] != (1, 'parked', plans[0][4], 1):
            raise Failed(f'the saving plan is not stored as it should be: {plans}')
        after = r.left_to_spend()['Left to spend']
        if after != left:
            raise Failed(f'Left to spend went from {left} to {after}, but the plan starts on the next payday')
        return f"Left to spend {left} is what the answer starts from. Stored: {euro(plans[0][2])} a period from {plans[0][3]}, ready on {plans[0][4]}"

    def stop_saving():
        r.tab('Plan', 'screen-plan')
        d.scroll_to(text='Wishes')
        d.tap(text='Wishes')
        r.read(SOFA, '€5,000.00', id='screen-plan-wishlist')
        line = d.wait(starts='Saving €').text
        d.tap(text=SOFA)
        r.read('Stop saving', 'Bought', 'Let it go')
        r.row['shots'].append(r.shot('wish-with-a-plan'))
        d.tap(text='Stop saving')
        d.wait(gone=True, id='sheet-panel')
        d.wait(gone=True, starts='Saving €')
        plans = stored()
        if len(plans) != 1 or plans[0][5:7] != (0, 'parked') or plans[0][8]:
            raise Failed(f'the saving plan was not stopped: {plans}')
        return f'"{line}", then stopped; the wish is still there'

    sofa = 'Can I afford it? on real data, and a saving plan'
    step(sofa, afford, needs=(updated,))
    step('Wishes: the plan is stopped from its wish', stop_saving, needs=(sofa,))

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
         read('Left to spend', '€309.30', 'Balance', '€2,052.55', 'Fixed costs still to pay', '€1,150.00', 'Outstanding', '€412.00', 'Coming up', 'Odido', 'Budgets', 'Latest transactions', scroll=8, shots='today-scroll'))
    answer = read('What is it?', 'How much?', 'When? (optional)', 'Yes, you can.', 'Then €17 per day until payday.', 'Left to spend €309.30 − this €120.00 = €189.30 for 11 days', 'I bought it', 'Close', scroll=4, shots='afford-scroll')
    afford_sheet = lambda label='Can I afford it?': lambda: (r.top(), d.tap(text=label), d.wait(id='sheet-panel'))  # noqa: E731
    page('Can I afford it?', afford_sheet(), answer)
    page('Back closes Can I afford it?', back_to('screen-today'), lambda: d.wait(gone=True, id='sheet-panel'))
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
    due = read('Due this period', '€27.00', 'Odido', 'Certain', 'Left after €1,969.31', 'Rent', '€1,150.00', 'Left after €3,866.23', id='screen-plan-due', scroll=5, shots='due-scroll')
    fixed_yearly = read('€165 per month set aside', 'Holiday', 'yearly, July', '€1,200.00', '€100 per month set aside', id='screen-plan-fixed-yearly', scroll=3, shots='yearly-scroll')
    page('Due', follow(text='Due'), due)
    page('Back returns from Due to Plan', back_to('screen-plan'))
    page('Wishes', follow(text='Wishes'), read('shared with', 'Sara', 'Sneakers', 'Fits now', 'Headphones', 'Fits on 24 Oct', 'Can I afford it?', id='screen-plan-wishlist'))
    page('Back returns from Wishes to Plan', back_to('screen-plan'))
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

    # What only a phone shows: the longest rows of Clarity C6 at the largest text of Android's own settings.
    big = 'Largest text: start the app at 200 %'
    step(big, lambda: (text_size('2.0'), r.read('Left to spend'))[1], needs=(on,))
    step('Largest text: Can I afford it?', lambda: (r.tab('Today', 'screen-today'), afford_sheet()(), r.row['shots'].append(r.shot('large-afford')), answer(), back_to('screen-today')())[3], needs=(big,))
    step('Largest text: Wishes and a wish', lambda: (r.tab('Plan', 'screen-plan'), follow(text='Wishes')(), r.read('Sneakers', 'Fits now', id='screen-plan-wishlist', scroll=3), follow(text='Sneakers')(),
                                                    r.read('Yes, you can.', 'Bought', 'Let it go', '7 more days', scroll=3, shots='large-wish'), back_to('screen-plan-wishlist')())[2], needs=(big,))
    step('Largest text: Due', lambda: (r.tab('Plan', 'screen-plan'), follow(text='Due')(), due())[2], needs=(big,))
    step('Largest text: Yearly and quarterly', lambda: (r.tab('Plan', 'screen-plan'), yearly(), fixed_yearly())[2], needs=(big,))
    step('Largest text: back to the normal size', lambda: text_size('1.0'), needs=(on,))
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
    # On the real data, because demo mode does not keep the language over the start that the text size needs.
    ar_big = 'Arabic, largest text: start the app at 200 %'
    step(ar_big, lambda: (text_size('2.0'), mirrored())[1], needs=(ar,))
    # With an amount that no answer can say yes to, so that every kind of line is there to be looked at.
    step('Arabic, largest text: Can I afford it?', lambda: (r.tab('اليوم', 'screen-today'), afford_sheet(AR['can-i-afford-it'])(), d.type('5000', desc=AR['how-much']), r.read(
        AR['what-is-it'], AR['how-much'], AR['no-not-now'], AR['close'], scroll=5), r.row['shots'].append(r.shot('arabic-large-afford')), d.tap(text=AR['close']), d.wait(gone=True, id='sheet-panel'))[3], needs=(ar_big,))
    step('Arabic, largest text: Due', lambda: (r.tab('الخطة', 'screen-plan'), follow(text=AR['due'])(), r.read(AR['due'], 'Klarna', 'Smoke rent', id='screen-plan-due', scroll=5, shots='arabic-large-due'))[2], needs=(ar_big,))
    step('Arabic, largest text: Yearly and quarterly', lambda: (r.tab('الخطة', 'screen-plan'), yearly(AR['yearly-and-quarterly']), r.read(
        'Smoke holiday', 'Smoke insurance', 'Smoke water', scroll=5, shots='arabic-large-yearly'))[2], needs=(ar_big,))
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
