"""The Library's night pass and the Waiting for follow-ups (30 Nov 2026, Lou).

A task's own properties live in hidden lines at the top of its description, written by the app
(src/lib/utils/taskMeta.ts), in this order:
    [waiting-for:2026-12-05] Bob, the signed quote
    [library] {"type":"Book","author":"...","source":"Paul","status":"Want"}

Each night, for the Library's items not looked up yet, the PC asks free catalogues what the title
is: Wikidata (books, films, series, documentaries, podcasts, games, and people) and Open Library
(books Wikidata does not know). It fills type, title, year, author (or director, creator), topic
and a catalogue link; for a person (an author or a director noted on their own: "I want to see
what they do") their main works, the most known first. Who suggested it and the status are the
user's and are never changed. Nothing is sent but the title, and only to those two public
catalogues. A title that cannot be found is marked as looked up, so it is not asked every night.

Pure functions; the network goes through `fetch(url) -> dict` so tests run without it.
"""
import json
import re
import urllib.parse
import urllib.request

UA = 'TasksApp-Library/1.0 (personal to-do app; contact via GitHub LouDodin/to_do_app)'

WAIT_RE = re.compile(r'^[ \t]*\[waiting-for(?::(\d{4}-\d{2}-\d{2}))?\][ \t]*([^\r\n]*)(?:\r?\n|$)', re.I)
LIB_RE = re.compile(r'^[ \t]*\[library\][ \t]*(\{[^\r\n]*\})?[ \t]*(?:\r?\n|$)', re.I)
KEYS = ('type', 'title', 'year', 'author', 'topic', 'source', 'status', 'checked', 'link', 'works', 'themes', 'auto')


# ---------------------------------------------------------------- the hidden lines

def parse(description):
    """(waiting or None, library dict or None, the rest of the description)."""
    rest = description or ''
    waiting = library = None
    for _ in range(4):
        m = WAIT_RE.match(rest)
        if m:
            waiting = {'what': m.group(2).strip(), 'on': m.group(1)}
            rest = rest[m.end():]
            continue
        m = LIB_RE.match(rest)
        if m:
            try:
                raw = json.loads(m.group(1)) if m.group(1) else {}
            except ValueError:
                raw = {}
            raw = raw if isinstance(raw, dict) else {}
            library = {k: str(v).strip() for k, v in raw.items() if k in KEYS and isinstance(v, str) and v.strip()}
            themes = [str(x).strip() for x in raw.get('themes') or [] if isinstance(x, str) and x.strip()] if isinstance(raw.get('themes'), list) else []
            if themes:
                library['themes'] = themes
            rest = rest[m.end():]
            continue
        break
    return waiting, library, rest


def build(waiting, library, rest):
    lines = []
    if waiting:
        lines.append(f"[waiting-for{':' + waiting['on'] if waiting.get('on') else ''}]" + (f" {waiting['what']}" if waiting.get('what') else ''))
    if library is not None:
        clean = {k: library[k] for k in KEYS if library.get(k)}
        lines.append('[library] ' + json.dumps(clean, ensure_ascii=False, separators=(',', ':')))
    return ('\n'.join(lines) + '\n' + rest) if lines else rest


def follow_up_day(description):
    """The follow-up day (YYYY-MM-DD) of a Waiting for task, or None."""
    w, _, _ = parse(description)
    return w and w.get('on')


# ---------------------------------------------------------------- the catalogues

TYPES = {
    'Film': {'Q11424', 'Q24869', 'Q202866', 'Q506240', 'Q1054574', 'Q130232', 'Q24862', 'Q17123180'},
    'Documentary': {'Q93204', 'Q3383113', 'Q15416'},
    'Series': {'Q5398426', 'Q581714', 'Q1259759', 'Q63952888', 'Q526877', 'Q21191270', 'Q117467246'},
    'Book': {'Q7725634', 'Q571', 'Q47461344', 'Q8261', 'Q1667921', 'Q277759', 'Q49084', 'Q1004', 'Q725377', 'Q21198342', 'Q5185279', 'Q112983', 'Q35760'},
    'Podcast': {'Q24634210', 'Q61855877'},
    'Game': {'Q7889', 'Q131436', 'Q11410'},
    'Person': {'Q5'},
}
# Who made it, by type: author; director; creator (then director); developer; presenter.
MAKERS = {'Book': ('P50',), 'Film': ('P57',), 'Documentary': ('P57',), 'Series': ('P170', 'P57'), 'Game': ('P178', 'P170'), 'Podcast': ('P371', 'P170')}


def http_json(url):
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': 'application/json'})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode('utf-8'))


def _ids(entity, prop):
    out = []
    for c in (entity.get('claims') or {}).get(prop, []):
        v = (((c.get('mainsnak') or {}).get('datavalue') or {}).get('value'))
        if isinstance(v, dict) and v.get('id'):
            out.append(v['id'])
    return out


def _year(entity):
    for prop in ('P577', 'P580', 'P571'):
        for c in (entity.get('claims') or {}).get(prop, []):
            v = (((c.get('mainsnak') or {}).get('datavalue') or {}).get('value'))
            if isinstance(v, dict) and isinstance(v.get('time'), str):
                m = re.match(r'[+-](\d{4})', v['time'])
                if m:
                    return m.group(1)
    return None


def _label(entity):
    labels = entity.get('labels') or {}
    for lang in ('en', 'fr'):
        if lang in labels:
            return labels[lang]['value']
    return next((v['value'] for v in labels.values()), None)


def _link(entity):
    links = entity.get('sitelinks') or {}
    for site, base in (('enwiki', 'https://en.wikipedia.org/wiki/'), ('frwiki', 'https://fr.wikipedia.org/wiki/')):
        if site in links:
            return base + urllib.parse.quote(links[site]['title'].replace(' ', '_'))
    return f"https://www.wikidata.org/wiki/{entity.get('id')}"


