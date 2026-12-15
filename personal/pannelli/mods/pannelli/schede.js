// schede.js: what the "+" menu and the keys can open, and how.
//
// Both the "+" menu (mod nuova-scheda) and the keys (cmd-t) reach this through
// the pannelli mod's nextCommand(): "scheda-<id>", one id of SCHEDE.
//
// A choice opens one terminal, plain as Herdr's: tab.new starts the program as
// Herdr starts any agent (a login shell that stays when the program ends).
// `column` asks for a column of the shown tab under a scrolling layout
// (src/window/columns.rs); under any other layout it is a tab as always.
// Until 15 December 2026 a choice opened three panes, the program between two
// of drift's rain: an experiment of 24 November 2026, removed (M121-S15).

/** What a new tab can hold. `programma`: the key of Herdr's program table, for the icon. */
export const SCHEDE = [
  { id: "terminale", nome: "Terminal", argv: null, programma: "shell" },
  // Each profile runs as the user types it in a terminal, with no options: the launcher
  // picks its own role folder,
  // whatever the folder of the tab that was open (25 November 2026).
  { id: "ccb", nome: "CCB", argv: ["ccb"], programma: "claude" },
  { id: "pib", nome: "PIB", argv: ["pib"], programma: "pi" },
  { id: "gpb", nome: "GPB", argv: ["gpb"], programma: "codex" },
  { id: "ccf", nome: "CCF", argv: ["ccf"], programma: "claude" },
  { id: "pif", nome: "PIF", argv: ["pif"], programma: "pi" },
];

// On Omarchy the launchers are other ones (ccm, gptm, pim, agm in meta; ccf, pif, agf in office):
// ccb, pib and gpb don't exist there (Mattia, 13 December 2026).
export const SCHEDE_LINUX = [
  { id: "terminale", nome: "Terminal", argv: null, programma: "shell" },
  { id: "ccm", nome: "CCM", argv: ["ccm"], programma: "claude" },
  { id: "gptm", nome: "GPTM", argv: ["gptm"], programma: "codex" },
  { id: "pim", nome: "PIM", argv: ["pim"], programma: "pi" },
  { id: "agm", nome: "AGM", argv: ["agm"], programma: "antigravity" },
  { id: "ccf", nome: "CCF", argv: ["ccf"], programma: "claude" },
  { id: "pif", nome: "PIF", argv: ["pif"], programma: "pi" },
  { id: "agf", nome: "AGF", argv: ["agf"], programma: "antigravity" },
];

/** The choices of this computer: Omarchy's launchers on Linux, the Mac's elsewhere. */
export const schedePer = (piattaforma) => (piattaforma === "linux" ? SCHEDE_LINUX : SCHEDE);

export const COMANDO = "scheda-";

/** Shared state key: the choices as the menu shows them (id, nome, programma). */
export const ELENCO = "pannelli.schede";

/** The scheda a nextCommand() string asks for, or null. */
export function schedaDi(comando, piattaforma = "macos") {
  if (typeof comando !== "string" || !comando.startsWith(COMANDO)) return null;
  return schedePer(piattaforma).find((s) => s.id === comando.slice(COMANDO.length)) ?? null;
}

/**
 * The tab.new arguments for a choice. `h`: { space, remoto }.
 * A remote space gets a plain terminal: the profiles are this computer's.
 */
export function argomentiScheda(s, h = {}) {
  const tab = { column: true };
  if (h.space) tab.space = h.space;
  if (s?.argv && !h.remoto) { tab.name = s.nome; tab.argv = s.argv; }
  return tab;
}

/** Opens the choice: one terminal, with its program when it has one. `h`: { run, space, remoto }. */
export function apriScheda(s, h) {
  h.run("tab.new", argomentiScheda(s, h));
}
