#!/usr/bin/env python3
"""Bibliography sync (7 Dec 2026, Lou): the index on the Mac <-> the Bibliography page of the app.

Runs on the Mac every night (LaunchAgent, see install-bibliography.command), after biblio_scan.py.
  1. Fills what is missing in index/papers.json from Crossref (authors, year, journal, abstract) for
     articles with a DOI, and finds the DOI of articles known only by a PDF's title. Only the DOI or
     the title is sent, only to Crossref.
  2. Pulls the user's changes made in the app (status, topics, comments) back into papers.json, and
     writes index/app_state.json and index/requests.json (the subjects asked in the app that the
     night watch should search).
  3. Pushes every article to the app: one task per article, in the "Bibliography" project, with the
     hidden "bibliography" label and a hidden [paper] line holding its data. Existing tasks only get
     the catalogue fields updated; the user's fields (status, topics, comments, found date) stay theirs.
  3b. Downloads the open-access PDF of articles that have none yet (OpenAlex), into papers/.
  4. Adds the topics proposed by the night watch (index/topics-suggested.json) to the page's topic
     list, marked as proposed, and its "focus" (what Lou works on now) unless she wrote her own.
  5. Rewrites index/library.bib with the filled-in data.

The token is read from ~/vikunja-automation/api_token.txt (the folders automation's), or
VIKUNJA_TOKEN_FILE. --dry-run reports without writing anything. Standard library only.
"""
import argparse
import datetime as dt
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import biblio_scan as scan  # noqa: E402

URL = os.environ.get("VIKUNJA_URL", "https://pc-lou.tailc45f62.ts.net")
TOKEN_FILE = os.environ.get("VIKUNJA_TOKEN_FILE", os.path.expanduser("~/vikunja-automation/api_token.txt"))
PROJECT = "Bibliography"
LABEL = "bibliography"
VALIDATED = "ctx:validated"
SETTINGS_KEY = "tasks_bibliography"
MAILTO = os.environ.get("CROSSREF_MAILTO", "")
UA = "TasksApp-Bibliography/1.0 (https://github.com/LouDodin/to_do_app" + (f"; mailto:{MAILTO}" if MAILTO else "") + ")"
PAPER_RE = re.compile(r'^[ \t]*\[paper\][ \t]*(\{[^\r\n]*\})?[ \t]*(?:\r?\n|$)', re.I)
# The fields the app shows and the user may change: never overwritten from the Mac once the task exists.
USER = ("status", "topics", "found", "rating", "read_on")
# What the [paper] line carries (kept short: the abstract is cut at 1500 characters).
FIELDS = ("id", "key", "doi", "authors", "year", "journal", "abstract", "status", "topics", "tags", "found",
          "source", "file", "url", "kind", "volume", "issue", "pages", "why", "read_on", "origin", "rating", "auto")
TODAY = dt.date.today().isoformat()
LOG = []


def log(msg):
    LOG.append(msg)
    print(msg, flush=True)


# ------------------------------------------------------------------ the [paper] line

def parse_paper(description):
    """(paper dict or None, the rest). Other hidden lines ([waiting-for], [library]) come first."""
    d = description or ""
    head = []
    for _ in range(4):
        m = re.match(r'^[ \t]*\[(waiting-for[^\]]*|library)\][^\r\n]*(?:\r?\n|$)', d, re.I)
        if m:
            head.append(m.group(0))
            d = d[m.end():]
            continue
        m = PAPER_RE.match(d)
        if m:
            try:
                p = json.loads(m.group(1) or "{}")
            except ValueError:
                p = {}
            return (p if isinstance(p, dict) else {}), "".join(head) + d[m.end():]
        break
    return None, description or ""


def build_paper(paper, rest):
    clean = {k: paper[k] for k in FIELDS if paper.get(k) not in (None, "", [])}
    return "[paper] " + json.dumps(clean, ensure_ascii=False, separators=(",", ":")) + "\n" + (rest or "")


def to_paper(r):
    """A papers.json record -> what the app keeps."""
    src = r.get("sources") or []
    p = {
        "id": r["id"], "key": r.get("key"), "doi": r.get("doi"), "authors": "; ".join(r.get("authors") or []),
        "year": r.get("year"), "journal": r.get("journal"), "abstract": (r.get("abstract") or "")[:1500],
        "status": r.get("status"), "topics": r.get("topics_user") or [], "tags": (r.get("tags") or [])[:15] + [c for c in r.get("collections") or [] if c not in (r.get("tags") or [])],
        "found": r.get("found"), "source": ", ".join(src), "file": r.get("file"), "url": r.get("url"),
        "kind": r.get("kind"), "volume": r.get("volume"), "issue": r.get("issue"), "pages": r.get("pages"),
        "why": r.get("why"), "read_on": r.get("read_on"), "origin": r.get("origin"),
    }
    return {k: v for k, v in p.items() if v not in (None, "", [])}


