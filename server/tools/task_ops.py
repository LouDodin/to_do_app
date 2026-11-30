"""Changes to the main account's own tasks, asked through Claude from the Mac (6 Nov 2026):
requests\\task-ops.request holds JSON {"ops": [{"id": 332, "project": 52, "validate": true,
"done": true}, ...]}. For each task, in this order: validate (adds the hidden ctx:validated mark),
move to a project, mark done. Each task is read first and sent back whole (Vikunja empties the
fields an update leaves out). Uses the main account's key (state/automation-token.txt) on the PC
itself; the key is never shown. Writes one line per task to stdout (titles only).

Only these three changes exist: nothing is ever deleted.

30 Nov 2026: one more, {"mark_waiting_in": "waiting for"}: every open task of the projects whose
name starts with those words (not archived) is marked Waiting for, as the app does it: the
waiting-for label and a hidden first line "[waiting-for]" (who / when are left for the user).
The tasks stay in their projects.
"""
import json
import os
import pathlib
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
API = os.environ.get('TASKS_VIKUNJA_API', 'http://127.0.0.1:3456') + '/api/v1'
TOKEN = (ROOT / 'state' / 'automation-token.txt').read_text(encoding='utf-8').strip()


def call(method, path, body=None, tries=5):
    data = json.dumps(body).encode() if body is not None else None
    for attempt in range(tries):
        req = urllib.request.Request(API + path, data=data, method=method,
                                     headers={'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json'})
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                txt = r.read().decode('utf-8')
                return json.loads(txt) if txt else None
        except urllib.error.HTTPError as e:
            # Vikunja's database is busy for a moment ("database is locked", 500): try again
            # (6 Nov 2026: one task of the first run failed that way).
            if e.code != 500 or attempt == tries - 1:
                raise
            time.sleep(1.5 * (attempt + 1))


def validated_label_id():
    page = 1
    while True:
        labels = call('GET', f'/labels?page={page}&per_page=50') or []
        for l in labels:
            if l.get('title', '').strip().lower() == 'ctx:validated':
                return l['id']
        if len(labels) < 50:
            return None
        page += 1


def label_id(title, hex_color):
    page = 1
    while True:
        labels = call('GET', f'/labels?page={page}&per_page=50') or []
        same = sorted(l['id'] for l in labels if (l.get('title') or '').strip().lower() == title)
        if same:
            return same[0]
        if len(labels) < 50:
            return call('PUT', '/labels', {'title': title, 'hex_color': hex_color})['id']
        page += 1


def mark_waiting_in(prefix):
    """Marks the open tasks of the projects named "<prefix>…" as Waiting for. Returns the errors."""
    prefix = prefix.strip().lower()
    every, page = [], 1
    while True:  # Vikunja gives at most 50 a page (30 Nov 2026: the second project was missed)
        batch = call('GET', f'/projects?page={page}&per_page=50') or []
        every += batch
        if len(batch) < 50:
            break
        page += 1
    projects = [p for p in every if prefix in (p.get('title') or '').strip().lower() and not p.get('is_archived')]
    wid = label_id('waiting-for', '1e88e5')
    bad = 0
    for p in projects:
        page = 1
        while True:
            q = urllib.parse.urlencode([('filter', f"project_id = {p['id']} && done = false"), ('page', str(page)), ('per_page', '50'), ('sort_by[]', 'id')])
            tasks = call('GET', f'/tasks?{q}') or []
            for t in tasks:
                if t.get('done'):
                    continue
                try:
                    full = call('GET', f"/tasks/{t['id']}")
                    did = []
                    if not any(l.get('id') == wid for l in full.get('labels') or []):
                        try:
                            call('PUT', f"/tasks/{t['id']}/labels", {'label_id': wid})
                        except urllib.error.HTTPError as e:
                            if e.code not in (400, 409):
                                raise
                        did.append('waiting-for label')
                    desc = full.get('description') or ''
                    if not desc.lstrip().lower().startswith('[waiting-for'):
                        full = call('GET', f"/tasks/{t['id']}")
                        full['description'] = '[waiting-for]\n' + desc
                        call('POST', f"/tasks/{t['id']}", full)
                        did.append('Waiting for line')
                    print(f"OK   #{t['id']} {full.get('title', '')} ({p['title']}): {', '.join(did) or 'already waiting'}")
                except Exception as e:  # noqa: BLE001
                    bad += 1
                    print(f"XX   #{t['id']}: {e}")
            if len(tasks) < 50:
                break
            page += 1
    if not projects:
        print(f'--   no project named "{prefix}…"')
    return bad


def main(path):
    ops = json.loads(pathlib.Path(path).read_text(encoding='utf-8-sig')).get('ops', [])
    bad = 0
    for op in [o for o in ops if 'mark_waiting_in' in o]:
        bad += mark_waiting_in(str(op['mark_waiting_in']))
    ops = [o for o in ops if 'mark_waiting_in' not in o]
    vid = None
    for op in ops:
        tid = int(op['id'])
        try:
            task = call('GET', f'/tasks/{tid}')
            title = task.get('title', '')
            done_what = []
            if op.get('validate'):
                if not any(l.get('title') == 'ctx:validated' for l in task.get('labels') or []):
                    vid = vid or validated_label_id() or call('PUT', '/labels', {'title': 'ctx:validated', 'hex_color': '4caf50'})['id']
                    if vid:
                        try:
                            call('PUT', f'/tasks/{tid}/labels', {'label_id': vid})
                        except urllib.error.HTTPError as e:
                            if e.code not in (400, 409):
                                raise
                done_what.append('validated')
            changed = False
            if op.get('project') and task.get('project_id') != int(op['project']):
                task['project_id'] = int(op['project'])
                changed = True
                done_what.append(f"moved to project {op['project']}")
            if op.get('done') and not task.get('done'):
                task['done'] = True
                changed = True
                done_what.append('completed')
            if changed:
                task = call('POST', f'/tasks/{tid}', task)
            print(f"OK   #{tid} {title}: {', '.join(done_what) or 'nothing to change'}")
        except Exception as e:  # noqa: BLE001
            bad += 1
            print(f"XX   #{tid}: {e}")
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1]))
