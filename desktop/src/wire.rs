//! Framed private pipes only. There is no server or network API in the renderer.
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::io::{self, BufRead, Write};
use std::sync::mpsc;
use std::thread;

#[derive(Default, Clone, Deserialize)]
#[serde(default)]
pub struct TeamSeat {
    pub seat: String, pub client: String, pub model: String, pub effort: String,
    pub route: String, pub billing: String, pub ask: String, pub why: String,
    pub adjustable: bool, pub after: Vec<String>, pub blind: bool, pub web: bool, pub waiting: String,
}

#[derive(Default, Clone, Deserialize)]
#[serde(default)]
pub struct TeamDraft {
    pub id: String, pub text: String, pub desk: String, pub available: Vec<String>, pub seats: Vec<TeamSeat>,
    pub calls: u32, pub material: String, pub facts: String, pub locked: bool, pub blocked: bool, pub notice: String,
}

#[derive(Default, Clone, Deserialize)]
#[serde(default)]
pub struct Item {
    pub draft: Option<TeamDraft>,
    pub cli: String,
    pub model: String,
    pub effort: String,
    pub handoff: bool,
    pub group_en: String,
    pub impression: String,
    pub legacy_note: bool,
    pub note_key: String,
    pub seat: String,
    pub key: String,
    pub provider: String,
    pub title: String,
    pub subtitle: String,
    pub origin: String,
    pub body: String,
    pub stamp: String,
    pub tag: String,
    pub route: String,
    pub enabled: bool,
    // Took part in the chat on screen, not merely set up in the project.
    pub joined: bool,
    pub busy: bool,
    pub pending: bool,
    pub quotable: bool,
    pub mentionable: bool,
    pub controlled: bool,
    #[serde(rename = "hiddenChat")]
    pub hidden_chat: bool,
    pub thinking: bool,
    pub local: bool,
    pub generated: bool,
    // Display only. Quotes, copies of an excerpt and checks use body/origin.
    pub full: String,
    pub said: String,
    pub mood: String,
    pub doing: String,
    // When the request started, in Unix milliseconds. Display only.
    pub since: f64,
    pub actual: String,
    // Free discussion rows carry both languages.
    pub body_en: String,
    pub subtitle_en: String,
    #[serde(rename = "forPosition")]
    pub for_position: String,
}

impl Item {
    // Only an explicit, still-busy request can animate. Keep unexpected
    // diagnostics visible rather than covering them with an activity hint.
    pub fn thinking(&self) -> bool {
        self.thinking && self.busy && !self.local && !self.hidden_chat && self.body.is_empty()
    }

    pub fn visible_message(&self) -> bool {
        !self.hidden_chat || !self.origin.is_empty()
    }
}

#[derive(Default, Deserialize)]
#[serde(default)]
pub struct Quota {
    pub title: String,
    pub tag: String,
    pub subtitle: String,
    pub remaining: Option<f32>,
    pub weekly: bool,
    pub five: Option<f32>,
    pub fresh: bool,
    pub held: bool,
}

#[derive(Default, Deserialize)]
#[serde(default)]
pub struct PoolReport {
    pub name: String,
    pub stamp: String,
    pub state: String,
    pub meters: Vec<Quota>,
}

// Facts resolved by the host for a short approval card. Never parsed out of
// display text, and never sent back: the answer only carries the request id.
#[derive(Default, Deserialize)]
#[serde(default)]
pub struct Seat {
    pub seat: String,
    pub target: String,
    pub client: String,
    pub model: String,
    pub effort: String,
    pub cloud: bool,
    pub plugins: bool,
    pub files: u32,
    pub rules: bool,
    pub ask: String,
    pub web: bool,
}
#[derive(Default, Deserialize)]
#[serde(default)]
pub struct Brief {
    pub subscriptions: Vec<String>,
    pub kind: String,
    pub seats: Vec<Seat>,
    pub text: String,
    pub number: u32,
    pub rounds: u32,
    pub earlier: bool,
    pub machine: String,
    pub calls: u32,
}

// One button, member or pre-check line of free discussion, decided by the host.
#[derive(Default, Clone, Deserialize)]
#[serde(default)]
pub struct MeetItem {
    pub key: String,
    pub title: String,
    pub title_en: String,
    pub detail: String,
    pub detail_en: String,
    pub tone: String,
    pub checked: bool,
    pub ok: bool,
    pub primary: bool,
    pub danger: bool,
    pub moderator: bool,
}

