// stato-verticale: the status bar of the brudr-verticale layout, as a column left of the tab bar.
//
// A copy of Herdr's `workspace-status` mod (defaults/mods/workspace-status, not changed: the
// app replaces its shipped mods on start), with the same data drawn top to bottom. Under SOGLIA
// px (its block, "barra-stato", is 40 px in the layout) it is a rail of icons, the agents'
// count and badges, with tooltips; dragged wider it shows the labels. It goes by its width,
// like the sidebar's rail.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, agents, theme, run, window, keys, layout } from "herdr";

const BARRA = "barra-stato", SOGLIA = 120;

function trova(n, id) {
  if (n?.id === id) return n;
  for (const c of n?.children ?? []) {
    const f = trova(c, id);
    if (f) return f;
  }
  return null;
}

export default class StatoVerticale extends View {
  // The palette key as actually bound, not a hardcoded one (as in workspace-status).
  hint() {
    const mac = window()?.platform === "macos";
    const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
    const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
    const parts = b && b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b?.keys.split("-");
    const key = parts && parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("");
    return key ? `${key}  commands` : "commands";
  }

  render() {
    const t = theme();
    const space = spaces().find((s) => s.active);
    const list = agents();
    const needs = list.filter((a) => a.status === "blocked").length;
    const larghezza = trova(layout(), BARRA)?.size?.px;
    const larga = typeof larghezza === "number" && larghezza >= SOGLIA;
    const icona = (nome) => svg(`mods/workspace-chrome/${nome}.svg`).size(larga ? 13 : 15).flex_none();
    const macchina = space?.machine ?? "This computer";
    const agenti = `${list.length} agents${needs > 0 ? ` · ${needs} needs you` : ""}`;
    const comandi = this.hint();
    // One entry: a centered icon with a tooltip on the rail, icon and label when wide.
    const voce = (id, segno, testo) => larga
      ? h_flex().id(id).w_full().px(12).gap(7).items_center().child(segno).child(div().flex_1().min_w(0).truncate().child(testo))
      : v_flex().id(id).w_full().items_center().gap(3).tooltip(testo).child(segno);
    const punto = div().size(6).rounded(3).flex_none().bg(t.dim);
    const agentiVoce = larga
      ? h_flex().id("stato-agenti").w_full().px(12).gap(7).items_center().child(punto)
        .child(div().flex_1().min_w(0).truncate().child(`${list.length} agents`))
      : v_flex().id("stato-agenti").w_full().items_center().gap(3).tooltip(agenti).child(punto).child(String(list.length));
    const bisogno = larga
      ? h_flex().id("stato-bisogno").w_full().px(12).text_color(t.blocked).child(div().flex_1().min_w(0).truncate().child(`${needs} needs you`))
      : h_flex().id("stato-bisogno").w_full().justify_center().text_color(t.blocked).font_semibold().tooltip(`${needs} needs you`).child(`!${needs}`);
    const palette = larga
      ? h_flex().id("palette").w_full().px(12).text_color(t.dim).cursor_pointer().on_click(() => run("app.palette"))
        .child(div().flex_1().min_w(0).truncate().child(comandi))
      : h_flex().id("palette").w_full().justify_center().text_color(t.dim).cursor_pointer().tooltip(comandi).on_click(() => run("app.palette"))
        .child(svg("mods/terminals-bar/command.svg").size(15));
    return v_flex().size_full().min_w(0).min_h(0).py(12).gap(14).bg(t.chrome).text_size(11.8).text_color(t.muted)
      .child(voce("stato-macchina", icona(space?.machine ? "server" : "monitor"), macchina))
      .when(Boolean(space?.branch), (el) => el.child(voce("stato-ramo", icona("branch"), space.branch)))
      .child(agentiVoce)
      .when(needs > 0, (el) => el.child(bisogno))
      .child(div().flex_1())
      .child(palette);
  }
}
