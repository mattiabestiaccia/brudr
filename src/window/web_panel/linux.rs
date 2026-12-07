//! The web panel on Linux: a Chromium window that the `brudr-web` helper
//! (personal/pannelli/brudr-web) keeps over the block with Hyprland. A
//! Wayland app cannot put another process's window inside its own, so brudr
//! only tells the helper where its web blocks are: one JSON line on the
//! helper's standard input per change (`show`, `hide`, `close`). The end of
//! that input closes Chromium, so quitting brudr or leaving the layout does.
//!
//! The pure parts (declared blocks, availability, clipped rectangle) are
//! copies of the macOS module's, so the Mac code stays as it is.
use super::*;
use crate::layout::Content;
use gpui::{Bounds, Pixels, canvas, px};
use std::cell::RefCell;
use std::collections::HashMap;
use std::ffi::OsString;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::rc::Rc;
use std::time::{Duration, Instant};

/// A helper that would not start or ended is tried again after this long.
const RETRY: Duration = Duration::from_secs(5);
/// A slot narrower or lower than this is not worth a browser window.
const MIN_SIDE: f64 = 40.0;
const NEEDS: &str = "The web panel on Linux needs Hyprland, Chromium and the brudr-web helper";

#[derive(Default)]
pub(super) struct Panels(Rc<RefCell<State>>);

#[derive(Default)]
struct State {
    helper: Option<Helper>,
    layout: String,
    error: Option<String>,
    failed_at: Option<Instant>,
}

struct Helper {
    child: Option<Child>,
    stdin: Option<ChildStdin>,
    loaded: HashMap<String, Loaded>,
}

#[derive(Clone, Debug, PartialEq)]
struct Loaded {
    url: String,
    rect: Option<[f64; 4]>,
    window: [f64; 2],
}

#[derive(Clone, Debug, PartialEq)]
struct Placement {
    url: String,
    rect: [f64; 4],
}

pub(super) struct Frame {
    state: Rc<RefCell<State>>,
    visible: Rc<RefCell<HashMap<String, Placement>>>,
    declared: HashMap<String, String>,
    layout: String,
}

fn declared(tree: &Node) -> HashMap<String, String> {
    tree.walk()
        .into_iter()
        .filter_map(|n| match n.content() {
            Some(Content::Web { web }) => Some((n.id.clone(), web.url.clone())),
            _ => None,
        })
        .collect()
}

#[derive(Debug, Eq, PartialEq)]
enum Availability {
    Visible,
    Hidden,
    Removed,
}

fn availability<T>(
    declared: &HashMap<String, String>,
    visible: &HashMap<String, T>,
    id: &str,
    previous_url: &str,
) -> Availability {
    if declared.get(id).is_none_or(|url| url != previous_url) {
        Availability::Removed
    } else if visible.contains_key(id) {
        Availability::Visible
    } else {
        Availability::Hidden
    }
}

fn placed_rect(bounds: Bounds<Pixels>, clip: Bounds<Pixels>) -> Option<[f64; 4]> {
    let clipped = bounds.intersect(&clip);
    let p = |v: Pixels| f64::from(f32::from(v));
    let result = [
        p(clipped.origin.x),
        p(clipped.origin.y),
        p(clipped.size.width),
        p(clipped.size.height),
    ];
    (result.iter().all(|n| n.is_finite()) && result[2] >= MIN_SIDE && result[3] >= MIN_SIDE)
        .then_some(result)
}

fn message(op: &str, id: &str) -> String {
    serde_json::json!({ "op": op, "id": id }).to_string()
}

fn show_message(id: &str, placement: &Placement, window: [f64; 2]) -> String {
    serde_json::json!({
        "op": "show",
        "id": id,
        "url": placement.url,
        "rect": placement.rect,
        "window": window,
    })
    .to_string()
}