#[derive(Default, Deserialize)]
#[serde(default)]
pub struct Meet {
    pub on: bool,
    pub state: String,
    pub headline: String,
    pub headline_en: String,
    pub topic: String,
    pub setup: bool,
    pub ready: bool,
    pub limit: i32,
    pub note: String,
    pub note_en: String,
    pub members: Vec<MeetItem>,
    pub buttons: Vec<MeetItem>,
    pub checks: Vec<MeetItem>,
    pub rows: Vec<Item>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub project_name: String,
    pub library_only: bool,
    pub activity: Vec<Item>,
    pub group: String,
    pub groups: Vec<Item>,
    pub members: Vec<Item>,
    pub choices: HashMap<String, Vec<Item>>,
    pub jobs: Vec<Item>,
    #[serde(default)]
    pub tasks: Vec<Item>,
    #[serde(default)]
    pub events: Vec<Item>,
    pub quotas: Vec<Quota>,
    pub paused: bool,
    pub halted: bool,
    pub floor: f64,
    pub demo: bool,
    pub dark: bool,
    pub desk: bool,
    #[serde(default)]
    pub can_verify: bool,
    #[serde(default)]
    pub can_once: bool,
    #[serde(default)]
    pub access: String,
    #[serde(default)]
    pub remember: bool,
    pub cli_error: bool,
    pub running: i32,
    pub unresolved: i32,
    // Absent for a read-only library.
    #[serde(default)]
    pub discussion: Option<Meet>,
    // Threads that need the person, wherever the side panel is.
    #[serde(default)]
    pub waiting: i32,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Frame {
    State(Box<View>),
    Models(super::models::Catalog),
    Workspace { page:String, heading:String, context:String, preview:String, items:Vec<Item>, #[serde(default)] filters:Vec<Item>, #[serde(default)] buttons:Vec<Item>, #[serde(default)] hint:String, #[serde(default)] send:String, #[serde(default)] draft:Option<String>, #[serde(default)] live:bool },
    Question {
        id: String,
        message: String,
        details: Option<String>,
        #[serde(default)]
        brief: Option<Brief>,
        #[serde(default)]
        setting: bool,
    },
    Note {
        title: String,
        body: String,
        panel: bool,
        #[serde(default)]
        summary: String,
        #[serde(default)]
        fields: Vec<Item>,
        #[serde(default)]
        technical: Vec<Item>,
        #[serde(default)]
        trail: Vec<Item>,
        #[serde(default)]
        pools: Vec<PoolReport>,
    },
    Catalog {
        stage: String,
        info: String,
        items: Vec<Item>,
        body: String,
        id: String,
        project: String,
        folder: String,
        editable: bool,
    },
    Sessions {
        stage: String,
        info: String,
        items: Vec<Item>,
    },
    Library {
        stage: String,
        label: String,
        info: String,
        id: String,
        items: Vec<Item>,
        #[serde(default)]
        source: String,
        #[serde(default)]
        body: String,
        #[serde(default)]
        query: String,
        #[serde(default)]
        more: bool,
        #[serde(default)]
        previous: bool,
    },
    Local {
        stage: String,
        label: String,
        id: String,
        body: String,
        items: Vec<Item>,
    },
    Update {
        enabled: bool,
        available: bool,
        label: String,
        next: String,
        notes: String,
        token: String,
        stage: String,
        progress: i32,
    },
    Notify {
        event: String,
    },
    RestoreDraft {
        group: String,
        text: String,
    },
    Cancel,
    Show,
    // A path chosen in the system dialog.
    Picked {
        target: String,
        path: String,
    },
    // Hand the one window over to another project, keeping unsent words.
    Yield,
    Quit,
}

#[derive(Clone)]
pub struct Pipe(mpsc::Sender<Value>);
impl Pipe {
    pub fn flush(&self) {
        // The writer thread owns stdout. Give the last message time to leave.
        thread::sleep(std::time::Duration::from_millis(120));
    }
    pub fn send(&self, message: Value) {
        if self.0.send(message).is_err() {
            let _ = slint::quit_event_loop();
        }
    }
    pub fn connect(on_message: impl Fn(Frame) + Send + Sync + 'static) -> Self {
        let (tx, rx) = mpsc::channel::<Value>();
        thread::spawn(move || {
            let mut stdout = io::BufWriter::new(io::stdout().lock());
            for (seq, mut data) in rx.iter().enumerate() {
                data["seq"] = json!(seq + 1);
                if writeln!(stdout, "{data}")
                    .and_then(|_| stdout.flush())
                    .is_err()
                {
                    let _ = slint::quit_event_loop();
                    break;
                }
            }
        });
        let on_message = std::sync::Arc::new(on_message);
        thread::spawn(move || {
            for line in io::stdin().lock().lines() {
                let Ok(data) = line else { break };
                let Ok(frame) = serde_json::from_str::<Frame>(&data) else {
                    break;
                };
                let show = on_message.clone();
                if slint::invoke_from_event_loop(move || show(frame)).is_err() {
                    return;
                }
            }
            // EOF invalidates all capabilities. Never silently reconnect
            // with an old confirmation, request, attachment or draft.
            let _ = slint::quit_event_loop();
        });
        Self(tx)
    }
}

#[cfg(test)]
impl Pipe {
    pub fn capture() -> (Self, mpsc::Receiver<Value>) {
        let (tx, rx) = mpsc::channel();
        (Self(tx), rx)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chat_flags_follow_the_explicit_request_not_a_busy_slot() {
        let mut row = serde_json::from_value::<Item>(json!({"busy":true})).unwrap();
        assert!(row.visible_message() && !row.thinking());
        row.thinking = true;
        assert!(row.thinking());
        row.body = "blocked".into();
        assert!(!row.thinking());
        row.body.clear();
        row.busy = false;
        assert!(!row.thinking());
        row.busy = true;
        row.local = true;
        assert!(!row.thinking());
        let mut hidden = serde_json::from_value::<Item>(json!({
            "hiddenChat":true,"busy":true,"thinking":true
        }))
        .unwrap();
        assert!(!hidden.visible_message() && !hidden.thinking());
        hidden.origin = "my prompt".into();
        assert!(hidden.visible_message() && !hidden.thinking());
    }
}
