---
type: personal-build
title: brudr su Linux e Omarchy (Hyprland)
status: ready
updated: 2026-12-07
description: Build personale, installazione XDG, trasparenza nativa con blur Hyprland, scorciatoie Linux, pannelli adattati e procedura di ripristino.
---

# brudr su Omarchy (Linux / Hyprland)

Questa guida descrive come compilare, installare, configurare, provare e ripristinare **brudr** su Linux con Omarchy e Hyprland, mantenendo separata e intatta un'eventuale installazione ufficiale di Herdr e il core `herdr-core` (`hc`) già attivo.

## 1. Compilazione di rilascio

Prerequisiti verificati su Arch / Omarchy:
- Rust `1.95.0` (`rustup toolchain install 1.95.0`)
- Zig `0.16.0` tramite Mise (`mise install zig@0.16.0`) per il backend `ghostty-sys`
- `hc` (`herdr-core >= 0.1.11`, generazione API `1`) in `~/.local/bin/hc` o nel `PATH`

Compilazione con flag personale (`HERDR_PERSONAL=1`, che mantiene il controllo aggiornamenti del core senza mai auto-sostituire il binario personale):

```sh
HERDR_PERSONAL=1 RUSTUP_TOOLCHAIN=1.95.0 mise exec zig@0.16.0 -- cargo build --release --locked
```

## 2. Installazione e launcher XDG

Lo script `personal/transparency/install-personal` supporta sia macOS sia Linux e verifica prima la compatibilità di `hc` senza sovrascrivere il core né Herdr ufficiale:

```sh
# Installa usando il binario già compilato (oppure compila automaticamente senza --from)
personal/transparency/install-personal --from target/release/herdr-app

# Installa i programmi dei pannelli, le mod, i layout e le chiavi Linux nella home XDG di brudr
personal/transparency/install-personal --help >/dev/null 2>&1 || true
personal/pannelli/installa-pannelli
```

