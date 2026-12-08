#!/usr/bin/env python3
"""Bibliography scan (7 Dec 2026, Lou): every article, in one place, with one index.

Reads, without changing them:
  - the Zotero library (a copy of zotero.sqlite: Zotero keeps it locked), its PDFs, tags, collections
    and Better BibTeX citation keys;
  - the Obsidian reading notes (front matter: Title, Year, Authors, Tags, Reading date, Adding date,
    Source, Priority; the folder gives the status: "1. Read", "2. Ongoing", "3. To Read");
  - the PDFs found in the configured folders (the DOI is read from the first pages with pdftotext,
    when it is installed);
  - the articles found by the night watch, dropped as JSON files in <store>/index/inbox/.

Writes, in the store folder (the one place):
  papers/<citekey>.pdf      a copy of every PDF (the originals stay where they are)
  index/papers.json         one record per article (merged by DOI, then file content, then title)
  index/library.bib         BibTeX for every article (Better BibTeX keys kept)
  index/scan-report.txt     what was found, merged, copied, and what could not be read

A record's user fields (status, topics set by hand, notes, found date) are never overwritten by a
later scan. The app's changes come back through biblio_sync.py (index/app_state.json).

Settings: <store>/index/bibliography-config.json (made on the first run). Paths in it are relative
to the home folder, so the same file works on the Mac and in Claude's view of it (--home).
Standard library only.
"""
import argparse
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unicodedata

TODAY = dt.date.today().isoformat()

DEFAULT_CONFIG = {
    "store": "Partage_One_plus_nord_CE_2/areas/PHD/biblio",
    "zotero": "Zotero",
    "obsidian": ["Vault/Biblio"],
    "pdf_folders": ["Partage_One_plus_nord_CE_2/areas/PHD", "Downloads"],
    # Never scanned (private, code, data, slides of others…). Matched against any path segment.
    "exclude_dirs": ["gitlab", "admin", "data_phd", "data_people_shared_with_me", "fun", ".venv", "venv",
                     "node_modules", "papers", "index", "outputs", "figs", "Lecture slides", "content_presentations"],
    "statuses": ["Suggested", "To read", "Reading", "Read", "Skipped"],
}

DOI_RE = re.compile(r'\b(10\.\d{4,9}/[^\s"<>{}\]\[,;]+)', re.I)
ARXIV_RE = re.compile(r'arXiv:\s?(\d{4}\.\d{4,5})', re.I)
OBS_STATUS = {"1. read": "Read", "2. ongoing": "Reading", "3. to read": "To read"}


# ------------------------------------------------------------------ small helpers

