#!/usr/bin/env python3
"""Tests of the brudr side panels: brudr-pannello, crea-layout and the pannelli mod.

Usage: python3 personal/pannelli/test_pannelli.py
No Herdr, no core, no terminal: brudr-pannello runs in its test mode
(BRUDR_PANNELLO_PROVA=1), Neovim runs headless with a fake config and fake
state folders, the layout goes through brudr's real layout reader (src/layout.rs,
built offline with the repository's Cargo.lock), the mod runs in node against a
fake brudr and a fake core (prova_mod.mjs). Fake secrets only.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

QUI = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.normpath(os.path.join(QUI, "..", ".."))
PANNELLO = os.path.join(QUI, "brudr-pannello")
CREA = os.path.join(QUI, "crea-layout")
MODS = os.path.join(QUI, "mods", "pannelli")
MOD = os.path.join(MODS, "main.js")
BLOCCHI = os.path.join(MODS, "blocchi.js")
PROVA_MOD = os.path.join(QUI, "prova_mod.mjs")
STATO = os.path.join(QUI, "mods", "stato-laterale", "main.js")
ICONE_STATO = os.path.join(QUI, "mods", "stato-icone")
SPAZI = os.path.join(QUI, "mods", "spazi")
TINGI = os.path.join(QUI, "tingi-loghi")
# brudr-pannelli and brudr-verticale as crea-layout made them before brudr-verticale-2 existed.
PANNELLI_PRIMA = os.path.join(QUI, "test-dati", "brudr-pannelli.json")
VERTICALE_PRIMA = os.path.join(QUI, "test-dati", "brudr-verticale.json")
ALBERO_VERTICALE = os.path.join(QUI, "test-dati", "albero-verticale.json")
WORKSPACE_CHROME = os.path.join(REPO, "defaults", "mods", "workspace-chrome", "main.js")
ALBERO = os.path.join(QUI, "test-dati", "albero-orizzontale.json")
INSTALLA = os.path.join(QUI, "installa-pannelli")
TRASPARENTE = os.path.join(REPO, "personal", "transparency", "herdr-transparent.json")
SEGRETO = "FINTO_TOKEN_0000_non_vero"
PRIVATI = {"spf", "nvim", "privato"}
TIPI = ["spf", "nvim", "hunk", "quota", "tasti", "privato"]
BOTTONI = ["files", "neovim", "changes", "revisioni", "quota", "tasti", "privato", "browser"]
# The blocks of the stack: each view (no button) just before its panel: Superfile's Nushell
# view, and the web view of the reviews (V1 prototype, the review's Lavish session).
FIGLI = ["spf-vista", "files", "neovim", "changes", "revisioni-web", "revisioni", "quota", "tasti", "privato", "browser"]
SENZA_TERMINALE = {"browser", "revisioni", "revisioni-web"}
WEB = {"web": {"url": "https://www.google.com/"}}


class Cartella(unittest.TestCase):
    def setUp(self):
        self.tmp = os.path.realpath(tempfile.mkdtemp(prefix="pannelli-"))
        self.bin = os.path.join(self.tmp, "bin")
        self.dati = os.path.join(self.tmp, "dati")
        self.ptmp = os.path.join(self.tmp, "ptmp")
        os.makedirs(self.bin)
        os.makedirs(self.dati)
        os.symlink(PANNELLO, os.path.join(self.bin, "nvim"))

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def env(self, **extra):
        e = {k: v for k, v in os.environ.items() if not k.startswith("BRUDR_")}
        e.update(BRUDR_PANNELLO_PROVA="1", BRUDR_PANNELLI_BIN=self.bin, BRUDR_PANNELLI_TMP=self.ptmp,
                 BRUDR_PANNELLI_DATI=self.dati, BRUDR_SPF_BASE=os.path.join(self.tmp, "spf-base.toml"))
        e.update(extra)
        return e

    def pannello(self, *args, cwd=None, **extra):
        r = subprocess.run([PANNELLO, *args], env=self.env(**extra), cwd=cwd or self.tmp,
                           capture_output=True, text=True, timeout=30)
        return r.returncode, r.stdout, r.stderr

    @staticmethod
    def campo(out, nome):
        m = re.search(r"^%s: (.*)$" % re.escape(nome), out, re.M)
        return m.group(1) if m else ""


def repository(d):
    subprocess.run(["git", "init", "-q", d], check=True, capture_output=True)


class BrudrPannello(Cartella):
    def test_ogni_tipo_parte(self):
        repository(self.tmp)
        attesi = {"spf": "esegue: spf -c ", "nvim": "esegue: %s/nvim" % self.bin, "hunk": "esegue: hunk diff --watch",
                  "quota": "--tui", "tasti": "esegue: brudr-tasti", "privato": "esegue: fish --private -C "}
        for tipo in TIPI:
            c, out, err = self.pannello(tipo)
            self.assertEqual(c, 0, (tipo, err))
            self.assertIn(attesi[tipo], out, tipo)
            self.assertEqual(self.campo(out, "privato"), "1" if tipo in PRIVATI else "0", tipo)

    def test_privati_hanno_tmp_proprio_editor_privato_e_path(self):
        for tipo in sorted(PRIVATI):
            c, out, _ = self.pannello(tipo)
            self.assertEqual(c, 0)
            tmpdir = self.campo(out, "TMPDIR")
            self.assertTrue(tmpdir.startswith(self.ptmp + "/%s." % tipo), (tipo, tmpdir))
            self.assertFalse(os.path.exists(tmpdir), "the private TMPDIR must go when the panel ends")
            self.assertEqual(self.campo(out, "EDITOR"), "nvim")
            self.assertEqual(self.campo(out, "PATH").split(":")[0], self.bin, tipo)
        self.assertEqual(oct(os.stat(self.ptmp).st_mode & 0o777), "0o700")

    def test_non_privati_senza_tmp_ne_path_privato(self):
        for tipo in ("hunk", "quota", "tasti"):
            _, out, _ = self.pannello(tipo)
            self.assertEqual(self.campo(out, "TMPDIR"), "")
            self.assertNotIn(self.bin, self.campo(out, "PATH"))

    def test_shell_privata_rimette_il_nvim_privato_dopo_config_fish(self):
        _, out, _ = self.pannello("privato")
        self.assertIn("fish --private -C set -gx PATH $BRUDR_PANNELLI_BIN $PATH", out)

    def test_shell_privata_senza_fish_usa_shell_senza_storia(self):
        c, out, _ = self.pannello("privato", BRUDR_PANNELLO_SENZA_FISH="1", SHELL="/bin/bash")
        self.assertEqual(c, 0)
        self.assertIn("esegue: /bin/bash --norc --noprofile", out)

    def test_browser_linux_in_prova(self):
        c, out, _ = self.pannello("browser", "https://example.com/")
        self.assertEqual(c, 0)
        self.assertIn("browser: https://example.com/", out)

    def browser_hyprland(self, clients):
        """brudr-pannello browser for real, against a fake hyprctl and a fake omarchy-launch-browser
        in $HOME/bin (first in its PATH, before any real one); returns the dispatchers it sent."""
        casa = os.path.join(self.tmp, "casa")
        bin_casa = os.path.join(casa, "bin")
        os.makedirs(bin_casa, exist_ok=True)
        stato = os.path.join(self.tmp, "clients.json")
        with open(stato, "w") as f:
            json.dump(clients, f)
        log = os.path.join(self.tmp, "dispatch.log")
        if os.path.exists(log):
            os.remove(log)
        finti = {
            "hyprctl": "#!/usr/bin/env python3\nimport json, sys\na = [x for x in sys.argv[1:] if x != '-j']\n"
                       "if a == ['activeworkspace']: print(json.dumps({'id': 1, 'name': '1'}))\n"
                       "elif a == ['clients']: print(open(%r).read())\n"
                       "elif a[:1] == ['dispatch']: open(%r, 'a').write(a[1] + '\\n'); print('ok')\n"
                       "else: sys.exit(1)\n" % (stato, log),
            "omarchy-launch-browser": "#!/usr/bin/env python3\nimport json\nc = json.load(open(%r))\n"
                                      "c.append({'address': '0xa1', 'class': 'chromium', 'tags': [], "
                                      "'workspace': {'id': 1, 'name': '1'}})\njson.dump(c, open(%r, 'w'))\n"
                                      % (stato, stato),
        }
        for nome, testo in finti.items():
            with open(os.path.join(bin_casa, nome), "w") as f:
                f.write(testo)
            os.chmod(os.path.join(bin_casa, nome), 0o755)
        c, _, err = self.pannello("browser", "https://example.com/", BRUDR_PANNELLO_PROVA="", HOME=casa,
                                  HYPRLAND_INSTANCE_SIGNATURE="finto")
        self.assertEqual(c, 0, err)
        if not os.path.exists(log):
            return []
        with open(log) as f:
            return f.read().splitlines()

    def test_browser_hyprland_nella_forma_hl_dsp(self):
        """Hyprland 0.56 (Lua configuration): hl.dsp dispatchers, not movetoworkspacesilent and co."""
        finestra = {"address": "0xb7", "class": "chromium", "tags": ["brudr-browser"], "workspace": {"id": 1, "name": "1"}}
        self.assertEqual(self.browser_hyprland([finestra]),
                         ["hl.dsp.window.move({ workspace = 'special:brudr-browser', follow = false, window = 'address:0xb7' })"])
        nascosta = dict(finestra, workspace={"id": -98, "name": "special:brudr-browser"})
        self.assertEqual(self.browser_hyprland([nascosta]),
                         ["hl.dsp.window.move({ workspace = '1', follow = false, window = 'address:0xb7' })",
                          "hl.dsp.focus({ window = 'address:0xb7' })"])
        self.assertEqual(self.browser_hyprland([]),
                         ["hl.dsp.window.tag({ tag = '+brudr-browser', window = 'address:0xa1' })"])

    @unittest.skipUnless(sys.platform.startswith("linux"), "Linux XDG Superfile path")
    def test_spf_usa_percorso_xdg_su_linux(self):
        xdg = os.path.join(self.tmp, "xdg-cfg")
        os.makedirs(os.path.join(xdg, "superfile"), exist_ok=True)
        bin_privato = os.path.join(xdg, "brudr-pannelli", "bin")
        os.makedirs(bin_privato)
        os.symlink(PANNELLO, os.path.join(bin_privato, "nvim"))
        with open(os.path.join(xdg, "superfile", "config.toml"), "w", encoding="utf-8") as f:
            f.write('sidebar_width = 24\n')
        e = self.env(XDG_CONFIG_HOME=xdg)
        for key in ("BRUDR_SPF_BASE", "BRUDR_PANNELLI_BIN", "BRUDR_PANNELLI_TMP"):
            e.pop(key, None)
        r = subprocess.run([PANNELLO, "spf"], env=e, cwd=self.tmp, capture_output=True, text=True, timeout=30)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("spf.toml| sidebar_width = 24", r.stdout)
        self.assertIn(f"TMPDIR: {xdg}/brudr-pannelli/tmp/spf.", r.stdout)

    def test_tipo_sconosciuto(self):
        c, _, err = self.pannello("boh")
        self.assertEqual(c, 64)
        self.assertIn("usage", err)

    def test_hunk_segue_il_file_della_cartella(self):
        repository(self.tmp)
        _, out, _ = self.pannello("hunk")
        self.assertEqual(self.campo(out, "cartella"), self.tmp)
        altra = os.path.join(self.tmp, "repo")
        os.makedirs(altra)
        with open(os.path.join(self.dati, "hunk.dir"), "w") as f:
            f.write(altra)
        _, out, _ = self.pannello("hunk")
        self.assertEqual(self.campo(out, "cartella"), altra)
        with open(os.path.join(self.dati, "hunk.dir"), "w") as f:
            f.write(os.path.join(self.tmp, "non-esiste"))
        _, out, _ = self.pannello("hunk")
        self.assertEqual(self.campo(out, "cartella"), self.tmp)

    def test_hunk_fuori_da_git_una_riga_e_niente_hunk(self):
        _, out, _ = self.pannello("hunk")
        self.assertIn("Nessun repository Git in %s." % self.tmp, out)
        self.assertNotIn("esegue: hunk", out)

    def test_hunk_fuori_da_git_non_riparte_a_vuoto(self):
        """The real loop (not the test mode): outside Git, hunk never starts and the line shows once;
        when the space moves to a repository, hunk starts there."""
        chiamate = os.path.join(self.tmp, "chiamate")
        # ~/bin comes first in the program's PATH: a fake hunk there.
        casa = os.path.join(self.tmp, "casa")
        os.makedirs(os.path.join(casa, "bin"))
        with open(os.path.join(casa, "bin", "hunk"), "w") as f:
            f.write('#!/bin/sh\necho "$PWD" >> %s\nsleep 30\n' % chiamate)
        os.chmod(os.path.join(casa, "bin", "hunk"), 0o755)
        fuori = os.path.join(self.tmp, "fuori")
        os.makedirs(fuori)
        env = self.env(BRUDR_PANNELLO_PROVA="", BRUDR_PANNELLO_TTY="/dev/null", HOME=casa)
        uscita = os.path.join(self.tmp, "uscita")
        with open(uscita, "w") as out:
            pr = subprocess.Popen([PANNELLO, "hunk"], env=env, cwd=fuori, stdout=out, stderr=subprocess.STDOUT,
                                  stdin=subprocess.DEVNULL, start_new_session=True)
        try:
            import time
            time.sleep(5)
            self.assertFalse(os.path.exists(chiamate), "hunk must not start outside a Git repository")
            self.assertEqual(open(uscita).read().count("Nessun repository Git in %s." % fuori), 1)
            self.assertNotIn("ended right away", open(uscita).read())
            repo = os.path.join(self.tmp, "repo")
            repository(repo)
            with open(os.path.join(self.dati, "hunk.dir"), "w") as f:
                f.write(repo)
            for _ in range(20):
                if os.path.exists(chiamate):
                    break
                time.sleep(0.5)
            self.assertEqual(open(chiamate).read().split(), [repo])
            self.assertNotIn("ended right away", open(uscita).read())
        finally:
            os.killpg(pr.pid, 9)
            pr.wait()

    def test_tasto_non_scambia_le_risposte_del_terminale(self):
        """The wait for a key: replies to a program's queries and mouse reports are not keys."""
        casi = {
            "": "nessun tasto",
            "x": "tasto",
            "\n": "tasto",
            "\x1b[?62;22c": "nessun tasto",                                # DA1 reply
            "\x1b[?62;22c\x1b]11;rgb:0000/0000/0000\x1b\\": "nessun tasto",  # DA1 and background color
            "\x1b[<35;10;5M\x1b[<35;11;5M": "nessun tasto",                # mouse moves (SGR)
            "\x1b[?1u": "nessun tasto",                                    # kitty keyboard reply
        }
        for i, (dentro, atteso) in enumerate(casi.items()):
            p = os.path.join(self.tmp, "tty%d" % i)
            with open(p, "w") as f:
                f.write(dentro)
            c, out, err = self.pannello("hunk", BRUDR_PANNELLO_PROVA="tasto", BRUDR_PANNELLO_TTY=p)
            self.assertEqual((c, out.strip()), (0, atteso), (dentro, err))

    def test_link_nvim_aggiunge_le_opzioni_private(self):
        # ~/bin comes first in the program's PATH: a fake real nvim there, so the test
        # does not need Neovim installed (the Linux CI runner has none).
        casa = os.path.join(self.tmp, "casa")
        os.makedirs(os.path.join(casa, "bin"))
        finto = os.path.join(casa, "bin", "nvim")
        with open(finto, "w") as f:
            f.write("#!/bin/sh\nexit 0\n")
        os.chmod(finto, 0o755)
        r = subprocess.run([os.path.join(self.bin, "nvim"), "file.txt"], env=self.env(HOME=casa),
                           capture_output=True, text=True, timeout=30)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn(" -n -i NONE ", r.stdout)
        self.assertIn("noundofile noswapfile nobackup nowritebackup", r.stdout)
        self.assertTrue(r.stdout.rstrip().endswith(" file.txt"))
        vero = r.stdout.split()[1]
        self.assertNotEqual(os.path.dirname(vero), self.bin, "the link must not call itself")
        self.assertEqual(vero, finto)


