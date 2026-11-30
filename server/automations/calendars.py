"""Meetings in the planner (29 Nov 2026, Lou Canava's idea, Lou's go-ahead).

Each account can give, in the app (Settings > Pages and features > Calendar links), the private
iCal address of its Google or Outlook calendar(s) (account setting tasks_calendar_urls). Called
every minute by run_poller.py, this module reads them every 15 minutes (at once when the links
change), keeps the meetings from 7 days back to 6 weeks ahead, and writes them to
state/calendars/<user id>.json. tools/serve_app.py gives that file only to its own account
(GET /calendar-events), and the app shows the meetings, read-only, in its Planner.

Unticking "Meetings in the planner" (tasks_hidden_features contains "meetings"), or removing the
links, deletes the file. The calendars are only read; nothing is ever written to them. The links are
secrets: they are never logged, nor written anywhere but the account's own settings.

Standard library only (the PC's Python has no extra packages): ICS unfolding, time zones (the
calendar's own VTIMEZONE first, then zoneinfo, then the PC's local time), and recurring events
(RRULE FREQ DAILY/WEEKLY/MONTHLY/YEARLY with INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, BYMONTH;
EXDATE; moved or cancelled occurrences via RECURRENCE-ID).
"""
import hashlib
import json
import os
import re
import sqlite3
import subprocess
import sys
import time
import urllib.request
from datetime import date, datetime, timedelta, timezone

EVERY = 15 * 60
BACK = timedelta(days=7)
AHEAD = timedelta(days=42)
MAX_BYTES = 8 * 1024 * 1024
DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']
# Outlook writes Windows zone names; the usual ones here.
WINDOWS_ZONES = {
    'Romance Standard Time': 'Europe/Paris', 'W. Europe Standard Time': 'Europe/Berlin',
    'Central Europe Standard Time': 'Europe/Budapest', 'Central European Standard Time': 'Europe/Warsaw',
    'GMT Standard Time': 'Europe/London', 'Greenwich Standard Time': 'Atlantic/Reykjavik',
    'UTC': 'UTC', 'Eastern Standard Time': 'America/New_York', 'Pacific Standard Time': 'America/Los_Angeles',
    'Central Standard Time': 'America/Chicago', 'Mountain Standard Time': 'America/Denver',
}


# ---------------------------------------------------------------- reading an ICS file

def unfold(text):
    """Logical lines of an ICS file (a line starting with a space or tab continues the last)."""
    out = []
    for raw in text.replace('\r\n', '\n').replace('\r', '\n').split('\n'):
        if raw[:1] in (' ', '\t') and out:
            out[-1] += raw[1:]
        elif raw:
            out.append(raw)
    return out


def split_line(line):
    """'DTSTART;TZID=Europe/Paris:20261130T090000' -> ('DTSTART', {'TZID': 'Europe/Paris'}, '2026…')."""
    m = re.match(r'([^:;]+)((?:;[^:;=]+=(?:"[^"]*"|[^:;]*))*):(.*)$', line)
    if not m:
        return None, {}, ''
    params = {}
    for p in re.findall(r';([^:;=]+)=("[^"]*"|[^:;]*)', m.group(2)):
        params[p[0].upper()] = p[1].strip('"')
    return m.group(1).upper(), params, m.group(3)


def unescape(v):
    return v.replace('\\n', ' ').replace('\\N', ' ').replace('\\,', ',').replace('\\;', ';').replace('\\\\', '\\').strip()


def unescape_text(v):
    """A text value with its line breaks kept (a description)."""
    return re.sub(r'\\([nN,;\\])', lambda m: '\n' if m.group(1) in 'nN' else m.group(1), v).strip()


LINK = re.compile(r'https://[^\s<>"\')\]]+')
MEETING_HOSTS = ('teams.microsoft.com', 'teams.live.com', 'zoom.us', 'meet.google.com', 'webex.com', 'whereby.com', 'gotomeeting.com', 'meet.jit.si')


def person(params, value):
    """'CN=Ann Lee:mailto:ann@x.org' -> 'Ann Lee' (or the address when there is no name)."""
    name = params.get('CN', '').strip()
    mail = value[7:] if value.lower().startswith('mailto:') else value
    return (name or mail).strip()[:80]


