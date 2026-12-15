// scelte.js: the icons and colors of spaces and tabs in the Spaces list, and the tabs nested under
// each space. Plain module, no herdr import (the tests run it in node).
//
// A space shows an icon (not its initial) in its color; a tab shows the icon of its agent's family
// (Claude, Codex, Pi, Antigravity: generic shapes, no brand logos) in its session kind's color, or
// a terminal icon. Spaces and tabs without an agent take an icon and a color from the selector
// (right-click), kept in shared state:
// - spazi.icone: { [space id]: icon name };
// - space.colors: { [space id]: color } (the shipped key every space avatar reads; a hex from the
//   selector, or a theme name given by the mod as before);
// - spazi.colori: { [space id]: hex }, the selector's color again, read first: space.colors loses
//   the spaces of a machine that is away, this key keeps them like spazi.icone;
// - spazi.schede: { [tab id]: { icona?, colore? } }, for tabs without an agent.
// The session kinds' colors come from tipi.js, computed by the mod itself ({ [address]: color }).

export const CARTELLA_ICONE = "mods/spazi/icone";
export const percorsoIcona = (nome) => `${CARTELLA_ICONE}/${nome}.svg`;

// The selector's icons, in its order.
export const ICONE = ["cartella", "scatola", "bussola", "persona", "terminale", "fulmine", "foglia", "stella",
  "bandiera", "codice", "casa", "libro", "cuore", "globo", "ingranaggio", "fiamma"];
// The selector's colors: strong on dark and light alike.
export const COLORI = ["#e5484d", "#e9873a", "#e0b341", "#3fb27f", "#22a99a", "#4f7be8", "#9b6cf0", "#d9649a", "#8b8d98"];

export const ICONA_SPAZIO = "cartella", ICONA_TERMINALE = "terminale";
export const ELENCO_SCHEDE = "pannelli.schede"; // published by the pannelli mod (schede.js ELENCO)
export const CHIAVE_ICONE = "spazi.icone", CHIAVE_COLORI = "spazi.colori", CHIAVE_SCHEDE = "spazi.schede";

const valida = (nome) => ICONE.includes(nome);
const colore = (c) => typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c);

// The agent families with an icon of their own; any other agent gets the generic one.
export const FAMIGLIE = { claude: "Claude", codex: "Codex", pi: "Pi", antigravity: "Antigravity" };
export const famiglia = (programma) => (programma?.key && FAMIGLIE[programma.key] ? programma.key : "agente");
export const iconaFamiglia = (programma) => percorsoIcona(`famiglia-${famiglia(programma)}`);

// A space's color from the selector, or null.
export function coloreSpazio(colori, id) {
  const c = colori?.[id];
  return colore(c) ? c : null;
}

// A space's icon path.
export function iconaSpazio(icone, id) {
  const n = icone?.[id];
  return percorsoIcona(valida(n) ? n : ICONA_SPAZIO);
}

// The pane that speaks for a tab: its first agent, else its focused pane, else its first.
export function capofila(riquadri, tab) {
  const miei = (riquadri ?? []).filter((p) => p.tab === tab);
  return miei.find((p) => p.program?.agent) ?? miei.find((p) => p.focused) ?? miei[0] ?? null;
}

// A tab's name: the one someone gave it, else what runs in it.
// For an agent, the session's own title (what the agent set, its status glyph gone), the way the
// Agents list reads it; the program's name only when the title says nothing more.
export function nomeScheda(tab, capo) {
  if (tab?.named && tab.name) return tab.name;
  if (capo?.program?.agent) {
    const prog = capo.program.name;
    const raw = capo.title ?? "";
    const live = raw.replace(/^[^\p{L}\p{N}]+/u, "").trim();
    const path = /^[~/]|^[A-Za-z]:\\/.test(raw.replace(/^[^\p{L}\p{N}~/]+/u, ""));
    const telling = live && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== capo.program.key;
    return telling ? live : prog;
  }
  return capo?.program?.name || (tab?.name && !/^\d+$/.test(tab.name) ? tab.name : "Terminal");
}

/**
 * How a tab looks in the list: { icona (svg path), colore (or null: the caller's normal color),
 * agente (the lead agent's address, or null), nome }.
 * schede: shared spazi.schede; coloriTipo: { [address]: color } of the session kinds (tipi.js).
 */
export function aspettoScheda(tab, riquadri, schede, coloriTipo) {
  const capo = capofila(riquadri, tab.id);
  const nome = nomeScheda(tab, capo);
  if (capo?.program?.agent && capo.terminal) {
    const c = coloriTipo?.[capo.terminal];
    return { icona: iconaFamiglia(capo.program), colore: colore(c) ? c : null, agente: capo.terminal, nome };
  }
  const scelta = schede?.[tab.id] ?? {};
  return { icona: percorsoIcona(valida(scelta.icona) ? scelta.icona : ICONA_TERMINALE), colore: colore(scelta.colore) ? scelta.colore : null, agente: null, nome };
}