class ConfigurazioneSpf(Cartella):
    def config(self, base):
        with open(os.path.join(self.tmp, "spf-base.toml"), "w") as f:
            f.write(base)
        c, out, err = self.pannello("spf")
        self.assertEqual(c, 0, err)
        return "\n".join(r[len("spf.toml| "):] for r in out.splitlines() if r.startswith("spf.toml| "))

    def test_chiavi_del_pannello_al_posto_di_quelle_dell_utente(self):
        base = ('editor = "code"\nsidebar_width = 20\ndefault_open_file_preview = true\nshow_image_preview = true\n'
                'theme = "poimandres"\nzoxide_support = true\n'
                '[open_with]\ntoml = "spf-apri"\neditor = "custom-opener"\n')
        testo = self.config(base)
        for chiave, valore in (("default_open_file_preview", "false"),
                               ("show_image_preview", "false"), ("show_panel_footer_info", "true"), ("editor", '""'),
                               ("auto_check_update", "false"), ("ignore_missing_fields", "true")):
            radice = testo.split("[open_with]")[0]
            righe = [r for r in radice.splitlines() if re.match(r"\s*%s\s*=" % chiave, r)]
            self.assertEqual(righe, ["%s = %s" % (chiave, valore)], chiave)
        self.assertIn('theme = "poimandres"', testo)
        self.assertIn("sidebar_width = 20", testo)
        self.assertIn("zoxide_support = true", testo)
        self.assertLess(testo.index("default_open_file_preview = false"), testo.index("[open_with]"), "panel keys must be top level")
        self.assertIn('toml = "spf-apri"', testo)

    def test_open_with_non_perde_estensioni_omonime(self):
        testo = self.config('editor = "nvim"\n[open_with]\neditor = "custom-opener"\n')
        self.assertTrue(testo.endswith('editor = "custom-opener"'))

    def test_spf_non_parte_senza_neovim_privato(self):
        os.remove(os.path.join(self.bin, "nvim"))
        c, out, err = self.pannello("spf")
        self.assertEqual(c, 127)
        self.assertNotIn("esegue: spf", out)
        self.assertIn("private nvim link missing", err)

    def test_senza_config_dell_utente(self):
        testo = self.config("")
        os.remove(os.path.join(self.tmp, "spf-base.toml"))
        c, out, _ = self.pannello("spf")
        self.assertEqual(c, 0)
        self.assertNotIn("spf.toml| sidebar_width =", out)
        self.assertIn("spf.toml| default_open_file_preview = false", out)
        self.assertIn("spf.toml| show_panel_footer_info = true", out)
        self.assertIn("ignore_missing_fields = true", testo)