def norm_title(t):
    t = unicodedata.normalize("NFKD", t or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", t).strip()


def clean_doi(d):
    if not d:
        return ""
    d = d.strip().rstrip(".").lower()
    d = re.sub(r"^(https?://(dx\.)?doi\.org/|doi:\s*)", "", d)
    d = d.replace("\u2013", "-").replace("\u2014", "-")
    d = re.sub(r"/-/dcsupplemental.*$", "", d)
    d = re.sub(r"(v\d+)?(\.full)?(\.pdf)?$", "", d)
    d = re.sub(r"(\.supplementary|\.s\d+)$", "", d)
    return d if re.match(r"^10\.\d{4,9}/\S{3,}$", d) and not d.endswith("/journal") else ""


def year_of(s):
    m = re.search(r"(1[89]\d\d|20\d\d)", s or "")
    return m.group(1) if m else ""


def sha1(path, limit=None):
    h = hashlib.sha1()
    with open(path, "rb") as f:
        while True:
            b = f.read(1 << 20)
            if not b:
                break
            h.update(b)
    return h.hexdigest()


def ascii_word(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Za-z0-9]", "", s)


STOP = set("a an the of on in for and to with from by at as is are its via under into between toward towards new".split())


def make_key(rec, taken):
    if rec.get("key") and re.match(r"^[A-Za-z][\w:.-]*$", rec["key"]) and rec["key"] not in taken:
        return rec["key"]
    first = (rec.get("authors") or [""])[0]
    last = ascii_word(first.split(",")[0].split(" ")[-1] if "," not in first else first.split(",")[0]) or "Anon"
    word = next((ascii_word(w).capitalize() for w in (rec.get("title") or "").split() if w.lower() not in STOP and ascii_word(w)), "Paper")
    base = f"{last}{rec.get('year') or ''}{word}"
    k, i = base, 0
    while k in taken:
        i += 1
        k = base + "abcdefghijklmnopqrstuvwxyz"[(i - 1) % 26]
    return k


def pdf_text(path, pages=2):
    if not shutil.which("pdftotext"):
        return ""
    try:
        r = subprocess.run(["pdftotext", "-l", str(pages), "-q", path, "-"], capture_output=True, timeout=30)
        return r.stdout.decode("utf-8", "ignore")
    except Exception:
        return ""


def pdf_title(path):
    if not shutil.which("pdfinfo"):
        return ""
    try:
        r = subprocess.run(["pdfinfo", path], capture_output=True, timeout=20).stdout.decode("utf-8", "ignore")
        m = re.search(r"^Title:\s*(.+)$", r, re.M)
        t = m.group(1).strip() if m else ""
        if len(t) < 12 or re.search(r"\.(docx?|pdf|tex|dvi)$|^untitled|^microsoft|^powerpoint|^slide", t, re.I):
            return ""
        return t
    except Exception:
        return ""


def looks_like_paper(text):
    t = text.lower()
    return bool(DOI_RE.search(text) or ARXIV_RE.search(text) or "biorxiv" in t) and ("abstract" in t or "introduction" in t or "keywords" in t or "doi" in t)


# ------------------------------------------------------------------ sources

def read_zotero(zdir, log):
    src = os.path.join(zdir, "zotero.sqlite")
    if not os.path.exists(src):
        log.append(f"Zotero: no database at {src}")
        return []
    tmp = tempfile.mkdtemp()
    db = os.path.join(tmp, "z.sqlite")
    shutil.copy2(src, db)
    c = sqlite3.connect(db)
    q = lambda s, *a: c.execute(s, a).fetchall()
    skip = {"attachment", "note", "annotation"}
    items = q("""select i.itemID, i.key, it.typeName, i.dateAdded from items i join itemTypes it using(itemTypeID)
                 where i.itemID not in (select itemID from deletedItems)""")
    fields = {}
    for iid, name, val in q("""select d.itemID, f.fieldName, v.value from itemData d join fields f using(fieldID)
                               join itemDataValues v using(valueID)"""):
        fields.setdefault(iid, {})[name] = val
    creators = {}
    for iid, first, last, ct, order in q("""select ic.itemID, c.firstName, c.lastName, ct.creatorType, ic.orderIndex
                                          from itemCreators ic join creators c using(creatorID)
                                          join creatorTypes ct using(creatorTypeID) order by ic.itemID, ic.orderIndex"""):
        if ct in ("author", "editor", "inventor", "presenter", "contributor"):
            creators.setdefault(iid, []).append(f"{last}, {first}".strip(", ") if first else last)
    tags = {}
    for iid, name in q("select it.itemID, t.name from itemTags it join tags t using(tagID)"):
        tags.setdefault(iid, []).append(name)
    colls = {}
    for iid, name in q("select ci.itemID, c.collectionName from collectionItems ci join collections c using(collectionID)"):
        colls.setdefault(iid, []).append(name)
    pdfs = {}
    for parent, akey, path, ctype in q("""select ia.parentItemID, a.key, ia.path, ia.contentType from itemAttachments ia
                                        join items a on a.itemID = ia.itemID where ia.linkMode in (0,1,2)"""):
        if not path or not parent or (ctype and ctype != "application/pdf" and not path.lower().endswith(".pdf")):
            continue
        p = os.path.join(zdir, "storage", akey, path[8:]) if path.startswith("storage:") else path
        if os.path.exists(p):
            pdfs.setdefault(parent, []).append(p)
    out = []
    for iid, key, typ, added in items:
        if typ in skip:
            continue
        f = fields.get(iid, {})
        title = f.get("title") or ""
        if not title:
            continue
        extra = f.get("extra", "")
        doi = clean_doi(f.get("DOI") or (re.search(r"DOI:\s*(\S+)", extra, re.I) or [None, ""])[1])
        out.append({
            "title": title, "authors": creators.get(iid, []), "year": year_of(f.get("date")),
            "journal": f.get("publicationTitle") or f.get("proceedingsTitle") or f.get("bookTitle") or f.get("repository") or f.get("websiteTitle") or "",
            "doi": doi, "url": f.get("url", ""), "abstract": (f.get("abstractNote") or "")[:2500],
            "volume": f.get("volume", ""), "issue": f.get("issue", ""), "pages": f.get("pages", ""),
            "kind": typ, "key": f.get("citationKey") or (re.search(r"Citation Key:\s*(\S+)", extra) or [None, ""])[1],
            "tags": tags.get(iid, []), "collections": colls.get(iid, []), "zotero": key,
            "found": (added or TODAY)[:10], "sources": ["Zotero"], "_pdfs": pdfs.get(iid, []),
        })
    log.append(f"Zotero: {len(out)} references, {sum(1 for r in out if r['_pdfs'])} with a PDF")
    shutil.rmtree(tmp, ignore_errors=True)
    return out


def front_matter(text):
    m = re.match(r"^---\n(.*?)\n---", text, re.S)
    if not m:
        return {}
    out, cur = {}, None
    for line in m.group(1).splitlines():
        if re.match(r"^\s+-\s", line) and cur:
            out.setdefault(cur, [])
            if isinstance(out[cur], list):
                out[cur].append(line.split("-", 1)[1].strip())
            continue
        kv = re.match(r"^([A-Za-z][\w ]*):\s*(.*)$", line)
        if kv:
            cur = kv.group(1).strip()
            out[cur] = kv.group(2).strip() or []
    return out


def read_obsidian(folders, log):
    out = []
    for root in folders:
        if not os.path.isdir(root):
            log.append(f"Obsidian: no folder {root}")
            continue
        for dp, _, files in os.walk(root):
            for fn in files:
                if not fn.endswith(".md"):
                    continue
                p = os.path.join(dp, fn)
                txt = open(p, encoding="utf-8", errors="ignore").read()
                fm = front_matter(txt)
                title = fm.get("Title") if isinstance(fm.get("Title"), str) else ""
                if not title:
                    continue
                rel = os.path.relpath(p, root).lower()
                status = next((v for k, v in OBS_STATUS.items() if rel.startswith(k)), "")
                kind = rel.split(os.sep)[1] if rel.count(os.sep) >= 2 else ""
                zk = re.search(r"zotero://select/library/items/([A-Z0-9]{8})", txt)
                authors = fm.get("Authors")
                authors = [a.strip() for a in (authors if isinstance(authors, list) else re.split(r";| and ", authors or "")) if a.strip()]
                tags = fm.get("Tags") if isinstance(fm.get("Tags"), list) else []
                out.append({
                    "title": title, "authors": authors, "year": year_of(str(fm.get("Year", ""))),
                    "tags": tags, "status": status, "read_on": fm.get("Reading date") if isinstance(fm.get("Reading date"), str) else "",
                    "found": (fm.get("Adding date") if isinstance(fm.get("Adding date"), str) else "") or "",
                    "origin": fm.get("Source") if isinstance(fm.get("Source"), str) else "",
                    "comment": fm.get("Comments") if isinstance(fm.get("Comments"), str) else "",
                    "priority": str(fm.get("Priority") or "") if not isinstance(fm.get("Priority"), list) else "",
                    "zotero": zk.group(1) if zk else "", "obsidian": os.path.relpath(p, os.path.dirname(root)),
                    "kind": kind.rstrip("s") if kind else "", "sources": ["Obsidian"],
                })
    log.append(f"Obsidian: {len(out)} reading notes")
    return out


def read_pdfs(folders, exclude, store, log):
    out, seen = [], 0
    excl = {e.lower() for e in exclude}
    for root in folders:
        if not os.path.isdir(root):
            continue
        for dp, dirs, files in os.walk(root):
            dirs[:] = [d for d in dirs if d.lower() not in excl and not d.startswith(".")]
            if os.path.abspath(dp).startswith(os.path.abspath(os.path.join(store, "papers"))):
                continue
            for fn in files:
                if not fn.lower().endswith(".pdf"):
                    continue
                p = os.path.join(dp, fn)
                seen += 1
                text = pdf_text(p)
                in_store = os.path.abspath(p).startswith(os.path.abspath(store))
                if not in_store and not looks_like_paper(text):
                    continue
                doi = ""
                m = DOI_RE.search(text)
                if m:
                    doi = clean_doi(m.group(1))
                m2 = DOI_RE.search(fn.replace("_", "/", 1)) if not doi else None
                if m2:
                    doi = clean_doi(m2.group(1))
                arx = ARXIV_RE.search(text)
                title = pdf_title(p) or os.path.splitext(fn)[0].replace("_", " ").replace("-", " ")
                out.append({"title": title, "doi": doi, "arxiv": arx.group(1) if arx else "", "authors": [], "year": year_of(fn),
                            "found": dt.date.fromtimestamp(os.path.getmtime(p)).isoformat(), "sources": ["Mac"],
                            "_pdfs": [p], "_guess": True, "abstract": ""})
    log.append(f"PDFs: {seen} looked at, {len(out)} kept as articles")
    return out


def read_inbox(inbox, log):
    out = []
    if not os.path.isdir(inbox):
        return out
    for fn in sorted(os.listdir(inbox)):
        if not fn.endswith(".json"):
            continue
        try:
            data = json.load(open(os.path.join(inbox, fn), encoding="utf-8"))
        except Exception as e:
            log.append(f"Inbox: {fn} unreadable ({e})")
            continue
        for r in data if isinstance(data, list) else [data]:
            if isinstance(r, dict) and r.get("title"):
                r.setdefault("sources", ["Watch"])
                r.setdefault("found", TODAY)
                r.setdefault("status", "Suggested")
                r["doi"] = clean_doi(r.get("doi"))
                out.append(r)
    log.append(f"Watch inbox: {len(out)} articles")
    return out


# ------------------------------------------------------------------ merging

USER_FIELDS = ("status", "topics_user", "notes", "found", "read_on", "rating", "origin", "comment", "why")
LIST_FIELDS = ("sources", "tags", "collections", "topics_user")


def merge_into(base, new):
    for k, v in new.items():
        if k.startswith("_") and k != "_pdfs":
            continue
        if k == "_pdfs":
            base["_pdfs"] = list(dict.fromkeys((base.get("_pdfs") or []) + v))
        elif k in LIST_FIELDS:
            base[k] = list(dict.fromkeys((base.get(k) or []) + (v or [])))
        elif k == "found":
            if v and (not base.get("found") or v < base["found"]):
                base["found"] = v
        elif k == "authors":
            if v and (not base.get("authors") or base.get("_guess")):
                base["authors"] = v
        elif k == "title":
            if v and (not base.get("title") or base.get("_guess")):
                base["title"] = v
        elif v and not base.get(k):
            base[k] = v
    if not new.get("_guess"):
        base.pop("_guess", None)


def ident(r):
    if r.get("doi"):
        return "doi:" + r["doi"]
    if r.get("arxiv"):
        return "arxiv:" + r["arxiv"]
    if r.get("zotero"):
        return "zot:" + r["zotero"]
    return "t:" + hashlib.sha1(norm_title(r.get("title")).encode()).hexdigest()[:12]


def build(records, previous):
    by_doi, by_zot, by_title, by_hash = {}, {}, {}, {}
    out = []

    def find(r):
        for key, table in (("doi", by_doi), ("zotero", by_zot)):
            if r.get(key) and r[key] in table:
                return table[r[key]]
        for p in r.get("_pdfs") or []:
            h = r.setdefault("_hash", {}).get(p) or sha1(p)
            r["_hash"][p] = h
            if h in by_hash:
                return by_hash[h]
        t = norm_title(r.get("title"))
        if len(t) > 15 and t in by_title and not r.get("_guess"):
            return by_title[t]
        return None

    def index(rec):
        if rec.get("doi"):
            by_doi[rec["doi"]] = rec
        if rec.get("zotero"):
            by_zot[rec["zotero"]] = rec
        t = norm_title(rec.get("title"))
        if len(t) > 15 and not rec.get("_guess"):
            by_title[t] = rec
        for p in rec.get("_pdfs") or []:
            h = (rec.get("_hash") or {}).get(p) or sha1(p)
            rec.setdefault("_hash", {})[p] = h
            by_hash[h] = rec
        for h in rec.get("hashes") or []:
            by_hash[h] = rec

    for prev in previous:
        rec = dict(prev)
        rec["_pdfs"] = []
        out.append(rec)
        index(rec)
    for r in records:
        hit = find(r)
        if hit is None:
            r.setdefault("status", "")
            out.append(r)
            index(r)
        else:
            user = {k: hit.get(k) for k in USER_FIELDS if hit.get(k)}
            merge_into(hit, r)
            hit.update(user)
            index(hit)
    return out


def finish(records, store, statuses, log):
    papers = os.path.join(store, "papers")
    os.makedirs(papers, exist_ok=True)
    taken, copied = set(), 0
    for r in records:
        if not r.get("status"):
            r["status"] = "To read" if r.get("_pdfs") or "Zotero" in r.get("sources", []) else statuses[0]
        r["key"] = make_key(r, taken)
        taken.add(r["key"])
        r["id"] = r.get("id") or ident(r)
        hashes = set(r.get("hashes") or [])
        for p in r.get("_pdfs") or []:
            hashes.add((r.get("_hash") or {}).get(p) or sha1(p))
        r["hashes"] = sorted(hashes)
        pdfs = r.get("_pdfs") or []
        if pdfs and not r.get("file"):
            dest = os.path.join(papers, r["key"] + ".pdf")
            if not os.path.exists(dest):
                shutil.copy2(pdfs[0], dest)
                copied += 1
            r["file"] = "papers/" + r["key"] + ".pdf"
        elif r.get("file") and not os.path.exists(os.path.join(store, r["file"])) and pdfs:
            shutil.copy2(pdfs[0], os.path.join(store, r["file"]))
            copied += 1
        for k in [k for k in r if k.startswith("_")]:
            del r[k]
        for k in [k for k, v in r.items() if v in ("", [], None)]:
            del r[k]
    log.append(f"PDFs copied into papers/: {copied}")
    return records


def bib_escape(s):
    return (s or "").replace("&", r"\&").replace("%", r"\%").replace("#", r"\#").replace("_", r"\_")


def to_bibtex(r):
    kind = {"journalArticle": "article", "book": "book", "bookSection": "incollection", "thesis": "phdthesis",
            "conferencePaper": "inproceedings", "preprint": "article", "report": "techreport"}.get(r.get("kind", ""), "article")
    f = [("title", "{" + bib_escape(r.get("title")) + "}"), ("author", bib_escape(" and ".join(r.get("authors") or [])))]
    f += [("journal" if kind == "article" else "booktitle", bib_escape(r.get("journal"))), ("year", r.get("year")),
          ("volume", r.get("volume")), ("number", r.get("issue")), ("pages", (r.get("pages") or "").replace("-", "--")),
          ("doi", r.get("doi")), ("url", r.get("url") if not r.get("doi") else "")]
    body = ",\n".join(f"  {k} = {{{v}}}" for k, v in f if v)
    return f"@{kind}{{{r['key']},\n{body}\n}}\n"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--home", default=os.path.expanduser("~"), help="the folder the config paths are relative to")
    ap.add_argument("--config", help="default: <store>/index/bibliography-config.json")
    ap.add_argument("--no-pdfs", action="store_true", help="skip the folder scan (Zotero, Obsidian, inbox only)")
    a = ap.parse_args()
    H = lambda p: p if os.path.isabs(p) else os.path.join(a.home, p)
    store = H(DEFAULT_CONFIG["store"])
    cfg_path = a.config or os.path.join(store, "index", "bibliography-config.json")
    os.makedirs(os.path.dirname(cfg_path), exist_ok=True)
    if os.path.exists(cfg_path):
        cfg = {**DEFAULT_CONFIG, **json.load(open(cfg_path, encoding="utf-8"))}
    else:
        cfg = dict(DEFAULT_CONFIG)
        json.dump(cfg, open(cfg_path, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    store = H(cfg["store"])
    idx = os.path.join(store, "index")
    os.makedirs(os.path.join(idx, "inbox", "done"), exist_ok=True)
    pj = os.path.join(idx, "papers.json")
    previous = json.load(open(pj, encoding="utf-8")) if os.path.exists(pj) else []
    log = [f"Scan of {dt.datetime.now():%Y-%m-%d %H:%M}"]
    recs = read_zotero(H(cfg["zotero"]), log)
    recs += read_obsidian([H(x) for x in cfg["obsidian"]], log)
    if not a.no_pdfs:
        recs += read_pdfs([H(x) for x in cfg["pdf_folders"]], cfg["exclude_dirs"], store, log)
    inbox = os.path.join(idx, "inbox")
    recs += read_inbox(inbox, log)
    # Obsidian notes without a Zotero link merge by title; the others by DOI, Zotero key, file content.
    merged = finish(build(recs, previous), store, cfg["statuses"], log)
    merged.sort(key=lambda r: (r.get("found", ""), r.get("title", "")), reverse=True)
    tmp = pj + ".tmp"
    json.dump(merged, open(tmp, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    os.replace(tmp, pj)
    with open(os.path.join(idx, "library.bib"), "w", encoding="utf-8") as f:
        f.write(f"% All articles of the bibliography store, {TODAY}. Made by biblio_scan.py.\n\n")
        for r in sorted(merged, key=lambda r: r["key"].lower()):
            f.write(to_bibtex(r) + "\n")
    for fn in os.listdir(inbox):
        if fn.endswith(".json"):
            os.replace(os.path.join(inbox, fn), os.path.join(inbox, "done", fn))
    log.append(f"Index: {len(merged)} articles ({len(previous)} before)")
    by = {}
    for r in merged:
        by[r.get("status", "")] = by.get(r.get("status", ""), 0) + 1
    log.append("By status: " + ", ".join(f"{k or 'none'} {v}" for k, v in sorted(by.items())))
    log.append(f"Without DOI: {sum(1 for r in merged if not r.get('doi'))}; without authors: {sum(1 for r in merged if not r.get('authors'))}")
    open(os.path.join(idx, "scan-report.txt"), "w", encoding="utf-8").write("\n".join(log) + "\n")
    print("\n".join(log))


if __name__ == "__main__":
    sys.exit(main())
