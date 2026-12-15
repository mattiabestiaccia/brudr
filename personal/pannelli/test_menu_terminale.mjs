// The menu-terminale mod's data: what a pane's right-click menu offers. Run: node --test.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The mod imports the app's modules: its two pure functions are loaded from a copy without them.
const sorgente = readFileSync(new URL("./mods/menu-terminale/main.js", import.meta.url), "utf8");
const dir = mkdtempSync(join(tmpdir(), "menu-terminale-"));
const puro = sorgente.replace(/^import .*$/gm, "").replace(/export default class[\s\S]*$/, "");
writeFileSync(join(dir, "puro.mjs"), puro);
const { voci, tastoDi } = await import(join(dir, "puro.mjs"));

test("menu-terminale: a pane in a tab gets every icon, an even count for two per row", () => {
  const m = voci({ pane: "p1", terminal: "t1" }, { pane: "p1", tab: "a" }, { address: "t1", labels: {} }, true);
  assert.deepEqual(m.icone.map((v) => v.id), ["copia", "incolla", "cerca", "rinomina", "ingrandisci", "basso", "destra", "nascondi", "chiudi"]);
  assert.deepEqual(m.icone.find((v) => v.id === "copia").comandi, [["pane.focus", { pane: "p1" }], ["terminal.copy", {}]], "the pane takes the focus first");
  assert.deepEqual(m.icone.at(-1).comandi, [["pane.close", { pane: "p1" }]]);
  assert.deepEqual(m.riga.comandi, [["terminal.right_click", { terminal: "t1", to: "program" }]]);
  // The popup of mod.json is tall enough: 5 rows of icons, the line, the row, the paddings.
  const alto = JSON.parse(readFileSync(new URL("./mods/menu-terminale/mod.json", import.meta.url), "utf8")).overlay.height;
  assert.ok(alto >= 10 + Math.ceil(m.icone.length / 2) * 36 + 9 + 28, `tall enough: ${alto}`);
});

test("menu-terminale: outside a tab only the terminal's own actions; the right-click row flips", () => {
  const m = voci({ pane: "blocco", terminal: "t1" }, null, { address: "t1", labels: { "herdr.right-click": "program" } }, false);
  assert.deepEqual(m.icone.map((v) => v.id), ["copia", "incolla", "cerca"]);
  assert.equal(m.riga.comandi[0][1].to, "menu");
  assert.equal(voci({}, null, null, false).riga, null);
});

test("menu-terminale: the key of an action, from the global keys then the terminal's", () => {
  const elenco = [{ section: "global", action: "pane.split:down", keys: "ctrl-shift-e" }, { section: "terminal", action: "terminal.copy", keys: "ctrl-shift-c" }];
  assert.equal(tastoDi(elenco, "pane.split:down", "linux"), "Ctrl+Shift+E");
  assert.equal(tastoDi(elenco, "terminal.copy", "linux"), "Ctrl+Shift+C");
  assert.equal(tastoDi(elenco, "pane.zoom", "linux"), null);
});
