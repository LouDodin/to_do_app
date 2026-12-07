"""Tests of the bibliography scan and sync, without the network: python3 -m unittest test_biblio"""
import json
import os
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import biblio_scan as scan  # noqa: E402
import biblio_sync as sync  # noqa: E402


class Scan(unittest.TestCase):
    def test_doi(self):
        self.assertEqual(scan.clean_doi("https://doi.org/10.1101/2020.01.22.914366v2.full.pdf"), "10.1101/2020.01.22.914366")
        self.assertEqual(scan.clean_doi("10.1073/pnas.2120037119/-/DCSupplemental"), "10.1073/pnas.2120037119")
        self.assertEqual(scan.clean_doi("10.1371/journal"), "")

    def test_key(self):
        taken = set()
        k1 = scan.make_key({"authors": ["Demory, David"], "year": "2021", "title": "A thermal trade-off"}, taken)
        taken.add(k1)
        k2 = scan.make_key({"authors": ["Demory, David"], "year": "2021", "title": "A thermal trade-off"}, taken)
        self.assertEqual(k1, "Demory2021Thermal")
        self.assertEqual(k2, "Demory2021Thermala")
        self.assertEqual(scan.make_key({"key": "__", "title": "GATK"}, set()), "AnonGatk")

    def test_merge_keeps_user_fields(self):
        prev = [{"id": "doi:10.1/x", "doi": "10.1/x", "title": "Old title of the paper here", "status": "Read", "found": "2026-01-01", "key": "A2020Old"}]
        new = [{"doi": "10.1/x", "title": "Old title of the paper here", "authors": ["A, B"], "found": "2026-05-01", "status": "To read", "sources": ["Zotero"]}]
        out = scan.build(new, prev)
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0]["status"], "Read")
        self.assertEqual(out[0]["found"], "2026-01-01")
        self.assertEqual(out[0]["authors"], ["A, B"])

    def test_bibtex(self):
        b = scan.to_bibtex({"key": "K", "title": "Virus & host", "authors": ["Yau, Sheree", "Demory, David"], "year": "2020", "journal": "Sci Adv", "pages": "1-9", "doi": "10.1/y"})
        self.assertIn("@article{K,", b)
        self.assertIn(r"Virus \& host", b)
        self.assertIn("author = {Yau, Sheree and Demory, David}", b)
        self.assertIn("pages = {1--9}", b)

    def test_front_matter(self):
        fm = scan.front_matter("---\nTitle: X\nTags:\n  - Virus\n  - Model\nYear: 2020\n---\nbody")
        self.assertEqual(fm["Tags"], ["Virus", "Model"])
        self.assertEqual(fm["Year"], "2020")

    def test_full_scan(self):
        home = tempfile.mkdtemp()
        try:
            os.makedirs(os.path.join(home, "Vault/Biblio/1. Read/Articles"))
            open(os.path.join(home, "Vault/Biblio/1. Read/Articles/a.md"), "w").write("---\nTitle: Rapid diversification of coevolving marine Synechococcus\nYear: 2012\nAuthors: Marston\n---\n")
            cfg = os.path.join(home, "cfg.json")
            json.dump({"store": "store", "zotero": "nozotero", "pdf_folders": []}, open(cfg, "w"))
            sys.argv = ["x", "--home", home, "--config", cfg]
            scan.main()
            recs = json.load(open(os.path.join(home, "store/index/papers.json")))
            self.assertEqual(recs[0]["status"], "Read")
            self.assertTrue(os.path.exists(os.path.join(home, "store/index/library.bib")))
        finally:
            shutil.rmtree(home)


class Sync(unittest.TestCase):
    def test_paper_line_round_trip(self):
        d = sync.build_paper({"id": "doi:1", "status": "Read", "authors": "A; B", "empty": ""}, "my notes")
        p, rest = sync.parse_paper(d)
        self.assertEqual(p["status"], "Read")
        self.assertEqual(rest, "my notes")
        self.assertNotIn("empty", p)

    def test_paper_after_other_lines(self):
        p, rest = sync.parse_paper('[waiting-for] x\n[paper] {"id":"a"}\nnotes')
        self.assertEqual(p["id"], "a")
        self.assertEqual(rest, "[waiting-for] x\nnotes")

    def test_crossref_fill(self):
        r = {"id": "t:1", "title": "a guessed title", "sources": ["Mac"]}
        w = {"DOI": "10.1234/ZZZ", "title": ["Real <i>title</i>"], "author": [{"family": "Yau", "given": "S"}], "issued": {"date-parts": [[2020, 1]]}, "container-title": ["Sci Adv"]}
        self.assertTrue(sync.apply_crossref(r, w))
        self.assertEqual(r["doi"], "10.1234/zzz")
        self.assertEqual(r["title"], "Real title")
        self.assertEqual(r["authors"], ["Yau, S"])
        self.assertEqual(r["year"], "2020")


if __name__ == "__main__":
    unittest.main()
