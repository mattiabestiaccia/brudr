// stato-laterale: the status bar of the brudr-verticale layout, inside the sidebar.
//
// A copy of Herdr's `workspace-status` mod (defaults/mods/workspace-status, not changed: the
// app replaces its shipped mods on start), drawn as rows in the style of the sidebar's footer
// (the shipped workspace-chrome mod with props.footer, Settings and Add machine), in its own
// block just above that footer: machine, branch, agents, and the command palette. On the
// sidebar's rail (under 160 px, as workspace-chrome decides) the rows are icons with tooltips.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, agents, theme, run, window, keys, layout } from "herdr";

// The sidebar's rail goes by its width (workspace-chrome's narrow()).
const SIDEBAR = "sidebar", RAIL = 160;

function trova(n, id) {
  if (n?.id === id) return n;
  for (const c of n?.children ?? []) {
    const f = trova(c, id);
    if (f) return f;
  }
  return null;
}

export default class StatoLaterale extends View {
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
    const collapsed = (trova(layout(), SIDEBAR)?.size?.px ?? Infinity) < RAIL;
    const hint = this.hint();
    const tasto = hint.endsWith("  commands") ? hint.slice(0, -"  commands".length) : null;
    const icona = (nome) => svg(nome.includes("/") ? nome : `mods/workspace-chrome/${nome}.svg`).size(14).flex_none();
    // One row, as the footer draws Settings: icon and label; on the rail the icon, label in the tooltip.
    const row = (id, segno, label, extra = null) => h_flex().id(id).h(28).flex_none().px(8).gap(9).items_center().rounded(8)
      .when(collapsed, (el) => el.relative().w(32).px(0).justify_center().tooltip(label))
      .child(segno)
      .when(!collapsed, (el) => el.child(div().flex_1().min_w(0).truncate().child(label)).when(Boolean(extra), (el) => el.child(extra)));
    const punto = h_flex().size(14).flex_none().items_center().justify_center().child(div().size(6).rounded(3).bg(needs > 0 ? t.blocked : t.dim));
    const agenti = `${list.length} agents${needs > 0 ? ` · ${needs} needs you` : ""}`;
    return v_flex().size_full().min_h(0).bg(t.chrome).border_t(1).border_color(t.border).px(8).pt(4).pb(4).text_size(13).text_color(t.muted)
      .when(collapsed, (el) => el.px(0).items_center())
      .child(row("stato-macchina", icona(space?.machine ? "server" : "monitor"), space?.machine ?? "This computer"))
      .when(Boolean(space?.branch), (el) => el.child(row("stato-ramo", icona("branch"), space.branch)))
      .child(row("stato-agenti", punto, agenti, null).when(needs > 0 && !collapsed, (el) => el.text_color(t.blocked)))
      .child(row("palette", icona("mods/terminals-bar/command.svg"), collapsed ? hint : "Commands",
        tasto ? div().flex_none().text_size(11.5).text_color(t.dim).child(tasto) : null)
        .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => run("app.palette")));
  }
}
