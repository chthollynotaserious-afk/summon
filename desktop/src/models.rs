//! The private desktop pipe owns discovery, binding checks and commits.
//! Keep an unsaved draft here, independent of refreshes and of the active pin.
use crate::{App, ModelChoice, wire::Pipe};
use serde::Deserialize;
use serde_json::json;
use slint::{ModelRc, VecModel};

#[derive(Default, Deserialize, Clone)]
#[serde(default)]
struct Entry {
    model: String,
    levels: Vec<String>,
    saved: String,
    source: String,
    provider: String,
    billing: String,
    recommend: String,
    reason: String,
    known: bool,
    required: bool,
    current: bool,
    alias: bool,
    variant: bool,
}
impl Entry {
    fn row(&self) -> ModelChoice {
        ModelChoice {
            model: self.model.as_str().into(),
            levels: ModelRc::new(VecModel::from(self.levels.iter().map(|s| s.as_str().into()).collect::<Vec<_>>())),
            source: self.source.as_str().into(),
            provider: self.provider.as_str().into(),
            billing: self.billing.as_str().into(),
            recommend: self.recommend.as_str().into(),
            reason: self.reason.as_str().into(),
            known: self.known,
            required: self.required,
            current: self.current,
            alias: self.alias,
            variant: self.variant,
        }
    }
    fn valid(&self, effort: &str) -> bool {
        self.reason.is_empty() && !self.model.is_empty() &&
            if effort.is_empty() { !self.required } else { self.levels.iter().any(|x| x == effort) }
    }
}

#[derive(Default, Deserialize)]
#[serde(default)]
pub struct Catalog {
    id: String,
    request: String,
    token: String,
    info: String,
    items: Vec<Entry>,
    manual: bool,
    done: bool,
    busy: bool,
}

#[derive(Default)]
pub struct Editor {
    serial: u64,
    pending_id: String,
    catalog: Catalog,
    query: String,
    draft: Option<(String, String)>,
    manual_id: Option<String>,
}
impl Editor {
    fn list(&self, app: &App) {
        let rows = self.catalog.items.iter().filter(|e|
            self.query.is_empty() || e.model.to_lowercase().contains(&self.query)
                || e.provider.to_lowercase().contains(&self.query)
        ).map(Entry::row).collect::<Vec<_>>();
        app.set_model_list(ModelRc::new(VecModel::from(rows)));
    }
    fn chosen(&self) -> (Entry, String) {
        if let Some((id, effort)) = &self.draft {
            if let Some(e) = self.catalog.items.iter().find(|x| x.model == *id) {
                return (e.clone(), effort.clone());
            }
            if self.catalog.manual && self.manual_id.as_ref() == Some(id) {
                return (Entry { model: id.clone(), ..Default::default() }, String::new());
            }
            // Never reinterpret a delisted selection as a manually supplied ID.
            return (Entry::default(), String::new());
        }
        let e = self.catalog.items.iter().find(|x| x.current).cloned().unwrap_or_default();
        let effort = e.saved.clone();
        (e, effort)
    }
    fn paint(&self, app: &App) {
        let (entry, effort) = self.chosen();
        app.set_model_pick(entry.row());
        app.set_model_valid(entry.valid(&effort));
        app.set_model_effort(effort.into());
    }
    pub fn receive(&mut self, app: &App, data: Catalog) {
        if app.get_modal() != "models" || data.request != self.serial.to_string() || data.id != self.pending_id { return; }
        app.set_model_saving(false);
        app.set_model_loading(data.busy);
        if data.done {
            app.set_modal("".into());
            return;
        }
        app.set_model_info(data.info.as_str().into());
        // The host starts a refresh with only the configured pin. Keep the
        // previous list interactive until the full replacement arrives.
        if data.id == "*" || (data.busy && !self.catalog.items.is_empty()) { return; }
        app.set_model_current(data.items.iter().find(|e|e.current).map(Entry::row).unwrap_or_default());
        app.set_model_manual(data.manual);
        self.catalog = data;
        self.list(app);
        self.paint(app);
    }
    pub fn act(&mut self, app: &App, pipe: &Pipe, op: &str, arg: &str) {
        if app.get_modal() != "models" || (op != "open" && app.get_model_saving()) { return; }
        match op {
            "open" => {
                *self = Self { serial: self.serial, ..Default::default() };
                app.set_model_focus(arg.into());
                app.set_model_info("".into());
                app.set_model_current(Default::default());
                app.set_model_manual(false);
                self.list(app);
                self.paint(app);
            }
            "filter" => {
                self.query = arg.trim().to_lowercase();
                return self.list(app);
            }
            "pick" => {
                if let Some(e) = self.catalog.items.iter().find(|e| e.model == arg) {
                    self.manual_id = None;
                    self.draft = Some((e.model.clone(), e.saved.clone()));
                } else if self.catalog.manual && !arg.trim().is_empty() && arg == arg.trim() {
                    self.manual_id = Some(arg.to_owned());
                    self.draft = Some((arg.to_owned(), String::new()));
                }
                return self.paint(app);
            }
            "level" => {
                let (e, _) = self.chosen();
                if e.valid(arg) { self.draft = Some((e.model, arg.to_owned())); }
                return self.paint(app);
            }
            "apply" | "reset" if app.get_model_loading() || self.catalog.token.is_empty() => return,
            "apply" if app.get_model_valid() => {}
            "reset" | "refresh" => {}
            _ => return,
        }
        let seat = app.get_model_seat();
        self.pending_id = if op == "reset" && arg == "*" { "*".into() } else { seat.key.to_string() };
        let (e, effort) = self.chosen();
        let saving = matches!(op, "reset" | "apply");
        app.set_model_saving(saving);
        app.set_model_loading(!saving);
        self.serial += 1;
        let mut request = json!({"action":"models","op":op,"id":self.pending_id,
            "request":self.serial.to_string(),"token":self.catalog.token,
            "model":if op=="apply" { e.model.as_str() } else { seat.model.as_str() },
            "effort":if op=="apply" { effort.as_str() } else { "" },
            "group":app.get_group().as_str(),"english":app.get_english()});
        if !seat.proposal.is_empty() {
            request["teamId"] = json!(seat.proposal.as_str());
        }
        pipe.send(request);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refresh_never_replaces_selection_or_turns_it_into_manual_input() {
        let mut editor = Editor::default();
        editor.catalog.manual = true;
        editor.catalog.items.push(Entry { model:"a".into(), current:true, saved:"low".into(), levels:vec!["low".into()], ..Default::default() });
        assert_eq!(editor.chosen().1, "low");
        editor.draft = Some(("b".into(), "high".into()));
        assert!(!editor.chosen().0.valid(""));
        editor.catalog.items.push(Entry {model:"b".into(), required:true, levels:vec!["low".into()], ..Default::default()});
        let (entry, effort) = editor.chosen();
        assert_eq!(effort, "high");
        assert!(!entry.valid(&effort));
        assert!(!entry.valid(""));
        assert!(entry.valid("low"));
    }
}