// The shared value after a choice in the selector. tipo: "spazio" or "scheda".
export function conIcona(valori, id, nome) {
  if (!valida(nome)) return valori ?? {};
  return { ...(valori ?? {}), [id]: nome };
}
export function conColore(valori, id, c) {
  if (!colore(c)) return valori ?? {};
  return { ...(valori ?? {}), [id]: c };
}
export function conScelta(schede, id, cambio) {
  const prima = schede?.[id] ?? {};
  const dopo = { ...prima };
  if (valida(cambio.icona)) dopo.icona = cambio.icona;
  if (colore(cambio.colore)) dopo.colore = cambio.colore;
  return { ...(schede ?? {}), [id]: dopo };
}

// Entries of tabs and spaces that are gone, dropped (the shared values stay small).
export function soloPresenti(valori, ids) {
  const out = {};
  let tolti = false;
  for (const [k, v] of Object.entries(valori ?? {})) {
    if (ids.has(k)) out[k] = v;
    else tolti = true;
  }
  return { valori: out, tolti };
}

// The actions of a space's or a tab's menu, after "Icona e colore", in one list. m: { tipo:
// "spazio" | "scheda", id, space, git: "main" | "linked" | null, cartella, remota }; elenco: the
// new-tab choices the pannelli mod publishes ([{ id, nome }], shared pannelli.schede).
// Each is [id, label, command, args], or "-" for a line. Commands of their own: "worktree" opens
// the worktree dialog, "scheda" a new terminal with a profile (pannelli), "copia" copies text,
// "apri" opens a folder in the system's file manager.
// strisce: what strips() gives under a scrolling layout; a tab's menu then moves it to another
// strip or hides it from its own.
// The rows of a tab's menu about strips (`strisce`: the host's strips()): to another strip, to a
// new one, out of its own. Empty when the layout has no strips. Shared by the tab's menu and the
// agent's (an agent's row has its own menu, which lacked them until 15 December 2026).
export function vociStriscia(tab, strisce) {
  const tutte = strisce?.strips ?? [];
  const mia = tutte.find((s) => s.tabs.includes(tab));
  const sposta = tutte.filter((s) => s !== mia).map((s) => [`striscia-${s.id}`, `Sposta in ${s.name}`, "strip.move", { tab, id: s.id }]);
  if (tutte.length) sposta.push(["striscia-nuova", "Sposta in una striscia nuova", "strip.new", { tab }]);
  return [...sposta, ...(mia ? [["nascondi", "Nascondi dalla striscia", "strip.hide", { tab }]] : [])];
}

export function vociMenu(m, elenco = [], strisce = null) {
  if (m?.tipo === "scheda") {
    const sposta = vociStriscia(m.id, strisce), nascondi = [];
    return [
    ["rinomina", "Rinomina", "tab.rename", { id: m.id }],
    ["nuova", "Nuova scheda", "tab.new", { space: m.space }],
    ...(sposta.length || nascondi.length ? ["-", ...sposta, ...nascondi] : []),
    "-",
    ["chiudi", "Chiudi la scheda", "tab.close", { id: m.id }],
    ];
  }
  const agenti = (Array.isArray(elenco) ? elenco : []).filter((x) => x && x.id && x.id !== "terminale" && typeof x.nome === "string");
  return [
    ["terminale", "Nuovo terminale", "tab.new", { space: m?.id }],
    ...(m?.remota ? [] : agenti).map((x) => [`agente-${x.id}`, `Nuova scheda ${x.nome}`, "scheda", { space: m?.id, scheda: x.id }]),
    "-",
    ["rinomina", "Rinomina", "space.rename", { id: m?.id }],
    ...(m?.cartella ? [["copia", "Copia il percorso", "copia", { testo: m.cartella }]] : []),
    ...(m?.cartella && !m.remota ? [["apri", "Apri la cartella", "apri", { cartella: m.cartella }]] : []),
    ...(m?.git ? [
      ["worktree-nuovo", "Nuovo worktree", "worktree", { space: m.id, action: "new" }],
      ["worktree-apri", "Apri worktree", "worktree", { space: m.id, action: "open" }],
    ] : []),
    ...(m?.git === "linked" ? [["worktree-togli", "Rimuovi worktree", "worktree", { space: m.id, action: "remove" }]] : []),
    "-",
    ["chiudi", "Chiudi lo spazio", "space.close", { id: m?.id }],
  ];
}

// The menu popup's height: padding, title, the picker's row and its line, then 28 px per action
// and 9 per line, with room to spare (a clipped last row hid "Chiudi" on 13 December 2026).
export const altezzaMenu = (voci) => 10 + 24 + 28 + 9 + voci.reduce((h, v) => h + (v === "-" ? 9 : 28), 0) + 24;
