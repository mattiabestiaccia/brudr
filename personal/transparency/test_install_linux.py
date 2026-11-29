#!/usr/bin/env python3
"""Tests personal/transparency/install-personal on Linux with an isolated HOME/XDG."""

import json
import os
import pathlib
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
INSTALLER = os.path.join(HERE, "install-personal")


def write_exec(path, body):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(body)
    os.chmod(path, os.stat(path).st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)


@unittest.skipUnless(sys.platform.startswith("linux"), "Linux installer test")
class InstallPersonalLinuxTests(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(prefix="brudr-install-test-")
        self.addCleanup(shutil.rmtree, self.root, True)
        self.home = os.path.join(self.root, "home")
        self.xdg_data = os.path.join(self.home, ".local", "share")
        self.xdg_config = os.path.join(self.home, ".config")
        self.bin_dir = os.path.join(self.home, ".local", "bin")
        os.makedirs(self.bin_dir, exist_ok=True)
        # Pre-existing official Herdr files that must stay untouched.
        self.official_bin = os.path.join(self.bin_dir, "herdr-app")
        self.official_desktop = os.path.join(self.xdg_data, "applications", "herdr-app.desktop")
        self.official_home = os.path.join(self.xdg_config, "herdr-app", "settings.json")
        write_exec(self.official_bin, "#!/bin/sh\necho official-herdr\n")
        os.makedirs(os.path.dirname(self.official_desktop), exist_ok=True)
        with open(self.official_desktop, "w", encoding="utf-8") as f:
            f.write("[Desktop Entry]\nName=Herdr\n")
        os.makedirs(os.path.dirname(self.official_home), exist_ok=True)
        with open(self.official_home, "w", encoding="utf-8") as f:
            f.write('{"zoom":1.4}\n')
        # Compatible hc binary.
        self.hc = os.path.join(self.bin_dir, "hc")
        write_exec(self.hc, "#!/bin/sh\necho 'hc 0.1.22'\n")

    def env(self, **extra):
        e = dict(
            os.environ,
            HOME=self.home,
            XDG_DATA_HOME=self.xdg_data,
            XDG_CONFIG_HOME=self.xdg_config,
        )
        e.pop("HERDR_APP_ID", None)
        e.pop("HERDR_APP_HOME", None)
        e.update(extra)
        return e

    def fake_binary(self, tag):
        p = os.path.join(self.root, f"herdr-app-{tag}")
        write_exec(
            p,
            "#!/usr/bin/env python3\n"
            "import json, os, sys\n"
            f"print(json.dumps({{'tag': {tag!r}, 'id': os.environ.get('HERDR_APP_ID'), "
            f"'home': os.environ.get('HERDR_APP_HOME'), 'args': sys.argv[1:]}}))\n",
        )
        return p

    def test_stage_install_env_isolation_and_rollback(self):
        v1 = self.fake_binary("v1")
        v2 = self.fake_binary("v2")

        stage = os.path.join(self.root, "stage")
        os.makedirs(stage)
        r = subprocess.run([INSTALLER, "--stage-dir", stage, "--from", v1], env=self.env(), capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertTrue(os.path.isfile(os.path.join(stage, "brudr", "herdr-app")))
        self.assertFalse(os.path.exists(os.path.join(self.bin_dir, "brudr")))

        # First install (v1).
        r = subprocess.run([INSTALLER, "--from", v1], env=self.env(), capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        launcher = os.path.join(self.bin_dir, "brudr")
        desktop = os.path.join(self.xdg_data, "applications", "brudr.desktop")
        icon = os.path.join(self.xdg_data, "icons", "hicolor", "scalable", "apps", "brudr.svg")
        self.assertTrue(os.path.isfile(launcher))
        self.assertTrue(os.path.isfile(desktop))
        self.assertTrue(os.path.isfile(icon))
        self.assertFalse(os.path.exists(os.path.join(self.xdg_data, "brudr", "herdr-app.svg")))

        desktop_text = pathlib.Path(desktop).read_text(encoding="utf-8")
        self.assertIn("Name=brudr\n", desktop_text)
        self.assertIn(f"Exec={launcher}\n", desktop_text)
        self.assertIn("StartupWMClass=brudr\n", desktop_text)

        out = json.loads(subprocess.check_output([launcher, "status"], env=self.env(), text=True))
        self.assertEqual(out["tag"], "v1")
        self.assertEqual(out["id"], "brudr")
        self.assertEqual(out["home"], os.path.join(self.xdg_config, "brudr"))
        self.assertEqual(out["args"], ["status"])

        # Explicit HERDR_APP_HOME override for scratch/test profiles is preserved.
        scratch = os.path.join(self.xdg_config, "brudr-prova")
        out_override = json.loads(
            subprocess.check_output([launcher, "ls"], env=self.env(HERDR_APP_HOME=scratch), text=True)
        )
        self.assertEqual(out_override["home"], scratch)

        # Second install (v2) then --rollback back to v1, then --rollback again to v2.
        r = subprocess.run([INSTALLER, "--from", v2], env=self.env(), capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(json.loads(subprocess.check_output([launcher], env=self.env(), text=True))["tag"], "v2")

        r = subprocess.run([INSTALLER, "--rollback"], env=self.env(), capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(json.loads(subprocess.check_output([launcher], env=self.env(), text=True))["tag"], "v1")

        r = subprocess.run([INSTALLER, "--rollback"], env=self.env(), capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(json.loads(subprocess.check_output([launcher], env=self.env(), text=True))["tag"], "v2")

        # Official Herdr files were never touched.
        self.assertEqual(pathlib.Path(self.official_desktop).read_text(encoding="utf-8"), "[Desktop Entry]\nName=Herdr\n")
        self.assertEqual(pathlib.Path(self.official_home).read_text(encoding="utf-8"), '{"zoom":1.4}\n')
        self.assertEqual(subprocess.check_output([self.official_bin], text=True).strip(), "official-herdr")

    def test_refuses_too_old_hc_without_touching_core(self):
        write_exec(self.hc, "#!/bin/sh\necho 'hc 0.1.2'\n")
        v1 = self.fake_binary("v1")
        r = subprocess.run([INSTALLER, "--from", v1], env=self.env(), capture_output=True, text=True)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("Incompatible hc", r.stderr)
        self.assertFalse(os.path.exists(os.path.join(self.bin_dir, "brudr")))


if __name__ == "__main__":
    unittest.main()
