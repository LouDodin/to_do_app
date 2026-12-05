"""The Library's night pass and the Waiting for lines (30 Nov 2026)."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import library as lib  # noqa: E402


def claim(*ids):
    return [{'mainsnak': {'datavalue': {'value': {'id': i}}}} for i in ids]


ENTITIES = {
    'Q1': {'id': 'Q1', 'labels': {'en': {'value': 'Dune'}}, 'sitelinks': {'enwiki': {'title': 'Dune (novel)'}},
           'claims': {'P31': claim('Q7725634'), 'P50': claim('Q10'), 'P136': claim('Q20'),
                      'P577': [{'mainsnak': {'datavalue': {'value': {'time': '+1965-08-01T00:00:00Z'}}}}]}},
    'Q2': {'id': 'Q2', 'labels': {'en': {'value': 'Dune (film)'}}, 'claims': {'P31': claim('Q11424'), 'P57': claim('Q11')}},
    'Q3': {'id': 'Q3', 'labels': {'fr': {'value': 'Agnès Varda'}}, 'sitelinks': {'frwiki': {'title': 'Agnès Varda'}},
           'claims': {'P31': claim('Q5'), 'P106': claim('Q21')}},
    'Q10': {'labels': {'en': {'value': 'Frank Herbert'}}}, 'Q11': {'labels': {'en': {'value': 'Denis Villeneuve'}}},
    'Q20': {'labels': {'en': {'value': 'science fiction'}}}, 'Q21': {'labels': {'en': {'value': 'film director'}}},
}


def fake(searches):
    def fetch(url):
        if 'wbsearchentities' in url:
            for q, ids in searches.items():
                if f'search={q}&' in url:
                    return {'search': [{'id': i} for i in ids]}
            return {'search': []}
        if 'wbgetentities' in url:
            ids = url.split('ids=')[1].split('&')[0].split('|')
            return {'entities': {i: ENTITIES.get(i, {}) for i in ids}}
        if 'query.wikidata.org' in url:
            return {'results': {'bindings': [{'l': {'value': 'Cléo from 5 to 7'}}, {'l': {'value': 'Vagabond'}}, {'l': {'value': 'Vagabond'}}]}}
        if 'openlibrary.org' in url:
            return {'docs': [{'title': 'Some Book', 'author_name': ['Ann Lee'], 'first_publish_year': 2001, 'subject': ['Gardening'], 'key': '/works/OL1W'}]}
        raise AssertionError(url)
    return fetch


class Lines(unittest.TestCase):
    def test_round_trip_like_the_app(self):
        d = lib.build({'what': 'Bob, the quote', 'on': '2026-12-05'}, {'source': 'Paul', 'status': 'Want'}, 'notes\nmore')
        self.assertEqual(d, '[waiting-for:2026-12-05] Bob, the quote\n[library] {"source":"Paul","status":"Want"}\nnotes\nmore')
        w, l, rest = lib.parse(d)
        self.assertEqual((w, l, rest), ({'what': 'Bob, the quote', 'on': '2026-12-05'}, {'source': 'Paul', 'status': 'Want'}, 'notes\nmore'))
        self.assertEqual(lib.follow_up_day('[waiting-for] Bob'), None)
        self.assertEqual(lib.follow_up_day(d), '2026-12-05')


class LookUp(unittest.TestCase):
    def test_a_book(self):
        info = lib.look_up('Dune', fake({'Dune': ['Q1', 'Q2']}))
        self.assertEqual(info, {'type': 'Book', 'title': 'Dune', 'link': 'https://en.wikipedia.org/wiki/Dune_%28novel%29', 'year': '1965', 'author': 'Frank Herbert', 'topic': 'science fiction'})

    def test_a_person_gets_main_works(self):
        info = lib.look_up('Agnès Varda', fake({lib.urllib.parse.quote('Agnès Varda'): ['Q3']}))
        self.assertEqual((info['type'], info['topic'], info['works']), ('Person', 'film director', 'Cléo from 5 to 7; Vagabond'))

    def test_open_library_when_wikidata_has_nothing(self):
        self.assertEqual(lib.look_up('Some Book', fake({}))['author'], 'Ann Lee')

    def test_the_users_fields_are_kept(self):
        out = lib.enrich({'source': 'Paul', 'status': 'Want', 'author': 'my correction'}, 'Dune', '2026-12-01', fake({'Dune': ['Q1']}))
        self.assertEqual((out['source'], out['status'], out['author'], out['checked']), ('Paul', 'Want', 'my correction', '2026-12-01'))
        # 5 Dec 2026: only the year was empty, so only the year is filled, and marked as found.
        self.assertEqual((out['year'], out['auto']), ('1965', 'year'))

    def test_only_author_and_year_marked_auto(self):
        out = lib.enrich({'themes': ['SF']}, 'Dune', '2026-12-05', fake({'Dune': ['Q1']}))
        self.assertEqual(out, {'themes': ['SF'], 'author': 'Frank Herbert', 'year': '1965', 'auto': 'author,year', 'checked': '2026-12-05'})

    def test_themes_round_trip(self):
        d = lib.build(None, {'type': 'Book', 'themes': ['SF', 'Philo'], 'auto': 'author'}, '')
        self.assertEqual(lib.parse(d)[1], {'type': 'Book', 'auto': 'author', 'themes': ['SF', 'Philo']})

    def test_a_catalogue_down_is_not_fatal(self):
        def down(url):
            raise OSError('offline')
        with self.assertRaises(ConnectionError):
            lib.look_up('Dune', down)


if __name__ == '__main__':
    unittest.main()