Percorsi installati:
- `~/.local/share/brudr/` — binario `herdr-app`, wrapper, icona `brudr.svg` e `VERSION` (senza `herdr-app.svg` per impedire auto-aggiornamenti upstream).
- `~/.local/bin/brudr` — comando CLI e launcher che imposta `HERDR_APP_ID=brudr` e `HERDR_APP_HOME=${XDG_CONFIG_HOME:-~/.config}/brudr` (rispettando un eventuale `HERDR_APP_HOME` esplicito passato dall'ambiente per i profili di prova).
- `${XDG_DATA_HOME:-~/.local/share}/applications/brudr.desktop` — voce **brudr** per il launcher grafico con `StartupWMClass=brudr` e `Icon=brudr`.
- `${XDG_CONFIG_HOME:-~/.config}/brudr/` — `settings.json`, `keys.json`, `mods/`, `layouts/herdr-transparent.json`, `layouts/brudr-pannelli.json`, `layouts/brudr-verticale.json` (la barra delle schede come colonna a sinistra, lo stato nella barra laterale sopra Settings, vedi `personal/pannelli/README.md`) e `data/pannelli/tasti/`.
- `${XDG_CONFIG_HOME:-~/.config}/brudr-pannelli/` — `bin/nvim` (collegamento a `~/.local/bin/brudr-pannello` per il Neovim senza tracce) e `tmp/` (`0700`).

## 3. Regola Hyprland per trasparenza, blur e appunti

Su Linux `brudr` usa la composizione nativa Wayland/X11 della superficie (`background_mode`: `transparent` o `blurred`, `workspace_opacity`: `0..1`): solo il fondo del workspace è semitrasparente, mentre testo, sfondi espliciti delle celle TUI (es. `htop`/`btop`), barra laterale, barra delle schede e pannelli restano nitidi e coprenti (`1.0`).

In Omarchy (configurazione Lua in `~/.config/hypr/`), creare `~/.config/hypr/brudr.lua` e richiamarlo in `~/.config/hypr/hyprland.lua` dopo `require("default.hypr.toggles")`:

```lua
-- ~/.config/hypr/brudr.lua
require("default.hypr.glass")()

o.window("^brudr$", {
  tag = "+terminal",
  opacity = "1.0 override 1.0 override",
  no_blur = false,
})
```

- `opacity = "1.0 override 1.0 override"` impedisce al compositor di sbiadire testo e barre.
- `require("default.hypr.glass")()` e `no_blur = false` attivano la sfocatura del desktop dietro i pixel semitrasparenti del workspace.
- `tag = "+terminal"` fa sì che le scorciatoie universali `Super+C` e `Super+V` di Omarchy inviino `Ctrl+Shift+C` (`terminal.copy`) e `Ctrl+Shift+V` (`terminal.paste`) a `brudr`.

### 3.1 Blocco web: Chromium sopra il blocco

Su Linux un blocco `web` del layout (il pannello **Browser**, la vista `revisioni-web`) è una finestra Chromium che l'aiutante `~/.local/bin/brudr-web` (installato da `installa-pannelli`) tiene sopra il rettangolo del blocco con Hyprland. brudr gli scrive dove sta il blocco; l'aiutante apre Chromium, lo rende mobile e senza bordo, lo piazza sopra il blocco e segue brudr quando la finestra si sposta o cambia workspace. Quando il blocco non si vede, Chromium va nel workspace speciale `special:brudr-web`; quando brudr chiude il layout o esce, Chromium si chiude.

- **Profilo proprio**: un profilo Chromium per ogni home di brudr, in `${XDG_STATE_HOME:-~/.local/state}/brudr/browser/<id>`. Cookie, cronologia e segnalibri non sono quelli del Chromium di tutti i giorni.
- **Requisiti**: Hyprland 0.56 (dispatcher `hl.dsp...`), `chromium` (oppure il programma in `BRUDR_WEB_CHROMIUM`), `brudr-web` in `~/.local/bin` o nel `PATH` (oppure il percorso in `BRUDR_WEB`). Senza uno di questi il blocco scrive che cosa manca, e il pulsante **Browser** apre la finestra affiancata di `brudr-pannello browser`. `brudr-web --controlla` dice se è tutto pronto.
- **Fuoco**: quando Chromium ha il fuoco, i tasti vanno a Chromium, anche le scorciatoie di brudr; quelle di Hyprland funzionano. Per tornare a brudr: un clic su brudr.
- **Limiti**: durante un ridimensionamento Chromium segue con un piccolo ritardo; con brudr a schermo intero il comportamento non è ancora provato.

L'aiutante dà le proprietà senza bordo a ogni finestra che apre. La regola qui sotto è facoltativa: evita che Chromium compaia per un attimo affiancato prima di diventare mobile. Vale solo se `hyprctl clients` mostra la classe `brudr-web` per quella finestra (l'aiutante avvia Chromium con `--class=brudr-web`). Va aggiunta a mano in `~/.config/hypr/brudr.lua`:

```lua
-- Chromium of brudr's web blocks (brudr-web places it over the block)
o.window("^brudr-web$", {
  float = true,
  border_size = 0,
  rounding = 0,
  no_shadow = true,
  no_blur = true,
  no_anim = true,
})
```

Dopo ogni modifica ricaricare e verificare l'assenza di errori:

```sh
hyprctl reload && hyprctl configerrors
```

## 4. Scorciatoie e scheda locale a tre pannelli

- `personal/pannelli/keys.linux.json` evita tutti gli accordi `Super` riservati a Hyprland e gli accordi `Alt+j/k` e `Alt+Shift+l` in conflitto con LazyVim e Omarchy.
- **Nuova scheda locale a tre pannelli** (`12,5%` lato sinistro, `75%` centro con fuoco, `12,5%` lato destro): menu **+** (`nuova-scheda`) oppure `Ctrl+Shift+T` / `Ctrl+Alt+C`. Su Linux i pannelli laterali eseguono `drift --scene rain --duration 0` se `drift` è installato e aprono sempre la shell di login dell'utente (`exec "${SHELL:-/bin/sh}" -l`) senza errori se `drift` manca; negli spazi remoti restano il menu e la scheda standard di Herdr.
- **Cambio layout**: `Ctrl+Shift+L` (`brudr pannelli`, `brudr verticale` e gli altri layout installati).
- **Ridimensionamento rapido pane**: `Ctrl+Alt+=` (`60%`) e `Ctrl+Alt+0` (`75%`), oltre a `brudr do pane.resize '{"width":0.6}'`.
- **Navigazione e scambio pane**: `Ctrl+Alt+h/j/k/l` (o frecce) e `Ctrl+Alt+Shift+h/j/k/l`.

