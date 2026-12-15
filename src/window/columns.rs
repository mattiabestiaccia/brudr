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

/// The one strip there is, until there are more (its key in `State`).
pub(super) const STRIP: &str = "strip";

/// Each strip: its tabs in order, where it is scrolled to, what it followed last.
#[derive(Default)]
pub(super) struct State {
    strips: HashMap<String, Strip>,
}

#[derive(Default)]
struct Strip {
    /// The tabs of the strip, left to right.
    order: Vec<String>,
    offset: f32,
    focus: Option<String>,
    columns: usize,
    viewport: f32,
    /// The widened column and its share of the tab area.
    wide: Option<(String, f32)>,
    /// How far the strip can scroll, as the last frame measured it.
    max: f32,
    /// The hand's speed (pixels a second) and when it was last measured.
    velocity: f32,
    moved: Option<Instant>,
    /// The coast after a swipe: counts up, so an older coast stops itself.
    coast: u64,
    coasting: bool,
}

/// A swipe keeps the strip moving after the fingers leave: the speed decays
/// with this time constant, and a coast starts and stops at these speeds.
const COAST_TAU: f32 = 0.325;
const COAST_START: f32 = 60.0;
const COAST_STOP: f32 = 15.0;
const COAST_MAX: f32 = 8000.0;
/// A swipe that stopped this long before the fingers left does not coast.
const COAST_STALE: Duration = Duration::from_millis(100);

impl State {
    /// Brings the strip's order up to the tabs there are (`live`, as the
    /// sidebar lists them): gone ones leave, and a new one goes right after
    /// the tab the strip followed last, or at the end when there is none.
    fn arrange(&mut self, strip: &str, live: &[&str]) {
        let strip = self.strips.entry(strip.to_owned()).or_default();
        strip.order.retain(|id| live.contains(&id.as_str()));
        let mut at = strip.focus.as_ref().and_then(|f| strip.order.iter().position(|id| id == f)).map(|i| i + 1);
        for id in live {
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

    /// The strip's offset, after bringing the focused column into view when the
    /// focus, the number of columns or the area changed since the last frame.
    fn follow(&mut self, tab: &str, focus: Option<(usize, &str)>, widths: &[f32], gap: f32, viewport: f32) -> f32 {
        let strip = self.strips.entry(tab.to_owned()).or_default();
        let focus_id = focus.map(|(_, id)| id);
        let changed = strip.focus.as_deref() != focus_id || strip.columns != widths.len() || strip.viewport != viewport;
        if changed && let Some((i, _)) = focus {
            let (start, end) = span(widths, gap, i);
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
        state.order(STRIP).iter().filter_map(|id| self.model.tab(id)).collect()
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
        let order = state.order(STRIP);
        let widths = widths(order, &spec, state.wide(STRIP), viewport, gap);
        let Some(i) = order.iter().position(|id| id == tab) else {
            return Some((shown, Bounds::new(area.origin, gpui::size(px(width(spec.width, viewport, gap)), area.size.height))));
        };
        let (start, _) = span(&widths, gap, i);
        let origin = area.origin + point(px(lead(&widths, gap, viewport) + start), px(0.0));
        Some((shown, Bounds::new(origin, gpui::size(px(widths[i]), area.size.height))))
    }

    /// `pane.resize {width}` under a scrolling layout: the pane's column takes that
    /// share of the area, and the same call again puts it back. False when the
    /// shown layout doesn't scroll or there is no such pane.
    pub(super) fn widen_column(&mut self, pane: &str, share: f32) -> bool {
        if self.tab_columns().is_none() {
            return false;
        }
        let Some(tab) = self.model.tab_of(pane) else { return false };
        self.columns.borrow_mut().toggle_wide(STRIP, &tab.id, share);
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
        let (order, widths, offset) = {
            let mut state = self.columns.borrow_mut();
            state.arrange(STRIP, &live);
            let order = state.order(STRIP).to_vec();
            let widths = widths(&order, spec, state.wide(STRIP), viewport, gap);
            let focus = active.and_then(|a| order.iter().position(|id| id == a)).map(|i| (i, order[i].as_str()));
            let offset = state.follow(STRIP, focus, &widths, gap, viewport);
            (order, widths, offset)
        };
        let left = lead(&widths, gap, viewport) - offset;
        let mut strip = div()
            .absolute()
            .top_0()
            .bottom_0()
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
                        let Some(coast) = this.columns.borrow_mut().release(STRIP, now) else { return };
                        cx.spawn(async move |this, cx| {
                            loop {
                                cx.background_executor().timer(Duration::from_millis(8)).await;
                                let moving = this.update(cx, |this, cx| {
                                    cx.notify();
                                    this.columns.borrow_mut().coast(STRIP, coast, Instant::now())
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
                    this.columns.borrow_mut().nudge(STRIP, -dx, now);
                    cx.stop_propagation();
                    cx.notify();
                }))
                .child(strip)
                .into_any_element(),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::{State, lead, reveal, span, total, width, widths};
    use crate::layout::TabColumns;
    use std::time::{Duration, Instant};

    fn ids(ids: &[&str]) -> Vec<String> {
        ids.iter().map(|id| (*id).to_owned()).collect()
    }

    const HALF: TabColumns = TabColumns { width: 0.5 };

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

    #[test]
    fn the_strip_starts_in_the_sidebars_order_and_a_new_tab_goes_right_of_the_followed_one() {
        let mut state = State::default();
        state.arrange("tab", &["a", "b", "c"]);
        assert_eq!(state.order("tab"), ids(&["a", "b", "c"]));
        // The strip follows b; d and e are new, wherever the sidebar lists them.
        state.follow("tab", Some((1, "b")), &[500.0; 3], 0.0, 1000.0);
        state.arrange("tab", &["d", "a", "b", "c", "e"]);
        assert_eq!(state.order("tab"), ids(&["a", "b", "d", "e", "c"]));
        // A closed tab leaves; the others keep their places.
        state.arrange("tab", &["d", "a", "c", "e"]);
        assert_eq!(state.order("tab"), ids(&["a", "d", "e", "c"]));
        // Nothing followed (its tab is gone): a new one goes last.
        state.arrange("tab", &["a", "c", "d", "e", "f"]);
        assert_eq!(state.order("tab"), ids(&["a", "d", "e", "c", "f"]));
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
}
