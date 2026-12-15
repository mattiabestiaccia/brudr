//! Personal brudr: the scrolling strip.
//!
//! A layout's tab block with `"columns"` shows a strip instead of one tab: every
//! tab of every space and machine is a column of a fixed share of the tab area,
//! side by side, and the strip scrolls sideways and follows the focused tab. One
//! column alone sits in the middle. A tab is meant to hold one terminal; one
//! split downwards stacks its panes inside its column. The model is unchanged:
//! tabs stay in their spaces, the strip is only the order they are drawn in, so
//! the same tabs under a layout without `"columns"` show one at a time as before.
//! A column's width is the layout's share, or the wide share for the column
//! `pane.resize {width}` widened.

use super::*;
use crate::layout::TabColumns;

/// The colors that tell strips apart, here and in the sidebar (a strip has one
/// by its number; after the last they start again).
pub(super) const COLORS: [u32; 10] = [0x4fc3f7, 0xffb74d, 0x81c784, 0xf06292, 0xba68c8, 0xfff176, 0x4db6ac, 0xe57373, 0x9fa8da, 0xa1887f];


/// The strips: each holds tabs in order, one is on screen. A tab is in one
/// strip or in none (hidden: its terminals run, nothing draws them). Kept in
/// `strips.json` beside the view.
#[derive(Default)]
pub(super) struct State {
    strips: HashMap<String, Strip>,
    /// The strips' ids, in the order they were made.
    list: Vec<String>,
    /// The strip on screen.
    current: String,
    /// The tabs placed once: one of these in no strip is hidden, not new.
    known: HashSet<String>,
    /// The tabs there were this run: only these leave when they are gone
    /// (a tab of a machine that hasn't loaded yet keeps its place).
    seen: HashSet<String>,
    /// The focused tab when the person left it out of the strip on screen
    /// (hid it, or opened an empty strip): the strip doesn't take it back.
    blank: Option<String>,
    /// The number the next strip gets.
    next: u64,
}

#[derive(Default)]
struct Strip {
    name: String,
    color: usize,
    /// The tabs of the strip, left to right.
    order: Vec<String>,
    offset: f32,
    focus: Option<String>,
    columns: usize,
    viewport: f32,
    /// The widened column and its share of the tab area.
    wide: Option<(String, f32)>,
    /// The tab whose column the next frame puts at the area's left edge.
    aim: Option<String>,
    /// How far the strip can scroll, as the last frame measured it.
    max: f32,
    /// The hand's speed (pixels a second) and when it was last measured.
    velocity: f32,
    moved: Option<Instant>,
    /// The coast after a swipe: counts up, so an older coast stops itself.
    coast: u64,
    coasting: bool,
    /// Where the strip is drawn while it glides to `offset` after the focus (or
    /// a shift) moved it; None: at `offset`. A hand on the strip ends the glide.
    shown: Option<f32>,
    eased: Option<Instant>,
    /// A loop is redrawing the glide.
    gliding: bool,
}

/// A swipe keeps the strip moving after the fingers leave: the speed decays
/// with this time constant, and a coast starts and stops at these speeds.
const COAST_TAU: f32 = 0.325;
/// The glide to the focused column: how fast the drawn strip closes on its offset.
const GLIDE_TAU: f32 = 0.085;
/// The map's pill: as tall as the panes' linguetta and on its line.
const MAP_PILL: f32 = 22.0;
const MAP_LIFT: f32 = 5.0;
const COAST_START: f32 = 60.0;
const COAST_STOP: f32 = 15.0;
const COAST_MAX: f32 = 8000.0;
/// A swipe that stopped this long before the fingers left does not coast.
const COAST_STALE: Duration = Duration::from_millis(100);