def details(props, multi):
    """What a click on a meeting shows (30 Nov 2026, Lou Canava): its description, place, video
    link, organiser and guests. Kept short; only https links are offered."""
    d = {}
    desc = unescape_text(props.get('DESCRIPTION', ({}, ''))[1])
    if desc:
        d['description'] = desc[:2000]
    loc = unescape(props.get('LOCATION', ({}, ''))[1])
    if loc:
        d['location'] = loc[:200]
    candidates = [props.get(k, ({}, ''))[1] for k in ('X-MICROSOFT-SKYPETEAMSMEETINGURL', 'X-GOOGLE-CONFERENCE', 'URL')] + [loc, desc]
    links = [m.group(0).rstrip('.,;>') for c in candidates if c for m in LINK.finditer(unescape_text(c))]
    meet = next((u for u in links if any(h in u.lower() for h in MEETING_HOSTS)), None)
    if meet:
        d['link'] = meet[:600]
    elif props.get('URL', ({}, ''))[1].startswith('https://'):
        d['link'] = props['URL'][1][:600]
    if 'ORGANIZER' in props:
        d['organiser'] = person(*props['ORGANIZER'])
    guests = [person(p, v) for p, v in multi.get('ATTENDEE', [])]
    if guests:
        d['guests'] = [g for g in guests if g][:40]
        if len(guests) > 40:
            d['moreGuests'] = len(guests) - 40
    return d


def components(lines):
    """The VEVENT and VTIMEZONE blocks: [(name, [(prop, params, value), …], children)]."""
    stack, done = [], []
    for line in lines:
        name, params, value = split_line(line)
        if name == 'BEGIN':
            stack.append((value.upper(), [], []))
        elif name == 'END':
            if not stack:
                continue
            comp = stack.pop()
            if stack:
                stack[-1][2].append(comp)
            else:
                done.append(comp)
        elif stack and name:
            stack[-1][1].append((name, params, value))
    out = []
    for c in done:  # VCALENDAR
        out.extend(c[2] if c[0] == 'VCALENDAR' else [c])
    return out


# ---------------------------------------------------------------- time zones

def nth_weekday(year, month, byday):
    """'-1SU' in October 2026 -> date(2026, 10, 25)."""
    m = re.match(r'([+-]?\d*)([A-Z]{2})$', byday)
    if not m:
        return None
    n = int(m.group(1) or 1)
    wd = DAYS.index(m.group(2))
    if n > 0:
        d = date(year, month, 1)
        d += timedelta(days=(wd - d.weekday()) % 7)
        return d + timedelta(weeks=n - 1)
    last = (date(year + (month == 12), month % 12 + 1, 1) - timedelta(days=1))
    return last - timedelta(days=(last.weekday() - wd) % 7) - timedelta(weeks=-n - 1)


def offset(v):
    m = re.match(r'([+-])(\d\d)(\d\d)', v or '')
    if not m:
        return timedelta(0)
    o = timedelta(hours=int(m.group(2)), minutes=int(m.group(3)))
    return -o if m.group(1) == '-' else o


class VTimezone:
    """A calendar's own time zone description (STANDARD / DAYLIGHT rules)."""

    def __init__(self, comp):
        self.rules = []
        for child in comp[2]:
            props = {n: (p, v) for n, p, v in child[1]}
            if 'TZOFFSETTO' not in props:
                continue
            start = parse_naive(props.get('DTSTART', ({}, '19700101T000000'))[1])
            rrule = dict(x.split('=', 1) for x in props.get('RRULE', ({}, ''))[1].split(';') if '=' in x)
            self.rules.append((start, offset(props['TZOFFSETTO'][1]), offset(props.get('TZOFFSETFROM', ({}, ''))[1]), rrule))

    def utcoffset(self, local):
        """The offset in force at this wall-clock time: the one of the latest transition before it."""
        best = None
        for start, to, _frm, rr in self.rules:
            for year in (local.year - 1, local.year):
                if rr.get('FREQ') == 'YEARLY' and rr.get('BYMONTH') and rr.get('BYDAY'):
                    d = nth_weekday(year, int(rr['BYMONTH'].split(',')[0]), rr['BYDAY'].split(',')[0])
                    if d is None:
                        continue
                    at = datetime.combine(d, start.time())
                else:
                    at = start
                if start <= at <= local and (best is None or at > best[0]):
                    best = (at, to)
        if best:
            return best[1]
        return min(self.rules, key=lambda r: r[0])[1] if self.rules else timedelta(0)


