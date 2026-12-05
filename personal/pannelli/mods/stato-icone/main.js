// stato-icone: the status of the brudr-verticale-2 layout, two icons at the bottom of the sidebar.
//
// It takes the place of the status bar (workspace-status), of the brand row's search and of the
// sidebar's footer (workspace-chrome: Settings, Add machine), which this layout leaves out; the
// shipped mods stay as they are (the app replaces them on start). Each icon opens a card while
// the pointer rests on it (gpui-base HoverCard; the card stays open while the pointer is on it):
// - the machine (monitor, or server for another machine): machine, folder and branch of the
//   focused pane (of the focused layout terminal block when one has the keyboard);
// - the gear: three buttons, Impostazioni (app.settings), Comandi (app.palette, with its key)
//   and Cerca (the picker: spaces, tabs and terminals, the brand row's search). A click on the
//   gear opens the settings, as the footer's Settings did; the accent dot says an update is ready.
// On the sidebar's rail (under 160 px, as workspace-chrome decides) the two icons are smaller.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, HoverCard } from "gpui-base";
import { spaces, panes, focused, theme, run, window, keys, layout, updates, exec, home } from "herdr";
import { tastoPalette, dove, breve } from "./dati.js";

const SIDEBAR = "sidebar", RAIL = 160;
const ICONA = (nome) => (nome.includes("/") ? nome : `mods/workspace-chrome/${nome}.svg`);

function trova(n, id) {
  if (n?.id === id) return n;
  for (const c of n?.children ?? []) {
    const f = trova(c, id);
    if (f) return f;
  }
  return null;
}

export default class StatoIcone extends View {
  init(_props, cx) {
    this.host = null;
    cx.spawn(async (cx) => {
      const r = await exec("uname", ["-n"], { timeout: 5000 }).catch(() => null);
      const nome = r?.code === 0 ? r.stdout.trim() : "";
      if (nome) {
        this.host = nome.split(".")[0];
        cx.notify();
      }
    });
  }

  render() {
    const t = theme();
    const binario = (trova(layout(), SIDEBAR)?.size?.px ?? Infinity) < RAIL;
    const lato = binario ? 20 : 28;
    const qui = dove(spaces(), panes(), focused());
    const tasto = tastoPalette(keys(), window()?.platform);
    const pronto = Boolean(updates()?.app?.ready);

    const pulsante = (id, icona, azione) => div().id(id).relative().size(lato).flex_none().flex().items_center().justify_center().rounded(binario ? 5 : 7)
      .text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .when(Boolean(azione), (el) => el.on_click(azione))
      .child(svg(ICONA(icona)).size(14).flex_none());
    const scheda = () => v_flex().id("scheda").min_w(200).max_w(360).p(6).gap(2).rounded(8).bg(t.popover).border(1).border_color(t.border)
      .text_size(12.5).text_color(t.foreground);
    const riga = (id, etichetta, valore) => h_flex().id(id).min_h(24).px(6).gap(10).items_center()
      .child(div().w(64).flex_none().text_size(11).text_color(t.dim).child(etichetta))
      .child(div().flex_1().min_w(0).truncate().child(valore));
    const voce = (id, icona, etichetta, azione, extra = null) => h_flex().id(id).h(28).px(8).gap(9).items_center().rounded(6)
      .text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click(azione)
      .child(svg(ICONA(icona)).size(14).flex_none())
      .child(div().flex_1().min_w(0).truncate().child(etichetta))
      .when(Boolean(extra), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(extra)));

    const macchina = qui.macchina ?? (this.host ? `Questo computer (${this.host})` : "Questo computer");
    const posto = HoverCard.new("stato-dove").anchor("bottom_left").open_delay(250).close_delay(300)
      .trigger(pulsante("stato-macchina", qui.macchina ? "server" : "monitor", null))
      .content(scheda()
        .child(riga("dove-macchina", "Macchina", macchina))
        .child(riga("dove-percorso", "Percorso", breve(qui.percorso, home()) ?? "—"))
        .child(riga("dove-ramo", "Ramo", qui.ramo ?? "—")));
    const comandi = HoverCard.new("stato-comandi").anchor("bottom_left").open_delay(250).close_delay(300)
      .trigger(pulsante("stato-impostazioni", "settings", () => run("app.settings"))
        .when(pronto, (el) => el.child(div().absolute().top(binario ? 2 : 5).right(binario ? 2 : 5).size(6).rounded_full().bg(t.accent))))
      .content(scheda()
        .child(voce("voce-impostazioni", "settings", "Impostazioni", () => run("app.settings")))
        .child(voce("voce-comandi", "mods/terminals-bar/command.svg", "Comandi", () => run("app.palette"), tasto))
        .child(voce("voce-cerca", "search", "Cerca", () => run("mod.open", { name: "picker" }))));

    return h_flex().size_full().min_w(0).bg(t.chrome).border_t(1).border_color(t.border).items_center()
      .when(binario, (el) => el.px(1).gap(1).justify_center())
      .when(!binario, (el) => el.px(8).gap(4))
      .child(posto)
      .child(comandi);
  }
}