## 5. Stato dei pannelli su Linux e limiti noti

| Pannello | Stato su Linux / Omarchy | Note / Limite di migrazione |
| --- | --- | --- |
| **Neovim** | Attivo | `nvim` privato senza swap, undo, shada né backup in `TMPDIR` `0700`. |
| **Hunk** | Attivo | `hunk diff --watch` (anche via Mise shims), segue la cartella dello spazio attivo. |
| **Tasti** | Attivo | `brudr-tasti` indicizza anche le scorciatoie globali di Hyprland (`~/.config/hypr/*.lua` e `omarchy-menu-keybindings --print`) e segnala i conflitti con `fzf` e `bat`. |
| **Private** | Attivo (con fallback) | Usa `fish --private` se installato; finché `fish` non è installato ripiega su `${SHELL:-/bin/bash} --norc --noprofile` senza cronologia e con `nvim` privato primo nel `PATH`. |
| **Browser** | Attivo via Hyprland | Il pulsante **Browser** mostra il blocco web: Chromium sopra il blocco, con un profilo proprio (vedi §3.1). Senza `brudr-web`, Chromium o Hyprland apre e commuta una finestra browser affiancata (`tag: brudr-browser` / `special:brudr-browser`). |
| **Superfile** | Adattato (XDG + `spf-apri`) | Configurazione XDG (`~/.config/superfile`) e apertura Linux (`obsidian`, `zeditor`/`zed`, `xdg-open`, `foot`) pronte; richiede l'installazione di `superfile` (`spf`) e `nushell` (`nu`) per la vista tabellare. |
| **Revisioni** | Adattato (`grim` + `slurp`) | UI, `xdg-open` e cattura area (`slurp` + `grim`) pronte; richiede la migrazione degli eseguibili del servizio `pr-revisione-ai` e `pr-revisione-clic` in `~/.local/bin`. «Lavish» e i rimandi alla pagina Lavish (figure, diff lunghi) la aprono nel blocco web `revisioni-web`. |
| **Quota** | In attesa strumento | Il wrapper è pronto, ma gli eseguibili `quota-brs` / `quota-axi` non sono ancora installati sulla macchina Linux. |

## 6. Prove automatiche e prova su profilo isolato

```sh
# Suite delle mod, dei pannelli, delle chiavi Linux e dell'installer
node --test personal/pannelli/test_schede.mjs personal/pannelli/test_pallino.mjs personal/pannelli/test_revisioni.mjs
python3 -B personal/pannelli/test_pannelli.py
python3 -B personal/pannelli/test_brudr_web.py
python3 -B personal/pannelli/test_spf_apri.py
python3 -B personal/pannelli/test_tasti.py
python3 -B personal/pannelli/test_keys_linux.py
python3 -B personal/transparency/test_install_linux.py
python3 -B personal/transparency/test_prototype.py

# Controllo caricamento mod nel motore GPUI/QuickJS
WAYLAND_DISPLAY= DISPLAY= XDG_RUNTIME_DIR=/tmp HERDR_APP_HOME=/tmp/brudr-check \
  target/release/herdr-app check personal/pannelli/mods/pannelli

# Avvio isolato su un profilo di prova senza toccare la home principale
personal/pannelli/installa-pannelli --home ~/.config/brudr-prova
HERDR_APP_HOME=~/.config/brudr-prova brudr
# poi Ctrl+Shift+L fino a «brudr verticale»
```

## 7. Ripristino dell'installazione precedente

Ogni esecuzione di `personal/transparency/install-personal` conserva l'installazione precedente in `${XDG_DATA_HOME:-~/.local/share}/brudr.prev`. Per tornare immediatamente alla build precedente (e viceversa):

```sh
personal/transparency/install-personal --rollback
```

Per rimuovere del tutto la regola Hyprland o ripristinare il file precedente: rimuovere `require("hypr.brudr")` da `~/.config/hypr/hyprland.lua` (oppure ripristinare il backup `hyprland.lua.bak.*`) ed eseguire `hyprctl reload && hyprctl configerrors`.
