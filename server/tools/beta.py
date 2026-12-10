"""The beta of the app, for the admins only (10 Dec 2026, Lou).

A change is first sent as app-beta*.zip: scripts/auto-update.ps1 unpacks it in ../app-beta. The app
server (serve_app.py) then gives that version, at the usual address, to the devices where an admin
chose "Try the beta", and the live version (../app) to everyone else. "Publish to everyone" puts the
beta in ../app-next.zip: auto-update deploys it like any update, within a minute or two (the version
before it is kept in app-previous, and comes back by itself if the new one does not answer).

Who is an admin: the main account, and the usernames in state/beta-admins.txt (one per line).

A device that tries the beta holds a cookie signed by this PC (state/beta-secret.txt): a file of the
app is asked for without the sign-in token, so the token cannot be used for that. The cookie names
the account, and the account must still be an admin at each request.
"""
import hashlib, hmac, os, pathlib, secrets, threading, time, zipfile

COOKIE = 'orga_beta'
DAYS = 180
_lock = threading.Lock()


class Beta:
    def __init__(self, root):
        self.root = pathlib.Path(root)
        self.state = self.root / 'state'
        self.dir = self.root / 'app-beta'
        self.live = self.root / 'app'
        self.next_zip = self.root / 'app-next.zip'

    # ---- versions
    @staticmethod
    def version(folder):
        try:
            if not (folder / 'index.html').is_file():
                return ''
            return (folder / 'version.txt').read_text(encoding='utf-8').strip()
        except OSError:
            return ''

    def waiting(self):
        """The beta's version when it is newer than the live one, else ''. (Versions are ISO dates.) An
        older beta is ignored: it must never replace a newer live version, nor be shown."""
        b = self.version(self.dir)
        return b if b and b > self.version(self.live) else ''

    # ---- who
    def listed(self, username):
        try:
            names = (self.state / 'beta-admins.txt').read_text(encoding='utf-8-sig').splitlines()
        except OSError:
            return False
        names = {n.strip().lower() for n in names if n.strip() and not n.strip().startswith('#')}
        return bool(username) and username.strip().lower() in names

    # ---- cookie
    def _secret(self):
        f = self.state / 'beta-secret.txt'
        with _lock:
            try:
                s = f.read_text(encoding='ascii').strip()
            except OSError:
                s = ''
            if len(s) < 32:
                s = secrets.token_hex(32)
                f.parent.mkdir(exist_ok=True)
                f.write_text(s, encoding='ascii')
        return s.encode()

    def _sign(self, body):
        return hmac.new(self._secret(), body.encode(), hashlib.sha256).hexdigest()

    def make_cookie(self, user):
        name = str(user.get('username') or '').encode('utf-8').hex()
        body = f"{int(user['id'])}.{name}.{int(time.time()) + DAYS * 86400}"
        return f'{body}.{self._sign(body)}'

    def read_cookie(self, header):
        """The account {id, username} of a valid, unexpired cookie, or None."""
        for part in (header or '').split(';'):
            k, _, v = part.strip().partition('=')
            if k != COOKIE:
                continue
            body, _, sig = v.rpartition('.')
            if not body or not hmac.compare_digest(sig.encode(), self._sign(body).encode()):
                continue
            try:
                uid, name, until = body.split('.')
                if int(until) < time.time():
                    continue
                return {'id': int(uid), 'username': bytes.fromhex(name).decode('utf-8')}
            except ValueError:
                continue
        return None

    # ---- publish / go back
    def log(self, line):
        try:
            with open(self.state / 'beta-history.log', 'a', encoding='utf-8') as f:
                f.write(f"{time.strftime('%Y-%m-%dT%H:%M:%S')}|{line}\n")
        except OSError:
            pass

    def publish(self, version, username):
        """Puts the beta where auto-update picks it up. Returns (http code, message)."""
        with _lock:
            now = self.waiting()
            if not now:
                return 409, 'nothing new to publish'
            if version != now:
                return 409, 'the beta has changed since you opened it: reload, look at it, then publish'
            if self.next_zip.exists():
                return 409, 'an update is being installed: try again in two minutes'
            tmp = self.root / 'app-publish.tmp'
            try:
                with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as z:
                    for f in sorted(self.dir.rglob('*')):
                        if f.is_file():
                            z.write(f, f.relative_to(self.dir).as_posix())
                # The beta could have been replaced while it was being packed.
                if self.version(self.dir) != version:
                    tmp.unlink()
                    return 409, 'a newer beta has just arrived: reload, look at it, then publish'
                old = time.time() - 60   # complete: auto-update waits 30 s on a file still being copied
                os.utime(tmp, (old, old))
                os.rename(tmp, self.next_zip)
            except OSError as e:
                return 500, f'could not prepare it ({e.__class__.__name__})'
        self.log(f'publish|{version}|{username}')
        return 202, 'publishing'

    def go_back(self, live, username):
        """Asks auto-update to put the previous live version back (scripts/rollback-app.ps1)."""
        if live != self.version(self.live):
            return 409, 'the live version has changed since: reload first'
        if not (self.root / 'app-previous' / 'index.html').is_file():
            return 409, 'no previous version is kept on the PC'
        try:
            d = self.root / 'requests'
            d.mkdir(exist_ok=True)
            (d / 'rollback-app.request').write_text('', encoding='ascii')
        except OSError as e:
            return 500, f'could not ask for it ({e.__class__.__name__})'
        self.log(f'go-back|{live}|{username}')
        return 202, 'putting the previous version back'
