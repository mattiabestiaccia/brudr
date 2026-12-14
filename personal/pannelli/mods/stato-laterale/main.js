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

// As Herdr's workspace-status writes a shortcut (copied: mods cannot import each other).
function formatShortcut(keys, mac) {
  const labels = mac
    ? { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" }
    : { control: "Ctrl", alt: "Alt", shift: "⇧", platform: "Super", function: "Fn" };
  const modifier = new Map([
    ["ctrl", "control"], ["alt", "alt"], ["shift", "shift"], ["fn", "function"],
    ["cmd", "platform"], ["super", "platform"], ["win", "platform"],
    ["secondary", mac ? "platform" : "control"],
  ]);
  const keyLabels = new Map([...Object.entries(labels), ["escape", "Esc"], ["pageup", "Page Up"], ["pagedown", "Page Down"]]);
  const lowerAscii = text => text.replace(/[A-Z]/g, letter => letter.toLowerCase());

  return (keys ?? "").split(/\p{White_Space}+/u).filter(Boolean).map(stroke => {
    const parts = stroke.split("-");
    const held = new Set();
    let key;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const lower = lowerAscii(part);
      const mod = modifier.get(lower);
      if (mod) {
        held.add(mod);
      } else if (i === parts.length - 1) {
        if (/^[A-Z]$/.test(part)) held.add("shift");
        key = lower;
      } else if (parts[i + 1] === "" && stroke.endsWith("-")) {
        key = "-";
        break;
      } else if (parts[i + 1].length > 1 && parts[i + 1].startsWith(">")) {
        key = part;
        i++;
      } else {
        return stroke;
      }
    }
    // A modifier-only stroke presses the first held key in GPUI's priority order.
    if (key === undefined) {
      key = ["shift", "control", "alt", "platform", "function"].find(mod => held.has(mod));
      if (key === undefined) return stroke;
      held.delete(key);
    }
    const first = [...key][0] ?? "";
    const label = keyLabels.get(key) ?? first.toUpperCase() + key.slice(first.length);
    return [...Object.keys(labels).filter(mod => held.has(mod)).map(mod => labels[mod]), label].join(mac ? "" : " ");
  }).join(", ");
}

export default class StatoLaterale extends View {
  // The palette key as actually bound, not a hardcoded one (as in workspace-status).
  hint() {
    const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
    const key = formatShortcut(b?.keys, window()?.platform === "macos");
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
