"""The beta for the admins (tools/beta.py, tools/serve_app.py): run with  python -m unittest test_beta"""
import http.client, http.server, json, os, pathlib, shutil, socketserver, subprocess, sys, tempfile, threading, time, unittest, zipfile

TOOLS = pathlib.Path(__file__).resolve().parent.parent / 'tools'
USERS = {'Bearer lou': {'id': 1, 'username': 'lou'}, 'Bearer other': {'id': 2, 'username': 'other'}}


class FakeVikunja(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        u = USERS.get(self.headers.get('Authorization', ''))
        b = json.dumps(u or {}).encode()
        self.send_response(200 if u and self.path == '/api/v1/user' else 401)
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def log_message(self, *a):
        pass


def free_port():
    with socketserver.TCPServer(('127.0.0.1', 0), None) as s:
        return s.server_address[1]


class BetaTest(unittest.TestCase):
    def setUp(self):
        self.root = pathlib.Path(tempfile.mkdtemp())
        (self.root / 'tools').mkdir()
        for f in ('serve_app.py', 'acks.py', 'beta.py'):
            shutil.copy(TOOLS / f, self.root / 'tools' / f)
        (self.root / 'state').mkdir()
        (self.root / 'state' / 'beta-admins.txt').write_text('# admins\nLou\n')
        self.put('app', '2026-12-10T08:00:00.000Z')
        self.put('app-beta', '2026-12-10T12:00:00.000Z')
        self.vk = http.server.ThreadingHTTPServer(('127.0.0.1', 0), FakeVikunja)
        threading.Thread(target=self.vk.serve_forever, daemon=True).start()
        self.port = free_port()
        env = {**os.environ, 'TASKS_VIKUNJA': f'http://127.0.0.1:{self.vk.server_address[1]}'}
        self.p = subprocess.Popen([sys.executable, str(self.root / 'tools' / 'serve_app.py'), '--port', str(self.port)], env=env)
        for _ in range(100):
            try:
                self.get('/version.txt')
                break
            except OSError:
                time.sleep(0.1)

    def tearDown(self):
        self.p.terminate()
        self.p.wait()
        self.vk.shutdown()
        self.vk.server_close()
        shutil.rmtree(self.root)

    def put(self, name, version):
        d = self.root / name
        shutil.rmtree(d, ignore_errors=True)
        (d / '_app' / 'immutable').mkdir(parents=True)
        (d / 'index.html').write_text(f'page {version}')
        (d / 'version.txt').write_text(version + '\n')
        (d / '_app' / 'immutable' / f'{name}.js').write_text(version)

    def req(self, method, path, token='', cookie='', body=None, **headers):
        c = http.client.HTTPConnection('127.0.0.1', self.port, timeout=10)
        h = {**headers}
        if token:
            h['Authorization'] = f'Bearer {token}'
        if cookie:
            h['Cookie'] = cookie
        c.request(method, path, body=json.dumps(body) if body is not None else None, headers=h)
        r = c.getresponse()
        text = r.read().decode()
        c.close()
        return r, text

    def get(self, path, **k):
        return self.req('GET', path, **k)

    def enter(self, host='pc:8443'):
        r, _ = self.req('POST', '/beta/enter', token='lou', body={}, Host=host)
        self.assertEqual(r.status, 200)
        return r.headers['Set-Cookie']

    def test_only_admins_get_the_beta(self):
        self.assertIn('08:00', self.get('/version.txt')[1])
        self.assertEqual(self.get('/beta')[0].status, 401)
        self.assertEqual(json.loads(self.get('/beta', token='other')[1]), {'admin': False})
        for action in ('enter', 'leave', 'publish', 'go-back'):
            self.assertEqual(self.req('POST', f'/beta/{action}', token='other', body={})[0].status, 403)
            self.assertEqual(self.req('POST', f'/beta/{action}', body={})[0].status, 401)
        self.assertFalse((self.root / 'app-next.zip').exists())
        self.assertEqual(self.get('/_app/immutable/app-beta.js')[0].status, 404)
        s = json.loads(self.get('/beta', token='lou')[1])
        self.assertTrue(s['admin'] and not s['chosen'] and '12:00' in s['beta'] and '08:00' in s['live'])

    def test_enter_look_leave(self):
        full = self.enter()
        for word in ('HttpOnly', 'Secure', 'SameSite=Lax'):
            self.assertIn(word, full)
        self.assertNotIn('Secure', self.enter('127.0.0.1:5173'))
        cookie = full.split(';')[0]
        self.assertIn('12:00', self.get('/version.txt', cookie=cookie)[1])
        self.assertIn('page 2026-12-10T12', self.get('/some/page', cookie=cookie)[1])
        self.assertEqual(self.get('/_app/immutable/app-beta.js', cookie=cookie)[0].status, 200)
        self.assertTrue(json.loads(self.get('/beta', token='lou', cookie=cookie)[1])['chosen'])
        # The way out without signing in.
        r, _ = self.get('/beta/leave', cookie=cookie)
        self.assertEqual((r.status, r.headers['Location']), (303, '/'))
        self.assertIn('Max-Age=0', r.headers['Set-Cookie'])

    def test_forged_or_revoked_cookie(self):
        cookie = self.enter().split(';')[0]
        body, _, sig = cookie.rpartition('.')
        for bad in (f'{body}.{"0" * len(sig)}', cookie.replace('=1.', '=2.', 1), 'orga_beta=', 'orga_beta=a.b.c.d', 'orga_beta=é'.encode().decode('latin-1')):
            self.assertIn('08:00', self.get('/version.txt', cookie=bad)[1], bad)
        (self.root / 'state' / 'beta-admins.txt').write_text('')
        self.assertIn('08:00', self.get('/version.txt', cookie=cookie)[1])

    def test_older_beta_is_ignored(self):
        cookie = self.enter().split(';')[0]
        self.put('app', '2026-12-10T13:00:00.000Z')
        self.assertIn('13:00', self.get('/version.txt', cookie=cookie)[1])
        self.assertEqual(json.loads(self.get('/beta', token='lou')[1])['beta'], '')
        self.assertEqual(self.req('POST', '/beta/publish', token='lou', body={'version': '2026-12-10T12:00:00.000Z'})[0].status, 409)

    def test_not_modified_never_keeps_the_wrong_version(self):
        r, text = self.get('/index.html', **{'If-Modified-Since': 'Fri, 01 Jan 2100 00:00:00 GMT'})
        self.assertEqual((r.status, text), (200, 'page 2026-12-10T08:00:00.000Z'))

    def test_publish(self):
        r, _ = self.req('POST', '/beta/publish', token='lou', body={'version': 'another'})
        self.assertEqual(r.status, 409)
        r, _ = self.req('POST', '/beta/publish', token='lou', body={'version': '2026-12-10T12:00:00.000Z'})
        self.assertEqual(r.status, 202)
        z = self.root / 'app-next.zip'
        self.assertLess(z.stat().st_mtime, time.time() - 30)
        with zipfile.ZipFile(z) as f:
            self.assertEqual(sorted(f.namelist()), ['_app/immutable/app-beta.js', 'index.html', 'version.txt'])
        r, _ = self.req('POST', '/beta/publish', token='lou', body={'version': '2026-12-10T12:00:00.000Z'})
        self.assertEqual(r.status, 409)  # already being installed

    def test_go_back(self):
        v = {'version': '2026-12-10T08:00:00.000Z'}
        self.assertEqual(self.req('POST', '/beta/go-back', token='lou', body=v)[0].status, 409)  # nothing kept
        self.put('app-previous', '2026-12-09T08:00:00.000Z')
        self.assertEqual(self.req('POST', '/beta/go-back', token='lou', body={'version': 'x'})[0].status, 409)
        self.assertEqual(self.req('POST', '/beta/go-back', token='lou', body=v)[0].status, 202)
        self.assertTrue((self.root / 'requests' / 'rollback-app.request').exists())


if __name__ == '__main__':
    unittest.main()
