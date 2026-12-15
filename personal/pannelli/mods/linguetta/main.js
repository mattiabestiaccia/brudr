// linguetta: the pane's header of brudr-scorrimento, as Mattia chose it in Impeccable live
// (12 December 2026, vibe brudr-layout-rivalutare; built 15 December 2026, M121-S54):
//   { "pane": { "header": { "content": { "mod": "linguetta" }, "reveal": "over", "width": 120,
//                           "position": "bottom" } } }
// No bar: a small opaque rounded tab floating near the pane's bottom, centered, with the program's icon and a dot for
// the agent's status. Hovering it opens, above, a card with what brudr knows of the pane (name,
// status, machine, folder, branch) and the buttons the bar had (split, zoom, close).
// Context, quota, permissions and model are not here yet: agents tell brudr only their status.
// Props from the app: { pane, terminal }. Click: focus the pane.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, HoverCard } from "gpui-base";
import { panes, props, run, theme, home, shared, strips, keys, window } from "herdr";

const STATI = { working: "Al lavoro", blocked: "Aspetta te", done: "Ha finito", idle: "Fermo" };

function icona(p, lato, colore) {
  if (!p?.icon) return svg("mods/workspace-chrome/terminal.svg").size(lato).flex_none().text_color(colore);
  return p.tint ? svg(p.icon).size(lato).flex_none().text_color(colore) : image(p.icon).w(lato).h(lato).flex_none();
}

function breve(cwd) {
  if (!cwd) return "—";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

// The key that moves the focused column that way (pane.swap:left|right, which the scrolling
// layout reads as a move along the strip), written as the platform shows it; the arrow keys first.
export function tasto(elenco, verso, piattaforma) {
  const mac = piattaforma === "macos";
  const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+",
    left: "←", right: "→" };
  const tutti = (elenco ?? []).filter((k) => k.section === "global" && k.action === `pane.swap:${verso}`);
  const b = tutti.find((k) => k.keys.endsWith(`-${verso}`)) ?? tutti[0];
  return b ? b.keys.split("-").map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("") : null;
}

export default class Linguetta extends View {
  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  tasto(t, id, icon, etichetta, command, args) {
    return div().id(id).p(4).rounded(5).text_color(t.dim).tooltip(etichetta)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); run(command, args); })
      .child(svg(`mods/pane/${icon}.svg`).size(14));
  }

  render() {
    const t = theme();
    const p = this.me();
    if (!p) return div();
    const pane = p.pane;
    const nome = p.name || ((p.program?.agent || p.program?.shell) && p.program.name) || p.title || p.program?.name || "shell";
    const st = p.program?.agent ? (p.status ?? "idle") : null;
    const colore = { working: t.working, blocked: t.blocked, done: t.done }[st] ?? t.dim;
    const remota = typeof pane === "string" && pane.includes("/") ? pane.split("/")[0] : null;
    const macchina = shared("spazi.macchine")?.[remota ?? ""]?.nome ?? remota ?? "Questo computer";
    const riga = (id, etichetta, valore) => h_flex().id(id).min_h(22).px(6).gap(10).items_center()
      .child(div().w(64).flex_none().text_size(11).text_color(t.dim).child(etichetta))
      .child(div().flex_1().min_w(0).truncate().child(valore));
    const segno = st === "working"
      ? svg("mods/workspace-chrome/spinner.svg").size(10).flex_none().text_color(t.working).spin(900)
      : div().size(6).flex_none().rounded(3).bg(colore);
    const linguetta = h_flex().id(`linguetta-${pane}`).flex_none().h(22).px(12).gap(8).items_center()
      .rounded(7).bg(t.chrome).border(1).border_color(t.border).cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => run("pane.focus", { pane }))
      .child(icona(p.program, 13, st ? colore : t.muted))
      .when(Boolean(st), (el) => el.child(segno));
    const scheda = v_flex().id(`linguetta-scheda-${pane}`).min_w(220).max_w(380).p(6).gap(1).rounded(8)
      .bg(t.popover).border(1).border_color(t.border).text_size(12.5).text_color(t.foreground)
      .child(h_flex().px(6).pb(4).gap(8).items_center()
        .child(icona(p.program, 14, t.muted))
        .child(div().flex_1().min_w(0).truncate().font_medium().child(nome)))
      .when(Boolean(st), (el) => el.child(riga("l-stato", "Stato", STATI[st] ?? st)))
      .child(riga("l-macchina", "Macchina", macchina))
      .child(riga("l-cartella", "Cartella", breve(p.cwd)))
      .child(riga("l-ramo", "Ramo", p.branch ?? "—"))
      .child(h_flex().pt(4).px(2).gap(2).items_center()
        .child(this.tasto(t, `l-d-${pane}`, "split-down", "Dividi in basso", "pane.split", { direction: "down", pane }))
        .child(this.tasto(t, `l-z-${pane}`, p.zoomed ? "unzoom" : "zoom", p.zoomed ? "Riduci" : "Ingrandisci", "pane.zoom", { pane }))
        .child(div().flex_1())
        .child(this.tasto(t, `l-x-${pane}`, "close", "Chiudi", "pane.close", { pane })));
    // The arrows beside the tab move the column one place along its strip (M121, 15 December 2026).
    const ordine = (strips()?.strips ?? []).find((s) => s.tabs.includes(p.tab))?.tabs ?? [];
    const posto = ordine.indexOf(p.tab);
    const freccia = (verso, by, nome, puo) => { const k = tasto(keys(), verso, window()?.platform); const etichetta = k ? `${nome} (${k})` : nome; return div().id(`linguetta-${verso}-${pane}`).flex_none().h(22).w(20).flex().items_center().justify_center()
      .rounded(7).bg(t.chrome).border(1).border_color(t.border).text_color(puo ? t.muted : t.border)
      // At the strip's end the arrow is a ghost: faded as a whole, so the limit is plain (a theme color may carry its own alpha: nothing is appended to it).
      .when(!puo, (el) => el.opacity(0.3))
      .when(puo, (el) => el.cursor_pointer().tooltip(etichetta).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); run("strip.shift", { tab: p.tab, by }); }))
      .child(svg(`mods/workspace-chrome/chevron-${verso}.svg`).size(12).flex_none()); };
    return h_flex().id(`linguetta-fascia-${pane}`).size_full().gap(4).justify_center().items_center()
      .child(freccia("left", -1, "Sposta la colonna a sinistra", posto > 0))
      .child(HoverCard.new(`linguetta-carta-${pane}`).anchor("bottom_left").open_delay(200).close_delay(300)
        .trigger(linguetta).content(scheda))
      .child(freccia("right", 1, "Sposta la colonna a destra", posto >= 0 && posto < ordine.length - 1));
  }
}
