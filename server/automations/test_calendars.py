"""Meetings read from Google / Outlook iCal links (29 Nov 2026)."""
import json
import os
import shutil
import sqlite3
import sys
import tempfile
import unittest
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendars as cal  # noqa: E402

NOW = datetime(2026, 11, 29, 12, 0, tzinfo=timezone.utc)
PARIS_TZ = """BEGIN:VTIMEZONE
TZID:Europe/Paris
BEGIN:DAYLIGHT
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
DTSTART:19700329T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
DTSTART:19701025T030000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
END:VTIMEZONE"""
GOOGLE = f"""BEGIN:VCALENDAR\r
VERSION:2.0\r
PRODID:-//Google Inc//Google Calendar 70.9054//EN\r
{PARIS_TZ.replace(chr(10), chr(13) + chr(10))}\r
BEGIN:VEVENT\r
DTSTART;TZID=Europe/Paris:20261201T093000\r
DTEND;TZID=Europe/Paris:20261201T103000\r
UID:a1@google.com\r
SUMMARY:Lab meeting\\, room 2\r
END:VEVENT\r
BEGIN:VEVENT\r
DTSTART;TZID=Europe/Paris:20261102T140000\r
DTEND;TZID=Europe/Paris:20261102T150000\r
RRULE:FREQ=WEEKLY;BYDAY=MO,TH\r
EXDATE;TZID=Europe/Paris:20261203T140000\r
UID:weekly@google.com\r
SUMMARY:Weekly sync with a very long title that goes on and\r
  on\r
END:VEVENT\r
BEGIN:VEVENT\r
DTSTART;TZID=Europe/Paris:20261207T160000\r
DTEND;TZID=Europe/Paris:20261207T170000\r
RECURRENCE-ID;TZID=Europe/Paris:20261207T140000\r
UID:weekly@google.com\r
SUMMARY:Weekly sync (moved)\r
END:VEVENT\r
BEGIN:VEVENT\r
DTSTART;VALUE=DATE:20261205\r
DTEND;VALUE=DATE:20261206\r
UID:allday@google.com\r
SUMMARY:Conference\r
END:VEVENT\r
BEGIN:VEVENT\r
DTSTART:20261202T080000Z\r
DTEND:20261202T083000Z\r
UID:utc@google.com\r
SUMMARY:Call\r
STATUS:CANCELLED\r
END:VEVENT\r
BEGIN:VEVENT\r
DTSTART:20270601T080000Z\r
DTEND:20270601T083000Z\r
UID:far@google.com\r
SUMMARY:Too far\r
END:VEVENT\r
END:VCALENDAR\r
"""
OUTLOOK = """BEGIN:VCALENDAR
METHOD:PUBLISH
PRODID:Microsoft Exchange Server 2010
BEGIN:VTIMEZONE
TZID:Romance Standard Time
BEGIN:STANDARD
DTSTART:16010101T030000
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:16010101T020000
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3
END:DAYLIGHT
END:VTIMEZONE
BEGIN:VEVENT
SUMMARY:Team meeting
DTSTART;TZID=Romance Standard Time:20261130T100000
DTEND;TZID=Romance Standard Time:20261130T110000
UID:outlook-1
RRULE:FREQ=MONTHLY;BYDAY=-1MO;COUNT=3
END:VEVENT
END:VCALENDAR
"""


def by_title(evs):
    out = {}
    for e in evs:
        out.setdefault(e['title'], []).append(e)
    return out


class Reading(unittest.TestCase):
    def test_google(self):
        ev = by_title(cal.events(GOOGLE, NOW))
        self.assertEqual(ev['Lab meeting, room 2'][0]['start'], '2026-12-01T08:30:00Z')  # Paris winter: UTC+1
        self.assertEqual(ev['Lab meeting, room 2'][0]['end'], '2026-12-01T09:30:00Z')
        weekly = [e['start'] for e in ev['Weekly sync with a very long title that goes on and on']]
        self.assertIn('2026-11-23T13:00:00Z', weekly)       # a Monday, a week back
        self.assertIn('2026-11-30T13:00:00Z', weekly)       # Monday
        self.assertNotIn('2026-12-03T13:00:00Z', weekly)    # EXDATE
        self.assertIn('2026-12-10T13:00:00Z', weekly)       # Thursday
        self.assertNotIn('2026-12-07T13:00:00Z', weekly)    # moved…
        self.assertEqual(ev['Weekly sync (moved)'][0]['start'], '2026-12-07T15:00:00Z')  # …to 16:00
        self.assertTrue(all(w <= '2027-01-11' for w in weekly))  # 6 weeks ahead at most
        self.assertEqual(ev['Conference'][0], {'start': '2026-12-05', 'end': '2026-12-06', 'title': 'Conference', 'allDay': True})
        self.assertNotIn('Call', ev)       # cancelled
        self.assertNotIn('Too far', ev)

    def test_outlook_windows_zone_and_monthly(self):
        ev = cal.events(OUTLOOK, NOW)
        self.assertEqual([e['start'] for e in ev], ['2026-11-30T09:00:00Z', '2026-12-28T09:00:00Z'])

    def test_summer_time(self):
        txt = GOOGLE.replace('20261201T093000', '20260701T093000').replace('20261201T103000', '20260701T103000')
        ev = cal.events(txt, datetime(2026, 6, 29, tzinfo=timezone.utc))
        self.assertEqual(by_title(ev)['Lab meeting, room 2'][0]['start'], '2026-07-01T07:30:00Z')  # UTC+2