/// The protocol lines that bring the helper from `loaded` to this frame, in a
/// stable order; `loaded` becomes what the helper now has. A block that left
/// the layout or changed its URL is closed (a new URL opens a new window), one
/// that is only out of sight is hidden, and a visible one is shown again only
/// when its rectangle or brudr's window size changed.
fn plan(
    loaded: &mut HashMap<String, Loaded>,
    declared: &HashMap<String, String>,
    visible: HashMap<String, Placement>,
    window: [f64; 2],
) -> Vec<String> {
    let mut lines = Vec::new();
    let mut ids: Vec<String> = loaded.keys().cloned().collect();
    ids.sort();
    for id in ids {
        let Some(panel) = loaded.get_mut(&id) else {
            continue;
        };
        match availability(declared, &visible, &id, &panel.url) {
            Availability::Removed => {
                lines.push(message("close", &id));
                loaded.remove(&id);
            }
            Availability::Hidden if panel.rect.is_some() => {
                lines.push(message("hide", &id));
                panel.rect = None;
            }
            _ => {}
        }
    }
    let mut shown: Vec<(String, Placement)> = visible.into_iter().collect();
    shown.sort_by(|a, b| a.0.cmp(&b.0));
    for (id, placement) in shown {
        if loaded
            .get(&id)
            .is_some_and(|p| p.rect == Some(placement.rect) && p.window == window)
        {
            continue;
        }
        lines.push(show_message(&id, &placement, window));
        loaded.insert(
            id,
            Loaded {
                url: placement.url,
                rect: Some(placement.rect),
                window,
            },
        );
    }
    lines
}

/// Hyprland is what places the window; without it the helper is not started.
fn precheck(signature: Option<&str>) -> Result<(), String> {
    match signature {
        Some(s) if !s.is_empty() => Ok(()),
        _ => Err(format!("{NEEDS}: Hyprland is not running.")),
    }
}

/// `BRUDR_WEB` when set, else the copy personal/pannelli/installa-pannelli puts
/// in ~/.local/bin (the core's environment may not have it in PATH), else PATH.
fn helper_path(override_path: Option<OsString>, home: Option<OsString>) -> PathBuf {
    if let Some(p) = override_path.filter(|p| !p.is_empty()) {
        return PathBuf::from(p);
    }
    if let Some(home) = home.filter(|h| !h.is_empty()) {
        let installed = Path::new(&home).join(".local/bin/brudr-web");
        if installed.is_file() {
            return installed;
        }
    }
    PathBuf::from("brudr-web")
}

impl Helper {
    fn spawn(program: &Path, home: &Path, pid: u32) -> Result<Self, String> {
        let mut child = Command::new(program)
            .arg("--home")
            .arg(home)
            .arg("--pid")
            .arg(pid.to_string())
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::inherit())
            .spawn()
            .map_err(|e| format!("{NEEDS}: cannot start {}: {e}.", program.display()))?;
        let stdin = child.stdin.take();
        Ok(Self {
            child: Some(child),
            stdin,
            loaded: HashMap::new(),
        })
    }

    fn start() -> Result<Self, String> {
        precheck(std::env::var("HYPRLAND_INSTANCE_SIGNATURE").ok().as_deref())?;
        let home = crate::mods::app_dir();
        let home = home.canonicalize().unwrap_or(home);
        let program = helper_path(std::env::var_os("BRUDR_WEB"), std::env::var_os("HOME"));
        Self::spawn(&program, &home, std::process::id())
    }

    fn ended(&mut self) -> Option<String> {
        match self.child.as_mut()?.try_wait() {
            Ok(Some(status)) => Some(format!("{NEEDS}: brudr-web ended ({status}).")),
            _ => None,
        }
    }

    fn send(&mut self, lines: &[String]) -> Result<(), String> {
        if lines.is_empty() {
            return Ok(());
        }
        let stdin = self
            .stdin
            .as_mut()
            .ok_or_else(|| format!("{NEEDS}: no pipe to brudr-web."))?;
        let mut text = lines.join("\n");
        text.push('\n');
        stdin
            .write_all(text.as_bytes())
            .and_then(|()| stdin.flush())
            .map_err(|e| format!("{NEEDS}: brudr-web stopped reading ({e})."))
    }
}