# ------------------------------------------------------------------ network

def token():
    with open(TOKEN_FILE, encoding="utf-8") as f:
        return f.read().strip()


def api(method, path, payload=None):
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(URL + path, data=data, method=method,
                                 headers={"Authorization": f"Bearer {token()}", "Content-Type": "application/json"})
    for attempt in (1, 2, 3):
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                body = resp.read()
                return json.loads(body) if body else None
        except urllib.error.HTTPError as e:
            if e.code < 500 and e.code != 429 or attempt == 3:
                raise RuntimeError(f"{method} {path}: {e.code} {e.read().decode(errors='replace')[:300]}")
        except urllib.error.URLError as e:
            if attempt == 3:
                raise RuntimeError(f"{method} {path}: {e}")
        time.sleep(2 * attempt)


def get_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=25) as resp:
        return json.loads(resp.read())


def crossref_work(doi):
    try:
        return get_json("https://api.crossref.org/works/" + urllib.parse.quote(doi)).get("message") or {}
    except Exception:
        return {}


def crossref_title(title):
    try:
        q = urllib.parse.urlencode({"query.bibliographic": title, "rows": 3})
        items = get_json("https://api.crossref.org/works?" + q).get("message", {}).get("items") or []
    except Exception:
        return {}
    want = set(scan.norm_title(title).split())
    for it in items:
        got = set(scan.norm_title((it.get("title") or [""])[0]).split())
        if want and got and len(want & got) / max(len(want | got), 1) >= 0.8:
            return it
    return {}


def apply_crossref(r, w):
    if not w:
        return False
    changed = False

    def put(k, v):
        nonlocal changed
        if v and (not r.get(k) or r.get("_guess_" + k)):
            r[k] = v
            changed = True

    if w.get("DOI") and not r.get("doi"):
        r["doi"] = scan.clean_doi(w["DOI"])
        changed = True
    t = (w.get("title") or [""])[0]
    if t and (r.get("sources") == ["Mac"] or not r.get("title")):
        r["title"] = re.sub(r"<[^>]+>", "", t)
        changed = True
    authors = [f"{a.get('family', '')}, {a.get('given', '')}".strip(", ") for a in w.get("author") or [] if a.get("family")]
    put("authors", authors)
    parts = (w.get("issued") or {}).get("date-parts") or [[None]]
    put("year", str(parts[0][0]) if parts and parts[0] and parts[0][0] else "")
    put("journal", (w.get("container-title") or [""])[0])
    put("volume", w.get("volume"))
    put("issue", w.get("issue"))
    put("pages", w.get("page"))
    if w.get("abstract") and not r.get("abstract"):
        r["abstract"] = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", w["abstract"])).strip()[:2500]
        changed = True
    if w.get("type") and not r.get("kind"):
        r["kind"] = {"journal-article": "journalArticle", "posted-content": "preprint", "book-chapter": "bookSection"}.get(w["type"], w["type"])
    r["checked"] = TODAY
    return changed


def fetch_open_pdfs(records, store, limit):
    """Open-access PDFs of articles that have a DOI but no file yet (OpenAlex says where), into
    papers/<key>.pdf: every article in the same place. Only the DOI is sent, to OpenAlex."""
    n = 0
    for r in records:
        if n >= limit:
            break
        if r.get("file") or not r.get("doi") or r.get("no_pdf") == TODAY[:7] or not r.get("key"):
            continue
        try:
            w = get_json("https://api.openalex.org/works/doi:" + urllib.parse.quote(r["doi"]))
            loc = w.get("best_oa_location") or {}
            url = loc.get("pdf_url") or ((w.get("open_access") or {}).get("oa_url") if str((w.get("open_access") or {}).get("oa_url", "")).endswith(".pdf") else "")
            if not url:
                r["no_pdf"] = TODAY[:7]  # asked again next month
                continue
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=40) as resp:
                data = resp.read(60 * 1024 * 1024)
            if not data.startswith(b"%PDF"):
                r["no_pdf"] = TODAY[:7]
                continue
            dest = os.path.join(store, "papers", r["key"] + ".pdf")
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            with open(dest, "wb") as f:
                f.write(data)
            r["file"] = "papers/" + r["key"] + ".pdf"
            n += 1
        except Exception:
            r["no_pdf"] = TODAY[:7]
        time.sleep(0.5)
    log(f"Open-access PDFs downloaded: {n}")