def zone_for(tzid, tzs):
    if not tzid:
        return None
    if tzid in tzs:
        return tzs[tzid]
    try:
        from zoneinfo import ZoneInfo
        return ZoneInfo(WINDOWS_ZONES.get(tzid, tzid))
    except Exception:  # noqa: BLE001  (no tzdata on this PC, or an unknown name)
        return None


def to_utc(local, tz):
    """A wall-clock time in a zone (VTimezone, tzinfo or None = the PC's own) -> aware UTC."""
    if isinstance(tz, VTimezone):
        return (local - tz.utcoffset(local)).replace(tzinfo=timezone.utc)
    if tz is not None:
        return local.replace(tzinfo=tz).astimezone(timezone.utc)
    return datetime.fromtimestamp(time.mktime(local.timetuple()), timezone.utc)


# ---------------------------------------------------------------- dates and recurrences

def parse_naive(v):
    v = v.strip()
    if 'T' in v:
        return datetime.strptime(v.rstrip('Z')[:15], '%Y%m%dT%H%M%S')
    return datetime.strptime(v[:8], '%Y%m%d')


def when(prop, tzs):
    """(params, value) of DTSTART / DTEND / RECURRENCE-ID -> (wall-clock datetime, zone, all day)."""
    params, value = prop
    all_day = params.get('VALUE') == 'DATE' or 'T' not in value
    local = parse_naive(value)
    if value.strip().endswith('Z'):
        return local, timezone.utc, False
    return local, (None if all_day else zone_for(params.get('TZID'), tzs)), all_day


def add_months(d, n):
    y, m = divmod(d.month - 1 + n, 12)
    y += d.year
    try:
        return d.replace(year=y, month=m + 1)
    except ValueError:
        return None


def occurrences(start, rrule, until_limit):
    """Wall-clock starts of a recurring event, from its first one, up to until_limit (wall clock)."""
    rr = dict(x.split('=', 1) for x in rrule.split(';') if '=' in x)
    freq = rr.get('FREQ', '')
    interval = max(1, int(rr.get('INTERVAL', '1') or 1))
    count = int(rr['COUNT']) if rr.get('COUNT', '').isdigit() else None
    until = parse_naive(rr['UNTIL']) if rr.get('UNTIL') else None
    byday = [x for x in rr.get('BYDAY', '').split(',') if x]
    bymonthday = [int(x) for x in rr.get('BYMONTHDAY', '').split(',') if x.lstrip('-').isdigit()]
    bymonth = [int(x) for x in rr.get('BYMONTH', '').split(',') if x.isdigit()]
    out, n, step = [], 0, 0
    while step < 2000:
        if freq == 'DAILY':
            cands = [start + timedelta(days=interval * step)]
        elif freq == 'WEEKLY':
            week0 = start - timedelta(days=start.weekday())
            week = week0 + timedelta(weeks=interval * step)
            days = [DAYS.index(d[-2:]) for d in byday] or [start.weekday()]
            cands = sorted(week + timedelta(days=d) for d in days)
        elif freq == 'MONTHLY':
            base = add_months(start.replace(day=1), interval * step)
            cands = []
            if base:
                for d in byday:
                    if d[:-2]:  # 2TU, -1FR: that one
                        x = nth_weekday(base.year, base.month, d)
                        if x:
                            cands.append(datetime.combine(x, start.time()))
                    else:  # TU: every Tuesday of the month
                        x = nth_weekday(base.year, base.month, '1' + d)
                        while x and x.month == base.month:
                            cands.append(datetime.combine(x, start.time()))
                            x += timedelta(weeks=1)
                if not byday:
                    for md in bymonthday or [start.day]:
                        try:
                            cands.append(base.replace(day=md) if md > 0 else add_months(base, 1) - timedelta(days=-md))
                        except (ValueError, TypeError):
                            pass
                cands.sort()
        elif freq == 'YEARLY':
            try:
                base = start.replace(year=start.year + interval * step)
            except ValueError:
                base = None
            cands = [base] if base else []
        else:
            return [start]
        for c in cands:
            if c < start:
                continue
            if bymonth and c.month not in bymonth:
                continue
            if until and c > until:
                return out
            if count is not None and n >= count:
                return out
            if c > until_limit:
                return out
            out.append(c)
            n += 1
        step += 1
    return out


