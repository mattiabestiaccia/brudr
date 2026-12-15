//! Personal brudr: the scrolling arrangement of the shown tab.
//!
//! A layout's tab block with `"columns"` draws the tab's top-level panes as
//! columns of a fixed share of the tab area, side by side in a strip that
//! scrolls sideways and follows the focused pane. One column alone sits in the
//! middle. The tab's tree is unchanged, so the same tab under a layout without
//! `"columns"` tiles as before. Weights of the top-level panes are not read
//! here: a column's width is the layout's share, or the wide share for the
//! column `pane.resize {width}` widened.

use super::*;
use crate::layout::TabColumns;

/// Where each tab's strip is scrolled to, and what it followed last.
#[derive(Default)]
pub(super) struct State {
    tabs: HashMap<String, Strip>,
}

#[derive(Default)]
struct Strip {
    offset: f32,
    focus: Option<String>,
    columns: usize,
    viewport: f32,
    /// The widened column and its share of the tab area.
    wide: Option<(String, f32)>,
}

impl State {
    /// The strip's offset, after bringing the focused column into view when the
    /// focus, the number of columns or the area changed since the last frame.
    fn follow(&mut self, tab: &str, focus: Option<(usize, &str)>, widths: &[f32], gap: f32, viewport: f32) -> f32 {
        let strip = self.tabs.entry(tab.to_owned()).or_default();
        let focus_id = focus.map(|(_, id)| id);
        let changed = strip.focus.as_deref() != focus_id || strip.columns != widths.len() || strip.viewport != viewport;
        if changed && let Some((i, _)) = focus {
            let (start, end) = span(widths, gap, i);
            strip.offset = reveal(strip.offset, start, end, viewport);
        }
        strip.focus = focus_id.map(str::to_owned);
        strip.columns = widths.len();
        strip.viewport = viewport;
        strip.offset = strip.offset.clamp(0.0, (total(widths, gap) - viewport).max(0.0));
        strip.offset
    }

    /// Scrolls a tab's strip by hand; the next frame clamps it.
    fn nudge(&mut self, tab: &str, by: f32) {
        if let Some(strip) = self.tabs.get_mut(tab) {
            strip.offset += by;
        }
    }

    fn wide(&self, tab: &str) -> Option<(&str, f32)> {
        self.tabs.get(tab).and_then(|s| s.wide.as_ref()).map(|(id, share)| (id.as_str(), *share))
    }