def enrich(records, limit):
    n = 0
    for r in records:
        if n >= limit:
            break
        if r.get("checked"):
            continue
        need = not r.get("authors") or not r.get("year") or not r.get("journal") or (r.get("sources") == ["Mac"])
        if not need:
            continue
        w = crossref_work(r["doi"]) if r.get("doi") else (crossref_title(r["title"]) if len(r.get("title", "")) > 25 else {})
        if apply_crossref(r, w):
            n += 1
        else:
            r["checked"] = TODAY
        time.sleep(0.3)
    log(f"Crossref: {n} articles completed")


# ------------------------------------------------------------------ the app

def find_or_create_label(title, hex_color):
    page = 1
    while True:
        batch = api("GET", f"/api/v1/labels?page={page}&per_page=50") or []
        for lab in batch:
            if (lab.get("title") or "").strip().lower() == title:
                return lab["id"]
        if len(batch) < 50:
            break
        page += 1
    return api("PUT", "/api/v1/labels", {"title": title, "hex_color": hex_color})["id"]


def find_or_create_project():
    for p in api("GET", "/api/v1/projects?per_page=200") or []:
        if not p.get("parent_project_id") and (p.get("title") or "").strip().lower() == PROJECT.lower() and not p.get("is_archived"):
            return p["id"]
    return api("PUT", "/api/v1/projects", {"title": PROJECT, "description": "[ctx:pro]\nThe articles of the Bibliography page (one task each). Managed by the app and the Mac's bibliography sync."})["id"]


def paper_tasks(label_id):
    out, page = [], 1
    while True:
        q = urllib.parse.urlencode([("filter", f"labels in {label_id}"), ("page", str(page)), ("per_page", "100"), ("filter_include_nulls", "false")])
        batch = api("GET", f"/api/v1/tasks?{q}") or []
        out.extend(batch)
        if len(batch) < 100:
            break
        page += 1
    return out


def settings():
    user = api("GET", "/api/v1/user") or {}
    s = user.get("settings") or {}
    return s, dict((s.get("frontend_settings") or {}).get(SETTINGS_KEY) or {})


def save_settings(s, value):
    s = dict(s)
    fs = dict(s.get("frontend_settings") or {})
    fs[SETTINGS_KEY] = value
    s["frontend_settings"] = fs
    api("POST", "/api/v1/user/settings/general", s)