def kind_of(entity):
    p31 = set(_ids(entity, 'P31'))
    for name, ids in TYPES.items():
        if p31 & ids:
            return name
    return None


def wikidata(title, fetch=http_json):
    """What Wikidata says about a title (or a person), or None."""
    q = urllib.parse.quote(title)
    found = []
    for lang in ('fr', 'en'):
        r = fetch(f'https://www.wikidata.org/w/api.php?action=wbsearchentities&search={q}&language={lang}&uselang=en&type=item&limit=6&format=json')
        for s in r.get('search', []):
            if s['id'] not in found:
                found.append(s['id'])
        if found:
            break
    if not found:
        return None
    ents = fetch('https://www.wikidata.org/w/api.php?action=wbgetentities&ids=' + '|'.join(found[:8]) + '&props=claims|labels|sitelinks&languages=en|fr&format=json').get('entities', {})
    entity = kind = None
    for qid in found[:8]:
        e = ents.get(qid) or {}
        k = kind_of(e)
        if k:
            entity, kind = e, k
            break
    if not entity:
        return None
    info = {'type': kind, 'title': _label(entity), 'link': _link(entity)}
    year = _year(entity)
    if year and kind != 'Person':
        info['year'] = year
    makers = []
    for prop in MAKERS.get(kind, ()):
        makers = _ids(entity, prop)
        if makers:
            break
    topics = _ids(entity, 'P136')[:3] or _ids(entity, 'P921')[:3]
    if kind == 'Person':
        topics = _ids(entity, 'P106')[:3]  # what they do: novelist, film director…
    names = _names(makers[:3] + topics, fetch)
    if makers:
        info['author'] = ', '.join(n for n in (names.get(i) for i in makers[:3]) if n)
    if topics:
        info['topic'] = ', '.join(n for n in (names.get(i) for i in topics) if n)
    if kind == 'Person':
        works = main_works(entity['id'], fetch)
        if works:
            info['works'] = '; '.join(works)
    return {k: v for k, v in info.items() if v}


def _names(ids, fetch):
    if not ids:
        return {}
    ents = fetch('https://www.wikidata.org/w/api.php?action=wbgetentities&ids=' + '|'.join(dict.fromkeys(ids)) + '&props=labels&languages=en|fr&format=json').get('entities', {})
    return {i: _label(e) for i, e in ents.items()}


def main_works(person_id, fetch=http_json, n=5):
    """A person's best-known works (as author, director, creator, composer…), the most linked first."""
    sparql = (
        'SELECT ?w ?l (MAX(?n) AS ?links) WHERE { '
        f'{{ ?w wdt:P50 wd:{person_id} }} UNION {{ ?w wdt:P57 wd:{person_id} }} UNION {{ ?w wdt:P170 wd:{person_id} }} UNION {{ ?w wdt:P86 wd:{person_id} }} '
        '?w wikibase:sitelinks ?n . ?w rdfs:label ?l . FILTER(LANG(?l) = "en" || LANG(?l) = "fr") '
        f'}} GROUP BY ?w ?l ORDER BY DESC(?links) LIMIT {n * 3}'
    )
    r = fetch('https://query.wikidata.org/sparql?format=json&query=' + urllib.parse.quote(sparql))
    out = []
    for b in r.get('results', {}).get('bindings', []):
        name = b['l']['value']
        if name not in out:
            out.append(name)
        if len(out) >= n:
            break
    return out


def open_library(title, fetch=http_json):
    r = fetch('https://openlibrary.org/search.json?limit=1&fields=title,author_name,first_publish_year,subject,key&q=' + urllib.parse.quote(title))
    docs = r.get('docs') or []
    if not docs:
        return None
    d = docs[0]
    info = {'type': 'Book', 'title': d.get('title'), 'author': ', '.join((d.get('author_name') or [])[:2]),
            'topic': ', '.join((d.get('subject') or [])[:3]), 'link': 'https://openlibrary.org' + d['key'] if d.get('key') else None}
    if d.get('first_publish_year'):
        info['year'] = str(d['first_publish_year'])
    return {k: v for k, v in info.items() if v}


def look_up(title, fetch=http_json):
    """The catalogues' answer for a title, or {} when nothing is found. Raises when no catalogue
    could be reached at all (offline): the title is then asked again the next night."""
    t = re.sub(r'\s+', ' ', title or '').strip()
    if not t:
        return {}
    reached = False
    for query in dict.fromkeys([t, re.sub(r'\s*[\(\[].*?[\)\]]\s*', ' ', t).strip()]):
        if not query:
            continue
        for source in (wikidata, open_library):
            try:
                info = source(query, fetch)
                reached = True
            except Exception:  # noqa: BLE001 - a catalogue down never stops the night
                info = None
            if info:
                return info
    if not reached:
        raise ConnectionError('no catalogue reachable')
    return {}


FILLED = ('author', 'year')


def enrich(library, title, today, fetch=http_json):
    """The library fields after a look-up (5 Dec 2026, Lou: "complete automatically the authors…
    don't complete with links or whatever"): the catalogue fills only the author and the year, when
    empty, and marks them as its own ("auto") so the app shows them in another colour until the
    user changes them. Nothing the user set is touched."""
    found = look_up(title, fetch)
    out = dict(library or {})
    auto = [k for k in (out.get('auto') or '').split(',') if k]
    for k in FILLED:
        if found.get(k) and not out.get(k):
            out[k] = found[k]
            if k not in auto:
                auto.append(k)
    if auto:
        out['auto'] = ','.join(auto)
    out['checked'] = today
    return out
