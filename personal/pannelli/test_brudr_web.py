#!/usr/bin/env python3
"""Tests of brudr-web, the helper that keeps Chromium over brudr's web blocks on Linux.

Usage: python3 -B personal/pannelli/test_brudr_web.py
No Hyprland, no Chromium, no display: a fake `hyprctl` and a fake `chromium` come first in
PATH. The fake hyprctl answers `clients -j` from a JSON file and applies the dispatchers it
gets to it (float, workspace, size, place, close); the fake chromium adds its window to that
file, hands a second window to the running one like Chromium does with one profile, and ends
when it has no window left.
"""
import contextlib
import fcntl
import json
import os
import runpy
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unittest

QUI = os.path.dirname(os.path.abspath(__file__))
AIUTANTE = os.path.join(QUI, "brudr-web")
W = runpy.run_path(AIUTANTE)  # __name__ is not __main__: only the definitions

BRUDR_PID = 4242
BRUDR = {"address": "0xb1", "pid": BRUDR_PID, "class": "brudr", "at": [100, 50], "size": [1200, 800],
         "floating": False, "mapped": True, "hidden": False, "workspace": {"id": 1, "name": "1"}}

# Shared by the two fakes: the clients file, under a lock.
COMUNE = r'''
import fcntl, json, os, re
DIR = os.environ["FINTO_DIR"]
CLIENTS = os.path.join(DIR, "clients.json")

class Clients:
    def __enter__(self):
        self.lock = open(os.path.join(DIR, "lock"), "w")
        fcntl.flock(self.lock, fcntl.LOCK_EX)
        with open(CLIENTS) as f:
            self.c = json.load(f)
        return self.c
    def __exit__(self, *a):
        with open(CLIENTS + ".tmp", "w") as f:
            json.dump(self.c, f)
        os.replace(CLIENTS + ".tmp", CLIENTS)
        self.lock.close()

def leggi():
    with Clients() as c:
        return list(c)

def registra(nome, riga):
    with open(os.path.join(DIR, nome), "a") as f:
        f.write(riga + "\n")
'''

HYPRCTL = r'''#!/usr/bin/env python3
import sys
sys.path.insert(0, __import__("os").environ["FINTO_DIR"])
from comune import *
args = sys.argv[1:]
if args[:1] == ["clients"]:
    print(json.dumps(leggi()))
    sys.exit(0)
if args[:1] == ["dispatch"]:
    e = args[1]
    registra("dispatch.log", e)
    m = re.search(r"window = 'address:(0x[0-9a-fA-F]+)'", e)
    if not m:
        print("no window"); sys.exit(1)
    with Clients() as c:
        w = [x for x in c if x["address"] == m.group(1)]
        if not w:
            print("no such window"); sys.exit(1)
        w = w[0]
        if e.startswith("hl.dsp.window.float("):
            w["floating"] = True
        elif e.startswith("hl.dsp.window.close("):
            c.remove(w)
        elif e.startswith("hl.dsp.window.resize("):
            x, y = re.search(r"x = (\d+), y = (\d+)", e).groups()
            w["size"] = [int(x), int(y)]
        elif e.startswith("hl.dsp.window.move(") and "workspace" in e:
            ws = re.search(r"workspace = '([^']*)'", e).group(1)
            w["workspace"] = {"id": -99 if ws.startswith("special:") else int(ws), "name": ws}
        elif e.startswith("hl.dsp.window.move("):
            x, y = re.search(r"x = (-?\d+), y = (-?\d+)", e).groups()
            w["at"] = [int(x), int(y)]
    print("ok")
    sys.exit(0)
print("unknown"); sys.exit(1)
'''