DETAILED = """BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART:20261202T090000Z
DTEND:20261202T100000Z
UID:d1@outlook.com
SUMMARY:Project review with a rather long name for the calendar
DESCRIPTION:Agenda:\\n1. Figures\\n2. Next steps\\n\\nJoin: https://teams.microsoft.com/l/meetup-join/abc
 def?x=1
LOCATION:Room 4\\, building B
ORGANIZER;CN=Ann Lee:mailto:ann@example.org
ATTENDEE;CN=Lou Canava;PARTSTAT=ACCEPTED:mailto:lou@example.org
ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:bob@example.org
END:VEVENT
END:VCALENDAR
"""


class Details(unittest.TestCase):
    """30 Nov 2026 (Lou Canava): a click on a meeting shows what the calendar says about it."""

    def test_description_link_place_people(self):
        ev = cal.events(DETAILED, NOW)[0]
        self.assertEqual(ev['description'].split('\n')[:3], ['Agenda:', '1. Figures', '2. Next steps'])
        self.assertEqual(ev['link'], 'https://teams.microsoft.com/l/meetup-join/abcdef?x=1')
        self.assertEqual(ev['location'], 'Room 4, building B')
        self.assertEqual(ev['organiser'], 'Ann Lee')
        self.assertEqual(ev['guests'], ['Lou Canava', 'bob@example.org'])

    def test_nothing_more_when_the_calendar_says_nothing(self):
        ev = cal.events(GOOGLE, NOW)[0]
        self.assertFalse({'description', 'link', 'guests'} & set(ev))


class Accounts(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        os.makedirs(os.path.join(self.root, 'vikunja', 'db'))
        con = sqlite3.connect(os.path.join(self.root, 'vikunja', 'db', 'vikunja.db'))
        con.execute('create table users (id integer, frontend_settings text)')
        con.execute('insert into users values (1, ?)', (json.dumps({'tasks_calendar_urls': ['https://g/x.ics']}),))
        con.execute('insert into users values (2, ?)', (json.dumps({'tasks_calendar_urls': ['https://o/y.ics'], 'tasks_hidden_features': ['meetings']}),))
        con.execute('insert into users values (3, ?)', ('{}',))
        con.commit()
        con.close()
        self.calls = []

    def tearDown(self):
        shutil.rmtree(self.root)

    def fetcher(self, url):
        self.calls.append(url)
        return GOOGLE

    def test_only_who_wants_it_and_every_15_minutes(self):
        self.assertEqual(cal.tick(self.root, NOW, self.fetcher), 1)
        f = os.path.join(self.root, 'state', 'calendars')
        self.assertEqual(sorted(os.listdir(f)), ['1.json'])
        data = json.load(open(os.path.join(f, '1.json'), encoding='utf-8'))
        self.assertTrue(any(e['title'] == 'Lab meeting, room 2' for e in data['events']))
        self.assertNotIn('https://g/x.ics', json.dumps(data))  # the secret link is not copied
        self.assertEqual(cal.tick(self.root, NOW.replace(minute=5), self.fetcher), 0)
        self.assertEqual(cal.tick(self.root, NOW.replace(minute=20), self.fetcher), 1)
        self.assertEqual(self.calls, ['https://g/x.ics'] * 2)

    def test_a_bad_link_keeps_the_last_meetings(self):
        cal.tick(self.root, NOW, self.fetcher)
        def broken(url):
            raise ValueError('down')
        cal.tick(self.root, NOW.replace(minute=30), broken)
        data = json.load(open(os.path.join(self.root, 'state', 'calendars', '1.json'), encoding='utf-8'))
        self.assertEqual(data['failed'], [0])
        self.assertTrue(data['events'])

    def test_switched_off_removes_the_file(self):
        cal.tick(self.root, NOW, self.fetcher)
        con = sqlite3.connect(os.path.join(self.root, 'vikunja', 'db', 'vikunja.db'))
        con.execute("update users set frontend_settings = ? where id = 1", (json.dumps({'tasks_calendar_urls': ['https://g/x.ics'], 'tasks_hidden_features': ['meetings']}),))
        con.commit()
        con.close()
        cal.tick(self.root, NOW.replace(minute=1), self.fetcher)
        self.assertEqual(os.listdir(os.path.join(self.root, 'state', 'calendars')), [])


if __name__ == '__main__':
    unittest.main()
