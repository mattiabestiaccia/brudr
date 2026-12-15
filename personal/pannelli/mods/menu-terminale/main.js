// menu-terminale: the right-click menu inside a terminal, in the style of the sidebar's menus
// (Mattia, 15 December 2026, M121): bare icons two per row, name and key on hover, then the one
// row that needs its words. The layout names it at its root ("terminal_menu"); brudr opens it as
// a popup with props { tab: "pane", target: { pane, terminal }, overlay }.
// voci() has no herdr imports in its body: the tests call it with plain data.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, closeOverlay, theme, keys, window, terminals, panes, strips } from "herdr";

const W = "mods/workspace-chrome/", P = "mods/pane/";

// The key bound to an action ("pane.split:down"), written "Ctrl+Shift+E", or null.
export function tastoDi(elenco, azione, piattaforma) {
  const mac = piattaforma === "macos";
  const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
  const b = (elenco ?? []).find((k) => k.section === "global" && k.action === azione) ?? (elenco ?? []).find((k) => k.section === "terminal" && k.action === azione);
  if (!b) return null;
  const parts = b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b.keys.split("-");
  return parts.map((x) => mod[x.toLowerCase()] ?? (x.length === 1 ? x.toUpperCase() : x[0].toUpperCase() + x.slice(1))).join("");
}

// The menu of a pane. `pane`: its record from panes() (null: a terminal shown outside a tab, which
// has nothing to split, zoom or close); `term`: its terminal's record; `inStriscia`: its tab is in
// a strip. Each icon: { id, testo, icona, tasto (the action keys.json names), comandi: [[name, args]] }.
export function voci(target, pane, term, inStriscia) {
  const fuoco = pane ? [["pane.focus", { pane: pane.pane }]] : [];
  const v = (id, testo, icona, tasto, comandi, altro = {}) => ({ id, testo, icona, tasto, comandi, ...altro });
  const alProgramma = term?.labels?.["herdr.right-click"] === "program";
  return {
    icone: [
      // Copy, paste and search act on the focused terminal: the pane takes the focus first.
      v("copia", "Copia la selezione", `${W}files.svg`, "terminal.copy", [...fuoco, ["terminal.copy", {}]]),
      v("incolla", "Incolla", `${W}file-text.svg`, "terminal.paste", [...fuoco, ["terminal.paste", {}]]),
      v("cerca", "Cerca nel terminale", `${W}search.svg`, "terminal.search", [...fuoco, ["terminal.search", {}]]),
      ...(pane ? [
        v("rinomina", "Rinomina", `${W}square-pen.svg`, "pane.rename", [["pane.rename", { pane: pane.pane }]]),
        v("ingrandisci", "Ingrandisci o riduci", `${P}zoom.svg`, "pane.zoom", [["pane.zoom", { pane: pane.pane }]]),
        v("basso", "Dividi in basso", `${P}split-down.svg`, "pane.split:down", [["pane.split", { direction: "down", pane: pane.pane }]]),
        v("destra", "Nuovo terminale a destra", `${P}split-right.svg`, "pane.split:right", [["pane.split", { direction: "right", pane: pane.pane }]]),
        ...(inStriscia ? [v("nascondi", "Nascondi dalla striscia", "mods/menu-terminale/occhio-no.svg", "strip.hide", [["strip.hide", { tab: pane.tab }]])] : []),
        v("chiudi", "Chiudi", `${W}x.svg`, "pane.close", [["pane.close", { pane: pane.pane }]], { rossa: true }),
      ] : []),
    ],
    // Once right-clicks go to the program, Shift+right-click still opens this menu.
    riga: term ? (alProgramma
      ? { id: "destro", testo: "Tasto destro: a questo menu", comandi: [["terminal.right_click", { terminal: term.address, to: "menu" }]] }
      : { id: "destro", testo: "Tasto destro: al programma", comandi: [["terminal.right_click", { terminal: term.address, to: "program" }]] }) : null,
  };
}

export default class MenuTerminale extends View {
  render() {
    const t = theme();
    const p = props() ?? {};
    const tg = p.target ?? {};
    const pane = panes().find((x) => x.pane === tg.pane) ?? null;
    const term = terminals().find((x) => x.address === tg.terminal) ?? null;
    const inStriscia = Boolean(pane) && (strips()?.strips ?? []).some((s) => s.tabs.includes(pane.tab));
    const menu = voci(tg, pane, term, inStriscia);
    const elenco = keys(), piattaforma = window()?.platform;
    const fai = (v) => () => {
      closeOverlay(p.overlay);
      for (const [nome, argomenti] of v.comandi) run(nome, argomenti);
    };
    const cella = (v) => div().id(`mt-${v.id}`).h(32).flex_1().flex().items_center().justify_center().rounded(6).bg(t.raised)
      .cursor_pointer().hover((x) => x.bg(t.hover))
      .tooltip([v.testo, tastoDi(elenco, v.tasto, piattaforma)].filter(Boolean).join("  ·  "))
      .on_click(fai(v))
      .child(svg(v.icona).size(15).flex_none().text_color(v.rossa ? (t.ansi1 ?? t.foreground) : t.foreground));
    const righe = [];
    for (let i = 0; i < menu.icone.length; i += 2) righe.push(h_flex().h(32).gap(4).children(menu.icone.slice(i, i + 2).map(cella)));
    return v_flex().id("menu-terminale").w_full().p(5).bg(t.popover).text_size(12.5)
      .child(v_flex().gap(4).px(3).children(righe))
      .when(Boolean(menu.riga), (el) => el
        .child(div().h(1).mx(4).my(4).bg(t.border))
        .child(h_flex().id(`mt-${menu.riga.id}`).h(28).px(8).gap(8).items_center().rounded(6).text_color(t.foreground)
          .cursor_pointer().hover((x) => x.bg(t.hover)).on_click(fai(menu.riga))
          .child(svg(`${W}terminal.svg`).size(13).flex_none().text_color(t.muted))
          .child(div().flex_1().min_w(0).truncate().child(menu.riga.testo))));
  }
}