impl State {
    /// The strips as `strips.json` holds them; none, or a broken file: one empty strip.
    pub(super) fn load(text: Option<String>) -> Self {
        let mut state = Self::default();
        let saved: Value = text.and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null);
        let words = |v: &Value| v.as_array().into_iter().flatten().filter_map(Value::as_str).map(str::to_owned).collect::<Vec<_>>();
        for strip in saved["strips"].as_array().into_iter().flatten() {
            let Some(id) = strip["id"].as_str().filter(|id| !state.strips.contains_key(*id)) else { continue };
            let color = strip["color"].as_u64().unwrap_or(0) as usize % COLORS.len();
            state.strips.insert(id.to_owned(), Strip { name: strip["name"].as_str().unwrap_or_default().to_owned(), color, order: words(&strip["tabs"]), ..Default::default() });
            state.list.push(id.to_owned());
        }
        state.known = words(&saved["known"]).into_iter().collect();
        state.next = saved["next"].as_u64().unwrap_or(0);
        state.current = saved["current"].as_str().unwrap_or_default().to_owned();
        state.ensure();
        state
    }

    /// What `strips.json` holds.
    pub(super) fn text(&self) -> String {
        let mut known: Vec<&String> = self.known.iter().collect();
        known.sort();
        let strips: Vec<Value> = self.list.iter().filter_map(|id| Some((id, self.strips.get(id)?)))
            .map(|(id, s)| json!({ "id": id, "name": s.name, "color": s.color, "tabs": s.order }))
            .collect();
        serde_json::to_string_pretty(&json!({ "current": self.current, "next": self.next, "strips": strips, "known": known })).unwrap_or_default() + "\n"
    }

    /// What mods read: each strip with its color and the tabs it shows (`live` ones).
    pub(super) fn json(&self, live: &dyn Fn(&str) -> bool) -> Value {
        let strips: Vec<Value> = self.list.iter().filter_map(|id| Some((id, self.strips.get(id)?)))
            .map(|(id, s)| json!({
                "id": id, "name": s.name, "color": format!("#{:06x}", COLORS[s.color % COLORS.len()]), "current": *id == self.current,
                "tabs": s.order.iter().filter(|t| live(t)).collect::<Vec<_>>(),
            }))
            .collect();
        json!({ "current": self.current, "strips": strips })
    }

    /// There is always a strip, and the one on screen is one of them.
    fn ensure(&mut self) {
        if self.list.is_empty() {
            self.make();
        }
        if !self.list.contains(&self.current) {
            self.current = self.list[0].clone();
        }
    }

    /// A new empty strip, with the first color no strip has.
    fn make(&mut self) -> String {
        let id = loop {
            self.next += 1;
            let id = format!("k{}", self.next);
            if !self.strips.contains_key(&id) {
                break id;
            }
        };
        let color = (0..COLORS.len()).find(|c| !self.strips.values().any(|s| s.color == *c)).unwrap_or(self.next as usize % COLORS.len());
        self.strips.insert(id.clone(), Strip { name: format!("Strip {}", self.next), color, ..Default::default() });
        self.list.push(id.clone());
        id
    }

    pub(super) fn current(&self) -> &str {
        &self.current
    }

    fn color(&self) -> u32 {
        COLORS[self.strips.get(&self.current).map_or(0, |s| s.color) % COLORS.len()]
    }

    /// The strip a tab is in; None for a hidden one.
    fn strip_of(&self, tab: &str) -> Option<&str> {
        self.list.iter().find(|id| self.strips.get(*id).is_some_and(|s| s.order.iter().any(|t| t == tab))).map(String::as_str)
    }

    /// Brings the strips up to the tabs there are (`live`, as the sidebar
    /// lists them) and to the focused one (`active`): tabs gone this run
    /// leave, a new tab joins the strip on screen, and the strip on screen is
    /// the focused tab's (a hidden one comes back into it).
    fn arrange(&mut self, live: &[&str], active: Option<&str>) {
        self.place_all(live, active);
        // A strip left with no tab is gone, unless it is the one on screen.
        let empty: Vec<String> = self.list.iter().filter(|id| **id != self.current && self.strips.get(*id).is_none_or(|s| s.order.is_empty())).cloned().collect();
        for id in &empty {
            self.strips.remove(id);
            self.list.retain(|s| s != id);
        }
    }

    fn place_all(&mut self, live: &[&str], active: Option<&str>) {
        self.ensure();
        let gone: Vec<String> = self.seen.iter().filter(|id| !live.contains(&id.as_str())).cloned().collect();
        for id in &gone {
            self.seen.remove(id);
            self.known.remove(id);
            for strip in self.strips.values_mut() {
                strip.order.retain(|t| t != id);
            }
        }
        self.seen.extend(live.iter().map(|id| (*id).to_owned()));
        let new: Vec<&str> = live.iter().copied().filter(|id| !self.known.contains(*id)).collect();
        self.place(&new);
        if self.blank.as_deref() == active {
            return;
        }
        self.blank = None;
        let Some(active) = active.filter(|a| live.contains(a)) else { return };
        match self.strip_of(active).map(str::to_owned) {
            Some(strip) => self.current = strip,
            None => self.place(&[active]),
        }
    }

    /// Puts tabs in the strip on screen: right after the tab it followed
    /// last, or at the end when there is none.
    fn place(&mut self, tabs: &[&str]) {
        self.known.extend(tabs.iter().map(|id| (*id).to_owned()));
        let Some(strip) = self.strips.get_mut(&self.current) else { return };
        let mut at = strip.focus.as_ref().and_then(|f| strip.order.iter().position(|id| id == f)).map(|i| i + 1);
        for id in tabs {
            if strip.order.iter().any(|o| o == id) {
                continue;
            }
            let i = at.unwrap_or(strip.order.len()).min(strip.order.len());
            strip.order.insert(i, (*id).to_owned());
            at = at.map(|_| i + 1);
        }
    }

    fn order(&self, strip: &str) -> &[String] {
        self.strips.get(strip).map_or(&[], |s| s.order.as_slice())
    }

    /// A new strip on screen, empty: the focused tab (`active`) stays where it is.
    pub(super) fn add(&mut self, active: Option<String>) -> String {
        let id = self.make();
        self.current = id.clone();
        self.blank = active;
        id
    }

    /// Puts a strip on screen. The tabs to focus there, best first (the one it
    /// followed last, then the others); None when there is no such strip.
    pub(super) fn select(&mut self, id: &str, active: Option<String>) -> Option<Vec<String>> {
        let strip = self.strips.get(id)?;
        let mut tabs: Vec<String> = strip.focus.iter().filter(|f| strip.order.contains(f)).cloned().collect();
        tabs.extend(strip.order.iter().filter(|t| Some(*t) != strip.focus.as_ref()).cloned());
        self.current = id.to_owned();
        self.blank = active;
        Some(tabs)
    }

    /// Closes a strip: its tabs are hidden, their terminals run on. The last
    /// strip can't be closed. The tabs to focus, as `select` gives them, when
    /// the strip on screen changed.
    pub(super) fn close(&mut self, id: &str, active: Option<String>) -> Option<Vec<String>> {
        if self.list.len() < 2 || !self.strips.contains_key(id) {
            return None;
        }
        self.strips.remove(id);
        self.list.retain(|s| s != id);
        if self.current != id {
            return Some(Vec::new());
        }
        let next = self.list[0].clone();
        self.select(&next, active)
    }

    /// Takes a tab out of its strip. The tabs beside it, the right one first,
    /// for the focus to go to; None when no strip holds the tab.
    pub(super) fn hide(&mut self, tab: &str) -> Option<Vec<String>> {
        let id = self.strip_of(tab)?.to_owned();
        let strip = self.strips.get_mut(&id)?;
        let i = strip.order.iter().position(|t| t == tab)?;
        strip.order.remove(i);
        let mut beside: Vec<String> = strip.order[i..].to_vec();
        beside.extend(strip.order[..i].iter().rev().cloned());
        Some(beside)
    }

    /// Moves a tab `by` columns along its strip (negative: to the left), as
    /// far as the strip goes. Only the tabs that have a column count (`live`):
    /// the kept place of a tab not loaded yet is stepped over. False when the
    /// tab is in no strip or doesn't move.
    pub(super) fn shift(&mut self, tab: &str, by: i64, live: &dyn Fn(&str) -> bool) -> bool {
        let Some(id) = self.strip_of(tab).map(str::to_owned) else { return false };
        let Some(strip) = self.strips.get_mut(&id) else { return false };
        let Some(mut i) = strip.order.iter().position(|t| t == tab) else { return false };
        let mut moved = false;
        for _ in 0..by.unsigned_abs() {
            let next = if by < 0 {
                strip.order[..i].iter().rposition(|t| live(t))
            } else {
                strip.order[i + 1..].iter().position(|t| live(t)).map(|n| i + 1 + n)
            };
            let Some(to) = next else { break };
            let t = strip.order.remove(i);
            strip.order.insert(to, t);
            i = to;
            moved = true;
        }
        if moved {
            // The view follows the moved column: moved left, it is the right half and its
            // new left neighbor the left half; moved right, it is the left half.
            let left = if by < 0 { strip.order[..i].iter().rev().find(|t| live(t)) } else { None };
            strip.aim = Some(left.unwrap_or(&strip.order[i]).clone());
        }
        moved
    }

    /// Takes the column the frame must put at the left edge (see `shift`): its offset.
    fn aimed(&mut self, strip: &str, order: &[String], widths: &[f32], gap: f32) {
        let Some(s) = self.strips.get_mut(strip) else { return };
        let Some(i) = s.aim.take().and_then(|a| order.iter().position(|id| *id == a)) else { return };
        s.shown.get_or_insert(s.offset);
        s.offset = span(widths, gap, i).0;
        s.coasting = false;
    }

    /// Moves a tab to the end of a strip, from another strip or from hiding.
    /// The tabs that were beside it, as `hide` gives them; None when there
    /// is no such strip.
    pub(super) fn move_to(&mut self, tab: &str, strip: &str) -> Option<Vec<String>> {
        if !self.strips.contains_key(strip) {
            return None;
        }
        let beside = self.hide(tab).unwrap_or_default();
        self.known.insert(tab.to_owned());
        self.strips.get_mut(strip)?.order.push(tab.to_owned());
        Some(beside)
    }

    /// The focused tab is out of the strip on screen, and stays out.
    pub(super) fn leave_out(&mut self, active: Option<String>) {
        self.blank = active;
    }

    /// The person asked for a tab: if it is the one left out, it comes back.
    pub(super) fn ask(&mut self, tab: &str) {
        if self.blank.as_deref() == Some(tab) {
            self.blank = None;
        }
    }

    /// The column the map marks as the middle one: the one that holds the
    /// middle of the area, unless the middle falls near its edge or in a gap
    /// (two columns side by side: none is the middle one).
    #[cfg(test)]
    fn middle(widths: &[f32], gap: f32, at: f32) -> Option<usize> {
        (0..widths.len()).find(|i| {
            let (start, end) = span(widths, gap, *i);
            let edge = (end - start) * 0.25;
            at > start + edge && at < end - edge
        })
    }

    /// The strip's offset, after bringing the focused column into view when the
    /// focus, the number of columns or the area changed since the last frame.
    fn follow(&mut self, tab: &str, focus: Option<(usize, &str)>, widths: &[f32], gap: f32, viewport: f32) -> f32 {
        let strip = self.strips.entry(tab.to_owned()).or_default();
        let focus_id = focus.map(|(_, id)| id);
        let changed = strip.focus.as_deref() != focus_id || strip.columns != widths.len() || strip.viewport != viewport;
        if changed && let Some((i, _)) = focus {
            let (start, end) = span(widths, gap, i);
            // The focus moved on a strip already drawn: it glides there. A new
            // area or a new column count is put right at once.
            if strip.focus.is_some() && strip.focus.as_deref() != focus_id && strip.columns == widths.len() && strip.viewport == viewport {
                strip.shown.get_or_insert(strip.offset);
            }
            strip.offset = reveal(strip.offset, start, end, viewport);
            strip.coasting = false;
        }
        strip.focus = focus_id.map(str::to_owned);
        strip.columns = widths.len();
        strip.viewport = viewport;
        strip.max = (total(widths, gap) - viewport).max(0.0);
        strip.offset = strip.offset.clamp(0.0, strip.max);
        strip.offset
    }

    /// Scrolls a tab's strip by hand; the next frame clamps it. The hand's speed
    /// is kept for the coast, and a coast under way stops.
    fn nudge(&mut self, tab: &str, by: f32, now: Instant) {
        let Some(strip) = self.strips.get_mut(tab) else { return };
        strip.offset += by;
        strip.shown = None;
        strip.coasting = false;
        let dt = strip.moved.map(|t| now.duration_since(t).as_secs_f32()).filter(|dt| *dt < COAST_STALE.as_secs_f32());
        strip.velocity = match dt {
            // Smoothed, so one odd event doesn't set the speed alone.
            Some(dt) => (0.6 * by / dt.max(0.001) + 0.4 * strip.velocity).clamp(-COAST_MAX, COAST_MAX),
            None => 0.0,
        };
        strip.moved = Some(now);
    }

    /// The fingers left: the coast to run (`coast` takes it), or None when the
    /// strip was still or slow.
    fn release(&mut self, tab: &str, now: Instant) -> Option<u64> {
        let strip = self.strips.get_mut(tab)?;
        let fresh = strip.moved.is_some_and(|t| now.duration_since(t) < COAST_STALE);
        if !fresh || strip.velocity.abs() < COAST_START {
            strip.velocity = 0.0;
            return None;
        }
        strip.coast += 1;
        strip.coasting = true;
        strip.moved = Some(now);
        Some(strip.coast)
    }

    /// One step of coast `id`: false when it is over (slow, at an end of the
    /// strip, or a hand or the focus took the strip since).
    fn coast(&mut self, tab: &str, id: u64, now: Instant) -> bool {
        let Some(strip) = self.strips.get_mut(tab) else { return false };
        if !strip.coasting || strip.coast != id {
            return false;
        }
        let dt = strip.moved.map(|t| now.duration_since(t).as_secs_f32()).unwrap_or(0.0).min(0.1);
        strip.moved = Some(now);
        let to = strip.offset + strip.velocity * dt;
        strip.offset = to.clamp(0.0, strip.max);
        strip.velocity *= (-dt / COAST_TAU).exp();
        strip.coasting = strip.offset == to && strip.velocity.abs() >= COAST_STOP;
        strip.coasting
    }

    /// Where to draw the strip now, one step further along its glide, and
    /// whether the glide goes on.
    fn ease(&mut self, tab: &str, now: Instant) -> (f32, bool) {
        let Some(strip) = self.strips.get_mut(tab) else { return (0.0, false) };
        let Some(shown) = strip.shown else { return (strip.offset, false) };
        let dt = strip.eased.map(|t| now.duration_since(t).as_secs_f32()).unwrap_or(0.016).min(0.05);
        let next = shown + (strip.offset - shown) * (1.0 - (-dt / GLIDE_TAU).exp());
        strip.eased = Some(now);
        if (strip.offset - next).abs() < 0.5 {
            strip.shown = None;
            strip.eased = None;
            return (strip.offset, false);
        }
        strip.shown = Some(next);
        (next, true)
    }

    /// Marks the glide's loop as running; false when one already is.
    fn glide(&mut self, tab: &str) -> bool {
        self.strips.get_mut(tab).is_some_and(|s| !std::mem::replace(&mut s.gliding, true))
    }

    /// The loop's turn: true while the glide goes on (the frame steps it).
    fn gliding(&mut self, tab: &str) -> bool {
        let Some(strip) = self.strips.get_mut(tab) else { return false };
        strip.gliding = strip.shown.is_some();
        strip.gliding
    }

    fn wide(&self, tab: &str) -> Option<(&str, f32)> {
        self.strips.get(tab).and_then(|s| s.wide.as_ref()).map(|(id, share)| (id.as_str(), *share))
    }

    /// Widens a column to `share` of the area; the same call again puts it back.
    pub(super) fn toggle_wide(&mut self, tab: &str, column: &str, share: f32) {
        let strip = self.strips.entry(tab.to_owned()).or_default();
        strip.wide = match &strip.wide {
            Some((id, s)) if id == column && *s == share => None,
            _ => Some((column.to_owned(), share)),
        };
        // Follow the column again at its new width.
        strip.focus = None;
    }
}

