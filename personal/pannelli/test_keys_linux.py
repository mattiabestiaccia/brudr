#!/usr/bin/env python3
"""Validates personal/pannelli/{keys.linux.json,settings.linux.json} against
brudr's command schema and checks for Super/Hyprland global chord collisions."""

import json
import pathlib
import subprocess
import unittest

HERE = pathlib.Path(__file__).resolve().parent
REPO = HERE.parent.parent
KEYS = HERE / "keys.linux.json"
SETTINGS = HERE / "settings.linux.json"


class LinuxKeysAndSettingsTests(unittest.TestCase):
    def test_settings_linux_has_valid_line_height_and_look(self):
        s = json.loads(SETTINGS.read_text(encoding="utf-8"))
        self.assertGreaterEqual(s["terminal_line_height"], 1.0)
        self.assertLessEqual(s["terminal_line_height"], 2.0)
        self.assertEqual(s["font_ligatures"], False)
        self.assertEqual(s["appearance"], "dark")

    def test_keys_linux_avoids_super_and_keeps_kyria_and_linux_chords(self):
        k = json.loads(KEYS.read_text(encoding="utf-8"))
        self.assertEqual(set(k.keys()), {"global", "terminal"})

        # No Super/Cmd chords that Hyprland intercepts globally on Omarchy.
        for section, mapping in k.items():
            for chord in mapping:
                parts = chord.lower().split("-")
                self.assertFalse(
                    any(m in ("cmd", "super", "win") for m in parts),
                    f"{section}:{chord} uses Super/Cmd, which Hyprland owns on Omarchy",
                )

        g = k["global"]
        # Core Linux remappings from Mac keys.json.
        self.assertEqual(g["ctrl-shift-t"], "pannelli.scheda-terminale")
        self.assertEqual(g["ctrl-alt-c"], "pannelli.scheda-terminale")
        self.assertEqual(g["ctrl-shift-l"], "layout.switch")
        self.assertEqual(g["ctrl-shift-x"], "pane.close")
        self.assertEqual(g["ctrl-shift-w"], "tab.close")
        # Kyria ctrl-alt-* layer preserved identically.
        for d, dir_name in (("h", "left"), ("j", "down"), ("k", "up"), ("l", "right")):
            self.assertEqual(g[f"ctrl-alt-{d}"], f"pane.go:{dir_name}")
            self.assertEqual(g[f"ctrl-alt-shift-{d}"], f"pane.swap:{dir_name}")
        # pane.resize bindings are well-formed objects.
        self.assertEqual(g["ctrl-alt-="], {"command": "pane.resize", "args": {"width": 0.6}})
        self.assertEqual(g["ctrl-alt-0"], {"command": "pane.resize", "args": {"width": 0.75}})

        # Terminal clipboard & literal Ctrl+V.
        t = k["terminal"]
        self.assertEqual(t["ctrl-shift-c"], "terminal.copy")
        self.assertEqual(t["ctrl-shift-v"], "terminal.paste")
        self.assertEqual(t["ctrl-v"], "terminal")
        self.assertEqual(t["ctrl-alt-v"], "terminal.paste_image")

    def test_every_command_in_keys_linux_is_known_to_herdr_app(self):
        bin_path = REPO / "target" / "release" / "herdr-app"
        if not bin_path.is_file():
            bin_path = REPO / "target" / "debug" / "herdr-app"
        if not bin_path.is_file():
            self.skipTest("herdr-app binary not built yet")
        # `herdr-app commands` only needs a live window if it goes via control socket?
        # Check src/commands.rs directly for canonical command names.
        commands_rs = (REPO / "src" / "commands.rs").read_text(encoding="utf-8")
        k = json.loads(KEYS.read_text(encoding="utf-8"))
        for section, mapping in k.items():
            for chord, action in mapping.items():
                if isinstance(action, dict):
                    cmd = action["command"]
                elif action == "terminal" or action.startswith("send:") or action.startswith("pannelli."):
                    continue
                else:
                    cmd = action.split(":", 1)[0]
                self.assertIn(f'"{cmd}"', commands_rs, f"unknown command {cmd!r} on {section}:{chord}")


if __name__ == "__main__":
    unittest.main()