@unittest.skipUnless(shutil.which("nvim"), "nvim not installed")
class NeovimSenzaTracce(Cartella):
    """The private nvim, with a config that turns undo, swap and backup on (as LazyVim does)."""

    def test_nessun_undo_swap_shada_backup(self):
        conf = os.path.join(self.tmp, "config", "nvim")
        os.makedirs(conf)
        with open(os.path.join(conf, "init.lua"), "w") as f:
            f.write('vim.opt.undofile = true\nvim.opt.swapfile = true\nvim.opt.backup = true\n'
                    'vim.opt.backupdir = vim.fn.stdpath("state") .. "/backup//"\n')
        lavoro = os.path.join(self.tmp, "lavoro")
        os.makedirs(lavoro)
        segreto = os.path.join(lavoro, "finto.txt")
        with open(segreto, "w") as f:
            f.write("%s=prima\n" % SEGRETO)
        stato = os.path.join(self.tmp, "state")
        env = self.env(BRUDR_PANNELLO_PROVA="", XDG_CONFIG_HOME=os.path.join(self.tmp, "config"),
                       XDG_STATE_HOME=stato, XDG_DATA_HOME=os.path.join(self.tmp, "data"))
        r = subprocess.run([os.path.join(self.bin, "nvim"), "--headless", segreto, "-c", "normal! o%s=dopo" % SEGRETO,
                            "-c", "w", "-c", "qa!"], env=env, capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("=dopo", open(segreto).read())
        trovati = []
        for radice, _, nomi in os.walk(self.tmp):
            for n in nomi:
                p = os.path.join(radice, n)
                if p == segreto:
                    continue
                with open(p, "rb") as f:
                    if SEGRETO.encode() in f.read():
                        trovati.append(p)
        self.assertEqual(trovati, [], "the fake secret was copied to disk")
        self.assertFalse(os.path.exists(os.path.join(stato, "nvim", "undo")))
        self.assertFalse(os.path.exists(os.path.join(stato, "nvim", "shada")))


def trova(n, id_):
    if n.get("id") == id_:
        return n
    for c in n.get("children", []):
        f = trova(c, id_)
        if f:
            return f


def tutti(n):
    yield n
    for c in n.get("children", []):
        yield from tutti(c)


def testate(n):
    """The pane headers of the layout's tab blocks."""
    return [x["content"]["pane"]["header"] for x in tutti(n) if (x.get("content") or {}).get("tab")]


class Layout(unittest.TestCase):
    def crea(self, sorgente, verticale=False):
        d = tempfile.mkdtemp(prefix="pannelli-layout-")
        self.addCleanup(shutil.rmtree, d, True)
        src, out = os.path.join(d, "src.json"), os.path.join(d, "brudr-pannelli.json")
        with open(src, "w") as f:
            json.dump(sorgente, f)
        args = [sys.executable, "-B", CREA, src, out]
        if verticale:
            args.append(os.path.join(d, "brudr-verticale.json"))
        r = subprocess.run(args, capture_output=True, text=True)
        return (r, out, src, os.path.join(d, "brudr-verticale.json")) if verticale else (r, out, src)

    def test_layout_verticale(self):
        """brudr-verticale: the tab bar as a column left of the work area, the status in the sidebar
        just above its footer, one pannelli block."""
        sorgente = json.load(open(TRASPARENTE))
        r, orizzontale, _ = self.crea(sorgente)
        self.assertEqual(r.returncode, 0, r.stderr)
        r, out, src, vert = self.crea(sorgente, verticale=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(json.load(open(src)), sorgente, "the source is only read")
        self.assertEqual(open(out).read(), open(orizzontale).read(), "brudr-pannelli stays the same with or without the vertical one")
        p, v = json.load(open(out)), json.load(open(vert))
        self.assertEqual(v["title"], "brudr verticale")
        self.assertEqual([c["id"] for c in v["children"]], ["sidebar", "barra-schede", "work"])
        self.assertNotIn("resizable", v, "the root row stays resizable: the tab bar is dragged like the sidebar")
        lato, lato_p = v["children"][0], p["children"][0]
        self.assertEqual([c["id"] for c in lato["children"]], ["brand", "sidebar-lists", "sidebar-stato", "sidebar-footer"])
        self.assertEqual(lato["children"][2], {"id": "sidebar-stato", "type": "block", "size": {"px": 122}, "content": {"mod": "stato-laterale"}})
        self.assertEqual({**lato, "children": [c for c in lato["children"] if c["id"] != "sidebar-stato"]}, lato_p,
                         "otherwise the sidebar as it is, footer included")
        self.assertEqual(v["children"][1], {"id": "barra-schede", "type": "block", "size": {"px": 200}, "min": 44, "max": 360,
                                            "window_drag": True, "background": "chrome",
                                            "content": {"mod": "pannelli", "props": {"verticale": True}}})
        work = v["children"][2]
        self.assertEqual([c["id"] for c in work["children"]], ["work-body"])
        corpo = json.loads(json.dumps(trova(p, "work-body")))
        for n in tutti(corpo):
            if (n.get("content") or {}).get("tab"):
                n["content"]["pane"]["header"]["position"] = "bottom"
        self.assertEqual(work["children"][0], corpo, "the work area and the panel stack as in brudr-pannelli, pane headers at the bottom")
        self.assertEqual(testate(v), [{"content": {"mod": "pane"}, "height": 30, "position": "bottom", "reveal": "always"}],
                         "brudr-verticale: the pane mod's header at the bottom of each pane, otherwise as in the source")
        self.assertEqual(testate(p), testate(sorgente), "brudr-pannelli keeps the source's pane header")
        self.assertEqual([h["position"] for h in testate(p)], ["top"])
        mods = [n["content"]["mod"] for n in tutti(v) if "mod" in (n.get("content") or {})]
        self.assertEqual(mods.count("pannelli"), 1, "one pannelli block: it is also the keeper of the panels' terminals")
        self.assertNotIn("workspace-status", mods)
        self.assertNotIn("tabs", mods)
        self.assertIsNone(trova(v, "tabs"))
        self.assertIsNone(trova(v, "status"))
        self.assertFalse(any(n.get("hidden") for n in (v["children"][1], lato["children"][2])), "the bars are never hidden")
        sotto = {k: x for k, x in p.items() if k != "children" and k != "title"}
        self.assertEqual({k: x for k, x in v.items() if k != "children" and k != "title"}, sotto, "same look as brudr-pannelli")

    def crea2(self, sorgente):
        """crea-layout with all four files; (result, pannelli, verticale, verticale-2)."""
        d = tempfile.mkdtemp(prefix="pannelli-layout-")
        self.addCleanup(shutil.rmtree, d, True)
        src = os.path.join(d, "src.json")
        with open(src, "w") as f:
            json.dump(sorgente, f)
        out = [os.path.join(d, n) for n in ("brudr-pannelli.json", "brudr-verticale.json", "brudr-verticale-2.json")]
        r = subprocess.run([sys.executable, "-B", CREA, src, *out], capture_output=True, text=True)
        return (r, *out)

    def test_layout_scorrimento(self):
        """brudr-scorrimento is brudr-verticale-2 with "columns" on its tab block, the linguetta as
        its panes' header and its own title;
        the four-file call still writes brudr-verticale-2 without it."""
        r, _, _, v2 = self.crea2(json.load(open(TRASPARENTE)))
        self.assertEqual(r.returncode, 0, r.stderr)
        d = os.path.dirname(v2)
        out = [os.path.join(d, n) for n in ("p.json", "v.json", "v2.json", "s.json")]
        r = subprocess.run([sys.executable, "-B", CREA, os.path.join(d, "src.json"), *out], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        senza, v2b, con = (json.load(open(x)) for x in (v2, out[2], out[3]))
        self.assertEqual(senza, v2b, "brudr-verticale-2 is the same with or without the fifth file")

        def blocchi(n):
            yield n
            for c in n.get("children", []):
                yield from blocchi(c)

        schede = [n for n in blocchi(con) if (n.get("content") or {}).get("tab")]
        self.assertEqual(len(schede), 1)
        self.assertEqual(schede[0]["content"].pop("columns"), {"width": 0.5, "drop": 14})
        self.assertEqual(schede[0]["content"]["pane"].pop("header"),
                         {"content": {"mod": "linguetta"}, "height": 22, "width": 140, "position": "bottom", "reveal": "over", "sink": 28, "offset": 17})
        [t] = [n for n in blocchi(senza) if (n.get("content") or {}).get("tab")]
        t["content"]["pane"].pop("header")
        self.assertEqual(con.pop("title"), "brudr scorrimento")
        self.assertEqual(con.pop("terminal_menu"), "menu-terminale", "the right-click menu inside a terminal is the personal one")
        senza.pop("title")
        self.assertEqual(con, senza, "nothing else changes")

    def test_primi_due_layout_invariati(self):
        """brudr-pannelli and brudr-verticale stay byte for byte as before brudr-verticale-2,
        with or without the fourth file."""
        sorgente = json.load(open(TRASPARENTE))
        r, p, v, v2 = self.crea2(sorgente)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(open(p, "rb").read(), open(PANNELLI_PRIMA, "rb").read())
        self.assertEqual(open(v, "rb").read(), open(VERTICALE_PRIMA, "rb").read())
        r, p, _, v = self.crea(sorgente, verticale=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(open(p, "rb").read(), open(PANNELLI_PRIMA, "rb").read())
        self.assertEqual(open(v, "rb").read(), open(VERTICALE_PRIMA, "rb").read())

    def test_layout_verticale_2(self):
        """brudr-verticale-2: one sidebar (Spaces, the one list with tabs and agents, then the foot with
        the machine and the panels' button), no brand row, footer, tab bar, status bar or Agents list
        (M86-S43); the work area as in brudr-verticale."""
        sorgente = json.load(open(TRASPARENTE))
        r, p, v, v2 = self.crea2(sorgente)
        self.assertEqual(r.returncode, 0, r.stderr)
        p, v, d = json.load(open(p)), json.load(open(v)), json.load(open(v2))
        self.assertEqual(d["title"], "brudr verticale 2")
        self.assertEqual([c["id"] for c in d["children"]], ["sidebar", "work"])
        lato, lato_p = d["children"][0], p["children"][0]
        self.assertEqual({k: x for k, x in lato.items() if k != "children"}, {k: x for k, x in lato_p.items() if k != "children"},
                         "the sidebar keeps its id (ctrl-shift-b: layout.toggle:sidebar), size and look")
        self.assertEqual([c["id"] for c in lato["children"]], ["sidebar-lists", "sidebar-piede"])
        self.assertEqual(lato["children"][1], {"id": "sidebar-piede", "type": "block", "size": {"px": 44},
                                               "content": {"mod": "pannelli", "props": {"piede": True}}})
        liste = lato["children"][0]
        self.assertEqual([(c["id"], c["content"]["mod"]) for c in liste["children"]], [("spaces", "spazi")],
                         "no Agents list: Spaces shows the agents and takes the whole column")
        liste_p = lato_p["children"][1]
        spazi_p = [c for c in liste_p["children"] if c["id"] == "spaces"][0]
        self.assertEqual(liste, {**liste_p, "children": [{**spazi_p, "content": {"mod": "spazi"}}]},
                         "Spaces as in the source, with the spazi mod")
        self.assertIsNone(trova(d, "agents"))
        for id_ in ("brand", "sidebar-footer", "tabs", "status", "barra-schede", "sidebar-stato"):
            self.assertIsNone(trova(d, id_), id_)
        mods = [n["content"]["mod"] for n in tutti(d) if "mod" in (n.get("content") or {})]
        self.assertEqual(mods.count("pannelli"), 1, "one pannelli block: it is also the keeper of the panels' terminals")
        for via in ("workspace-chrome", "workspace-status", "tabs", "agents", "agenti", "spaces", "stato-laterale", "stato-icone"):
            self.assertNotIn(via, mods)
        self.assertIsNone(trova(d, "sidebar-schede"), "the tabs live in Spaces")
        self.assertEqual(d["children"][1], v["children"][2], "the work area as in brudr-verticale (pane headers at the bottom)")
        self.assertEqual({k: x for k, x in d.items() if k not in ("children", "title")},
                         {k: x for k, x in p.items() if k not in ("children", "title")}, "same look as brudr-pannelli")
        self.assertFalse(any(n.get("hidden") for n in tutti(lato)), "nothing in the sidebar starts hidden")

    def test_verticale_2_senza_spaces_rifiuta(self):
        """Without the shipped Spaces block there is no list to give the machine logos: refused, nothing written."""
        sorgente = json.load(open(TRASPARENTE))
        trova(sorgente, "spaces")["content"]["mod"] = "altro"
        r, p, v, v2 = self.crea2(sorgente)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("spaces", r.stderr)
        for f in (p, v, v2):
            self.assertFalse(os.path.exists(f), f)

    @unittest.skipUnless(shutil.which("node") and (shutil.which("magick") or shutil.which("convert")), "node or ImageMagick not installed")
    def test_loghi_colorati_aggiornati(self):
        """The colored logos in the spazi mod are what tingi-loghi makes now from the originals and
        the colors in macchine.js (a color changed without running it fails here)."""
        d = tempfile.mkdtemp(prefix="pannelli-loghi-")
        self.addCleanup(shutil.rmtree, d, True)
        shutil.copy(TINGI, os.path.join(d, "tingi-loghi"))
        shutil.copytree(SPAZI, os.path.join(d, "mods", "spazi"))
        for f in ("omarchy-colore.png", "mac-colore.png"):
            os.remove(os.path.join(d, "mods", "spazi", "loghi", f))
        r = subprocess.run(["bash", os.path.join(d, "tingi-loghi")], capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        for f in ("omarchy-colore.png", "mac-colore.png"):
            self.assertEqual(open(os.path.join(d, "mods", "spazi", "loghi", f), "rb").read(),
                             open(os.path.join(SPAZI, "loghi", f), "rb").read(), f)

    def test_verticale_2_senza_agenti_uguale(self):
        """brudr-verticale-2 doesn't need the source's Agents block (Spaces shows the agents, M86-S43):
        without it, the same file."""
        sorgente = json.load(open(TRASPARENTE))
        _, _, _, con = self.crea2(sorgente)
        liste = trova(sorgente, "sidebar-lists")
        liste["children"] = [c for c in liste["children"] if c["id"] != "agents"]
        r, _, _, senza = self.crea2(sorgente)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(open(senza, "rb").read(), open(con, "rb").read())

    def test_verticale_senza_testata_dei_pannelli_rifiuta(self):
        """Without a pane header in the tab block there is nothing to move: refused, nothing written."""
        sorgente = json.load(open(TRASPARENTE))
        for n in tutti(sorgente):
            if (n.get("content") or {}).get("tab"):
                del n["content"]["pane"]["header"]
        r, out, _, vert = self.crea(sorgente, verticale=True)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("pane header", r.stderr)
        self.assertFalse(os.path.exists(out))
        self.assertFalse(os.path.exists(vert))

    def test_verticale_senza_barra_di_stato_rifiuta(self):
        sorgente = json.load(open(TRASPARENTE))
        work = trova(sorgente, "work")
        work["children"] = [c for c in work["children"] if c["id"] != "status"]
        r, out, _, vert = self.crea(sorgente, verticale=True)
        self.assertNotEqual(r.returncode, 0)
        self.assertFalse(os.path.exists(out), "nothing written when the vertical layout cannot be made")
        self.assertFalse(os.path.exists(vert))

    def test_stack_dei_pannelli(self):
        sorgente = json.load(open(TRASPARENTE))
        r, out, src = self.crea(sorgente)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(json.load(open(src)), sorgente, "the source is only read")
        d = json.load(open(out))
        self.assertEqual(d["title"], "brudr pannelli")
        self.assertNotIn("cloned_from", d)
        self.assertEqual(d["background_mode"], sorgente["background_mode"])

        def trova(n, id_):
            if n.get("id") == id_:
                return n
            for c in n.get("children", []):
                f = trova(c, id_)
                if f:
                    return f
        body = trova(d, "panel-body")
        schede = trova(d, "tabs")
        assert body is not None and schede is not None
        self.assertNotIn("header", body, "the panel buttons are in the tab bar, not over the panel")
        self.assertEqual(schede["content"], {"mod": "pannelli"})
        self.assertNotIn('"mod": "tabs"', json.dumps(d))
        figli = {c["id"]: c for c in body["children"]}
        self.assertEqual(list(figli), FIGLI)
        self.assertEqual(figli["browser"]["content"], WEB)
        self.assertEqual(figli["revisioni"]["content"], {"mod": "revisioni"})
        self.assertEqual(figli["revisioni-web"]["content"], {"web": {"url": "http://127.0.0.1:4388/"}})
        self.assertEqual({k: v["content"]["terminal"] for k, v in figli.items() if k not in SENZA_TERMINALE},
                         {"spf-vista": "brudr-spf-vista", "files": "brudr-spf", "neovim": "brudr-nvim", "changes": "brudr-hunk",
                          "quota": "brudr-quota", "tasti": "brudr-tasti", "privato": "brudr-privato"})
        self.assertEqual([k for k, v in figli.items() if "background" in v], [], "Private has the panel's gray too")
        panel = trova(d, "panel")
        self.assertIsNotNone(panel)
        self.assertTrue(panel and panel["hidden"], "the panel column keeps its place and look")
        self.assertEqual(panel["max"], 4000, "no 900 px cap: Revisioni widens the panel to 3/4 of the row up to the window's edge")
        self.assertEqual(panel["size"], {"px": 368}, "closed, the panel keeps its width")

    def test_senza_panel_body_rifiuta(self):
        r, out, _ = self.crea({"id": "root", "type": "row", "children": []})
        self.assertNotEqual(r.returncode, 0)
        self.assertFalse(os.path.exists(out))

    def test_senza_barra_delle_schede_rifiuta(self):
        r, out, _ = self.crea({"id": "root", "type": "row", "children": [{"id": "panel-body", "type": "stack", "children": []}]})
        self.assertNotEqual(r.returncode, 0)
        self.assertFalse(os.path.exists(out))

    def lettore(self, main_rs, *args):
        """Builds src/layout.rs, src/layout_sync.rs and src/persist.rs with serde only (no GPUI)
        around `main_rs`, runs it with `args`; returns the run."""
        crate = tempfile.mkdtemp(prefix="pannelli-crate-")
        self.addCleanup(shutil.rmtree, crate, True)
        os.makedirs(os.path.join(crate, "src"))
        os.symlink(os.path.join(REPO, "defaults"), os.path.join(crate, "defaults"))
        shutil.copy(os.path.join(REPO, "Cargo.lock"), os.path.join(crate, "Cargo.lock"))
        with open(os.path.join(crate, "Cargo.toml"), "w") as f:
            f.write('[package]\nname = "pannelli-layout-check"\nversion = "0.0.0"\nedition = "2024"\n'
                    '[dependencies]\nserde = { version = "1", features = ["derive"] }\nserde_json = "1"\n')
        # Linked, not #[path]: layout.rs has a submodule folder (src/layout/), found beside the file.
        for n in ("layout.rs", "layout_sync.rs", "persist.rs", "layout"):
            os.symlink(os.path.join(REPO, "src", n), os.path.join(crate, "src", n))
        moduli = "".join("mod %s;\n" % n for n in ("layout", "layout_sync", "persist"))
        # A binary, not a test: layout.rs's own tests need the whole app.
        with open(os.path.join(crate, "src", "main.rs"), "w") as f:
            f.write("#![allow(dead_code)]\n" + moduli + main_rs)
        env = dict(os.environ, CARGO_TARGET_DIR=os.path.join(tempfile.gettempdir(), "pannelli-layout-target"))
        return subprocess.run(["cargo", "run", "-q", "--offline", "--manifest-path", os.path.join(crate, "Cargo.toml"),
                               "--", *args], env=env, capture_output=True, text=True, timeout=900)

    def script_ripara(self, d):
        """A node script: ripara (blocchi.js) puts the Neovim block back in the file given."""
        ripara = os.path.join(d, "ripara.mjs")
        with open(ripara, "w") as f:
            f.write('import fs from "node:fs";\nimport { ripara } from %s;\n'
                    'const p = process.argv[2], r = ripara(fs.readFileSync(p, "utf8"), ["neovim"]);\n'
                    'if (r.errore || r.aggiunti.join() !== "neovim") process.exit(1);\n'
                    'fs.writeFileSync(p, r.testo);\n' % json.dumps(pathlib_url(BLOCCHI)))
        return ripara

    @unittest.skipUnless(shutil.which("cargo") and shutil.which("node"), "cargo or node not installed")
    def test_lettore_vero_del_layout_verticale(self):
        """brudr's real layout reader takes brudr-verticale; the save after an ended Neovim
        block and the mod's repair work on it as on brudr-pannelli, the bars in their place."""
        r, _, _, vert = self.crea(json.load(open(TRASPARENTE)), verticale=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        d = tempfile.mkdtemp(prefix="pannelli-verticale-")
        self.addCleanup(shutil.rmtree, d, True)
        r = self.lettore(r'''
fn main() {
    let args: Vec<String> = std::env::args().collect();
    let n: layout::Node = serde_json::from_str(&std::fs::read_to_string(&args[1]).unwrap()).unwrap();
    let ids: Vec<&str> = n.children().iter().map(|c| c.id.as_str()).collect();
    assert_eq!(ids, ["sidebar", "barra-schede", "work"]);
    let lato: Vec<&str> = n.find("sidebar").unwrap().children().iter().map(|c| c.id.as_str()).collect();
    assert_eq!(lato, ["brand", "sidebar-lists", "sidebar-stato", "sidebar-footer"]);
    assert!(n.resizable(), "the bars are dragged on the root row");
    match n.find("barra-schede").and_then(layout::Node::content) {
        Some(layout::Content::Mod { name, props }) => {
            assert_eq!(name, "pannelli");
            assert_eq!(props["verticale"], serde_json::Value::Bool(true));
        }
        other => panic!("barra-schede: {other:?}"),
    }
    assert!(matches!(n.find("sidebar-stato").and_then(layout::Node::content), Some(layout::Content::Mod { name, .. }) if name == "stato-laterale"));
    let pannelli = n.walk().into_iter().filter(|x| matches!(x.content(), Some(layout::Content::Mod { name, .. }) if name == "pannelli")).count();
    assert_eq!(pannelli, 1, "one keeper of the panels");
    assert_eq!(n.find("work").unwrap().children().iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), ["work-body"]);
    let teste: Vec<bool> = n.walk().into_iter().filter_map(|x| match x.content() {
        Some(layout::Content::Context { pane: Some(f), .. }) => f.header.as_ref().map(|h| h.bottom()),
        _ => None,
    }).collect();
    assert_eq!(teste, [true], "the pane headers at the bottom");
    let v = serde_json::to_value(n.find("barra-schede").unwrap()).unwrap();
    assert_eq!(v["window_drag"], serde_json::Value::Bool(true), "{v}");
    for (id, name) in [("spf-vista", "brudr-spf-vista"), ("files", "brudr-spf"), ("neovim", "brudr-nvim"), ("changes", "brudr-hunk"), ("quota", "brudr-quota"), ("tasti", "brudr-tasti"), ("privato", "brudr-privato")] {
        assert_eq!(n.find(id).and_then(layout::Node::terminal), Some(name), "{id}");
    }
    let mut now = n.clone();
    assert!(now.select("panel-body", "neovim"));
    now.find_mut("panel").unwrap().hidden = false;
    assert!(now.remove_slot("neovim").is_some());
    let saved = layout_sync::without_clicks(&n, &now);
    assert!(saved.find("neovim").is_none());
    std::fs::write(&args[2], layout_sync::text_of(&saved)).unwrap();
    assert!(std::process::Command::new("node").arg(&args[3]).arg(&args[2]).status().unwrap().success(), "ripara");
    let mended: layout::Node = serde_json::from_str(&std::fs::read_to_string(&args[2]).unwrap()).unwrap();
    assert_eq!(mended.find("neovim").and_then(layout::Node::terminal), Some("brudr-nvim"));
    assert_eq!(mended.children().iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), ["sidebar", "barra-schede", "work"]);
    assert!(mended.find("sidebar-stato").is_some());
    let mut shown = mended.clone();
    layout_sync::State::between(&saved, &now).apply(&mut shown);
    assert!(shown.select("panel-body", "neovim"));
    println!("verticale ok");
}
''', vert, os.path.join(d, "salvato.json"), self.script_ripara(d))
        self.assertEqual(r.returncode, 0, r.stderr[-2000:])
        self.assertIn("verticale ok", r.stdout)

    @unittest.skipUnless(shutil.which("cargo") and shutil.which("node"), "cargo or node not installed")
    def test_lettore_vero_dei_layout(self):
        """src/layout.rs and src/layout_sync.rs, built apart with serde only (no GPUI).

        They read the layout made from herdr-transparent; after an ended Neovim
        block leaves the layout in memory, save() (without_clicks) writes a file
        without it (the cause of the lost Neovim panel); the mod's repair of that
        file reads back with the block, and the clicks kept on reload keep it.
        """
        r, out, _ = self.crea(json.load(open(TRASPARENTE)))
        self.assertEqual(r.returncode, 0, r.stderr)
        d = tempfile.mkdtemp(prefix="pannelli-crate-")
        self.addCleanup(shutil.rmtree, d, True)
        r = self.lettore(r'''
fn main() {
    let args: Vec<String> = std::env::args().collect();
    let text = std::fs::read_to_string(&args[1]).unwrap();
    let n: layout::Node = serde_json::from_str(&text).unwrap();
    // The panel shows Neovim; its terminal ends: terminal_ended drops the block.
    let mut now = n.clone();
    assert!(now.select("panel-body", "neovim"));
    now.find_mut("panel").unwrap().hidden = false;
    assert!(now.remove_slot("neovim").is_some());
    // What save() writes, and switch_layout saves before it loads.
    let saved = layout_sync::without_clicks(&n, &now);
    assert!(saved != n && saved.find("neovim").is_none(), "save writes the layout without the ended block");
    std::fs::write(&args[2], layout_sync::text_of(&saved)).unwrap();
    // The file the mod mended (node, blocchi.js ripara) reads back with the block.
    let status = std::process::Command::new("node").arg(&args[3]).arg(&args[2]).status().unwrap();
    assert!(status.success(), "ripara");
    let mended: layout::Node = serde_json::from_str(&std::fs::read_to_string(&args[2]).unwrap()).unwrap();
    assert_eq!(mended.find("neovim").and_then(layout::Node::terminal), Some("brudr-nvim"));
    let mut shown = mended.clone();
    layout_sync::State::between(&saved, &now).apply(&mut shown);
    assert_eq!(shown.find("neovim").and_then(layout::Node::terminal), Some("brudr-nvim"), "clicks kept on reload keep the block");
    assert!(shown.select("panel-body", "neovim"), "layout.select finds the block again");
    println!("save ok");
    // Superfile's view shown, its terminal ended: Superfile slides into its place.
    let mut vista = n.clone();
    assert!(vista.select("panel-body", "spf-vista"));
    assert!(vista.remove_slot("spf-vista").is_some());
    assert_eq!(vista.find("panel-body").and_then(|s| s.active_child()).map(|c| c.id.as_str()), Some("files"));
    println!("vista ok");
    for (id, name) in [("spf-vista", "brudr-spf-vista"), ("files", "brudr-spf"), ("neovim", "brudr-nvim"), ("changes", "brudr-hunk"), ("quota", "brudr-quota"), ("tasti", "brudr-tasti"), ("privato", "brudr-privato")] {
        assert_eq!(n.find(id).and_then(layout::Node::terminal), Some(name), "{id}");
    }
    let browser = n.find("browser").unwrap();
    assert!(browser.terminal().is_none());
    assert!(matches!(browser.content(), Some(layout::Content::Web { web }) if web.url == "https://www.google.com/"));
    assert!(shown.select("panel-body", "browser"));
    let v = serde_json::to_value(n.find("privato").unwrap()).unwrap();
    assert!(v.get("background").is_none(), "{v}");
    let tabs = serde_json::to_value(n.find("tabs").unwrap()).unwrap();
    assert_eq!(tabs["content"]["mod"], "pannelli", "{tabs}");
    let teste: Vec<bool> = n.walk().into_iter().filter_map(|x| match x.content() {
        Some(layout::Content::Context { pane: Some(f), .. }) => f.header.as_ref().map(|h| h.bottom()),
        _ => None,
    }).collect();
    assert_eq!(teste, [false], "brudr-pannelli keeps the pane headers at the top");
    println!("layout ok");
}
''', out, os.path.join(d, "salvato.json"), self.script_ripara(d))
        self.assertEqual(r.returncode, 0, r.stderr[-2000:])
        self.assertIn("layout ok", r.stdout)
        self.assertIn("save ok", r.stdout)
        self.assertIn("vista ok", r.stdout)


def pathlib_url(p):
    import pathlib
    return pathlib.Path(p).as_uri()


def node(codice, *args):
    """Runs an ES module given as text; returns its stdout parsed as JSON."""
    r = subprocess.run(["node", "--input-type=module", "-e", codice, *args], capture_output=True, text=True, timeout=60)
    if r.returncode != 0:
        raise AssertionError(r.stderr)
    return json.loads(r.stdout)


class ModPannelli(unittest.TestCase):
    def setUp(self):
        self.js = open(MOD).read()
        self.blocchi = open(BLOCCHI).read()

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_sintassi(self):
        d = tempfile.mkdtemp(prefix="pannelli-mod-")
        self.addCleanup(shutil.rmtree, d, True)
        for f in (MOD, BLOCCHI, os.path.join(MODS, "piede.js"), STATO,
                  os.path.join(ICONE_STATO, "main.js"), os.path.join(ICONE_STATO, "dati.js"),
                  os.path.join(SPAZI, "main.js"), os.path.join(SPAZI, "macchine.js"), os.path.join(SPAZI, "scelte.js"), os.path.join(SPAZI, "tipi.js")):
            p = os.path.join(d, os.path.basename(os.path.dirname(f)) + "-" + os.path.basename(f).replace(".js", ".mjs"))
            shutil.copy(f, p)
            r = subprocess.run(["node", "--check", p], capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr)

    def test_etichetta_hunk_maiuscola_senza_cambiare_il_tipo(self):
        pannelli = node('import { PANNELLI, nomeDi } from %s; console.log(JSON.stringify(PANNELLI.map(p => [p.nome, nomeDi(p)])))' %
                        json.dumps(pathlib_url(BLOCCHI)))
        changes = next(p for p in pannelli if p[1] == "brudr-hunk")
        self.assertEqual(changes, ["Hunk", "brudr-hunk"])

    def test_stessi_pannelli_della_mod_del_layout_e_del_programma(self):
        mod = re.findall(r'\{ child: "(\w+)", tipo: "(\w+)", nome: "[^"]+", privato: (true|false)', self.blocchi)
        self.assertEqual([(c, t) for c, t, _ in mod], list(zip(BOTTONI, ["spf", "nvim", "hunk", "revisioni", "quota", "tasti", "privato", "web"])))
        self.assertEqual({t for _, t, p in mod if p == "true"}, PRIVATI)
        programma = open(PANNELLO).read()
        self.assertIn("spf|nvim|privato) privato=1", programma)
        self.assertIn("hunk|quota|tasti) privato=0", programma)

    def test_terminali_privati_dalla_nascita_e_senza_keep(self):
        self.assertIn('args.push("--label", `${PRIVATE}=1`)', self.js)
        self.assertIn('const PANEL = "brudr.panel", PRIVATE = "brudr.private"', self.js)
        self.assertIn('"--rm"', self.js)
        self.assertNotIn("--keep", self.js)
        self.assertNotIn("--listen", self.js + open(PANNELLO).read())
        self.assertIn("`${home()}/bin/brudr-pannello`", self.js)

    def test_solo_hunk_segue_lo_spazio(self):
        segue = re.findall(r'tipo: "(\w+)"[^}]*segue: true', self.blocchi)
        self.assertEqual(segue, ["hunk"])

    def prova(self, verticale=False, verticale2=False):
        """prova_mod.mjs on the layouts crea-layout makes; its JSON."""
        d = tempfile.mkdtemp(prefix="pannelli-prova-")
        self.addCleanup(shutil.rmtree, d, True)
        orizzontale, vert = os.path.join(d, "brudr-pannelli.json"), os.path.join(d, "brudr-verticale.json")
        vert2 = os.path.join(d, "brudr-verticale-2.json")
        r = subprocess.run([sys.executable, "-B", CREA, TRASPARENTE, orizzontale, vert, vert2], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        r = subprocess.run(["node", PROVA_MOD, MODS, orizzontale, *([vert] if verticale or verticale2 else []), *([vert2] if verticale2 else [])],
                           capture_output=True, text=True, timeout=120)
        self.assertEqual(r.returncode, 0, r.stderr)
        return json.loads(r.stdout)

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_barra_orizzontale_invariata(self):
        """The bar of brudr-pannelli is drawn call by call as before the vertical bar
        (test-dati/albero-orizzontale.json, made from the mod as it was)."""
        albero = self.prova()["alberoOrizzontale"]
        self.assertEqual(albero.pop("falliti"), [])
        self.assertEqual(albero, json.load(open(ALBERO)))

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_barra_verticale_invariata(self):
        """The bar of brudr-verticale is drawn call by call as before brudr-verticale-2
        (test-dati/albero-verticale.json, made from the mod as it was): wide and as a rail."""
        albero = self.prova(verticale=True)["alberoVerticale"]
        self.assertEqual(albero.pop("falliti"), [])
        self.assertEqual(albero, json.load(open(ALBERO_VERTICALE)))

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_piede_laterale(self):
        """props.piede: the one panels' button and the arrow that narrows the sidebar at the foot of brudr-verticale-2's
        sidebar; its menu (props.menu); the panels' column moved to the bottom and back in the layout
        file; the dropdown (a window overlay, props.tendina its title bar); the keeper mends
        brudr-verticale-2.json."""
        s = self.prova(verticale2=True)["piede"]
        self.assertEqual(s["falliti"], [])
        largo, binario = s["largo"], s["binario"]
        for k, x in (("largo", largo), ("binario", binario)):
            self.assertEqual((x["radice"], x["restringibili"]), ("h_flex", []), k)
            freccia = "mods/workspace-chrome/chevron-%s.svg" % ("left" if k == "largo" else "right")
            self.assertEqual(x["immagini"], ["mods/pannelli/pannelli.svg", freccia],
                             f"{k}: the panels' button, then the arrow that narrows the sidebar (no machine's icon, M121)")
            self.assertEqual(x["suggerimenti"]["piede-pannelli"], "Pannelli, impostazioni e comandi")
            self.assertFalse(any(i.startswith("pannello-") or i.startswith("tab-") for i in x["ids"]), f"{k}: no row of panel icons, no tabs")
        self.assertEqual((largo["lato"], binario["lato"]), (28, 20), "smaller on the rail")
        self.assertEqual(binario["suggerimenti"]["pannelli-errore"], "brudr-quota: prova")
        self.assertEqual(s["apre"], {"mod": "pannelli", "kind": "popup", "width": 236, "height": 318, "props": {"menu": True}})
        menu = s["menu"]
        self.assertEqual(menu["ids"], ["menu-pannelli", *["menu-" + c for c in BOTTONI], "menu-impostazioni", "menu-comandi", "menu-ricerca",
                                       "menu-aiuto", "menu-disposizione"])
        self.assertEqual(menu["testi"], ["Pannelli", "Colonna a destra"], "bare icons: only the title and the arrangement now")
        self.assertEqual(menu["restringibili"], [])
        self.assertEqual(s["menuComandi"], [["pannelli.pannello-neovim", {}], ["app.settings", {}], ["app.palette", {}],
                                            ["mod.open", {"name": "picker"}], ["app.help", {}], ["pannelli.disposizione", {}]],
                         "the menu sends mod commands to the keeper")
        self.assertEqual(s["menuChiusi"], ["ov-menu"] * 6, "every choice closes the menu")
        for k in ("neovim", "basso", "browserFisso", "fissa", "custode"):
            self.assertEqual((s[k]["falliti"], s[k]["avvisi"], s[k]["blocchi"], s[k]["blocchiSuDisco"], s[k]["visibile"]),
                             ([], [], FIGLI, FIGLI, True), k)
        self.assertEqual(s["neovim"]["attivo"], "neovim")
        basso = s["basso"]
        self.assertEqual(basso["colonna"], {"variante": "fissa", "posizione": "basso"})
        self.assertEqual(basso["disco"], {"tipo": "column", "panel": {"px": 300}, "min": 160}, "the layout file: the column at the bottom")
        self.assertEqual(basso["finestra"], basso["disco"], "applied by brudr")
        t = s["tendina"]
        self.assertEqual((t["colonna"], t["tendina"], t["visibile"]), ({"variante": "tendina", "posizione": "basso"}, {"child": "neovim", "overlay": "ov2"}, False))
        self.assertEqual(t["overlay"], {"kind": "window", "key": "pannelli-tendina-basso", "width": 0.82, "height": 0.42, "layout": {
            "id": "tendina", "type": "column", "children": [
                {"id": "tendina-testa", "type": "block", "size": {"px": 30}, "content": {"mod": "pannelli", "props": {"tendina": "neovim"}}},
                {"id": "tendina-corpo", "type": "block", "content": {"terminal": "brudr-nvim"}}]}})
        a = s["altraTendina"]
        self.assertEqual((a["tendina"], a["chiusi"], a["overlay"]["content"], a["visibile"]),
                         ({"child": "quota", "overlay": "ov3"}, ["ov2"], {"terminal": "brudr-quota"}, False), "one dropdown at a time")
        self.assertEqual(s["browserFisso"]["attivo"], "browser", "a web block stays in the fixed column")
        self.assertEqual(s["testa"]["ids"], ["tendina-testa", "tendina-fissa", "tendina-chiudi"])
        self.assertEqual(s["testa"]["testi"], ["Quota"])
        self.assertEqual(s["testaComandi"], [["pannelli.variante", {}]])
        f = s["fissa"]
        self.assertEqual((f["colonna"], f["tendina"], f["chiusi"], f["attivo"]),
                         ({"variante": "fissa", "posizione": "destra"}, None, ["ov3"], "quota"), "back in the fixed column, with its panel")
        self.assertEqual(f["disco"], {"tipo": "row", "panel": {"px": 368}, "min": 280})
        self.assertEqual(s["custode"]["attivo"], "quota")
        self.assertEqual(s["custode"]["latoSuDisco"], ["sidebar-lists", "sidebar-piede"])

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_disponi_come_crea_layout(self):
        """disponi() on the right gives back crea-layout's brudr-verticale-2 as it is; at the bottom only
        work-body's direction and the column's size change."""
        d = tempfile.mkdtemp(prefix="pannelli-disponi-")
        self.addCleanup(shutil.rmtree, d, True)
        v2 = os.path.join(d, "brudr-verticale-2.json")
        r = subprocess.run([sys.executable, "-B", CREA, TRASPARENTE, *(os.path.join(d, f) for f in ("p.json", "v.json")), v2],
                           capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        with open(v2) as f:
            testo = f.read()
        out = node('import { disponi } from %s; import fs from "node:fs"; const t = fs.readFileSync(%s, "utf8");'
                   ' console.log(JSON.stringify([disponi(t, "destra"), disponi(t, "basso"), disponi("{", "basso"), disponi("{}", "basso")]))'
                   % (json.dumps(pathlib_url(BLOCCHI)), json.dumps(v2)))
        destra, basso, rotto, senza = out
        self.assertEqual((destra["cambiato"], destra["testo"]), (False, testo))
        self.assertTrue(basso["cambiato"])
        b = json.loads(basso["testo"])
        self.assertEqual(trova(b, "work-body")["type"], "column")
        self.assertEqual((trova(b, "panel")["size"], trova(b, "panel")["min"]), ({"px": 300}, 160))
        prima = json.loads(testo)
        trova(prima, "work-body")["type"] = "column"
        trova(prima, "panel")["size"], trova(prima, "panel")["min"] = {"px": 300}, 160
        self.assertEqual(b, prima, "nothing else changes")
        self.assertEqual(rotto, {"errore": "layout file not readable"})
        self.assertEqual(senza, {"errore": 'no column "panel" in the layout file'})

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_barra_verticale(self):
        """props.verticale: the same mod as a column, wide with names, a rail of icons
        under 120 px (its button or a drag), the panels' keeper unchanged."""
        v = self.prova(verticale=True)["verticale"]
        pannelli = ["pannello-" + c for c in BOTTONI]
        larga, binario = v["larga"], v["binario"]
        for k in ("larga", "binario", "riaperta", "trascinata", "trascinataLarga"):
            self.assertEqual((v[k]["radice"], v[k]["lista"], v[k]["scorre"], v[k]["rotella"], v[k]["falliti"]),
                             ("v_flex", "v_flex", True, False, []), k)
            self.assertEqual(v[k]["restringibili"], [], f"{k}: an icon that can shrink to a zero size")
            self.assertEqual([i for i in v[k]["ids"] if i.startswith("pannello-")], pannelli, k)
            self.assertEqual(v[k]["ids"][:5], ["barra-testa", "barra-stringi", "minimize", "maximize", "close-window"],
                             "window buttons and the rail toggle on top")
            self.assertEqual(v[k]["suggerimenti"], ["Terminal", "lavoro", "un nome di scheda molto lungo"], "full names in tooltips")
            self.assertEqual(v[k]["icone"], {"files": "mods/workspace-chrome/folder.svg", "neovim": "mods/workspace-chrome/square-pen.svg",
                                             "changes": "mods/workspace-chrome/git-compare.svg", "revisioni": "mods/workspace-chrome/circle-check.svg",
                                             "quota": "mods/workspace-chrome/clock.svg", "tasti": "frame/settings/keyboard.svg",
                                             "privato": "frame/settings/shield.svg", "browser": "mods/pannelli/globo.svg"}, k)
        self.assertEqual(larga["larghezza"], 200)
        self.assertEqual(larga["testi"][2:], ["Terminal", "lavoro", "un nome di scheda molto lungo", "Nuova scheda",
                                             "Superfile", "Neovim", "Hunk", "Revisioni", "Quota", "Tasti", "Private", "Browser"])
        self.assertIn("close-tb1", larga["ids"], "close on the active tab, as in the horizontal bar")
        self.assertEqual(binario["larghezza"], 44)
        self.assertEqual(binario["testi"][2:], ["T", "L", "U"], "the rail: icons or initials, no names")
        self.assertNotIn("close-tb1", binario["ids"])
        self.assertEqual(v["riaperta"]["larghezza"], 200)
        self.assertEqual((v["trascinata"]["larghezza"], v["trascinata"]["testi"][2:]), (100, ["T", "L", "U"]), "dragged under 120 px: the rail")
        self.assertEqual(v["trascinataLarga"]["testi"], larga["testi"], "from 120 px: names again")
        self.assertEqual(v["tornaA"], 150, "the toggle opens to the width it had")
        self.assertEqual(v["erroreLarga"], {"testo": ["brudr-quota: prova"], "suggerimento": "brudr-quota: prova", "falliti": []})
        self.assertEqual(v["erroreBinario"], {"testo": ["!"], "suggerimento": "brudr-quota: prova", "falliti": []})
        self.assertEqual([a["px"] for _, a in v["ridimensioni"]], [44, 200, 44, 150])
        self.assertEqual({a["id"] for _, a in v["ridimensioni"]}, {"barra-schede"})
        for k in ("neovim", "filesNelBinario", "custode"):
            self.assertEqual((v[k]["falliti"], v[k]["avvisi"], v[k]["blocchi"], v[k]["blocchiSuDisco"], v[k]["visibile"]),
                             ([], [], FIGLI, FIGLI, True), k)
        self.assertEqual(v["neovim"]["attivo"], "neovim")
        self.assertEqual(v["filesNelBinario"]["attivo"], "files", "the panel buttons work on the rail")
        self.assertEqual(v["custode"]["attivo"], "neovim")
        self.assertEqual(v["custode"]["barreSuDisco"], ["sidebar", "barra-schede", "work"],
                         "the keeper mends brudr-verticale.json and keeps the bars where they are")

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_stato_laterale(self):
        """stato-laterale: machine, branch, agents and the palette as rows above the sidebar's
        footer; on the sidebar's rail icons with tooltips."""
        s = self.prova(verticale=True)["statoLaterale"]
        l, b, rem = s["larga"], s["binario"], s["remoto"]
        for k, x in s.items():
            if k != "comandi":
                self.assertEqual((x["radice"], x["restringibili"], x["falliti"]), ("v_flex", [], []), k)
        self.assertEqual(l["ids"], ["stato-macchina", "stato-ramo", "stato-agenti", "palette"], "the palette last, just above Settings")
        self.assertEqual(l["testi"], ["This computer", "main", "3 agents · 1 needs you", "Commands", "Ctrl ⇧ P"])
        self.assertEqual(set(l["suggerimenti"].values()), {None})
        self.assertEqual(l["icone"], ["mods/workspace-chrome/monitor.svg", "mods/workspace-chrome/branch.svg", "mods/terminals-bar/command.svg"])
        self.assertEqual(s["comandi"], [["app.palette", {}]])
        self.assertEqual((b["ids"], b["testi"]), (l["ids"], []), "the rail: icons only")
        self.assertEqual(b["suggerimenti"], {"stato-macchina": "This computer", "stato-ramo": "main",
                                             "stato-agenti": "3 agents · 1 needs you", "palette": "Ctrl ⇧ P  commands"})
        self.assertEqual((rem["ids"], rem["testi"]), (["stato-macchina", "stato-agenti", "palette"], ["server-1", "0 agents", "Commands"]))
        self.assertEqual(rem["icone"], ["mods/workspace-chrome/server.svg", "mods/terminals-bar/command.svg"])
        # The same data and palette hint as Herdr's workspace-status, the same rail as the sidebar's.
        with open(os.path.join(REPO, "defaults", "mods", "workspace-status", "main.js")) as f:
            spedita = f.read()
        hint = re.search(r"\n  hint\(t\) \{\n(.*?)\n  \}\n", spedita, re.S).group(1)
        with open(STATO) as f:
            mod = f.read()
        self.assertIn(hint, mod)
        with open(WORKSPACE_CHROME) as f:
            self.assertIn('?.size?.px ?? Infinity) < 160', f.read())
        self.assertIn('const SIDEBAR = "sidebar", RAIL = 160;', mod)

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_icone_e_barre_uguali_in_mod_e_crea_layout(self):
        """Every panel has an icon that brudr ships (or the mod does); the bars' ids are crea-layout's."""
        m = node('import { PANNELLI, ICONE, BARRA, BINARIO, LARGA, SOGLIA } from %s;'
                 'console.log(JSON.stringify({ figli: PANNELLI.map(p => p.child), ICONE, BARRA, BINARIO, LARGA, SOGLIA }))'
                 % json.dumps(pathlib_url(BLOCCHI)))
        self.assertEqual(sorted(m["ICONE"]), sorted(m["figli"]))
        for child, rel in m["ICONE"].items():
            parti = rel.split("/")
            if parti[0] == "frame":
                sorgente = os.path.join(REPO, "defaults", *parti)
            elif os.path.isdir(os.path.join(QUI, "mods", parti[1])):
                sorgente = os.path.join(QUI, *parti)
            else:
                sorgente = os.path.join(REPO, "defaults", *parti)
            self.assertTrue(os.path.isfile(sorgente), f"{child}: {sorgente}")
        r = subprocess.run([sys.executable, "-B", "-c", "import runpy, json; c = runpy.run_path(%r);"
                            "v = c['verticale'](c['crea'](json.load(open(%r))));"
                            "print(json.dumps(v['children'][1]))" % (CREA, TRASPARENTE)],
                           capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        schede = json.loads(r.stdout)
        self.assertEqual(schede["id"], m["BARRA"])
        self.assertEqual((schede["size"]["px"], schede["min"]), (m["LARGA"], m["BINARIO"]))
        self.assertLess(m["BINARIO"], m["SOGLIA"])

    def test_installa_anche_il_layout_verticale(self):
        """installa-pannelli copies stato-laterale before writing the layouts that use it, and removes the
        copy of the agenti mod an earlier install left (M86-S43)."""
        d = tempfile.mkdtemp(prefix="pannelli-installa-")
        self.addCleanup(shutil.rmtree, d, True)
        casa, app, bin_ = os.path.join(d, "casa"), os.path.join(d, "app"), os.path.join(d, "bin")
        os.makedirs(casa)
        env = dict(os.environ, HOME=casa, XDG_CONFIG_HOME=os.path.join(casa, ".config"))
        env.pop("HERDR_APP_HOME", None)
        # An earlier install's agenti mod.
        os.makedirs(os.path.join(app, "mods", "agenti"))
        with open(os.path.join(app, "mods", "agenti", "main.js"), "w") as f:
            f.write("// old\n")
        r = subprocess.run(["bash", INSTALLA, "--home", app, "--bin-dir", bin_], env=env, capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertFalse(os.path.exists(os.path.join(app, "mods", "agenti")), "the agenti mod is gone: Spaces shows the agents")
        for mod in ("pannelli", "stato-laterale", "stato-icone", "spazi"):
            self.assertTrue(os.path.isfile(os.path.join(app, "mods", mod, "main.js")), mod)
        for logo in ("omarchy.png", "mac.png", "omarchy-colore.png", "mac-colore.png"):
            self.assertTrue(os.path.isfile(os.path.join(app, "mods", "spazi", "loghi", logo)), logo)
        self.assertTrue(os.path.isfile(os.path.join(app, "mods", "spazi", "tipi.js")))
        self.assertTrue(os.path.isfile(os.path.join(app, "mods", "stato-icone", "dati.js")))
        self.assertTrue(os.path.isfile(os.path.join(app, "mods", "pannelli", "globo.svg")))
        self.assertTrue(os.path.isfile(os.path.join(app, "mods", "pannelli", "pannelli.svg")))
        self.assertTrue(os.path.isfile(os.path.join(app, "mods", "pannelli", "piede.js")))
        self.assertTrue(os.path.isfile(os.path.join(app, "mods", "spazi", "scelte.js")))
        for icona in ("cartella.svg", "terminale.svg", "famiglia-claude.svg", "famiglia-agente.svg"):
            self.assertTrue(os.path.isfile(os.path.join(app, "mods", "spazi", "icone", icona)), icona)
        v = json.load(open(os.path.join(app, "layouts", "brudr-verticale.json")))
        self.assertEqual([c["id"] for c in v["children"]], ["sidebar", "barra-schede", "work"])
        usate = {n["content"]["mod"] for n in tutti(v) if "mod" in (n.get("content") or {})}
        mancanti = [m for m in usate if not os.path.isdir(os.path.join(app, "mods", m))
                    and not os.path.isdir(os.path.join(REPO, "defaults", "mods", m))]
        self.assertEqual(mancanti, [], "a missing mod drops the layout from the cycle and falls back to main")
        v2 = json.load(open(os.path.join(app, "layouts", "brudr-verticale-2.json")))
        self.assertEqual([c["id"] for c in v2["children"]], ["sidebar", "work"])
        usate |= {n["content"]["mod"] for n in tutti(v2) if "mod" in (n.get("content") or {})}
        mancanti = [m for m in usate if not os.path.isdir(os.path.join(app, "mods", m))
                    and not os.path.isdir(os.path.join(REPO, "defaults", "mods", m))]
        self.assertEqual(mancanti, [], "a missing mod drops the layout from the cycle and falls back to main")
        # Only Herdr's main and brudr verticale 2 are offered, on both computers.
        impostazioni = json.load(open(os.path.join(app, "settings.json")))
        self.assertEqual(impostazioni["offered_layouts"], ["main", "brudr-verticale-2", "brudr-scorrimento"])
        r = subprocess.run(["bash", INSTALLA, "--home", app, "--bin-dir", bin_], env=env, capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        rifatte = json.load(open(os.path.join(app, "settings.json")))
        self.assertEqual(rifatte, impostazioni, "a second install keeps the other settings")
        # The web blocks are in every layout, on Linux too: there Chromium covers them (brudr-web).
        self.assertTrue(os.access(os.path.join(bin_, "brudr-web"), os.X_OK))
        for nome in ("brudr-pannelli", "brudr-verticale", "brudr-verticale-2"):
            l = json.load(open(os.path.join(app, "layouts", nome + ".json")))
            web = {n["id"]: n["content"]["web"]["url"] for n in tutti(l) if "web" in (n.get("content") or {})}
            self.assertEqual(web, {"browser": "https://www.google.com/", "revisioni-web": "http://127.0.0.1:4388/"}, nome)

    def test_installa_aggiunge_i_tasti_dei_pannelli_che_mancano(self):
        """An existing keys.json gets the missing panel keys; the person's own bindings stay as they are."""
        d = tempfile.mkdtemp(prefix="pannelli-tasti-")
        self.addCleanup(shutil.rmtree, d, True)
        casa, app, bin_ = os.path.join(d, "casa"), os.path.join(d, "app"), os.path.join(d, "bin")
        os.makedirs(casa)
        os.makedirs(app)
        propri = {
            "global": {"ctrl-alt-shift-p": "app.palette", "ctrl-shift-t": "tab.new", "ctrl-x": "space.new",
                       "ctrl-alt-shift-v": "pannelli.variante", "ctrl-alt-shift-o": "pannelli.posizione"},
            "terminal": {"ctrl-shift-c": "terminal.copy"},
        }
        keys = os.path.join(app, "keys.json")
        with open(keys, "w", encoding="utf-8") as f:
            json.dump(propri, f, indent=2)
        env = dict(os.environ, HOME=casa, XDG_CONFIG_HOME=os.path.join(casa, ".config"))
        env.pop("HERDR_APP_HOME", None)
        r = subprocess.run(["bash", INSTALLA, "--home", app, "--bin-dir", bin_], env=env, capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        dopo = json.load(open(keys, encoding="utf-8"))
        self.assertEqual(dopo["global"]["ctrl-alt-c"], "pannelli.scheda-terminale")
        self.assertEqual(dopo["global"]["ctrl-alt-shift-v"], "pannelli.disposizione", "the old variant toggle's key is the one arrangement key")
        self.assertNotIn("ctrl-alt-shift-o", dopo["global"], "the old side toggle's key is freed")
        self.assertEqual(dopo["global"]["ctrl-alt-shift-p"], "app.palette", "a combination already bound keeps its action")
        self.assertEqual(dopo["global"]["ctrl-shift-t"], "tab.new", "a combination already bound keeps its action")
        self.assertEqual(dopo["global"]["ctrl-x"], "space.new")
        self.assertEqual(dopo["terminal"], propri["terminal"])
        self.assertNotIn("ctrl-alt-left", dopo["global"], "only the panels' keys are added")
        testo = open(keys, encoding="utf-8").read()
        r = subprocess.run(["bash", INSTALLA, "--home", app, "--bin-dir", bin_], env=env, capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(open(keys, encoding="utf-8").read(), testo, "a second install changes nothing")

    def test_installa_con_keys_json_non_valido_finisce_e_lo_lascia(self):
        """A keys.json that is not JSON: no keys added, the file as it was, and the install goes to the end."""
        d = tempfile.mkdtemp(prefix="pannelli-tasti-rotti-")
        self.addCleanup(shutil.rmtree, d, True)
        casa, app, bin_ = os.path.join(d, "casa"), os.path.join(d, "app"), os.path.join(d, "bin")
        os.makedirs(casa)
        os.makedirs(app)
        rotto = '{\n  "global": { "ctrl-x": "space.new", },\n}\n'
        keys = os.path.join(app, "keys.json")
        with open(keys, "w", encoding="utf-8") as f:
            f.write(rotto)
        env = dict(os.environ, HOME=casa, XDG_CONFIG_HOME=os.path.join(casa, ".config"))
        env.pop("HERDR_APP_HOME", None)
        r = subprocess.run(["bash", INSTALLA, "--home", app, "--bin-dir", bin_], env=env, capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("keys.json", r.stderr)
        self.assertEqual(open(keys, encoding="utf-8").read(), rotto)
        impostazioni = json.load(open(os.path.join(app, "settings.json")))
        self.assertEqual(impostazioni["offered_layouts"], ["main", "brudr-verticale-2", "brudr-scorrimento"], "the steps after the keys still run")

    def test_installa_con_sezione_non_oggetto_finisce_e_la_lascia(self):
        """A keys.json section that is not an object: its keys are skipped, the others merged, the install ends."""
        d = tempfile.mkdtemp(prefix="pannelli-tasti-sezione-")
        self.addCleanup(shutil.rmtree, d, True)
        casa, app, bin_ = os.path.join(d, "casa"), os.path.join(d, "app"), os.path.join(d, "bin")
        os.makedirs(casa)
        os.makedirs(app)
        keys = os.path.join(app, "keys.json")
        with open(keys, "w", encoding="utf-8") as f:
            json.dump({"global": [], "terminal": {"ctrl-shift-c": "terminal.copy"}}, f)
        env = dict(os.environ, HOME=casa, XDG_CONFIG_HOME=os.path.join(casa, ".config"))
        env.pop("HERDR_APP_HOME", None)
        r = subprocess.run(["bash", INSTALLA, "--home", app, "--bin-dir", bin_], env=env, capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("'global' is not an object", r.stderr)
        dopo = json.load(open(keys, encoding="utf-8"))
        self.assertEqual(dopo["global"], [])
        impostazioni = json.load(open(os.path.join(app, "settings.json")))
        self.assertEqual(impostazioni["offered_layouts"], ["main", "brudr-verticale-2", "brudr-scorrimento"], "the steps after the keys still run")

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_blocchi_della_mod_uguali_a_quelli_di_crea_layout(self):
        """The blocks the mod puts back are the ones crea-layout writes."""
        mod = node('import { ORDINE, blocco } from %s; console.log(JSON.stringify(ORDINE.map(blocco)));'
                   % json.dumps(pathlib_url(BLOCCHI)))
        # -B: no __pycache__ beside crea-layout in the checkout.
        r = subprocess.run([sys.executable, "-B", "-c", "import runpy, json; c = runpy.run_path(%r);"
                            "print(json.dumps(c['stack']()['children']))" % CREA], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(mod, json.loads(r.stdout))

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_ripara_rimette_i_blocchi_al_loro_posto(self):
        d = {"id": "root", "type": "row", "children": [{"id": "panel", "type": "column", "hidden": True, "children": [
            {"id": "panel-body", "type": "stack", "active": "files", "children": [
                {"id": "files", "type": "block", "content": {"terminal": "brudr-spf"}},
                {"id": "mio", "type": "block", "content": {"terminal": "altro"}},
                {"id": "quota", "type": "block", "content": {"terminal": "brudr-quota"}}]}]}]}
        testo = json.dumps(d, indent=2) + "\n"
        out = node('import { ripara } from %s; const t = process.argv[1];'
                   'const a = ripara(t, ["neovim", "privato"]), b = ripara(t, ["files"]), c = ripara(b.testo, ["files"]);'
                   'console.log(JSON.stringify({ a, b, c, rotto: ripara("{", ["files"]), senza: ripara("{}", ["files"]) }));'
                   % json.dumps(pathlib_url(BLOCCHI)), testo)
        a = json.loads(out["a"]["testo"])
        figli = a["children"][0]["children"][0]["children"]
        self.assertEqual([c["id"] for c in figli], ["files", "neovim", "mio", "quota", "privato"])
        self.assertEqual(figli[1], {"id": "neovim", "type": "block", "content": {"terminal": "brudr-nvim"}})
        self.assertNotIn("background", figli[4])
        self.assertEqual(out["a"]["aggiunti"], ["neovim", "privato"])
        self.assertEqual(a["children"][0]["hidden"], True, "the rest of the file stays")
        # Nothing missing in the file: only the final newline changes, so brudr reads it again.
        self.assertEqual(out["b"]["aggiunti"], [])
        self.assertEqual(out["b"]["testo"], testo + "\n")
        self.assertNotEqual(out["c"]["testo"], out["b"]["testo"])
        self.assertEqual(json.loads(out["c"]["testo"]), d)
        self.assertIn("errore", out["rotto"])
        self.assertIn("errore", out["senza"])

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_neovim_torna_dopo_la_chiusura(self):
        """The sequence of the bug: Neovim shown, its terminal killed, a new one, a click on Neovim."""
        d = tempfile.mkdtemp(prefix="pannelli-seq-")
        self.addCleanup(shutil.rmtree, d, True)
        layout = os.path.join(d, "brudr-pannelli.json")
        r = subprocess.run([sys.executable, CREA, TRASPARENTE, layout], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        r = subprocess.run(["node", PROVA_MOD, MODS, layout], capture_output=True, text=True, timeout=120)
        self.assertEqual(r.returncode, 0, r.stderr)
        esiti = json.loads(r.stdout)
        guasto, riprova, etichetta = esiti["avvioNeovim"]
        self.assertFalse(guasto["visibile"])
        self.assertIsNone(guasto["nvim"])
        self.assertEqual(guasto["errore"], "launch failed")
        self.assertTrue(riprova["visibile"])
        self.assertEqual(riprova["nvim"]["labels"]["brudr.private"], "1")
        self.assertFalse(etichetta["visibile"])
        self.assertIn("missing labels", etichetta["errore"])
        tutti = FIGLI
        # brudr saves the layout before the mod looks, or not yet: same end.
        for caso in ("salvaPrima", "senzaSalvare", "fileSenzaNeovim"):
            prima, dopo = esiti[caso]["prima"], esiti[caso]["dopo"]
            if caso == "fileSenzaNeovim":
                self.assertNotIn("neovim", prima["blocchiSuDisco"])
                self.assertFalse(prima["visibile"])
            else:
                self.assertEqual((prima["attivo"], prima["visibile"], prima["falliti"]), ("neovim", True, []), caso)
                # Neovim comes back by itself, with a new terminal; a click hides it like Files did.
                chiusura = esiti[caso]["dopoChiusura"]
                self.assertEqual((chiusura["blocchi"], chiusura["attivo"], chiusura["visibile"], chiusura["falliti"]),
                                 (tutti, "neovim", True, []), caso)
                self.assertEqual(esiti[caso]["nascosto"]["visibile"], False, caso)
            self.assertEqual(dopo["falliti"], [], caso)
            self.assertEqual(dopo["avvisi"], [], caso)
            self.assertEqual(dopo["blocchi"], tutti, caso)
            self.assertEqual(dopo["blocchiSuDisco"], tutti, caso)
            self.assertEqual(dopo["neovimSuDisco"], {"id": "neovim", "type": "block", "content": {"terminal": "brudr-nvim"}}, caso)
            self.assertEqual((dopo["attivo"], dopo["visibile"]), ("neovim", True), caso)
            self.assertTrue(dopo["nuovoTerminale"], caso)
            self.assertEqual(dopo["nvim"]["labels"], {"brudr.panel": "nvim", "brudr.private": "1"}, caso)
        browser = esiti["browser"]
        self.assertEqual(browser["pulsante"], ["Browser"], "no privacy dot")
        self.assertEqual((browser["aperto"]["attivo"], browser["aperto"]["visibile"]), ("browser", True))
        self.assertFalse(browser["chiuso"]["visibile"])
        self.assertEqual((browser["ritorno"]["attivo"], browser["ritorno"]["visibile"]), ("browser", True))
        self.assertEqual(browser["memorizzato"], {"sp1": "browser"})
        self.assertEqual(browser["chiamatePrimaDiNeovim"], 0, "browser needs no core")
        self.assertTrue(all("brudr-web" not in args for args in browser["chiamate"]))
        self.assertEqual(browser["ritorno"]["falliti"], [])
        # Linux: the web block when brudr-web is ready, else the side-by-side window.
        lin = esiti["browserLinux"]
        controlla = ["/casa/.local/bin/brudr-web", "--controlla"]
        pronto = lin["pronto"]
        self.assertEqual((pronto["aperto"]["attivo"], pronto["aperto"]["visibile"]), ("browser", True))
        self.assertFalse(pronto["chiuso"]["visibile"])
        self.assertEqual(pronto["esecuzioni"], [controlla, controlla], "no side-by-side window")
        self.assertEqual(pronto["aperto"]["falliti"], [])
        for caso in ("manca", "assente"):
            e = lin[caso]
            self.assertFalse(e["aperto"]["visibile"], caso)
            self.assertEqual(e["esecuzioni"],
                             [controlla, ["/casa/.local/bin/brudr-pannello", "browser", "https://www.google.com/"]] * 2, caso)
        rev = esiti["revisioni"]
        riga = lambda k: (rev[k]["attivo"], rev[k]["visibile"], rev[k]["pannello"])
        self.assertEqual(riga("aperto"), ("revisioni", True, "revisioni"))
        self.assertEqual(riga("web"), ("revisioni-web", True, "revisioni"), "the web view counts as the Revisioni panel")
        self.assertFalse(rev["nascosto"]["visibile"])
        self.assertEqual(riga("ritorno"), ("revisioni", True, "revisioni"), "the button shows the mod, not the web view")
        self.assertEqual(rev["chiamate"], [], "the reviews need no core terminal")
        self.assertEqual(rev["memorizzato"], {"sp1": "revisioni"})
        for k in ("aperto", "web", "nascosto", "ritorno"):
            self.assertEqual((rev[k]["falliti"], rev[k]["avvisi"], rev[k]["blocchi"]), ([], [], FIGLI), k)

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_vista_di_superfile_al_posto_del_pannello(self):
        """spf-apri's Nushell view in Superfile's place: shown, q, killed, left under Neovim."""
        d = tempfile.mkdtemp(prefix="pannelli-vista-")
        self.addCleanup(shutil.rmtree, d, True)
        layout = os.path.join(d, "brudr-pannelli.json")
        r = subprocess.run([sys.executable, "-B", CREA, TRASPARENTE, layout], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        r = subprocess.run(["node", PROVA_MOD, MODS, layout], capture_output=True, text=True, timeout=120)
        self.assertEqual(r.returncode, 0, r.stderr)
        e = json.loads(r.stdout)["vista"]
        riga = lambda k: (e[k]["attivo"], e[k]["visibile"], e[k]["pannello"])
        for k in e:
            if isinstance(e[k], dict) and "falliti" in e[k]:
                self.assertEqual((e[k]["falliti"], e[k]["avvisi"]), ([], []), k)
                self.assertEqual(e[k]["blocchi"], FIGLI, k)
                self.assertEqual(e[k]["blocchiSuDisco"], FIGLI, k)
        self.assertEqual(riga("superfile"), ("files", True, "files"))
        # The view is shown; the Superfile button stays the lit one.
        self.assertEqual(riga("aperta"), ("spf-vista", True, "files"))
        # q: Superfile again; the hidden block stays, the mod writes nothing.
        self.assertEqual(riga("chiusa"), ("files", True, "files"))
        self.assertTrue(e["chiusa"]["fileUguale"])
        # Killed while shown: Superfile slides into its place, the mod puts the block back.
        self.assertEqual(riga("uccisa"), ("files", True, "files"))
        self.assertEqual(riga("sottoNeovim"), ("neovim", True, "neovim"))
        self.assertEqual(riga("ritorno"), ("spf-vista", True, "files"), "a live view comes back with Superfile")
        self.assertEqual(riga("nascosta")[1], False, "Superfile's button hides the panel also from the view")

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_vista_uguale_in_mod_e_spf_apri(self):
        """The names spf-apri uses are the mod's: block, terminal, labels, stack, panel."""
        import runpy
        a = runpy.run_path(os.path.join(QUI, "spf-apri"))
        v = node('import { VISTE, STACK, nomeDi, ripara } from %s; const t = process.argv[1];'
                 'console.log(JSON.stringify({ v: VISTE, nome: nomeDi(VISTE[0]), STACK, r: ripara(t, ["spf-vista"]) }));'
                 % json.dumps(pathlib_url(BLOCCHI)),
                 json.dumps({"id": "panel-body", "type": "stack", "children": [
                     {"id": "files", "type": "block", "content": {"terminal": "brudr-spf"}}]}))
        self.assertEqual(v["v"][:1], [{"child": a["VISTA"], "tipo": a["VISTA"], "nome": "Superfile", "privato": True,
                                   "di": a["PANNELLO"]}])
        self.assertEqual((v["nome"], v["STACK"], a["SPF"], a["PANEL"], a["PRIVATE"]),
                         (a["NOME_VISTA"], a["STACK"], "brudr-spf", "brudr.panel", "brudr.private"))
        figli = json.loads(v["r"]["testo"])["children"]
        self.assertEqual([c["id"] for c in figli], ["spf-vista", "files"], "the view's block goes before Superfile's")
        self.assertEqual(figli[0]["content"], {"terminal": "brudr-spf-vista"})

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_pallino_viola_delle_revisioni_nuove(self):
        """The purple dot on Revisioni: new = open or draft PR with a page, head not shown yet."""
        d = tempfile.mkdtemp(prefix="pannelli-pallino-")
        self.addCleanup(shutil.rmtree, d, True)
        layout = os.path.join(d, "brudr-pannelli.json")
        r = subprocess.run([sys.executable, "-B", CREA, TRASPARENTE, layout], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        r = subprocess.run(["node", PROVA_MOD, MODS, layout], capture_output=True, text=True, timeout=120)
        self.assertEqual(r.returncode, 0, r.stderr)
        e = json.loads(r.stdout)["pallino"]
        for k, v in e.items():
            if isinstance(v, dict) and "falliti" in v:
                self.assertEqual((v["falliti"], v.get("avvisi", [])), ([], []), k)
        acceso = lambda k: (e[k]["acceso"], e[k]["nuove"])
        # Open PR with a page, never seen: on. Merged PR and review with no page: no.
        self.assertEqual(acceso("nuova"), (True, ["o-r-1"]))
        self.assertTrue(e["soloRevisioni"], "only the Revisioni button has the dot")
        # Opened in the panel (the revisioni mod asks): out, and the head is written down.
        self.assertEqual(acceso("vista"), (False, []))
        self.assertEqual(e["vista"]["viste"]["o-r-1"]["testa"], "aaaaaaa")
        # The executor redid the page for the same head (a note, an event): still out.
        self.assertEqual(acceso("stessaTesta"), (False, []))
        # A new head: on again; opening it puts it out with the new head.
        self.assertEqual(acceso("testaNuova"), (True, ["o-r-1"]))
        self.assertEqual(acceso("dopoLaTestaNuova"), (False, []))
        self.assertEqual(e["dopoLaTestaNuova"]["viste"]["o-r-1"]["testa"], "bbbbbbb")
        # A draft PR counts; a failing executor leaves the dot as it was; a merged PR puts it out.
        self.assertEqual(acceso("bozza"), (True, ["o-r-4"]))
        self.assertEqual(acceso("esecutoreGuasto"), (True, ["o-r-4"]))
        self.assertEqual(acceso("unita"), (False, []))
        # A restart: what was seen stays seen, the persisted shared key is replaced, no write.
        self.assertEqual(acceso("riavvio"), (True, ["o-r-4"]))
        self.assertTrue(e["riavvio"]["fileUguale"])
        # A name that is not a review's writes nothing.
        self.assertEqual(e["nomeStorto"], {"viste": ["o-r-1"], "falliti": []})
        # Another connected machine: its review lights the dot under «<machine>:<name>»; a machine
        # without pr-revisione-ai is asked but is no source, an unavailable one is not asked.
        self.assertEqual(acceso("remota"), (True, ["o-r-4", "omarchy:o-r-1"]))
        self.assertEqual(sorted(e["remota"]["macchineChieste"]), ["omarchy", "senza"])
        # It fails: its last list stays. Opened in the panel: out, with the head read on that machine.
        self.assertEqual(acceso("remotaGuasta"), (True, ["o-r-4", "omarchy:o-r-1"]))
        self.assertEqual(acceso("remotaVista"), (True, ["o-r-4"]))
        self.assertEqual(e["remotaVista"]["viste"]["omarchy:o-r-1"]["testa"], "fffffff")
        self.assertEqual(e["remotaVista"]["viste"]["o-r-1"]["testa"], "bbbbbbb", "the review here is another one")

    def test_niente_layout_switch_per_rimettere_i_blocchi(self):
        """layout.switch saves before it loads: it would write the file without the block."""
        self.assertNotIn("layout.switch", self.js)


if __name__ == "__main__":
    unittest.main(verbosity=1)