impl Drop for Helper {
    fn drop(&mut self) {
        // The end of its input closes Chromium; reap the helper off the UI thread.
        drop(self.stdin.take());
        if let Some(mut child) = self.child.take() {
            std::thread::spawn(move || {
                let _ = child.wait();
            });
        }
    }
}

impl State {
    fn fail(&mut self, error: String) {
        self.helper = None;
        self.error = Some(error);
        self.failed_at = Some(Instant::now());
    }

    fn sync(
        &mut self,
        layout: String,
        declared: &HashMap<String, String>,
        visible: HashMap<String, Placement>,
        window: [f64; 2],
    ) {
        if self.layout != layout || declared.is_empty() {
            // Another layout starts clean, as on macOS: the helper closes Chromium.
            self.helper = None;
            self.error = None;
            self.failed_at = None;
            self.layout = layout;
        }
        if let Some(error) = self.helper.as_mut().and_then(Helper::ended) {
            self.fail(error);
        }
        if !visible.is_empty()
            && self.helper.is_none()
            && self.failed_at.is_none_or(|t| t.elapsed() >= RETRY)
        {
            match Helper::start() {
                Ok(helper) => {
                    self.helper = Some(helper);
                    self.error = None;
                    self.failed_at = None;
                }
                Err(error) => self.fail(error),
            }
        }
        let sent = self.helper.as_mut().map(|helper| {
            let lines = plan(&mut helper.loaded, declared, visible, window);
            helper.send(&lines)
        });
        if let Some(Err(error)) = sent {
            self.fail(error);
        }
    }
}

impl Panels {
    pub(super) fn frame(&self, layout: &str, tree: &Node) -> Frame {
        Frame {
            state: self.0.clone(),
            visible: Default::default(),
            declared: declared(tree),
            layout: layout.to_owned(),
        }
    }
}

impl Frame {
    /// Why the block is empty, when brudr knows: Chromium covers it otherwise.
    pub(super) fn error(&self) -> Option<String> {
        self.state.borrow().error.clone()
    }

    pub(super) fn slot(&self, id: &str, url: &str) -> impl IntoElement + use<> {
        let (id, url, visible) = (id.to_owned(), url.to_owned(), self.visible.clone());
        canvas(
            move |bounds, window, _| {
                if let Some(rect) = placed_rect(bounds, window.content_mask().bounds) {
                    visible.borrow_mut().insert(id, Placement { url, rect });
                }
            },
            |_, _, _, _| {},
        )
        .absolute()
        .size_full()
    }