def save_index(pj, idx, records):
    tmp = pj + ".tmp"
    json.dump(records, open(tmp, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    os.replace(tmp, pj)
    with open(os.path.join(idx, "library.bib"), "w", encoding="utf-8") as f:
        f.write(f"% All articles of the bibliography store, {TODAY}. Made by biblio_sync.py.\n\n")
        for r in sorted(records, key=lambda r: (r.get("key") or "").lower()):
            if r.get("key"):
                f.write(scan.to_bibtex(r) + "\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--home", default=os.path.expanduser("~"))
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--enrich", type=int, default=80, help="at most this many Crossref look-ups per night")
    ap.add_argument("--pdfs", type=int, default=25, help="at most this many open-access PDFs downloaded per night")
    a = ap.parse_args()
    store = os.path.join(a.home, scan.DEFAULT_CONFIG["store"])
    cfg_path = os.path.join(store, "index", "bibliography-config.json")
    if os.path.exists(cfg_path):
        st = json.load(open(cfg_path, encoding="utf-8")).get("store")
        if st:
            store = st if os.path.isabs(st) else os.path.join(a.home, st)
    idx = os.path.join(store, "index")
    pj = os.path.join(idx, "papers.json")
    records = json.load(open(pj, encoding="utf-8"))
    log(f"Bibliography sync {dt.datetime.now():%Y-%m-%d %H:%M}: {len(records)} articles in the index")

    if a.enrich:
        enrich(records, a.enrich)

    if not a.dry_run and a.pdfs:
        fetch_open_pdfs(records, store, a.pdfs)
    if not a.dry_run:
        save_index(pj, idx, records)  # kept even if the app cannot be reached below

    if not a.dry_run:
        try:
            api("GET", "/api/v1/info")
        except Exception as e:
            log(f"The app's server ({URL}) cannot be reached: is the PC on, and Tailscale connected on this Mac? ({e})")
            sys.exit(2)
    label = find_or_create_label(LABEL, "6d4c41") if not a.dry_run else None
    validated = find_or_create_label(VALIDATED, "4caf50") if not a.dry_run else None
    project = find_or_create_project() if not a.dry_run else None
    tasks = paper_tasks(label) if label else []
    by_id = {}
    for t in tasks:
        p, rest = parse_paper(t.get("description"))
        if p and p.get("id"):
            by_id[p["id"]] = (t, p, rest)
    log(f"App: {len(by_id)} articles already there")

    # 2. the user's changes come back
    state = {}
    for pid, (t, p, rest) in by_id.items():
        state[pid] = {"status": p.get("status", ""), "topics": p.get("topics", []), "notes": rest.strip(), "done": bool(t.get("done")), "task": t["id"]}
    for r in records:
        s = state.get(r["id"])
        if s:
            if s["status"]:
                r["status"] = s["status"]
            r["topics_user"] = s["topics"]
            if s["notes"]:
                r["notes"] = s["notes"]
    # Articles added in the app (a search, by hand) and not in the index yet: into the index.
    known = {r["id"] for r in records}
    for pid, (t, p, rest) in by_id.items():
        if pid not in known:
            records.append({"id": pid, "title": t.get("title"), "authors": [x.strip() for x in (p.get("authors") or "").split(";") if x.strip()],
                            "year": p.get("year"), "journal": p.get("journal"), "doi": p.get("doi"), "abstract": p.get("abstract"),
                            "status": p.get("status"), "found": p.get("found") or TODAY, "sources": [p.get("source") or "App"],
                            "key": p.get("key"), "url": p.get("url"), "topics_user": p.get("topics", [])})
    s, bib = settings() if not a.dry_run else ({}, {})
    if not a.dry_run:
        json.dump(state, open(os.path.join(idx, "app_state.json"), "w", encoding="utf-8"), indent=1, ensure_ascii=False)
        json.dump({"requests": bib.get("requests", []), "topics": bib.get("topics", []), "focus": bib.get("focus", "")},
                  open(os.path.join(idx, "requests.json"), "w", encoding="utf-8"), indent=1, ensure_ascii=False)

    # 3. push
    created = updated = 0
    for r in records:
        p = to_paper(r)
        if r["id"] in by_id:
            t, cur, rest = by_id[r["id"]]
            new = dict(cur)
            for k, v in p.items():
                if k in USER and cur.get(k):
                    continue
                new[k] = v
            title = r.get("title") or t["title"]
            if new != cur or (r.get("sources") != ["App"] and title != t["title"] and cur.get("auto_title")):
                if not a.dry_run:
                    api("POST", f"/api/v1/tasks/{t['id']}", {**t, "description": build_paper(new, rest)})
                updated += 1
        else:
            if not a.dry_run:
                task = api("PUT", f"/api/v1/projects/{project}/tasks", {"title": r.get("title") or r["id"], "description": build_paper(p, r.get("comment") or "")})
                api("PUT", f"/api/v1/tasks/{task['id']}/labels", {"label_id": label})
                api("PUT", f"/api/v1/tasks/{task['id']}/labels", {"label_id": validated})
            created += 1
    log(f"App: {created} created, {updated} updated" + (" (dry run)" if a.dry_run else ""))

    # Subjects the night watch has searched: marked done in the account.
    rd = os.path.join(idx, "requests-done.json")
    if not a.dry_run and os.path.exists(rd):
        try:
            done = {d.get("q"): d.get("on", TODAY) for d in json.load(open(rd, encoding="utf-8")) if isinstance(d, dict)}
            reqs = [dict(r, done=done[r["q"]]) if r.get("q") in done and not r.get("done") else r for r in bib.get("requests", [])]
            if reqs != bib.get("requests", []):
                bib["requests"] = reqs
                save_settings(s, bib)
            os.replace(rd, rd + ".applied")
        except Exception as e:
            log(f"Requests: not marked ({e})")

    # 4. topics and focus proposed by the night watch
    tp = os.path.join(idx, "topics-suggested.json")
    if not a.dry_run and os.path.exists(tp):
        try:
            sug = json.load(open(tp, encoding="utf-8"))
            topics = list(bib.get("topics") or [])
            names = {(x.get("name") or "").lower() for x in topics if isinstance(x, dict)}
            added = 0
            for x in sug.get("topics", []):
                if isinstance(x, dict) and x.get("name") and x["name"].lower() not in names and x["name"].lower() not in {n.lower() for n in bib.get("removedTopics", [])}:
                    topics.append({"name": x["name"], "keywords": x.get("keywords", []), "proposed": TODAY})
                    added += 1
            if sug.get("focus") and not bib.get("focusByUser"):
                bib["focus"] = sug["focus"]
            bib["topics"] = topics
            if added or sug.get("focus"):
                save_settings(s, bib)
            os.replace(tp, tp + ".applied")
            log(f"Topics: {added} proposed by the watch added")
        except Exception as e:
            log(f"Topics: not applied ({e})")

    # 5. back to disk
    if not a.dry_run:
        save_index(pj, idx, records)
        with open(os.path.join(idx, "sync.log"), "a", encoding="utf-8") as f:
            f.write("\n".join(LOG) + "\n\n")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # reported, and the next night tries again
        log(f"Failed: {e}")
        sys.exit(1)