CHROMIUM = r'''#!/usr/bin/env python3
import signal, sys, time
sys.path.insert(0, __import__("os").environ["FINTO_DIR"])
from comune import *
prof = [a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith("--user-data-dir=")][0]
pidfile = os.path.join(prof, "finto.pid")

def vivo(pid):
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False

def finestra(pid):
    with Clients() as c:
        contatore = os.path.join(DIR, "finestre")
        n = (int(open(contatore).read()) if os.path.exists(contatore) else 0) + 1
        with open(contatore, "w") as f:
            f.write(str(n))
        c.append({"address": "0xc%d" % n, "pid": pid, "class": "chromium-finto", "at": [0, 0], "size": [800, 600],
                  "floating": False, "mapped": True, "hidden": False, "workspace": {"id": 1, "name": "1"}})

if os.path.exists(pidfile) and vivo(int(open(pidfile).read())):
    registra("chromium.log", "lanciatore " + json.dumps(sys.argv[1:]))
    finestra(int(open(pidfile).read()))
    sys.exit(0)
with open(pidfile, "w") as f:
    f.write(str(os.getpid()))
registra("chromium.log", "principale %d %s" % (os.getpid(), json.dumps(sys.argv[1:])))
signal.signal(signal.SIGTERM, lambda *_: (registra("chromium.log", "terminato"), os.remove(pidfile), sys.exit(0)))
time.sleep(float(os.environ.get("FINTO_RITARDO", "0.2")))  # Chromium takes a moment to map its window
finestra(os.getpid())
while any(x["pid"] == os.getpid() for x in leggi()):
    time.sleep(0.05)
registra("chromium.log", "finito")
os.remove(pidfile)
'''


def attendi(cond, tempo=10.0):
    fine = time.monotonic() + tempo
    while time.monotonic() < fine:
        v = cond()
        if v:
            return v
        time.sleep(0.05)
    return cond()


