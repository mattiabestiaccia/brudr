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

// The key bound to an action (`tab.rename`), written as the app's palette key is ("Ctrl+Shift+W"),
// or null. A mod can't import another mod's files: the same lines are in pannelli/piede.js.
export function tastoDi(elenco, azione, piattaforma) {
  const mac = piattaforma === "macos";
  const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
  const b = (elenco ?? []).find((k) => k.section === "global" && k.action === azione);
  if (!b) return null;
  const parts = b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b.keys.split("-");
  return parts.map((x) => mod[x.toLowerCase()] ?? (x.length === 1 ? x.toUpperCase() : x[0].toUpperCase() + x.slice(1))).join("");
}

const W = "mods/workspace-chrome/", QUI = "mods/spazi/icone/";
const voce = (id, testo, comando, args, icona, altro = {}) => ({ id, testo, comando, args, icona, ...altro });

// The strips a tab can go to, as the menu's dots: each other strip with its color, then a new one.
// Empty when the layout has no strips.
export function pallini(tab, strisce) {
  return vociStriscia(tab, strisce).filter((v) => v[0] !== "nascondi")
    .map((v) => voce(v[0], v[1], v[2], v[3], null, { colore: (strisce?.strips ?? []).find((s) => s.id === v[3].id)?.color ?? null }));
}

// A menu of the sidebar (Mattia, 15 December 2026, M121): `icone` are the plain actions, drawn as
// bare icons two per row with name and key on hover; `strisce` the dots that move a tab to a strip;
// `voci` the rows below ("-": a line). A row with `gruppo` opens its children under it
// (`m.aperto` names the open one). m: { tipo: "spazio" | "scheda", id, space?, git?, cartella?,
// remota?, aperto? }; elenco: the new-tab choices the pannelli mod publishes.
export function menuDi(m, elenco = [], strisce = null) {
  const aspetto = voce("picker", "Icona e colore", "picker", {}, `${QUI}tavolozza.svg`);
  if (m?.tipo === "scheda") {
    const nascosta = !vociStriscia(m.id, strisce).some((v) => v[0] === "nascondi");
    return {
      icone: [
        voce("rinomina", "Rinomina", "tab.rename", { id: m.id }, `${W}square-pen.svg`), aspetto,
        ...(nascosta ? [] : [voce("nascondi", "Nascondi dalla striscia", "strip.hide", { tab: m.id }, `${QUI}occhio-no.svg`)]),
        voce("chiudi", "Chiudi la scheda", "tab.close", { id: m.id }, `${W}x.svg`, { rossa: true }),
      ],
      strisce: pallini(m.id, strisce), voci: [],
    };
  }
  const agenti = m?.remota ? [] : (Array.isArray(elenco) ? elenco : []).filter((x) => x && x.id && x.id !== "terminale" && typeof x.nome === "string");
  const qui = Boolean(m?.cartella) && !m.remota;
  const gruppo = (id, testo, icona, figli) => (figli.length
    ? [voce(id, testo, "gruppo", {}, icona, { gruppo: true, aperto: m?.aperto === id }), ...(m?.aperto === id ? figli.map((f) => ({ ...f, figlio: true })) : [])] : []);
  return {
    icone: [
      voce("rinomina", "Rinomina", "space.rename", { id: m?.id }, `${W}square-pen.svg`), aspetto,
      ...(m?.cartella ? [voce("copia", "Copia il percorso", "copia", { testo: m.cartella }, `${W}files.svg`)] : []),
      ...(qui ? [voce("apri", "Apri la cartella", "apri", { cartella: m.cartella }, `${W}folder.svg`)] : []),
      voce("chiudi", "Chiudi lo spazio", "space.close", { id: m?.id }, `${W}x.svg`, { rossa: true }),
    ],
    strisce: [],
    voci: [
      voce("terminale", "Nuovo terminale", "tab.new", { space: m?.id }, `${W}terminal.svg`),
      ...gruppo("agenti", "Nuovo agente", `${QUI}famiglia-agente.svg`, agenti.map((x) => voce(`agente-${x.id}`, x.nome, "scheda", { space: m?.id, scheda: x.id }, null))),
      ...gruppo("worktree", "Worktree", `${W}git-branch.svg`, m?.git ? [
        voce("worktree-nuovo", "Nuovo worktree", "worktree", { space: m.id, action: "new" }, null),
        voce("worktree-apri", "Apri worktree", "worktree", { space: m.id, action: "open" }, null),
        ...(m.git === "linked" ? [voce("worktree-togli", "Rimuovi worktree", "worktree", { space: m.id, action: "remove" }, null)] : []),
      ] : []),
      ...(qui ? ["-",
        voce("superfile", "Apri in Superfile", "pannello", { space: m.id, pannello: "files" }, `${W}files.svg`),
        voce("neovim", "Apri in Neovim", "pannello", { space: m.id, pannello: "neovim" }, `${W}file-text.svg`),
      ] : []),
    ],
  };
}

// The height of the popup that draws a menuDi: title, icon rows (two a row), dots, rows.
export const altezzaMenu = (menu, righe = 0) => 10 + 24 + Math.ceil(menu.icone.length / 2) * 36
  + (menu.strisce.length ? 9 + 30 : 0)
  + (menu.voci.length + righe ? 9 : 0) + menu.voci.reduce((h, v) => h + (v === "-" ? 9 : 28), 0) + 28 * righe + 8;
