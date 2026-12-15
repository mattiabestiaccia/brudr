// test_schede.mjs: what the "+" menu and the keys open (mods/pannelli/schede.js).
//
// Usage: node --test personal/pannelli/test_schede.mjs
//
// A choice is one tab.new: the program through Herdr's agent launch, and `column`
// so a scrolling layout shows it as a column of the shown tab.
import test from "node:test";
import assert from "node:assert/strict";
import { SCHEDE, SCHEDE_LINUX, schedePer, schedaDi, argomentiScheda, apriScheda } from "./mods/pannelli/schede.js";

const finto = () => {
  const chiamate = [];
  return { chiamate, run: (nome, a) => { chiamate.push([nome, structuredClone(a)]); return null; } };
};

for (const s of [...SCHEDE, ...SCHEDE_LINUX]) {
  test(`${s.id}: one tab.new, ${s.nome} and nothing beside it`, () => {
    const b = finto();
    apriScheda(s, { run: b.run, space: "sp1" });
    const atteso = s.argv ? { column: true, space: "sp1", name: s.nome, argv: s.argv } : { column: true, space: "sp1" };
    assert.deepEqual(b.chiamate, [["tab.new", atteso]]);
  });
}

test("with no space open the choice names none", () => {
  assert.deepEqual(argomentiScheda(SCHEDE[0]), { column: true });
  assert.deepEqual(argomentiScheda(SCHEDE[1], {}), { column: true, name: "CCB", argv: ["ccb"] });
});

test("the menu's choices: Terminal and the five profiles, no OpenCode or Cursor", () => {
  assert.deepEqual(SCHEDE.map((s) => s.nome), ["Terminal", "CCB", "PIB", "GPB", "CCF", "PIF"]);
  // The profiles start as from a terminal: no --here or --cwd, the launcher picks its role folder.
  for (const id of ["ccb", "pib", "gpb", "ccf", "pif"]) {
    assert.deepEqual(SCHEDE.find((s) => s.id === id).argv, [id]);
  }
});

test("schedaDi reads only scheda-<known id>", () => {
  assert.equal(schedaDi("scheda-pib").nome, "PIB");
  assert.equal(schedaDi("scheda-opencode"), null);
  assert.equal(schedaDi("refresh"), null);
  assert.equal(schedaDi(undefined), null);
});

test("a remote space gets a plain terminal: the profiles are this computer's", () => {
  for (const s of [SCHEDE[0], SCHEDE[1], SCHEDE_LINUX[1]]) {
    const b = finto();
    apriScheda(s, { run: b.run, space: "sp1", remoto: true });
    assert.deepEqual(b.chiamate, [["tab.new", { column: true, space: "sp1" }]]);
  }
});

test("schede: Omarchy offers its own launchers, the Mac its own", () => {
  // The launchers on Omarchy (agents-kit, ruoli-dei-profili): meta ccm gptm pim agm, office ccf pif agf.
  assert.deepEqual(schedePer("linux").map((s) => s.id), ["terminale", "ccm", "gptm", "pim", "agm", "ccf", "pif", "agf"]);
  assert.equal(schedePer("macos"), SCHEDE);
  assert.equal(schedaDi("scheda-agm", "linux")?.argv?.[0], "agm");
  assert.equal(schedaDi("scheda-ccb", "linux"), null, "no ccb on Omarchy");
  assert.equal(schedaDi("scheda-ccb")?.argv?.[0], "ccb");
});