class Puri(unittest.TestCase):
    def test_profilo_per_home(self):
        a = W["profilo"]("/home/x/.config/brudr", "/stato")
        self.assertEqual(a, W["profilo"]("/home/x/.config/brudr", "/stato"))
        self.assertNotEqual(a, W["profilo"]("/tmp/altra-home", "/stato"), "two homes never share a profile")
        self.assertTrue(a.startswith("/stato/brudr/browser/"))
        self.assertEqual(len(os.path.basename(a)), 32)

    def test_cartella_stato(self):
        self.assertEqual(W["cartella_stato"]({"XDG_STATE_HOME": "/s", "HOME": "/h"}), "/s")
        self.assertEqual(W["cartella_stato"]({"XDG_STATE_HOME": "relativa", "HOME": "/h"}), "/h/.local/state")
        self.assertEqual(W["cartella_stato"]({"HOME": "/h"}), "/h/.local/state")

    def test_argomenti_chromium(self):
        self.assertEqual(W["argomenti_chromium"]("/usr/bin/chromium", "/p", "https://example.org/"),
                         ["/usr/bin/chromium", "--user-data-dir=/p", "--class=brudr-web", "--no-first-run",
                          "--no-default-browser-check", "--new-window", "https://example.org/"])

    def test_dispatcher_nella_forma_di_hyprland_056(self):
        a = "0xabc"
        self.assertEqual(W["d_float"](a), "hl.dsp.window.float({ action = 'on', window = 'address:0xabc' })")
        self.assertEqual(W["d_resize"](a, 300, 180), "hl.dsp.window.resize({ x = 300, y = 180, window = 'address:0xabc' })")
        self.assertEqual(W["d_move"](a, 111, 70), "hl.dsp.window.move({ x = 111, y = 70, window = 'address:0xabc' })")
        self.assertEqual(W["d_workspace"](a, "special:brudr-web"),
                         "hl.dsp.window.move({ workspace = 'special:brudr-web', follow = false, window = 'address:0xabc' })")
        self.assertEqual(W["d_prop"](a, "no_shadow", "1"),
                         "hl.dsp.window.set_prop({ prop = 'no_shadow', value = '1', window = 'address:0xabc' })")
        self.assertEqual(W["d_close"](a), "hl.dsp.window.close({ window = 'address:0xabc' })")
        self.assertEqual([p for p, _ in W["PROPRIETA"]], ["no_shadow", "no_blur", "no_anim", "border_size", "rounding"])
        self.assertNotIn("no_border", [p for p, _ in W["PROPRIETA"]], "Invalid prop name on 0.56.2")
        with self.assertRaises(ValueError):
            W["d_close"]("0x1' }) hl.exec('x")
        self.assertEqual(W["lua"]("a'b\\c"), "'a\\'b\\\\c'")

    def test_rettangolo_somma_la_posizione_di_brudr(self):
        self.assertEqual(W["rettangolo"](BRUDR, [10.5, 20, 300, 180]), (111, 70, 300, 180))
        # Two blocks side by side meet without a gap.
        a = W["rettangolo"](BRUDR, [0, 0, 300.4, 10])
        b = W["rettangolo"](BRUDR, [300.4, 0, 100, 10])
        self.assertEqual(a[0] + a[2], b[0])

    def test_spazio(self):
        self.assertEqual(W["spazio"]({"workspace": {"id": 3, "name": "3"}}), "3")
        self.assertEqual(W["spazio"]({"workspace": {"id": -98, "name": "special:brudr-web"}}), "special:brudr-web")
        self.assertEqual(W["spazio"]({"workspace": {"id": 7, "name": "lavoro"}}), "name:lavoro")

    def test_scegli_brudr(self):
        altro = dict(BRUDR, address="0xb2", size=[600, 400])
        estraneo = dict(BRUDR, address="0xe", pid=1)
        self.assertEqual(W["scegli_brudr"]([estraneo, BRUDR, altro], BRUDR_PID, [600, 400])["address"], "0xb2")
        self.assertEqual(W["scegli_brudr"]([estraneo, BRUDR], BRUDR_PID)["address"], "0xb1")
        self.assertIsNone(W["scegli_brudr"]([estraneo], BRUDR_PID))

    def test_riconcilia(self):
        cr = {"address": "0xc1", "floating": False, "at": [0, 0], "size": [800, 600], "workspace": {"id": 2, "name": "2"}}
        out, chiesto = W["riconcilia"](cr, BRUDR, [10.5, 20, 300, 180], False)
        self.assertEqual(out, [W["d_float"]("0xc1"), W["d_workspace"]("0xc1", "1"),
                               W["d_resize"]("0xc1", 300, 180), W["d_move"]("0xc1", 111, 70)])
        self.assertEqual(chiesto, (300, 180))
        a_posto = dict(cr, floating=True, at=[111, 70], size=[300, 180], workspace={"id": 1, "name": "1"})
        self.assertEqual(W["riconcilia"](a_posto, BRUDR, [10.5, 20, 300, 180], False)[0], [])
        # Chromium keeps a minimum size: asked once, not again and again.
        minimo = dict(a_posto, size=[500, 180])
        self.assertEqual(W["riconcilia"](minimo, BRUDR, [10.5, 20, 300, 180], False, (300, 180))[0], [])
        # brudr moved: Chromium follows.
        spostato = dict(BRUDR, at=[200, 50])
        self.assertEqual(W["riconcilia"](a_posto, spostato, [10.5, 20, 300, 180], False)[0], [W["d_move"]("0xc1", 211, 70)])
        # Hidden block, or brudr's window gone: the special workspace.
        self.assertEqual(W["riconcilia"](a_posto, BRUDR, [10.5, 20, 300, 180], True)[0],
                         [W["d_workspace"]("0xc1", "special:brudr-web")])
        self.assertEqual(W["riconcilia"](a_posto, None, [10.5, 20, 300, 180], False)[0],
                         [W["d_workspace"]("0xc1", "special:brudr-web")])

    def test_leggi_riga(self):
        ok = '{"op":"show","id":"browser","url":"https://example.org/","rect":[1,2,3.5,4],"window":[1200,800]}'
        self.assertEqual(W["leggi_riga"](ok), {"op": "show", "id": "browser", "url": "https://example.org/",
                                               "rect": [1.0, 2.0, 3.5, 4.0], "window": [1200.0, 800.0]})
        self.assertEqual(W["leggi_riga"]('{"op":"hide","id":"browser"}'), {"op": "hide", "id": "browser"})
        for male in ("non json", "[]", '{"op":"boh","id":"x"}', '{"op":"hide"}',
                     '{"op":"show","id":"b","url":"file:///etc/passwd","rect":[0,0,1,1]}',
                     '{"op":"show","id":"b","url":"https://a b/","rect":[0,0,1,1]}',
                     '{"op":"show","id":"b","url":"https://a/","rect":[0,0,0,1]}',
                     '{"op":"show","id":"b","url":"https://a/","rect":[0,0,1]}',
                     '{"op":"show","id":"b","url":"https://a/","rect":[0,0,true,1]}'):
            self.assertIsNone(W["leggi_riga"](male), male)

    def test_eventi(self):
        self.assertEqual(W["eventi"]("workspace>>2\nactivewindow>>x,y\nmovewin"), (["workspace", "activewindow"], "movewin"))

    def test_controlla(self):
        ci = lambda nome: "/bin/" + nome
        self.assertEqual(W["controlla"]({"HYPRLAND_INSTANCE_SIGNATURE": "x"}, ci), [])
        self.assertEqual(len(W["controlla"]({}, ci)), 1)
        self.assertEqual(W["controlla"]({"HYPRLAND_INSTANCE_SIGNATURE": "x"}, lambda n: None), ["hyprctl", "chromium"])

    def test_comando_app(self):
        ci = lambda nome: "/bin/" + nome
        self.assertEqual(W["comando_app"]({"BRUDR_APP_CLI": "/x/brudr"}, os.getpid(), ci), "/x/brudr")
        self.assertEqual(W["comando_app"]({}, os.getpid(), ci), "/bin/brudr")
        # Not in PATH: the running app's own binary (here, this Python), or nothing for a gone process.
        self.assertEqual(W["comando_app"]({}, os.getpid(), lambda n: None), os.path.realpath(sys.executable))
        self.assertIsNone(W["comando_app"]({}, 2 ** 31, lambda n: None))


