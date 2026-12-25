//! Where an app's windows are on the Hyprland desktop, and how to put them back
//! there without moving the person. Other desktops do not say, and nothing here
//! guesses. The dispatchers and rules are those of Hyprland's Lua configuration.

use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

/// Runs `hyprctl` with these arguments. `None` when it fails.
pub type Ctl<'a> = dyn Fn(&[&str]) -> Option<String> + 'a;

/// One window as `hyprctl -j clients` lists it.
#[derive(Debug, Deserialize)]
struct Client {
    address: String,
    pid: i32,
    mapped: bool,
    class: String,
    workspace: Workspace,
}

#[derive(Debug, Deserialize)]
struct Workspace {
    name: String,
}

/// A window and the workspace it is on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Spot {
    pub class: String,
    /// As a rule or a dispatcher takes it: `5`, `special:name` or `name:name`.
    pub workspace: String,
}

/// How long to wait for a started app's window, and how long the rule stays
/// after it came, for an app that opens a splash window first.
#[derive(Debug, Clone, Copy)]
pub struct Waits {
    pub window: Duration,
    pub settle: Duration,
}

pub const WAITS: Waits = Waits {
    window: Duration::from_secs(20),
    settle: Duration::from_secs(3),
};

fn clients(ctl: &Ctl) -> Option<Vec<Client>> {
    let list: Vec<Client> = serde_json::from_str(&ctl(&["-j", "clients"])?).ok()?;
    Some(list.into_iter().filter(|c| c.mapped).collect())
}

fn target(name: &str) -> String {
    if name.starts_with("special") || name.bytes().all(|b| b.is_ascii_digit()) {
        name.into()
    } else {
        format!("name:{name}")
    }
}

/// The open windows of an app, one for each window class: those of its processes,
/// and those named after it. `None` when the desktop does not say.
pub fn spots(ctl: &Ctl, pids: &[i32], id: &str) -> Option<Vec<Spot>> {
    let mut found: Vec<Spot> = Vec::new();
    for client in clients(ctl)? {
        let ours = pids.contains(&client.pid) || client.class.eq_ignore_ascii_case(id);
        if ours && !found.iter().any(|s| s.class == client.class) {
            found.push(Spot {
                workspace: target(&client.workspace.name),
                class: client.class,
            });
        }
    }
    Some(found)
}

/// Text inside a Lua string. `None` for what does not belong in one.
fn lua(text: &str) -> Option<String> {
    (!text.chars().any(char::is_control)).then(|| text.replace('\\', "\\\\").replace('"', "\\\""))
}

/// A regular expression that matches exactly `class`.
fn exactly(class: &str) -> String {
    let mut out = String::from("^");
    for c in class.chars() {
        if "\\.+*?()|[]{}^$".contains(c) {
            out.push('\\');
        }
        out.push(c);
    }
    out.push('$');
    out
}

fn ran(ctl: &Ctl, args: &[&str]) -> bool {
    ctl(args).is_some_and(|answer| answer.trim() == "ok")
}

fn rule_name(id: &str, number: usize) -> String {
    format!("orbit-restore-{id}-{number}")
}

/// Has the next windows of these classes open on their old workspaces, unseen
/// and without taking the focus.
pub fn hold(ctl: &Ctl, id: &str, spots: &[Spot]) {
    for (number, spot) in spots.iter().enumerate() {
        // A rule for no class would take every such window; this one is moved
        // once it is there.
        if spot.class.is_empty() {
            continue;
        }
        let name = rule_name(id, number);
        let (Some(name), Some(class), Some(workspace)) =
            (lua(&name), lua(&exactly(&spot.class)), lua(&spot.workspace))
        else {
            continue;
        };
        let rule = format!(
            "hl.window_rule({{name=\"{name}\",match={{class=\"{class}\"}},\
             workspace=\"{workspace} silent\",suppress_event=\"activate activatefocus\",\
             enabled=true}})"
        );
        if !ran(ctl, &["eval", &rule]) {
            eprintln!("Hyprland did not take the rule for {id}.");
        }
    }
}

/// Switches the rules off, so that opening the app by hand is as before.
fn release(ctl: &Ctl, id: &str, spots: &[Spot]) {
    for number in 0..spots.len() {
        if let Some(name) = lua(&rule_name(id, number)) {
            let off = format!("hl.window_rule({{name=\"{name}\",enabled=false}})");
            ran(ctl, &["eval", &off]);
        }
    }
}