    pub(super) fn finish(self, _cx: &mut Context<AppWindow>) -> Option<AnyElement> {
        if self.declared.is_empty() && self.state.borrow().helper.is_none() {
            return None;
        }
        // This last canvas paints after the normal layout: the slots have their
        // rectangles. Talk to the helper once outside GPUI's paint phase,
        // including a frame with no visible slots (that one hides them).
        let end = canvas(
            |_, _, _| {},
            move |_, _, window, cx| {
                window.defer(cx, move |window, _| {
                    let size = window.viewport_size();
                    let size = [
                        f64::from(f32::from(size.width)),
                        f64::from(f32::from(size.height)),
                    ];
                    let visible = self.visible.take();
                    self.state
                        .borrow_mut()
                        .sync(self.layout, &self.declared, visible, size);
                });
            },
        );
        Some(
            div()
                .absolute()
                .size(px(0.0))
                .child(end)
                .into_any_element(),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use gpui::{point, size};

    fn placement(url: &str, rect: [f64; 4]) -> Placement {
        Placement {
            url: url.to_owned(),
            rect,
        }
    }

    fn line(text: &str) -> serde_json::Value {
        serde_json::from_str(text).unwrap()
    }

    #[test]
    fn places_in_window_pixels_clips_to_the_visible_body_and_skips_tiny_slots() {
        let rect = |x, y, w, h| Bounds::new(point(px(x), px(y)), size(px(w), px(h)));
        let slot = rect(10.5, 20.0, 300.0, 180.0);
        assert_eq!(
            placed_rect(slot, rect(0.0, 30.0, 200.0, 140.0)),
            Some([10.5, 30.0, 189.5, 140.0])
        );
        assert_eq!(placed_rect(slot, rect(320.0, 30.0, 100.0, 150.0)), None);
        assert_eq!(placed_rect(slot, rect(0.0, 0.0, 100.0, 59.0)), None);
        assert_eq!(
            placed_rect(slot, rect(0.0, 0.0, 100.0, 60.0)),
            Some([10.5, 20.0, 89.5, 40.0])
        );
    }

    #[test]
    fn plan_shows_once_hides_shows_again_and_closes() {
        let mut tree: Node = serde_json::from_str(
            r#"{
              "id":"stack", "type":"stack", "children":[
                {"id":"web", "type":"block", "content":{"web":{"url":"https://example.com"}}},
                {"id":"other", "type":"block", "content":{"mod":"blank"}}
              ], "active":"web"
            }"#,
        )
        .unwrap();
        let window = [1200.0, 800.0];
        let rect = [10.5, 20.0, 300.0, 180.0];
        let shown = || HashMap::from([("web".to_owned(), placement("https://example.com", rect))]);
        let mut loaded = HashMap::new();

        let lines = plan(&mut loaded, &declared(&tree), shown(), window);
        assert_eq!(lines.len(), 1);
        assert_eq!(
            line(&lines[0]),
            serde_json::json!({"op": "show", "id": "web", "url": "https://example.com",
                "rect": [10.5, 20.0, 300.0, 180.0], "window": [1200.0, 800.0]})
        );
        // Nothing changed: nothing to say.
        assert!(plan(&mut loaded, &declared(&tree), shown(), window).is_empty());
        // brudr's window grew: the helper picks the window by its size, so say it again.
        assert_eq!(
            plan(&mut loaded, &declared(&tree), shown(), [1300.0, 800.0]).len(),
            1
        );

        assert!(tree.select("stack", "other"));
        let lines = plan(&mut loaded, &declared(&tree), HashMap::new(), window);
        assert_eq!(
            lines.iter().map(|l| line(l)).collect::<Vec<_>>(),
            vec![serde_json::json!({"op": "hide", "id": "web"})]
        );
        // Hidden once is enough.
        assert!(plan(&mut loaded, &declared(&tree), HashMap::new(), window).is_empty());

        assert!(tree.select("stack", "web"));
        let lines = plan(&mut loaded, &declared(&tree), shown(), window);
        assert_eq!(line(&lines[0])["op"], "show");

        // A new URL: the old window closes, a new one shows.
        let other: Node = serde_json::from_str(
            r#"{"id":"web", "type":"block", "content":{"web":{"url":"https://other.example"}}}"#,
        )
        .unwrap();
        let moved = HashMap::from([(
            "web".to_owned(),
            placement("https://other.example", rect),
        )]);
        let lines = plan(&mut loaded, &declared(&other), moved, window);
        assert_eq!(
            lines.iter().map(|l| line(l)["op"].clone()).collect::<Vec<_>>(),
            vec!["close", "show"]
        );
        assert_eq!(line(&lines[1])["url"], "https://other.example");

        // The block left the layout.
        let empty: Node =
            serde_json::from_str(r#"{"id":"x", "type":"block", "content":{"mod":"blank"}}"#)
                .unwrap();
        let lines = plan(&mut loaded, &declared(&empty), HashMap::new(), window);
        assert_eq!(
            lines.iter().map(|l| line(l)).collect::<Vec<_>>(),
            vec![serde_json::json!({"op": "close", "id": "web"})]
        );
        assert!(loaded.is_empty());
    }

    #[test]
    fn plan_lists_blocks_in_a_stable_order() {
        let declared = HashMap::from([
            ("b".to_owned(), "https://b.example".to_owned()),
            ("a".to_owned(), "https://a.example".to_owned()),
        ]);
        let visible = HashMap::from([
            ("b".to_owned(), placement("https://b.example", [0.0, 0.0, 100.0, 100.0])),
            ("a".to_owned(), placement("https://a.example", [100.0, 0.0, 100.0, 100.0])),
        ]);
        let lines = plan(&mut HashMap::new(), &declared, visible, [800.0, 600.0]);
        assert_eq!(
            lines.iter().map(|l| line(l)["id"].clone()).collect::<Vec<_>>(),
            vec!["a", "b"]
        );
    }

    #[test]
    fn needs_hyprland_and_finds_the_helper() {
        assert!(precheck(Some("abc_123")).is_ok());
        assert!(precheck(None).unwrap_err().contains("Hyprland"));
        assert!(precheck(Some("")).is_err());

        assert_eq!(
            helper_path(Some("/opt/brudr-web".into()), Some("/home/x".into())),
            PathBuf::from("/opt/brudr-web")
        );
        let home = std::env::temp_dir().join(format!("brudr-web-test-{}", std::process::id()));
        let bin = home.join(".local/bin");
        std::fs::create_dir_all(&bin).unwrap();
        assert_eq!(
            helper_path(None, Some(home.clone().into())),
            PathBuf::from("brudr-web")
        );
        std::fs::write(bin.join("brudr-web"), "").unwrap();
        assert_eq!(
            helper_path(Some("".into()), Some(home.clone().into())),
            bin.join("brudr-web")
        );
        std::fs::remove_dir_all(&home).unwrap();
    }

    #[test]
    fn a_missing_helper_is_an_error_not_a_panic() {
        let err = Helper::spawn(
            Path::new("/nonexistent/brudr-web"),
            Path::new("/tmp/brudr-home"),
            1,
        )
        .err()
        .unwrap();
        assert!(err.contains("cannot start /nonexistent/brudr-web"), "{err}");
    }

    #[test]
    fn the_helper_gets_home_pid_and_one_line_per_change() {
        let dir = std::env::temp_dir().join(format!("brudr-web-proto-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let out = dir.join("out");
        let script = dir.join("brudr-web");
        std::fs::write(
            &script,
            format!(
                "#!/bin/sh\nprintf '%s\\n' \"$*\" > '{0}'\ncat >> '{0}'\n",
                out.display()
            ),
        )
        .unwrap();
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        // A script just written can be "text file busy" while another test forks.
        let mut spawned = Helper::spawn(&script, Path::new("/tmp/brudr-home"), 42);
        for _ in 0..50 {
            if !matches!(&spawned, Err(e) if e.contains("busy")) {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
            spawned = Helper::spawn(&script, Path::new("/tmp/brudr-home"), 42);
        }
        let mut helper = spawned.unwrap();
        helper
            .send(&[message("hide", "web"), message("close", "web")])
            .unwrap();
        drop(helper);
        let mut text = String::new();
        for _ in 0..100 {
            text = std::fs::read_to_string(&out).unwrap_or_default();
            if text.lines().count() == 3 {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        let lines: Vec<&str> = text.lines().collect();
        assert_eq!(lines.first(), Some(&"--home /tmp/brudr-home --pid 42"));
        assert_eq!(
            lines[1..].iter().map(|l| line(l)).collect::<Vec<_>>(),
            vec![
                serde_json::json!({"op": "hide", "id": "web"}),
                serde_json::json!({"op": "close", "id": "web"})
            ]
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