class ConFinti(unittest.TestCase):
    """The helper as brudr runs it, against the fakes."""

    def setUp(self):
        self.tmp = os.path.realpath(tempfile.mkdtemp(prefix="brudr-web-"))
        self.bin = os.path.join(self.tmp, "bin")
        self.dir = os.path.join(self.tmp, "finto")
        os.makedirs(self.bin)
        os.makedirs(self.dir)
        with open(os.path.join(self.dir, "comune.py"), "w") as f:
            f.write(COMUNE)
        for nome, testo in (("hyprctl", HYPRCTL), ("chromium", CHROMIUM)):
            p = os.path.join(self.bin, nome)
            with open(p, "w") as f:
                f.write(testo)
            os.chmod(p, 0o755)
        self.scrivi_clients([BRUDR])
        self.processi = []

    def tearDown(self):
        for p in self.processi:
            if p.poll() is None:
                p.kill()
                p.wait()
            for f in (p.stdin, p.stdout, p.stderr):
                try:
                    f.close()
                except (OSError, ValueError):
                    pass
        # A fake Chromium left behind by a failed test.
        for riga in self.log("chromium.log"):
            if riga.startswith("principale "):
                try:
                    os.kill(int(riga.split()[1]), signal.SIGKILL)
                except OSError:
                    pass
        shutil.rmtree(self.tmp, ignore_errors=True)

    def scrivi_clients(self, c):
        percorso = os.path.join(self.dir, "clients.json")
        with open(percorso + ".tmp", "w") as f:
            json.dump(c, f)
        os.replace(percorso + ".tmp", percorso)

    @contextlib.contextmanager
    def clients_bloccati(self):
        """clients.json under the fakes' lock: the fake Chromium rewrites it every 50 ms, so a change
        made without the lock can be lost under its stale copy."""
        with open(os.path.join(self.dir, "lock"), "w") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            c = self.clients()
            yield c
            self.scrivi_clients(c)

    def clients(self):
        with open(os.path.join(self.dir, "clients.json")) as f:
            return json.load(f)

    def log(self, nome):
        try:
            with open(os.path.join(self.dir, nome)) as f:
                return f.read().splitlines()
        except FileNotFoundError:
            return []

    def env(self, home="/casa/.config/brudr", **extra):
        e = {k: v for k, v in os.environ.items() if not k.startswith(("BRUDR_", "HYPRLAND_", "XDG_"))}
        e.update(PATH=self.bin + ":" + os.environ.get("PATH", "/usr/bin:/bin"), FINTO_DIR=self.dir,
                 HYPRLAND_INSTANCE_SIGNATURE="finto", XDG_STATE_HOME=os.path.join(self.tmp, "stato"),
                 XDG_RUNTIME_DIR=os.path.join(self.tmp, "run"))
        e.update(extra)
        return e

    def avvia(self, home="/casa/.config/brudr", **extra):
        p = subprocess.Popen([sys.executable, "-B", AIUTANTE, "--home", home, "--pid", str(BRUDR_PID)],
                             stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                             env=self.env(home, **extra), text=True)
        self.processi.append(p)
        return p

    @staticmethod
    def manda(p, **m):
        p.stdin.write(json.dumps(m) + "\n")
        p.stdin.flush()

    def finestra(self, indirizzo):
        return next((c for c in self.clients() if c["address"] == indirizzo), None)

    def test_show_hide_show_e_fine_dell_ingresso(self):
        p = self.avvia()
        self.manda(p, op="show", id="browser", url="https://example.org/", rect=[10.5, 20, 300, 180], window=[1200, 800])
        a_posto = lambda: (self.finestra("0xc1") or {}).get("at") == [111, 70] and self.finestra("0xc1")
        cr = attendi(a_posto)
        self.assertTrue(cr, (self.clients(), self.log("dispatch.log"), p.stderr.read() if p.poll() is not None else ""))
        self.assertEqual((cr["size"], cr["floating"], cr["workspace"]["name"]), ([300, 180], True, "1"))
        principale = [r for r in self.log("chromium.log") if r.startswith("principale ")]
        self.assertEqual(len(principale), 1)
        argv = json.loads(principale[0].split(" ", 2)[2])
        prof = W["profilo"]("/casa/.config/brudr", os.path.join(self.tmp, "stato"))
        self.assertEqual(argv, ["--user-data-dir=" + prof, "--class=brudr-web", "--no-first-run",
                                "--no-default-browser-check", "--new-window", "https://example.org/"])
        d = self.log("dispatch.log")
        for nome, valore in W["PROPRIETA"]:
            self.assertIn(W["d_prop"]("0xc1", nome, valore), d)
        self.assertIn(W["d_float"]("0xc1"), d)
        self.assertIn(W["d_resize"]("0xc1", 300, 180), d)
        self.assertIn(W["d_move"]("0xc1", 111, 70), d)
        self.assertFalse(any("0xb1" in r for r in d), "brudr's own window is never touched")

        self.manda(p, op="hide", id="browser")
        self.assertTrue(attendi(lambda: self.finestra("0xc1")["workspace"]["name"] == "special:brudr-web"))
        self.assertIn(W["d_workspace"]("0xc1", "special:brudr-web"), self.log("dispatch.log"))

        self.manda(p, op="show", id="browser", url="https://example.org/", rect=[10.5, 20, 300, 180], window=[1200, 800])
        self.assertTrue(attendi(lambda: self.finestra("0xc1")["workspace"]["name"] == "1"))
        self.assertEqual(len([r for r in self.log("chromium.log") if r.startswith("principale ")]), 1, "the same window")

        # brudr's window moves: Chromium follows at the next look (CONTROLLO, 1 s), with no line from brudr.
        # A loaded CI runner can take several seconds: the wait is the default 10 s, not 5.
        with self.clients_bloccati() as c:
            c[0]["at"] = [300, 60]
        self.assertTrue(attendi(lambda: self.finestra("0xc1")["at"] == [311, 80]))

        p.stdin.close()
        self.assertEqual(p.wait(10), 0)
        self.assertIn(W["d_close"]("0xc1"), self.log("dispatch.log"))
        self.assertTrue(attendi(lambda: "finito" in self.log("chromium.log")), "the end of the input closes Chromium")
        self.assertIsNone(self.finestra("0xc1"))

    def test_due_blocchi_una_istanza_e_close(self):
        p = self.avvia()
        self.manda(p, op="show", id="browser", url="https://example.org/", rect=[0, 0, 300, 400], window=[1200, 800])
        self.assertTrue(attendi(lambda: (self.finestra("0xc1") or {}).get("at") == [100, 50]))
        self.manda(p, op="show", id="revisioni-web", url="http://127.0.0.1:4388/", rect=[300, 0, 500, 400],
                   window=[1200, 800])
        self.assertTrue(attendi(lambda: (self.finestra("0xc2") or {}).get("at") == [400, 50]))
        log = self.log("chromium.log")
        self.assertEqual(sum(r.startswith("principale ") for r in log), 1, "one Chromium for the home")
        self.assertEqual(sum(r.startswith("lanciatore ") for r in log), 1)
        self.manda(p, op="close", id="revisioni-web")
        self.assertTrue(attendi(lambda: self.finestra("0xc2") is None))
        self.assertIsNotNone(self.finestra("0xc1"), "the other block keeps its window")
        p.stdin.close()
        self.assertEqual(p.wait(10), 0)
        self.assertTrue(attendi(lambda: "finito" in self.log("chromium.log")))

    def finto_brudr(self):
        """A fake app command that writes its arguments, one line per call."""
        cli = os.path.join(self.bin, "brudr-finto")
        with open(cli, "w") as f:
            f.write("#!/usr/bin/env python3\nimport json, os, sys\n"
                    "open(os.path.join(os.environ['FINTO_DIR'], 'brudr.log'), 'a').write(json.dumps(sys.argv[1:]) + '\\n')\n")
        os.chmod(cli, 0o755)
        return cli

    def test_chromium_chiuso_a_mano_chiude_il_pannello(self):
        p = self.avvia(BRUDR_APP_CLI=self.finto_brudr())
        self.manda(p, op="show", id="browser", url="https://example.org/", rect=[0, 0, 300, 400], window=[1200, 800])
        self.assertTrue(attendi(lambda: (self.finestra("0xc1") or {}).get("floating")), "placed over the block")
        # Mattia closes Chromium's window with its own x: the window leaves Hyprland's clients.
        with self.clients_bloccati() as c:
            c[:] = [x for x in c if x["address"] != "0xc1"]
        self.assertTrue(attendi(lambda: self.log("brudr.log")), p.stderr.read() if p.poll() is not None else "")
        self.assertEqual([json.loads(r) for r in self.log("brudr.log")], [["do", "layout.hide", '{"id": "panel"}']])
        # brudr hides the block; the next show opens a new window, and the panel stays.
        self.manda(p, op="hide", id="browser")
        self.manda(p, op="show", id="browser", url="https://example.org/", rect=[0, 0, 300, 400], window=[1200, 800])
        self.assertTrue(attendi(lambda: len([c for c in self.clients() if c["pid"] != BRUDR_PID]) == 1))
        time.sleep(1.5)
        self.assertEqual(len(self.log("brudr.log")), 1, "one hide per close by hand")
        p.stdin.close()
        self.assertEqual(p.wait(10), 0)

    def test_finestra_nascosta_chiusa_non_tocca_il_pannello(self):
        p = self.avvia(BRUDR_APP_CLI=self.finto_brudr())
        self.manda(p, op="show", id="browser", url="https://example.org/", rect=[0, 0, 300, 400], window=[1200, 800])
        self.assertTrue(attendi(lambda: (self.finestra("0xc1") or {}).get("floating")), "placed over the block")
        self.manda(p, op="hide", id="browser")
        self.assertTrue(attendi(lambda: self.finestra("0xc1")["workspace"]["name"] == "special:brudr-web"))
        with self.clients_bloccati() as c:
            c[:] = [x for x in c if x["address"] != "0xc1"]
        time.sleep(2.5)
        self.assertEqual(self.log("brudr.log"), [], "another panel is shown: brudr's panel stays as it is")
        p.stdin.close()
        self.assertEqual(p.wait(10), 0)

    def test_url_nuovo_nuova_finestra(self):
        p = self.avvia()
        self.manda(p, op="show", id="browser", url="https://a.example/", rect=[0, 0, 300, 400], window=[1200, 800])
        self.assertTrue(attendi(lambda: self.finestra("0xc1")))
        self.manda(p, op="show", id="browser", url="https://b.example/", rect=[0, 0, 300, 400], window=[1200, 800])
        self.assertTrue(attendi(lambda: self.finestra("0xc2") and self.finestra("0xc1") is None))
        p.stdin.close()
        self.assertEqual(p.wait(10), 0)

    def test_blocco_tolto_prima_della_finestra(self):
        p = self.avvia(FINTO_RITARDO="0.6")
        self.manda(p, op="show", id="browser", url="https://example.org/", rect=[0, 0, 300, 400], window=[1200, 800])
        self.manda(p, op="close", id="browser")
        self.assertTrue(attendi(lambda: "finito" in self.log("chromium.log")), "the late window is closed on arrival")
        self.assertIn(W["d_close"]("0xc1"), self.log("dispatch.log"))
        p.stdin.close()
        self.assertEqual(p.wait(10), 0)

    def test_due_home_due_profili(self):
        for i, home in enumerate(("/casa/uno", "/casa/due")):
            p = self.avvia(home)
            self.manda(p, op="show", id="browser", url="https://example.org/", rect=[0, 0, 300, 400], window=[1200, 800])
            self.assertTrue(attendi(lambda: self.finestra("0xc%d" % (i + 1))))
            p.stdin.close()
            self.assertEqual(p.wait(10), 0)
            self.assertTrue(attendi(lambda: self.log("chromium.log").count("finito") == i + 1))
        profili = [json.loads(r.split(" ", 2)[2])[0] for r in self.log("chromium.log") if r.startswith("principale ")]
        self.assertEqual(len(profili), 2)
        self.assertNotEqual(profili[0], profili[1], "no profile shared between two homes")

    def test_righe_storte_ignorate(self):
        p = self.avvia()
        p.stdin.write("non json\n" + json.dumps({"op": "show", "id": "b", "url": "file:///etc/passwd",
                                                 "rect": [0, 0, 300, 400]}) + "\n")
        p.stdin.close()
        self.assertEqual(p.wait(10), 0)
        self.assertEqual(self.log("chromium.log"), [], "nothing started")

    def test_controlla_e_uso(self):
        r = subprocess.run([sys.executable, "-B", AIUTANTE, "--controlla"], env=self.env(), capture_output=True, text=True)
        self.assertEqual((r.returncode, r.stdout.strip()), (0, "ok"), r.stderr)
        e = self.env()
        del e["HYPRLAND_INSTANCE_SIGNATURE"]
        r = subprocess.run([sys.executable, "-B", AIUTANTE, "--controlla"], env=e, capture_output=True, text=True)
        self.assertEqual(r.returncode, 1)
        self.assertIn("Hyprland", r.stderr)
        r = subprocess.run([sys.executable, "-B", AIUTANTE, "--home", "/x"], env=self.env(), capture_output=True, text=True)
        self.assertEqual(r.returncode, 64)
        # Without Hyprland the helper does not start Chromium: brudr shows why in the block.
        r = subprocess.run([sys.executable, "-B", AIUTANTE, "--home", "/x", "--pid", "1"], env=e, input="",
                           capture_output=True, text=True, timeout=10)
        self.assertEqual(r.returncode, 3)


if __name__ == "__main__":
    unittest.main(verbosity=1)