/// The offset that shows `start..end`, moving as little as possible.
/// How much the map's wave lifts a dot whose column's middle is `away` from
/// the area's: 1 in the middle, 0 from three quarters of the area on, smooth
/// between (so two half columns side by side are equals).
fn wave(away: f32, viewport: f32) -> f32 {
    let t = (1.0 - away.abs() / (0.75 * viewport.max(1.0))).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

fn reveal(offset: f32, start: f32, end: f32, viewport: f32) -> f32 {
    if start < offset || end - start > viewport {
        start
    } else if end > offset + viewport {
        end - viewport
    } else {
        offset
    }
}

fn total(widths: &[f32], gap: f32) -> f32 {
    widths.iter().sum::<f32>() + gap * widths.len().saturating_sub(1) as f32
}

/// Where column `i` starts and ends in the strip.
fn span(widths: &[f32], gap: f32, i: usize) -> (f32, f32) {
    let start = widths[..i].iter().sum::<f32>() + gap * i as f32;
    (start, start + widths[i])
}

/// A column's width for a share of the area: two halves and their gap fill it.
fn width(share: f32, viewport: f32, gap: f32) -> f32 {
    (share.clamp(0.1, 1.0) * (viewport + gap) - gap).max(1.0)
}

/// The widths of the strip's columns, one for each tab of `order`.
fn widths(order: &[String], spec: &TabColumns, wide: Option<(&str, f32)>, viewport: f32, gap: f32) -> Vec<f32> {
    order
        .iter()
        .map(|id| match wide {
            Some((w, share)) if w == id => width(share, viewport, gap),
            _ => width(spec.width, viewport, gap),
        })
        .collect()
}

/// The space before the first column: a strip narrower than the area is centered.
fn lead(widths: &[f32], gap: f32, viewport: f32) -> f32 {
    ((viewport - total(widths, gap)) / 2.0).max(0.0)
}

impl AppWindow {
    /// The shown layout's tab block and its columns, when it scrolls.
    pub(super) fn tab_columns(&self) -> Option<(&Node, TabColumns)> {
        self.shown_chrome().visible_blocks().into_iter().find_map(|n| match n.content() {
            Some(Content::Context { columns: Some(spec), .. }) => Some((n, *spec)),
            _ => None,
        })
    }

    /// The tabs of the strip, left to right, when the shown layout scrolls.
    pub(super) fn strip_tabs(&self) -> Vec<&Tab> {
        if self.tab_columns().is_none() {
            return Vec::new();
        }
        let state = self.columns.borrow();
        state.order(state.current()).iter().filter_map(|id| self.model.tab(id)).filter(|t| t.settled.is_none()).collect()
    }

    /// Brings the strips up to the tabs there are and to the focused one.
    fn arrange_strips(&self) {
        let live: Vec<&str> = self.model.tabs().filter(|t| t.settled.is_none()).map(|t| t.id.as_str()).collect();
        let active = self.model.active_tab().map(|t| t.id.as_str());
        self.columns.borrow_mut().arrange(&live, active);
    }

    /// Writes the strips when they changed, and tells the mods.
    pub(super) fn publish_strips(&mut self) -> bool {
        if self.tab_columns().is_none() {
            return false;
        }
        // Before the mods read them: a tab shown by a click is lit at once.
        if self.documents.values().any(|s| s.document.is_some()) {
            self.arrange_strips();
        }
        let (text, json) = {
            let state = self.columns.borrow();
            (state.text(), state.json(&|id| self.model.tab(id).is_some_and(|t| t.settled.is_none())))
        };
        if text != self.written_strips && self.documents.values().any(|s| s.document.is_some()) && write_atomic(&file("strips.json"), &text) {
            self.written_strips = text;
        }
        mods::publish_strips(json)
    }

    /// The `strip.*` commands; Err is what went wrong.
    pub(super) fn run_strip(&mut self, name: &str, args: &Value) -> Result<(), String> {
        if self.tab_columns().is_none() {
            return Err("the shown layout has no strips".into());
        }
        let active = self.model.active_tab().map(|t| t.id.clone());
        let id = args.get("id").and_then(Value::as_str);
        let shown = |this: &Self, id: &String| this.model.tab(id).is_some_and(|t| t.settled.is_none());
        let focus = match name {
            "strip.new" => {
                // With a tab: the strip is born holding it, and the view stays where it is.
                let Some(tab) = args.get("tab").and_then(Value::as_str).map(str::to_owned) else {
                    self.columns.borrow_mut().add(active);
                    return Ok(());
                };
                if self.model.tab(&tab).is_none() {
                    return Err(format!("no tab {tab:?}"));
                }
                let mut state = self.columns.borrow_mut();
                let id = state.make();
                let beside = state.move_to(&tab, &id).unwrap_or_default();
                if active.as_deref() != Some(tab.as_str()) {
                    return Ok(());
                }
                state.leave_out(active);
                beside
            }
            "strip.select" => {
                let id = id.ok_or("strip.select needs id")?;
                self.columns.borrow_mut().select(id, active).ok_or_else(|| format!("no strip {id:?}"))?
            }
            "strip.close" => {
                let id = id.map(str::to_owned).unwrap_or_else(|| self.columns.borrow().current().to_owned());
                self.columns.borrow_mut().close(&id, active).ok_or_else(|| format!("can't close strip {id:?}"))?
            }
            "strip.hide" => {
                let tab = args.get("tab").and_then(Value::as_str).map(str::to_owned).or_else(|| active.clone()).ok_or("no tab")?;
                let beside = self.columns.borrow_mut().hide(&tab).ok_or_else(|| format!("tab {tab:?} is in no strip"))?;
                if active.as_deref() != Some(tab.as_str()) {
                    return Ok(());
                }
                self.columns.borrow_mut().leave_out(active);
                beside
            }
            "strip.shift" => {
                let tab = args.get("tab").and_then(Value::as_str).map(str::to_owned).or_else(|| active.clone()).ok_or("no tab")?;
                let by = args.get("by").and_then(|v| v.as_i64().or_else(|| v.as_str()?.parse().ok())).ok_or("strip.shift needs by")?;
                let live = |id: &str| self.model.tab(id).is_some_and(|t| t.settled.is_none());
                self.columns.borrow_mut().shift(&tab, by, &live);
                return Ok(());
            }
            "strip.move" => {
                let id = id.ok_or("strip.move needs id")?;
                let tab = args.get("tab").and_then(Value::as_str).map(str::to_owned).or_else(|| active.clone()).ok_or("no tab")?;
                if self.model.tab(&tab).is_none() {
                    return Err(format!("no tab {tab:?}"));
                }
                let mut state = self.columns.borrow_mut();
                if state.strip_of(&tab) == Some(id) {
                    return Ok(());
                }
                let beside = state.move_to(&tab, id).ok_or_else(|| format!("no strip {id:?}"))?;
                // The view stays on its strip: a focused tab that left hands the focus on.
                if active.as_deref() != Some(tab.as_str()) || state.current() == id {
                    return Ok(());
                }
                state.leave_out(active);
                beside
            }
            _ => return Err(format!("no command {name:?}")),
        };
        if let Some(tab) = focus.iter().find(|id| shown(self, id)) {
            self.model.select_tab(tab);
        }
        Ok(())
    }

    /// The bounds of `tab`'s column in a strip that starts at `area`'s origin
    /// (the strip's scroll offset is left out: sizes and neighbors don't depend
    /// on it), with the tree to measure in them. A tab the strip doesn't hold
    /// yet is measured as a column of the layout's width. None when the shown
    /// layout doesn't scroll.
    pub(super) fn column_bounds<'a>(&self, tab: &str, shown: &'a Node, area: Bounds<Pixels>, frame: Option<&PaneFrame>, zoom: f32) -> Option<(&'a Node, Bounds<Pixels>)> {
        let (_, spec) = self.tab_columns()?;
        let viewport = f32::from(area.size.width);
        let gap = frame.and_then(|f| f.gap).unwrap_or(0.0) * zoom;
        let state = self.columns.borrow();
        let strip = state.current();
        let order: Vec<String> = state.order(strip).iter().filter(|id| self.model.tab(id).is_some_and(|t| t.settled.is_none())).cloned().collect();
        let widths = widths(&order, &spec, state.wide(strip), viewport, gap);
        // The columns run `drop` past the area; the strip's map is drawn over their foot.
        let height = area.size.height + px(spec.drop * zoom);
        let Some(i) = order.iter().position(|id| id == tab) else {
            return Some((shown, Bounds::new(area.origin, gpui::size(px(width(spec.width, viewport, gap)), height))));
        };
        let (start, _) = span(&widths, gap, i);
        let origin = area.origin + point(px(lead(&widths, gap, viewport) + start), px(0.0));
        Some((shown, Bounds::new(origin, gpui::size(px(widths[i]), height))))
    }

    /// `pane.resize {width}` under a scrolling layout: the pane's column takes that
    /// share of the area, and the same call again puts it back. False when the
    /// shown layout doesn't scroll or there is no such pane.
    pub(super) fn widen_column(&mut self, pane: &str, share: f32) -> bool {
        if self.tab_columns().is_none() {
            return false;
        }
        let Some(tab) = self.model.tab_of(pane) else { return false };
        let mut state = self.columns.borrow_mut();
        let strip = state.current().to_owned();
        state.toggle_wide(&strip, &tab.id, share);
        true
    }

    /// The strip in the tab block `context`: every tab as a column.
    pub(super) fn render_columns(
        &self,
        context: &Node,
        pane: Option<&PaneFrame>,
        spec: &TabColumns,
        focused: &HashSet<String>,
        scope: corners::Scope<'_>,
        rendered_dividers: &mut HashSet<(String, usize)>,
        cx: &mut Context<Self>,
    ) -> Option<AnyElement> {
        let zoom = settings::zoom();
        let (_, x) = pane_size::padding(context);
        // The area the block was last drawn with; before its first frame, tile.
        let viewport = f32::from(self.bounds.borrow().get(&context.id)?.size.width) - 2.0 * x * zoom;
        if viewport <= 1.0 {
            return None;
        }
        let style = self.pane_style();
        let gap = style.and_then(|f| f.gap).unwrap_or(0.0) * zoom;
        // As the sidebar lists them; a tab put away is not on the strip.
        let live: Vec<&str> = self.model.tabs().filter(|t| t.settled.is_none()).map(|t| t.id.as_str()).collect();
        let active = self.model.active_tab().map(|t| t.id.as_str());
        let (key, color, order, widths, offset) = {
            let mut state = self.columns.borrow_mut();
            state.arrange(&live, active);
            let key = state.current().to_owned();
            // A tab of a machine that hasn't loaded yet has a place and no column.
            let order: Vec<String> = state.order(&key).iter().filter(|id| live.contains(&id.as_str())).cloned().collect();
            let widths = widths(&order, spec, state.wide(&key), viewport, gap);
            let focus = active.and_then(|a| order.iter().position(|id| id == a)).map(|i| (i, order[i].as_str()));
            state.aimed(&key, &order, &widths, gap);
            state.follow(&key, focus, &widths, gap, viewport);
            let (offset, moving) = state.ease(&key, Instant::now());
            // A glide under way redraws itself until the strip is where it goes.
            if moving && state.glide(&key) {
                let key = key.clone();
                cx.spawn(async move |this, cx| {
                    loop {
                        cx.background_executor().timer(Duration::from_millis(8)).await;
                        let moving = this.update(cx, |this, cx| {
                            cx.notify();
                            this.columns.borrow_mut().gliding(&key)
                        });
                        if !moving.unwrap_or(false) {
                            return;
                        }
                    }
                })
                .detach();
            }
            (key, state.color(), order, widths, offset)
        };
        // The map: a dot for each column in a pill on the line of the panes'
        // linguette. A wave runs along it with the scroll: a dot swells and
        // lights as its column nears the middle of the area. A click goes to
        // the column.
        let middle = offset + viewport / 2.0 - lead(&widths, gap, viewport);
        let ink: Hsla = gpui::rgb(color).into();
        let mut dots = div().flex().flex_row().items_center().h(px(MAP_PILL * zoom)).px(px(8.0 * zoom)).gap(px(5.0 * zoom))
            .rounded(px(7.0 * zoom)).bg(c("chrome")).border_1().border_color(c("border"));
        for (i, id) in order.iter().enumerate() {
            let (start, end) = span(&widths, gap, i);
            let near = wave((start + end) / 2.0 - middle, viewport);
            let tab = id.clone();
            // Each dot has a place of its own size: the wave doesn't push the others.
            dots = dots.child(div().id(("strip-dot", i)).flex_none().size(px(10.0 * zoom)).flex().items_center().justify_center().cursor_pointer()
                .on_click(cx.listener(move |this, _: &gpui::ClickEvent, window, cx| {
                    this.run("tab.select", json!({ "id": tab }), window, cx);
                }))
                .child(div().flex_none().size(px((4.0 + 6.0 * near) * zoom)).rounded_full().bg(ink.opacity(0.22 + 0.78 * near))));
        }
        let map = div().absolute().left_0().right_0().bottom(px(MAP_LIFT * zoom)).h(px(MAP_PILL * zoom)).flex().flex_row().justify_center().child(dots);
        let left = lead(&widths, gap, viewport) - offset;
        let mut strip = div()
            .absolute()
            .top_0()
            .bottom(px(-spec.drop * zoom))
            .left(px(left))
            .w(px(total(&widths, gap)))
            .flex()
            .flex_row()
            .gap(px(gap));
        for (i, (id, width)) in order.iter().zip(&widths).enumerate() {
            let slot = div().relative().flex().flex_none().w(px(*width)).h_full().min_h_0();
            // A column far off screen is an empty place: its terminals aren't drawn.
            let (start, end) = span(&widths, gap, i);
            let near = end > offset - viewport && start < offset + 2.0 * viewport;
            let Some(tab) = self.model.tab(id).filter(|_| near) else {
                strip = strip.child(slot);
                continue;
            };
            let frame = style.and_then(|style| pane_size::TabFrame::for_tab(style, tab));
            let tab_scope = match (pane, style) {
                (Some(pane), Some(style)) if std::ptr::eq(pane, style) => scope.for_tab(context, &tab.root, style),
                _ => scope,
            };
            strip = strip.child(slot.child(self.render_node(tab.shown(), focused, frame, tab_scope, rendered_dividers, None, cx)));
        }
        Some(
            div()
                .id("tab-columns")
                .relative()
                .size_full()
                .overflow_hidden()
                // A sideways swipe or tilt scrolls the strip; up and down stay with the terminal.
                // Terminals let it through (terminal.rs, STRIP_SCROLLS).
                .on_scroll(cx.listener(move |this, event: &ScrollEvent, window, cx| {
                    let now = Instant::now();
                    if event.touch_phase == TouchPhase::Ended {
                        // The fingers left: the strip coasts on at the swipe's speed.
                        let Some(coast) = this.columns.borrow_mut().release(&key, now) else { return };
                        let key = key.clone();
                        cx.spawn(async move |this, cx| {
                            loop {
                                cx.background_executor().timer(Duration::from_millis(8)).await;
                                let moving = this.update(cx, |this, cx| {
                                    cx.notify();
                                    this.columns.borrow_mut().coast(&key, coast, Instant::now())
                                });
                                if !moving.unwrap_or(false) {
                                    return;
                                }
                            }
                        })
                        .detach();
                        return;
                    }
                    if !crate::terminal::sideways(event.delta) {
                        return;
                    }
                    let dx = f32::from(event.delta.pixel_delta(window.line_height()).x);
                    this.columns.borrow_mut().nudge(&key, -dx, now);
                    cx.stop_propagation();
                    cx.notify();
                }))
                .child(strip)
                .child(map)
                .into_any_element(),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::{State, lead, reveal, span, total, width, widths, wave};
    use crate::layout::TabColumns;
    use std::time::{Duration, Instant};

    fn ids(ids: &[&str]) -> Vec<String> {
        ids.iter().map(|id| (*id).to_owned()).collect()
    }

    const HALF: TabColumns = TabColumns { width: 0.5, drop: 0.0 };

    #[test]
    fn two_halves_and_their_gap_fill_the_area() {
        let w = width(0.5, 1000.0, 8.0);
        assert_eq!(w, 496.0);
        assert_eq!(total(&[w, w], 8.0), 1000.0);
        assert_eq!(lead(&[w, w], 8.0, 1000.0), 0.0);
    }

    #[test]
    fn one_column_is_half_the_area_in_the_middle() {
        let widths = widths(&ids(&["a"]), &HALF, None, 1000.0, 0.0);
        assert_eq!(widths, [500.0]);
        assert_eq!(lead(&widths, 0.0, 1000.0), 250.0);
    }

    #[test]
    fn every_tab_is_a_column_and_the_widened_one_takes_its_share() {
        let widths = widths(&ids(&["a", "b", "c"]), &HALF, Some(("b", 0.6)), 1000.0, 0.0);
        assert_eq!(widths, [500.0, 600.0, 500.0]);
        assert_eq!(span(&widths, 0.0, 2), (1100.0, 1600.0));
    }

    fn tabs(state: &State, strip: &str) -> Vec<String> {
        state.order(strip).to_vec()
    }

    #[test]
    fn the_strip_starts_in_the_sidebars_order_and_a_new_tab_goes_right_of_the_followed_one() {
        let mut state = State::load(None);
        let k = state.current().to_owned();
        state.arrange(&["a", "b", "c"], Some("a"));
        assert_eq!(tabs(&state, &k), ids(&["a", "b", "c"]));
        // The strip follows b; d and e are new, wherever the sidebar lists them.
        state.follow(&k, Some((1, "b")), &[500.0; 3], 0.0, 1000.0);
        state.arrange(&["d", "a", "b", "c", "e"], Some("b"));
        assert_eq!(tabs(&state, &k), ids(&["a", "b", "d", "e", "c"]));
        // A closed tab leaves; the others keep their places.
        state.arrange(&["d", "a", "c", "e"], Some("a"));
        assert_eq!(tabs(&state, &k), ids(&["a", "d", "e", "c"]));
    }

    #[test]
    fn a_hidden_tab_stays_out_until_it_is_focused_and_a_new_strip_starts_empty() {
        let mut state = State::load(None);
        let first = state.current().to_owned();
        state.arrange(&["a", "b", "c"], Some("b"));
        // Hiding b: the focus goes to the tab on its right, then to the left ones.
        assert_eq!(state.hide("b"), Some(ids(&["c", "a"])));
        state.arrange(&["a", "b", "c"], Some("c"));
        assert_eq!(tabs(&state, &first), ids(&["a", "c"]));
        // A new strip is empty, and the focused tab stays in its own.
        let second = state.add(Some("c".into()));
        state.arrange(&["a", "b", "c"], Some("c"));
        assert_eq!((state.current(), tabs(&state, &second)), (second.as_str(), vec![]));
        // Focusing the hidden tab shows it in the strip on screen; a new tab joins it too.
        state.arrange(&["a", "b", "c", "d"], Some("b"));
        assert_eq!(tabs(&state, &second), ids(&["d", "b"]));
        // Focusing a tab of another strip puts that strip on screen.
        state.arrange(&["a", "b", "c", "d"], Some("a"));
        assert_eq!(state.current(), first);
    }

    #[test]
    fn a_tab_moves_to_another_strip_and_out_of_hiding() {
        let mut state = State::load(None);
        let first = state.current().to_owned();
        state.arrange(&["a", "b", "c"], Some("a"));
        let second = state.add(Some("a".into()));
        state.select(&first, None);
        assert_eq!(state.move_to("b", &second), Some(ids(&["c", "a"])));
        state.hide("c");
        assert_eq!(state.move_to("c", &second), Some(vec![]));
        assert_eq!((tabs(&state, &first), tabs(&state, &second)), (ids(&["a"]), ids(&["b", "c"])));
        assert_eq!(state.move_to("a", "nope"), None);
    }

    #[test]
    fn the_map_has_a_middle_column_only_when_one_holds_the_middle_of_the_area() {
        // Two halves on screen: the middle is between them, neither is the middle one.
        assert_eq!(State::middle(&[500.0; 3], 0.0, 500.0), None);
        // Scrolled half a column: the second holds the middle.
        assert_eq!(State::middle(&[500.0; 3], 0.0, 750.0), Some(1));
    }

    #[test]
    fn the_tab_left_out_comes_back_when_the_person_asks_for_it() {
        let mut state = State::load(None);
        let k = state.current().to_owned();
        state.arrange(&["a"], Some("a"));
        state.hide("a");
        state.leave_out(Some("a".into()));
        state.arrange(&["a"], Some("a"));
        assert!(tabs(&state, &k).is_empty());
        state.ask("a");
        state.arrange(&["a"], Some("a"));
        assert_eq!(tabs(&state, &k), ids(&["a"]));
    }

    #[test]
    fn strips_come_back_from_their_file_and_a_tab_not_loaded_yet_keeps_its_place() {
        let mut state = State::load(None);
        state.arrange(&["a", "mac", "b"], Some("a"));
        state.hide("b");
        let second = state.add(Some("a".into()));
        let mut back = State::load(Some(state.text()));
        assert_eq!(back.text(), state.text());
        // The other machine hasn't loaded: its tab keeps its place, b stays hidden.
        back.arrange(&["a", "b"], Some("a"));
        let first = back.current().to_owned();
        assert_ne!(first, second);
        assert_eq!(tabs(&back, &first), ids(&["a", "mac"]));
        // The empty strip is gone, and the last strip can't be closed.
        assert!(back.close(&second, None).is_none());
        assert!(back.close(&first, None).is_none());
    }

    #[test]
    fn the_strip_moves_only_as_far_as_the_focused_column_needs() {
        assert_eq!(reveal(0.0, 0.0, 500.0, 1000.0), 0.0);
        assert_eq!(reveal(0.0, 1000.0, 1500.0, 1000.0), 500.0);
        assert_eq!(reveal(500.0, 0.0, 500.0, 1000.0), 0.0);
        assert_eq!(reveal(500.0, 500.0, 1000.0, 1000.0), 500.0);
    }

    #[test]
    fn following_waits_for_a_change_so_a_hand_scroll_stays() {
        let widths = [500.0, 500.0, 500.0, 500.0];
        let mut state = State::default();
        assert_eq!(state.follow("tab", Some((3, "d")), &widths, 0.0, 1000.0), 1000.0);
        state.nudge("tab", -700.0, Instant::now());
        assert_eq!(state.follow("tab", Some((3, "d")), &widths, 0.0, 1000.0), 300.0);
        // Focus moves: the strip follows again, and never leaves the columns.
        assert_eq!(state.follow("tab", Some((0, "a")), &widths, 0.0, 1000.0), 0.0);
        state.nudge("tab", 5000.0, Instant::now());
        assert_eq!(state.follow("tab", Some((0, "a")), &widths, 0.0, 1000.0), 1000.0);
    }

    #[test]
    fn the_strip_glides_to_a_new_focus_and_a_hand_ends_the_glide() {
        let widths = [500.0, 500.0, 500.0, 500.0];
        let mut state = State::default();
        let start = Instant::now();
        // The first frame has nothing to glide from.
        state.follow("tab", Some((0, "a")), &widths, 0.0, 1000.0);
        assert_eq!(state.ease("tab", start), (0.0, false));
        // The focus goes to the last column: the offset is there, the drawing follows.
        assert_eq!(state.follow("tab", Some((3, "d")), &widths, 0.0, 1000.0), 1000.0);
        let mut at = 0.0;
        let mut frames = 0;
        loop {
            frames += 1;
            let (next, moving) = state.ease("tab", start + Duration::from_millis(8 * frames));
            assert!(next > at && next <= 1000.0, "always forward, never past: {next}");
            at = next;
            if !moving {
                break;
            }
            assert!(frames < 200, "the glide ends");
        }
        assert_eq!(at, 1000.0);
        assert!(frames > 10, "over many frames: {frames}");
        // A hand on the strip during a glide: the strip is the hand's at once.
        state.follow("tab", Some((0, "a")), &widths, 0.0, 1000.0);
        assert!(state.ease("tab", start).1);
        state.nudge("tab", 100.0, Instant::now());
        assert!(!state.ease("tab", start).1);
    }

    #[test]
    fn the_map_wave_is_smooth_and_even_for_two_columns_side_by_side() {
        assert_eq!(wave(0.0, 1000.0), 1.0);
        assert_eq!(wave(750.0, 1000.0), 0.0);
        assert_eq!(wave(-2000.0, 1000.0), 0.0);
        assert_eq!(wave(250.0, 1000.0), wave(-250.0, 1000.0));
        assert!(wave(250.0, 1000.0) > 0.7);
        let steps: Vec<f32> = (0..=75).map(|i| wave(10.0 * i as f32, 1000.0)).collect();
        assert!(steps.windows(2).all(|w| w[0] >= w[1] && w[0] - w[1] < 0.03), "no jump along the way");
    }

    /// A strip of four half columns at the start, and a swipe of `steps` events
    /// 10 ms apart, each `by` pixels. The time after the last event.
    fn swiped(state: &mut State, by: f32, steps: u32) -> Instant {
        let widths = [500.0, 500.0, 500.0, 500.0];
        state.follow("tab", Some((0, "a")), &widths, 0.0, 1000.0);
        let start = Instant::now();
        for i in 0..steps {
            state.nudge("tab", by, start + Duration::from_millis(10 * u64::from(i)));
        }
        start + Duration::from_millis(10 * u64::from(steps - 1))
    }

    fn offset(state: &State) -> f32 {
        state.strips["tab"].offset
    }

    #[test]
    fn a_swipe_coasts_on_and_slows_to_a_stop() {
        let mut state = State::default();
        let end = swiped(&mut state, 10.0, 6);
        let left_at = offset(&state);
        let coast = state.release("tab", end + Duration::from_millis(5)).expect("a fast swipe coasts");
        let mut now = end + Duration::from_millis(5);
        let (mut steps, mut last_step) = (0, f32::MAX);
        loop {
            now += Duration::from_millis(8);
            let before = offset(&state);
            let moving = state.coast("tab", coast, now);
            let step = offset(&state) - before;
            assert!(step >= 0.0 && step <= last_step, "the coast only slows: {step} after {last_step}");
            last_step = step;
            steps += 1;
            if !moving {
                break;
            }
            assert!(steps < 1000, "the coast ends");
        }
        assert!(offset(&state) > left_at + 50.0 && offset(&state) < 1000.0, "it went on, and not to the end: {}", offset(&state));
        assert!(!state.coast("tab", coast, now + Duration::from_millis(8)), "over is over");
    }

    #[test]
    fn a_slow_or_stopped_swipe_does_not_coast() {
        let mut state = State::default();
        let end = swiped(&mut state, 0.2, 6);
        assert_eq!(state.release("tab", end + Duration::from_millis(5)), None, "too slow");
        let mut state = State::default();
        let end = swiped(&mut state, 10.0, 6);
        assert_eq!(state.release("tab", end + Duration::from_millis(400)), None, "the hand had stopped");
    }

    #[test]
    fn a_coast_stops_at_the_end_of_the_strip_and_when_a_hand_takes_it() {
        let mut state = State::default();
        let end = swiped(&mut state, 60.0, 6);
        let coast = state.release("tab", end).unwrap();
        let mut now = end;
        while state.coast("tab", coast, { now += Duration::from_millis(8); now }) {}
        assert_eq!(offset(&state), 1000.0, "a hard swipe ends at the last column");

        let mut state = State::default();
        let end = swiped(&mut state, 10.0, 6);
        let coast = state.release("tab", end).unwrap();
        assert!(state.coast("tab", coast, end + Duration::from_millis(8)));
        state.nudge("tab", -5.0, end + Duration::from_millis(16));
        assert!(!state.coast("tab", coast, end + Duration::from_millis(24)), "the hand stops the coast");
        let again = state.release("tab", end + Duration::from_millis(30));
        assert!(again.is_none_or(|id| id != coast), "a later coast is another one");
    }

    #[test]
    fn widening_a_column_twice_puts_it_back() {
        let mut state = State::default();
        state.toggle_wide("tab", "a", 0.6);
        assert_eq!(state.wide("tab"), Some(("a", 0.6)));
        state.toggle_wide("tab", "a", 0.6);
        assert_eq!(state.wide("tab"), None);
    }
    #[test]
    fn a_tab_shifts_along_its_strip_as_far_as_it_goes() {
        let mut s = State::load(None);
        s.arrange(&["a", "b", "c"], Some("a"));
        let all = |_: &str| true;
        assert!(s.shift("a", 1, &all));
        assert_eq!(s.order(s.current()), ["b", "a", "c"]);
        assert!(s.shift("a", 5, &all));
        assert_eq!(s.order(s.current()), ["b", "c", "a"]);
        assert!(!s.shift("a", 1, &all) && !s.shift("b", -1, &all) && !s.shift("x", 1, &all));
        // The kept place of a tab with no column is stepped over, not swapped with.
        let shown = |t: &str| t != "c";
        assert!(s.shift("a", -1, &shown));
        assert_eq!(s.order(s.current()), ["a", "b", "c"]);
        assert!(s.shift("a", 1, &shown) && !s.shift("a", 1, &shown));
        assert_eq!(s.order(s.current()), ["b", "a", "c"]);
        // The view follows: moved right, the moved column is the left half.
        let (order, widths, key) = (s.order(s.current()).to_vec(), [500.0, 500.0, 500.0], s.current().to_owned());
        s.aimed(&key, &order, &widths, 0.0);
        assert_eq!(s.strips[&key].offset, 500.0);
        // Moved left, its new left neighbor is the left half.
        assert!(s.shift("c", -1, &all));
        let order = s.order(&key).to_vec();
        assert_eq!(order, ["b", "c", "a"]);
        s.aimed(&key, &order, &widths, 0.0);
        assert_eq!(s.strips[&key].offset, 0.0);
    }
}