def events(text, now=None):
    """The meetings of one ICS file within the window: [{start, end, title, allDay}] in UTC ISO
    (all-day ones as dates)."""
    now = now or datetime.now(timezone.utc)
    lo, hi = now - BACK, now + AHEAD
    comps = components(unfold(text))
    tzs = {}
    for c in comps:
        if c[0] == 'VTIMEZONE':
            tzid = next((v for n, p, v in c[1] if n == 'TZID'), None)
            if tzid:
                tzs[tzid] = VTimezone(c)
    masters, moved = {}, {}
    for c in comps:
        if c[0] != 'VEVENT':
            continue
        props = {}
        multi = {'EXDATE': [], 'ATTENDEE': []}
        for n, p, v in c[1]:
            if n in multi:
                multi[n].append((p, v))
            else:
                props.setdefault(n, (p, v))
        if 'DTSTART' not in props:
            continue
        uid = props.get('UID', ({}, ''))[1]
        if 'RECURRENCE-ID' in props:
            moved.setdefault(uid, []).append((props, multi))
        else:
            masters.setdefault(uid or id(props), []).append((props, multi))
    out = []

    def emit(props, s_local, s_tz, all_day, length, multi=None):
        if props.get('STATUS', ({}, ''))[1].upper() == 'CANCELLED':
            return
        title = unescape(props.get('SUMMARY', ({}, ''))[1]) or 'Busy'
        extra = details(props, multi or {})
        if all_day:
            s, e = s_local.date(), (s_local + length).date()
            if datetime.combine(e, datetime.min.time()).replace(tzinfo=timezone.utc) < lo or datetime.combine(s, datetime.min.time()).replace(tzinfo=timezone.utc) > hi:
                return
            out.append({'start': s.isoformat(), 'end': e.isoformat(), 'title': title, 'allDay': True, **extra})
            return
        s = to_utc(s_local, s_tz)
        e = to_utc(s_local + length, s_tz)
        if e < lo or s > hi:
            return
        out.append({'start': s.strftime('%Y-%m-%dT%H:%M:%SZ'), 'end': e.strftime('%Y-%m-%dT%H:%M:%SZ'), 'title': title, 'allDay': False, **extra})

    for uid, items in masters.items():
        for props, multi in items:
            try:
                s_local, s_tz, all_day = when(props['DTSTART'], tzs)
                if 'DTEND' in props:
                    e_local, _, _ = when(props['DTEND'], tzs)
                    length = e_local - s_local
                elif 'DURATION' in props:
                    length = parse_duration(props['DURATION'][1])
                else:
                    length = timedelta(days=1) if all_day else timedelta(0)
                if length < timedelta(0):
                    length = timedelta(0)
                overrides = {}
                for mp, _ in moved.get(uid, []):
                    rid, _, _ = when(mp['RECURRENCE-ID'], tzs)
                    overrides[rid] = mp
                exdates = set()
                for p, v in multi['EXDATE']:
                    for one in v.split(','):
                        try:
                            exdates.add(when((p, one), tzs)[0])
                        except ValueError:
                            pass
                rrule = props.get('RRULE', ({}, ''))[1]
                limit = (hi + timedelta(days=2)).replace(tzinfo=None)
                starts = occurrences(s_local, rrule, limit) if rrule else [s_local]
                for st in starts:
                    if st in exdates:
                        continue
                    if st in overrides:
                        continue  # emitted from its own block below
                    emit(props, st, s_tz, all_day, length, multi)
            except (ValueError, KeyError, IndexError):
                continue
    for uid, items in moved.items():
        for props, mmulti in items:
            try:
                s_local, s_tz, all_day = when(props['DTSTART'], tzs)
                e_local = when(props['DTEND'], tzs)[0] if 'DTEND' in props else s_local + (parse_duration(props['DURATION'][1]) if 'DURATION' in props else timedelta(hours=1))
                emit(props, s_local, s_tz, all_day, e_local - s_local, mmulti)
            except (ValueError, KeyError, IndexError):
                continue
    out.sort(key=lambda x: x['start'])
    return out