/// Waits for the windows of the processes `pids` (or named after the app), lets
/// the rules go, and moves a window that still landed somewhere else.
pub fn settle(ctl: &Ctl, id: &str, pids: &dyn Fn() -> Vec<i32>, spots: &[Spot], waits: Waits) {
    let started = Instant::now();
    let came = |ctl: &Ctl| {
        let pids = pids();
        clients(ctl).is_some_and(|list| {
            list.iter().any(|c| {
                pids.contains(&c.pid)
                    || spots
                        .iter()
                        .any(|s| !s.class.is_empty() && s.class == c.class)
            })
        })
    };
    while !came(ctl) && started.elapsed() < waits.window {
        thread::sleep(Duration::from_millis(200));
    }
    thread::sleep(waits.settle);
    release(ctl, id, spots);
    let pids = pids();
    for client in clients(ctl).unwrap_or_default() {
        let Some(spot) = spots.iter().find(|s| s.class == client.class) else {
            continue;
        };
        if !pids.contains(&client.pid) || target(&client.workspace.name) == spot.workspace {
            continue;
        }
        let (Some(workspace), Some(address)) = (lua(&spot.workspace), lua(&client.address)) else {
            continue;
        };
        let to = format!(
            "hl.dsp.window.move({{workspace=\"{workspace}\",window=\"address:{address}\",follow=false}})"
        );
        ran(ctl, &["dispatch", &to]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    const LIST: &str = r#"[
      {"address":"0x1","pid":10,"mapped":true,"class":"boxcar","workspace":{"id":5,"name":"5"}},
      {"address":"0x2","pid":11,"mapped":true,"class":"underpass","workspace":{"name":"special:scratch"}},
      {"address":"0x3","pid":12,"mapped":false,"class":"cueform","workspace":{"id":1,"name":"1"}},
      {"address":"0x4","pid":13,"mapped":true,"class":"Other.App","workspace":{"id":-1337,"name":"mail"}}
    ]"#;

    const NOW: Waits = Waits {
        window: Duration::ZERO,
        settle: Duration::ZERO,
    };

    fn at(pid: i32, id: &str) -> Vec<String> {
        let ctl = |_: &[&str]| Some(LIST.to_string());
        let spots = spots(&ctl, &[pid], id).unwrap();
        spots.into_iter().map(|s| s.workspace).collect()
    }

    #[test]
    fn a_window_is_found_on_its_workspace() {
        assert_eq!(at(10, "x"), ["5"]);
        assert_eq!(at(11, "x"), ["special:scratch"]);
        assert_eq!(at(13, "x"), ["name:mail"]);
        // By its name, when the window belongs to a process Orbit did not count.
        assert_eq!(at(99, "boxcar"), ["5"]);
    }

    #[test]
    fn a_hidden_window_and_another_programs_window_do_not_count() {
        assert!(at(12, "cueform").is_empty());
        assert!(at(99, "x").is_empty());
    }

    #[test]
    fn a_desktop_that_does_not_answer_says_nothing() {
        assert_eq!(spots(&|_| None, &[10], "boxcar"), None);
        assert_eq!(spots(&|_| Some("unknown request".into()), &[10], "x"), None);
    }

    #[test]
    fn the_rule_is_set_then_switched_off_and_a_stray_window_is_moved() {
        let calls = RefCell::new(Vec::new());
        let ctl = |args: &[&str]| {
            calls.borrow_mut().push(args.join(" "));
            Some(if args[0] == "-j" { LIST } else { "ok\n" }.to_string())
        };
        let spots = [Spot {
            class: "boxcar".into(),
            workspace: "2".into(),
        }];
        hold(&ctl, "boxcar", &spots);
        settle(&ctl, "boxcar", &|| vec![10], &spots, NOW);
        let calls: Vec<String> = calls
            .into_inner()
            .into_iter()
            .filter(|c| c != "-j clients")
            .collect();
        assert_eq!(
            calls,
            [
                r#"eval hl.window_rule({name="orbit-restore-boxcar-0",match={class="^boxcar$"},workspace="2 silent",suppress_event="activate activatefocus",enabled=true})"#,
                r#"eval hl.window_rule({name="orbit-restore-boxcar-0",enabled=false})"#,
                r#"dispatch hl.dsp.window.move({workspace="2",window="address:0x1",follow=false})"#,
            ]
        );
    }

    #[test]
    fn a_window_that_landed_right_is_left_alone() {
        let moved = RefCell::new(false);
        let ctl = |args: &[&str]| {
            *moved.borrow_mut() |= args[0] == "dispatch";
            Some(if args[0] == "-j" { LIST } else { "ok" }.to_string())
        };
        let spots = [Spot {
            class: "boxcar".into(),
            workspace: "5".into(),
        }];
        settle(&ctl, "boxcar", &|| vec![10], &spots, NOW);
        assert!(!moved.into_inner());
    }

    #[test]
    fn a_window_without_a_class_gets_no_rule() {
        let ctl = |_: &[&str]| -> Option<String> { panic!("no rule to set") };
        hold(
            &ctl,
            "vortexmc",
            &[Spot {
                class: String::new(),
                workspace: "2".into(),
            }],
        );
    }

    #[test]
    fn a_class_cannot_break_out_of_the_rule() {
        assert_eq!(exactly("Other.App"), r"^Other\.App$");
        assert_eq!(lua(r#"a"b\c"#).unwrap(), r#"a\"b\\c"#);
        assert_eq!(lua("a\nb"), None);
    }
}