    /// Widens a column to `share` of the area; the same call again puts it back.
    pub(super) fn toggle_wide(&mut self, tab: &str, column: &str, share: f32) {
        let strip = self.tabs.entry(tab.to_owned()).or_default();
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

/// The tab's columns (the visible children of its root row) and their widths.
fn columns<'a>(root: &'a Node, spec: &TabColumns, wide: Option<(&str, f32)>, viewport: f32, gap: f32) -> (Vec<&'a Node>, Vec<f32>) {
    let nodes: Vec<&Node> = root.children().iter().filter(|n| !n.hidden).collect();
    let widths = nodes
        .iter()
        .map(|n| match wide {
            Some((id, share)) if id == n.id => width(share, viewport, gap),
            _ => width(spec.width, viewport, gap),
        })
        .collect();
    (nodes, widths)
}

/// The top-level child of `root` that is or holds `id`.
pub(super) fn column_of<'a>(root: &'a Node, id: &str) -> Option<&'a Node> {
    root.children().iter().find(|n| n.id == id || n.find(id).is_some())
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

    /// The column that is or holds `target`, and its bounds in a strip that starts
    /// at `area`'s origin (the strip's scroll offset is left out: sizes and
    /// neighbors don't depend on it). None when `shown` isn't a strip of columns.
    pub(super) fn column_bounds<'a>(&self, tab: &str, shown: &'a Node, target: &str, area: Bounds<Pixels>, frame: Option<&PaneFrame>, zoom: f32) -> Option<(&'a Node, Bounds<Pixels>)> {
        let (_, spec) = self.tab_columns()?;
        if shown.is_pane() {
            return None;
        }
        let viewport = f32::from(area.size.width);
        let gap = pane_size::gap(shown, frame) * zoom;
        let state = self.columns.borrow();
        let (nodes, widths) = columns(shown, &spec, state.wide(tab), viewport, gap);
        let i = nodes.iter().position(|n| n.id == target || n.find(target).is_some())?;
        let (start, _) = span(&widths, gap, i);
        let origin = area.origin + point(px(lead(&widths, gap, viewport) + start), px(0.0));
        Some((nodes[i], Bounds::new(origin, gpui::size(px(widths[i]), area.size.height))))
    }

    /// Whether a new terminal asked for `space` (none: the active one) can be a
    /// column: the shown layout scrolls, and the space is the one on screen with
    /// a pane to stand beside.
    pub(super) fn new_tab_is_a_column(&self, space: Option<&str>) -> bool {
        let active = self.model.active_space().map(|s| s.id.as_str());
        self.tab_columns().is_some() && active.is_some() && space.is_none_or(|s| Some(s) == active) && self.model.focused_pane().is_some()
    }

    /// `pane.resize {width}` under a scrolling layout: the pane's column takes that
    /// share of the area, and the same call again puts it back. False when the
    /// shown layout doesn't scroll or the pane isn't in the shown tab.
    pub(super) fn widen_column(&mut self, pane: &str, share: f32) -> bool {
        if self.tab_columns().is_none() {
            return false;
        }
        let Some(tab) = self.model.active_tab() else { return false };
        let Some(column) = column_of(&tab.root, pane) else { return false };
        self.columns.borrow_mut().toggle_wide(&tab.id, &column.id, share);
        true
    }

    /// The shown tab as a strip of columns in the tab block `context`.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn render_columns(
        &self,
        context: &Node,
        tab: &Tab,
        spec: &TabColumns,
        focused: &HashSet<String>,
        frame: Option<pane_size::TabFrame<'_>>,
        scope: corners::Scope<'_>,
        rendered_dividers: &mut HashSet<(String, usize)>,
        cx: &mut Context<Self>,
    ) -> Option<AnyElement> {
        let root = tab.shown();
        if root.is_pane() {
            return None;
        }
        let zoom = settings::zoom();
        let (_, x) = pane_size::padding(context);
        // The area the block was last drawn with; before its first frame, tile.
        let viewport = f32::from(self.bounds.borrow().get(&context.id)?.size.width) - 2.0 * x * zoom;
        if viewport <= 1.0 {
            return None;
        }
        let gap = pane_size::gap(root, frame.map(|f| f.style)) * zoom;
        let (nodes, widths, offset) = {
            let mut state = self.columns.borrow_mut();
            let (nodes, widths) = columns(root, spec, state.wide(&tab.id), viewport, gap);
            let focus = tab.focused_pane().and_then(|p| nodes.iter().position(|n| n.id == p || n.find(&p).is_some()));
            let focus = focus.map(|i| {
                let node: &Node = nodes[i];
                (i, node.id.as_str())
            });
            let offset = state.follow(&tab.id, focus, &widths, gap, viewport);
            (nodes, widths, offset)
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
        for (node, width) in nodes.iter().zip(&widths) {
            let slot = div().relative().flex().flex_none().w(px(*width)).h_full().min_h_0();
            strip = strip.child(slot.child(self.render_node(node, focused, frame, scope, rendered_dividers, None, cx)));
        }
        let id = tab.id.clone();
        Some(
            div()
                .id("tab-columns")
                .relative()
                .size_full()
                .overflow_hidden()
                // A sideways swipe or tilt scrolls the strip; up and down stay with the terminal.
                // Terminals let it through (terminal.rs, STRIP_SCROLLS).
                .on_scroll(cx.listener(move |this, event: &ScrollEvent, window, cx| {
                    if !crate::terminal::sideways(event.delta) {
                        return;
                    }
                    let dx = f32::from(event.delta.pixel_delta(window.line_height()).x);
                    this.columns.borrow_mut().nudge(&id, -dx);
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
    use super::{State, columns, lead, reveal, span, total, width};
    use crate::layout::{Axis, Content, Node, TabColumns};

    fn pane(id: &str) -> Node {
        Node::block(id, Content::Terminal { terminal: format!("t-{id}") })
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
        let root = Node::container("tab", Axis::Row, vec![pane("a")]);
        let (nodes, widths) = columns(&root, &HALF, None, 1000.0, 0.0);
        assert_eq!((nodes.len(), widths.clone()), (1, vec![500.0]));
        assert_eq!(lead(&widths, 0.0, 1000.0), 250.0);
    }

    #[test]
    fn weights_from_tiling_are_not_read_and_the_widened_column_takes_its_share() {
        let mut root = Node::container("tab", Axis::Row, vec![pane("a")]);
        root.split("a", Axis::Row, pane("b"), "s1".into());
        root.split("b", Axis::Row, pane("c"), "s2".into());
        let (nodes, widths) = columns(&root, &HALF, Some(("b", 0.6)), 1000.0, 0.0);
        assert_eq!(nodes.iter().map(|n| n.id.as_str()).collect::<Vec<_>>(), ["a", "b", "c"]);
        assert_eq!(widths, [500.0, 600.0, 500.0]);
        assert_eq!(span(&widths, 0.0, 2), (1100.0, 1600.0));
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
        state.nudge("tab", -700.0);
        assert_eq!(state.follow("tab", Some((3, "d")), &widths, 0.0, 1000.0), 300.0);
        // Focus moves: the strip follows again, and never leaves the columns.
        assert_eq!(state.follow("tab", Some((0, "a")), &widths, 0.0, 1000.0), 0.0);
        state.nudge("tab", 5000.0);
        assert_eq!(state.follow("tab", Some((0, "a")), &widths, 0.0, 1000.0), 1000.0);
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