def parse_duration(v):
    m = re.match(r'([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?', v or '')
    if not m:
        return timedelta(0)
    w, d, h, mi, s = (int(x or 0) for x in m.groups()[1:])
    return timedelta(weeks=w, days=d, hours=h, minutes=mi, seconds=s)


# ---------------------------------------------------------------- fetching and storing

def fetch(url):
    """The ICS text of a calendar link (webcal:// read as https://). Python first, then Windows' curl."""
    url = re.sub(r'^webcals?://', 'https://', url.strip())
    if not url.startswith('https://'):
        raise ValueError('only https calendar links')
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'Tasks-planner/1.0', 'Accept': 'text/calendar'})
        with urllib.request.urlopen(req, timeout=30) as r:
            data = r.read(MAX_BYTES + 1)
    except Exception:  # noqa: BLE001
        if sys.platform != 'win32':
            raise
        res = subprocess.run(['curl.exe', '-s', '-f', '-L', '-m', '40', url], capture_output=True, timeout=50, creationflags=0x08000000)
        if res.returncode != 0:
            raise ValueError('could not read the calendar')
        data = res.stdout
    if len(data) > MAX_BYTES:
        raise ValueError('calendar too large')
    return data.decode('utf-8', errors='replace')


def accounts(db_path):
    """[(user id, [links], meetings wanted)] of the accounts that gave calendar links."""
    con = sqlite3.connect(f'file:{db_path}?mode=ro', uri=True, timeout=5)
    try:
        rows = con.execute('select id, frontend_settings from users').fetchall()
    finally:
        con.close()
    out = []
    for uid, settings in rows:
        try:
            s = json.loads(settings or '{}') or {}
        except ValueError:
            continue
        urls = [u for u in (s.get('tasks_calendar_urls') or []) if isinstance(u, str) and u.strip()]
        hidden = s.get('tasks_hidden_features') or []
        out.append((uid, urls[:6], 'meetings' not in hidden))
    return out


def tick(root, now=None, fetcher=fetch, log=lambda m: None):
    """Called every minute: refreshes each account's meetings every 15 min, or at once when its
    links change. Returns how many accounts were refreshed."""
    db = os.path.join(root, 'vikunja', 'db', 'vikunja.db')
    if not os.path.isfile(db):
        return 0
    folder = os.path.join(root, 'state', 'calendars')
    now = now or datetime.now(timezone.utc)
    n = 0
    for uid, urls, wanted in accounts(db):
        path = os.path.join(folder, f'{int(uid)}.json')
        if not urls or not wanted:
            if os.path.exists(path):
                os.remove(path)
                log(f'calendars: account {uid}: meetings removed (no links, or switched off)')
            continue
        key = hashlib.sha256('\n'.join(urls).encode()).hexdigest()[:16]
        try:
            with open(path, encoding='utf-8') as f:
                old = json.load(f)
        except (OSError, ValueError):
            old = {}
        if old.get('key') == key and now.timestamp() - float(old.get('at', 0)) < EVERY:
            continue
        evs, failed = [], []
        for i, u in enumerate(urls):
            try:
                for e in events(fetcher(u), now):
                    e['cal'] = i
                    evs.append(e)
            except Exception:  # noqa: BLE001  (a bad link must not stop the others)
                failed.append(i)
                # Keep what that calendar had, rather than an empty week.
                evs.extend(e for e in old.get('events', []) if e.get('cal') == i and old.get('key') == key)
        os.makedirs(folder, exist_ok=True)
        tmp = path + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump({'key': key, 'at': now.timestamp(), 'updated': now.strftime('%Y-%m-%dT%H:%M:%SZ'),
                       'failed': failed, 'events': sorted(evs, key=lambda x: x['start'])}, f, ensure_ascii=False)
        os.replace(tmp, path)
        n += 1
        log(f'calendars: account {uid}: {len(evs)} meeting(s)' + (f', {len(failed)} link(s) unreadable' if failed else ''))
    return n


if __name__ == '__main__':
    here = os.path.dirname(os.path.abspath(__file__))
    print(tick(os.path.dirname(here), log=print), 'account(s) refreshed')
