// The linguetta mod's data: the actions of the pane's card. Run: node --test.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The mod imports the app's modules: its pure functions are loaded from a copy without them.
const sorgente = readFileSync(new URL("./mods/linguetta/main.js", import.meta.url), "utf8");
const dir = mkdtempSync(join(tmpdir(), "linguetta-"));
writeFileSync(join(dir, "puro.mjs"), sorgente.replace(/^import .*$/gm, "").replace(/export default class[\s\S]*$/, ""));
const { azioni, tastoDi } = await import(join(dir, "puro.mjs"));

test("linguetta: the card's actions come in pairs and act on its pane", () => {
  const a = azioni({ pane: "p1", tab: "t1", zoomed: false }, true);
  assert.deepEqual(a.map((v) => v.id), ["rinomina", "ingrandisci", "basso", "destra", "nascondi", "chiudi"]);
  assert.equal(a.length % 2, 0, "two per row, no orphan");
  assert.deepEqual(a.find((v) => v.id === "basso").args, { direction: "down", pane: "p1" });
  assert.deepEqual(a.find((v) => v.id === "nascondi").args, { tab: "t1" });
  assert.equal(a.at(-1).rossa, true);
  for (const v of a) assert.ok(v.testo && v.icona.endsWith(".svg") && v.tasto && v.comando, v.id);
});

test("linguetta: outside a strip there is nothing to hide; a zoomed pane offers to shrink", () => {
  const a = azioni({ pane: "p1", tab: "t1", zoomed: true }, false);
  assert.equal(a.some((v) => v.id === "nascondi"), false);
  assert.equal(a.find((v) => v.id === "ingrandisci").testo, "Riduci");
  assert.ok(a.find((v) => v.id === "ingrandisci").icona.endsWith("unzoom.svg"));
});

test("linguetta: the hover names the key bound to the action", () => {
  const elenco = [{ section: "global", keys: "ctrl-shift-e", action: "pane.split:down" }];
  assert.equal(tastoDi(elenco, "pane.split:down", "linux"), "Ctrl+Shift+E");
  assert.equal(tastoDi(elenco, "pane.close", "linux"), null);
});
