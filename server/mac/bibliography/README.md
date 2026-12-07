# Bibliography on the Mac (7 Dec 2026)

One place for every article, and the link with the app's Bibliography page.

| File | What it does |
|---|---|
| `biblio_scan.py` | Reads Zotero (a copy of its database), the Obsidian reading notes and the PDFs of the configured folders, merges them (DOI, then file content, then title), copies every PDF once into `<store>/papers/<citekey>.pdf` and writes `<store>/index/papers.json` and `library.bib`. Articles found by the night watch are dropped as JSON in `<store>/index/inbox/`. Nothing is deleted or changed in the sources. |
| `biblio_sync.py` | Completes missing data from Crossref, pulls the statuses/topics/notes set in the app, pushes every article to the app (one task each, Bibliography project), applies the topics and focus proposed by the night watch (`index/topics-suggested.json`, `index/focus.txt`). |
| `install-bibliography.command` | Double-click once: installs the nightly run (05:10) and runs it now. |
| `test_biblio.py` | `python3 -m unittest test_biblio` |

Settings: `<store>/index/bibliography-config.json` (made on the first run). Paths are relative to the home folder.
For someone else: change `store`, `zotero`, `obsidian` and `pdf_folders` there; the app's topics are set in the page's Settings.
