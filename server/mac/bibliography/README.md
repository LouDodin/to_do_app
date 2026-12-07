# Bibliography on the Mac (7 Dec 2026)

One place for every article, and the link with the app's Bibliography page.

| File | What it does |
|---|---|
| `biblio_scan.py` | Reads Zotero (a copy of its database), the Obsidian reading notes and the PDFs of the configured folders, merges them (DOI, then file content, then title), copies every PDF once into `<store>/papers/<citekey>.pdf` and writes `<store>/index/papers.json` and `library.bib`. Articles found by the night watch are dropped as JSON in `<store>/index/inbox/`. Nothing is deleted or changed in the sources. |
| `biblio_sync.py` | Completes missing data from Crossref, pulls the statuses/topics/notes set in the app, pushes every article to the app (one task each, Bibliography project), downloads open-access PDFs (OpenAlex) into `papers/`, marks the Ask subjects searched by the night watch (`index/requests-done.json`), applies the topics and focus it proposes (`index/topics-suggested.json`). |
| `install-bibliography.command` | Double-click once: installs an hourly check (only while the Mac is awake; never wakes it) that records whether it is charging and, on the charger, runs the scan + sync once a day. |
| `run-when-charging.sh` | What that hourly check runs. |
| `test_biblio.py` | `python3 -m unittest test_biblio` |

Settings: `<store>/index/bibliography-config.json` (made on the first run). Paths are relative to the home folder.
For someone else: change `store`, `zotero`, `obsidian` and `pdf_folders` there; the app's topics are set in the page's Settings.
