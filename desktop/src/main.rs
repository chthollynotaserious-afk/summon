#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

mod composer;
mod guide;
mod models;
mod labels;
mod language;
mod launcher;
mod portrait;
mod presentation;
mod preview;
mod reports;
mod shell;
mod typography;
#[cfg(windows)]
mod win_idle;
#[cfg(any(windows, test))]
mod window_frame;
mod wire;
use labels::label;
use presentation::{List, rows};
use serde_json::json;
use slint::winit_030::{EventResult, WinitWindowAccessor, winit};
use slint::{ComponentHandle, ModelRc, SharedString, VecModel};
use std::sync::{Arc, Mutex};
use wire::{Frame, Item, Meet, MeetItem, Pipe, View};

slint::slint! {
    #[edition = "1.19"]
    export { App, Portrait, Ask, Row, TeamEntry, Meter, PoolGroup, Fragment, ClientDraft, Choice, ComposeMode, TextPart, MeetButton, MeetView, ModelChoice } from "ui/app.slint";
}

fn meter(q: &wire::Quota) -> Meter {
    let fraction = q.remaining.filter(|n| (0.0..=1.0).contains(n));
    Meter {
        title: q.title.as_str().into(),
        tag: q.tag.as_str().into(),
        detail: q.subtitle.as_str().into(),
        fraction: fraction.unwrap_or_default(),
        known: fraction.is_some(),
        weekly: q.weekly,
        five: q.five.unwrap_or(-1.0),
        fresh: q.fresh,
        held: q.held,
    }
}

fn ticket_state(tag: &str) -> &'static str {
    match tag {
        "待核实" => "unknown",
        "已回复" => "replied",
        "待验收" => "pending",
        "已验证" => "verified",
        _ => "",
    }
}

fn project_row(item: &Item) -> Row {
    let mut result = row(item);
    if matches!(item.mood.as_str(), "say" | "result" | "note") {
        result.parts = typography::markdown(&item.body);
    }
    result
}
fn report_row(item: &Item) -> Row {
    let mut r = row(item);
    if matches!(item.key.as_str(), "markdown" | "section") {
        r.parts = typography::markdown(item.body.as_str());
    }
    r
}
// Omit a repeated client name from the compact caption only. The model
// picker, accessibility label, approval records and route keep the exact model ID.
fn model_caption<'a>(cli: &str, model: &'a str) -> &'a str {
    if let Some((prefix, name)) = model.split_once('/')
        && !prefix.is_empty() && !name.is_empty()
        && prefix.replace('-', " ").eq_ignore_ascii_case(cli)
    {
        return name;
    }
    model
}

fn row(item: &Item) -> Row {
    Row {
        // Interpret the host's existing status before any display translation.
        state: ticket_state(&item.tag).into(),
        key: item.key.as_str().into(),
        cli: item.cli.as_str().into(),
        model: item.model.as_str().into(),
        model_caption: model_caption(&item.cli, &item.model).into(),
        effort: item.effort.as_str().into(),
        impression: item.impression.as_str().into(),
        legacy_note: item.legacy_note,
        note_key: item.note_key.as_str().into(),
        handoff: item.handoff,
        provider: item.provider.as_str().into(),
        title: item.title.as_str().into(),
        initial: item
            .title
            .chars()
            .next()
            .map(|c| c.to_uppercase().to_string())
            .unwrap_or_else(|| "?".into())
            .into(),
        subtitle: item.subtitle.as_str().into(),
        origin: item.origin.as_str().into(),
        body: item.body.as_str().into(),
        display_body: Default::default(),
        batch_state: Default::default(), batch_id: Default::default(), batch_team: Default::default(),
        parts: Default::default(),
        stamp: item.stamp.as_str().into(),
        tag: item.tag.as_str().into(),
        route: item.route.as_str().into(),
        enabled: item.enabled,
        busy: item.busy,
        quotable: item.quotable,
        mentionable: item.mentionable,
        controlled: item.controlled,
        hidden_chat: item.hidden_chat,
        thinking: item.thinking(),
        local: item.local,
        full: item.full.as_str().into(),
        said: item.said.as_str().into(),
        mood: item.mood.as_str().into(),
        note: Default::default(),
        actual: item.actual.as_str().into(),
        doing: item.doing.as_str().into(),
        waited: waited(item.since),
        ..Default::default()
    }
}
fn waited(since: f64) -> i32 {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0., |t| t.as_millis() as f64);
    if since > 0. {
        ((now - since) / 1000.).clamp(0., 86400.) as i32
    } else {
        0
    }
}
fn restore(app: &App) {
    let _ = app.show();
    app.set_obscured(false);
    app.window().with_winit_window(|w| {
        w.set_minimized(false);
        w.focus_window()
    });
}
fn fit_display(app: &App) {
    let window = app.window();
    let Some(Some(screen)) =
        window.with_winit_window(|w| w.current_monitor().or_else(|| w.primary_monitor()))
    else {
        return;
    };
    // Keep space for the taskbar and decorations on laptop displays. Do
    // this once on launch, never undo a user's subsequent manual resize.
    let scale = window.scale_factor();
    let extent = screen.size();
    let width = (extent.width as f32 / scale - 48.).clamp(820., 1136.);
    let height = (extent.height as f32 / scale - 96.).clamp(432., 780.);
    if width < 1136. || height < 780. {
        window.set_size(slint::PhysicalSize::new(
            (width * scale).round() as u32,
            (height * scale).round() as u32,
        ));
    }
}
// Appear exactly where the previous project's window was, if that spot is
// still on a screen.
fn place(app: &App) {
    let v = std::env::args().skip(2).filter_map(|s| s.parse::<i32>().ok()).collect::<Vec<_>>();
    let [x, y, w, h, zoomed] = v[..] else { return };
    let seen = app.window().with_winit_window(|win| {
        win.available_monitors().any(|m| {
            let (p, s) = (m.position(), m.size());
            x + w > p.x + 80 && x < p.x + s.width as i32 - 80 && y >= p.y - 8 && y < p.y + s.height as i32 - 80
        })
    });
    if seen != Some(true) || w < 400 || h < 300 { return; }
    if zoomed == 1 {
        app.window().set_maximized(true);
    } else {
        app.window().set_position(slint::PhysicalPosition::new(x, y));
        app.window().set_size(slint::PhysicalSize::new(w as u32, h as u32));
    }
}
// Frames arrive while the state is locked, and `act` takes the same lock.
// Calling it directly from a frame would freeze the window for good.
fn act_later(app: &App, action: &'static str, arg: String) {
    let weak = app.as_weak();
    let _ = slint::invoke_from_event_loop(move || {
        if let Some(app) = weak.upgrade() {
            app.invoke_act(action.into(), arg.into());
        }
    });
}
fn quit() {
    let _ = slint::quit_event_loop();
}

fn reduced_motion() -> bool {
    if std::env::var("SUMMON_REDUCED_MOTION").as_deref() == Ok("1") {
        return true;
    }
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            SPI_GETCLIENTAREAANIMATION, SystemParametersInfoW,
        };
        let mut enabled = 0i32;
        // SAFETY: the read-only action writes one BOOL to this stack slot.
        let ok = unsafe {
            SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, (&raw mut enabled).cast(), 0)
        };
        ok == 0 || enabled == 0
    }
    #[cfg(not(windows))]
    false
}
// This guards stale selections locally. The host rechecks the exact fragment
// at authorization and dispatch, never routing on the fragment's contents.
fn current(item: &Fragment, view: &View) -> bool {
    item.group == view.group.as_str()
        && !item.shown.is_empty()
        && view.jobs.iter().take(24).any(|row| {
            !row.local
                && row.key == item.key.as_str()
                && item.quotable == row.quotable
                && match item.part.as_str() {
                    "body" => !row.hidden_chat && row.body == item.shown.as_str(),
                    "origin" => row.origin == item.shown.as_str(),
                    _ => false,
                }
        })
}

fn stopping(line: &str) -> bool {
    let line = line.trim();
    let mut words = line.split_whitespace();
    line == "急停"
        || line.eq_ignore_ascii_case("stop")
        || words
            .next()
            .is_some_and(|w| w.eq_ignore_ascii_case("/summon"))
            && words.next().is_some_and(|w| w.eq_ignore_ascii_case("stop"))
            && words.next().is_none()
}

fn spoken(item: &Item, english: bool) -> Item {
    let mut own = item.clone();
    if english {
        own.body = std::mem::take(&mut own.body_en);
        own.subtitle = std::mem::take(&mut own.subtitle_en);
    }
    own
}

thread_local! {
    // Unfinished preparation text, kept per chat like the editor's drafts.
    static PREPARED: std::cell::RefCell<std::collections::HashMap<String, (SharedString, SharedString)>> =
        Default::default();
}

fn swap_prepared(app: &App, from: &str, to: &str) {
    PREPARED.with(|kept| {
        let mut kept = kept.borrow_mut();
        kept.insert(from.into(), (app.get_meet_topic(), app.get_meet_files()));
        let (topic, files) = kept.remove(to).unwrap_or_default();
        app.set_meet_topic(topic);
        app.set_meet_files(files);
    });
    // The view on screen still describes the chat being left.
    app.set_meet(Default::default());
}

fn present_meet(app: &App, meet: Option<&Meet>, english: bool) {
    let say = |zh: &str, en: &str| -> slint::SharedString { if english { en } else { zh }.into() };
    let items = |list: &[MeetItem], setup: bool| {
        ModelRc::new(VecModel::from(
            list.iter()
                .map(|x| MeetButton {
                    key: x.key.as_str().into(),
                    label: say(&x.title, &x.title_en),
                    detail: {
                        let line = say(&x.detail, &x.detail_en);
                        let name = say(&x.title, &x.title_en);
                        if setup && x.ok && !name.is_empty()
                            && let Some(text) = line.strip_prefix(name.as_str()).and_then(|s| s.strip_prefix(" · "))
                            && !text.is_empty()
                        {
                            text.into()
                        } else {
                            line
                        }
                    },
                    tone: x.tone.as_str().into(),
                    checked: x.checked,
                    ok: x.ok,
                    primary: x.primary,
                    danger: x.danger,
                    moderator: x.moderator,
                })
                .collect::<Vec<_>>(),
        ))
    };
    let Some(m) = meet else {
        app.set_meet(Default::default());
        return;
    };
    // A finished or abandoned draft does not leak into the next one.
    if app.get_meet().setup && !m.setup {
        app.set_meet_topic("".into());
        app.set_meet_files("".into());
    }
    app.set_meet(MeetView {
        shown: true,
        on: m.on,
        setup: m.setup,
        ready: m.ready,
        limit: m.limit,
        headline: say(&m.headline, &m.headline_en),
        topic: m.topic.as_str().into(),
        note: say(&m.note, &m.note_en),
    });
    app.set_meet_members(items(&m.members, false));
    app.set_meet_buttons(items(&m.buttons, false));
    app.set_meet_checks(items(&m.checks, true));
}

fn present(app: &App, s: &View) {
    let english = app.get_english();
    if app.get_group() != s.group.as_str() {
        swap_prepared(app, &app.get_group(), &s.group);
        app.set_draft("".into());
        app.set_interject(false);
        app.set_modal("".into());
        app.set_notice("".into());
        app.set_ticket("".into());
        app.set_detail_text("".into());
        app.set_receipt_fields(ModelRc::default());app.set_summary("".into());
        app.set_citation("".into());
        app.set_quote(Default::default());
        app.set_picked(Default::default());
        app.set_group(s.group.as_str().into());
    } else {
        let mut quote = app.get_quote();
        if quote.quotable && !current(&quote, s) {
            // Keep a removable placeholder. Do not send the draft bare.
            quote.quotable = false;
            quote.shown = "".into();
            app.set_quote(quote);
        }
        if app.get_modal() == "message" && !current(&app.get_picked(), s) {
            app.set_modal("".into());
            app.set_picked(Default::default());
        }
    }
    let title = s
        .groups
        .iter()
        .find(|g| g.key == s.group)
        .map(|g| g.title.as_str())
        .unwrap_or_else(|| label("群聊", english));
    app.set_group_name(labels::group(&s.group, title, english).into());
    app.set_project(s.project_name.as_str().into());
    app.set_library_only(s.library_only);
    app.set_threads_waiting(s.waiting);
    app.set_active_jobs(rows(
        s.activity.iter().filter(|j| !j.local && j.busy),
        List::Activity,
        english,
    ));
    app.set_pending_jobs(rows(
        s.activity.iter().filter(|j| !j.local && !j.busy),
        List::Activity,
        english,
    ));
    app.set_members(rows(&s.members, List::Member, english));
    let joined = |yes: bool| s.members.iter().filter(move |m| m.joined == yes);
    app.set_present(rows(joined(true), List::Member, english));
    app.set_callable(rows(joined(false), List::Member, english));
    app.set_quick_seats(rows(s.members.iter().take(3), List::Member, english));
    app.set_groups(rows(&s.groups, List::Group, english));
    let tickets = s.jobs.iter().filter(|j| !j.local);
    app.set_jobs(rows(tickets.clone(), List::Ticket, english));
    app.set_tasks(rows(&s.tasks, List::Task, english));
    app.set_events(rows(&s.events, List::Event, english));
    let pending = tickets.filter(|j| j.pending);
    app.set_pending_count(pending.clone().count() as i32);
    app.set_recent(rows(pending.take(4), List::Ticket, english));
    let messages = s.jobs.iter().take(24).rev().filter(|j| j.visible_message());
    let discussing = s.discussion.as_ref().is_some_and(|m| m.on);
    app.set_has_thinking(!discussing && messages.clone().any(Item::thinking));
    app.set_beat(0);
    match s.discussion.as_ref().filter(|m| m.on) {
        // In discussion mode the chat shows the meeting and nothing else.
        Some(meet) => {
            let own: Vec<Item> = meet.rows.iter().map(|r| spoken(r, english)).collect();
            app.set_messages(rows(own.iter(), List::Chat, english));
        }
        None => app.set_messages(rows(messages, List::Chat, english)),
    }
    present_meet(app, s.discussion.as_ref(), english);
    app.set_quotas(ModelRc::new(VecModel::from(
        s.quotas
            .iter()
            .filter(|q| q.held || meter(q).known)
            .map(|q| presentation::meter(q, english))
            .collect::<Vec<_>>(),
    )));
    app.set_quota_missing(s.quotas.iter().filter(|q| !q.held && !meter(q).known).count() as i32);
    app.set_paused(s.paused);
    app.set_halted(s.halted);
    app.set_demo(s.demo);
    app.set_demo_lead(
        s.demo
            && s.members
                .iter()
                .any(|m| m.key == "lead" && m.route == "demo-codex" && m.enabled && !m.busy),
    );
    app.set_dark(s.dark);
    app.set_desk(s.desk);
    app.set_can_verify(s.can_verify);
    app.set_can_once(s.can_once);
    app.set_access(s.access.as_str().into());
    app.set_remember(s.remember);
    app.set_cli_error(s.cli_error);
    app.set_floor(s.floor.to_string().into());
    app.set_running(s.running);
    app.set_unresolved(s.unresolved);
    if app.get_modal() == "member" {
        member(app, s, &app.get_seat());
    }
}
fn member(app: &App, s: &View, seat: &str) {
    let english = app.get_english();
    let Some(pin) = s.members.iter().find(|m| m.key == seat) else {
        if app.get_modal() == "member" {
            app.set_modal("".into());
            app.set_routes(Default::default());
        }
        return;
    };
    if pin.busy {
        app.set_ticket("".into());
        app.set_summary("".into());
        app.set_detail_title(format!("{} · {}", pin.title, pin.tag).into());
        app.set_detail_text(
            format!(
                "{} · {}\n\n{}",
                pin.subtitle,
                if english {
                    labels::tier(&pin.body)
                } else {
                    pin.body.clone()
                },
                label(
                    "任务在途、结果未知或待验收期间无法换绑。请先查看原单，完成验收或结束任务。",
                    english
                )
            )
            .into(),
        );
        app.set_modal("detail".into());
        return;
    }
    let role = seat.split('.').next().unwrap_or(seat);
    app.set_seat(seat.into());
    let temporary = !pin.origin.is_empty();
    app.set_can_unbind(pin.enabled && !temporary);
    app.set_seat_status(if temporary {
        label(&pin.origin, english).into()
    } else if pin.enabled {
        format!(
            "{}  {}  ·  {}",
            label("当前", english),
            pin.subtitle,
            if english {
                labels::tier(&pin.body)
            } else {
                pin.body.clone()
            }
        )
        .into()
    } else {
        label(
            "未绑定  ·  请选择此岗位可用的 CLI、profile、模型和档位",
            english,
        )
        .into()
    });
    let options = s
        .choices
        .get(role)
        .into_iter()
        .flatten()
        .filter(|r| !temporary && (r.for_position.is_empty() || r.for_position == seat));
    let selected = options.clone().find(|r| {
        r.key == pin.route
            && r.subtitle == pin.body
            && (pin.subtitle.is_empty() || r.title == pin.subtitle)
    });
    app.set_selected_route(selected.map(|r| r.key.as_str()).unwrap_or_default().into());
    app.set_routes(rows(options, List::Route, english));
    app.set_modal("member".into());
}

#[derive(Default)]
struct Display {
    models: models::Editor,
    view: Option<Box<View>>,
    catalog: presentation::Catalog,
    update_label: String,
    note: Option<reports::Note>,
    confirmation: Option<String>,
    jump: Option<(String, String)>,
    // Unsent text per chat. Memory only, never written or sent anywhere.
    drafts: std::collections::HashMap<String, String>,
}
impl Display {
    fn receive(&mut self, app: &App, frame: Frame) {
        let english = app.get_english();
        match frame {
            Frame::Models(catalog) => self.models.receive(app, catalog),
            Frame::State(s) => {
                if s.group != app.get_group().as_str() || app.get_notice().is_empty() {
                    self.note = None;
                }
                if s.demo
                    && matches!(app.get_guide_step(), 1..=3)
                    && self
                        .view
                        .as_ref()
                        .is_some_and(|v| v.group == s.group && s.jobs.len() > v.jobs.len())
                    && s.jobs.first().is_some_and(|j| {
                        j.origin == app.get_example_text().as_str()
                            || j.origin == app.get_example_en().as_str()
                    })
                {
                    app.set_guide_step(4);
                }
                let old = app.get_group().to_string();
                let moved = old != s.group;
                if moved && !old.is_empty() {
                    self.drafts.insert(old, app.get_draft().into());
                }
                present(app, &s);
                if moved
                    && let Some(text) = self.drafts.remove(&s.group)
                    && !text.is_empty()
                {
                    let end = text.len() as i32;
                    app.invoke_place(text.into(), end);
                }
                if let Some((group, number)) = self.jump.take()
                    && s.group == group
                    && s.jobs.iter().any(|job| job.key == number)
                {
                    app.set_ticket(number.into());
                }
                self.view = Some(s)
            }
            Frame::Question {
                id,
                message,
                details,
                brief,
                setting,
            } => {
                app.set_setting_confirm(setting);
                self.confirmation = Some(id);
                let name = self
                    .view
                    .as_ref()
                    .and_then(|s| s.groups.iter().find(|g| g.key == s.group))
                    .map(|g| g.title.as_str())
                    .unwrap_or("");
                app.set_paid_night(false);
                let choices = brief.as_ref().into_iter().flat_map(|b| b.subscriptions.iter())
                    .map(|label| NightOption { label: label.as_str().into(), allowed: false })
                    .collect::<Vec<_>>();
                app.set_subscriptions(ModelRc::new(VecModel::from(choices)));
                app.set_can_pay(message.contains("按量付费"));
                app.set_night_edit(brief.as_ref().is_some_and(|b| b.kind == "night"));
                app.set_ask(
                    brief
                        .and_then(|b| preview::card(&b, english))
                        .or_else(|| preview::join_card(&message, english))
                        .unwrap_or_default(),
                );
                app.set_question(
                    preview::question(&message, &app.get_group(), name, english).into(),
                );
                app.set_preview(
                    preview::details(details.as_deref().unwrap_or(""), &message, english).into(),
                );
                app.set_modal("confirm".into());
            }
            Frame::RestoreDraft { group, text } => {
                if app.get_group().as_str() != group {
                    // It belongs to a chat that is not on screen. Keep it there.
                    self.drafts.entry(group).or_insert(text);
                } else if app.get_draft().is_empty() {
                    let end = text.len() as i32;
                    app.invoke_place(text.into(), end);
                }
            }
            Frame::Cancel => {
                self.confirmation = None;
                app.set_question("".into());
                app.set_preview("".into());
                app.set_ask(Default::default());
                if app.get_modal() == "confirm" {
                    app.set_modal("".into());
                }
            }
            Frame::Catalog {
                stage,
                info,
                items,
                body,
                id,
                project,
                folder,
                editable,
            } => {
                if matches!(stage.as_str(), "list" | "project" | "clear") {
                    app.set_client_form(ClientDraft {
                        protocol: "text".into(),
                        profile: "default".into(),
                        tier: "1".into(),
                        timeout: "90".into(),
                        ..Default::default()
                    });
                } else if stage == "review" {
                    let mut draft = app.get_client_form();
                    draft.read_only = false;
                    draft.subscription = false;
                    app.set_client_form(draft);
                }
                app.set_client_stage(stage.as_str().into());
                self.catalog = presentation::Catalog { info, items, body };
                self.catalog.paint(app);
                app.set_balance_entry(id.starts_with("pay-"));
                app.set_client_id(id.into());
                app.set_client_project(project.into());
                app.set_client_folder(folder.into());
                app.set_client_editable(editable);
                if stage == "clear" {
                    if app.get_modal() == "clients" {
                        app.set_modal("".into());
                    }
                } else if self.confirmation.is_none() {
                    app.set_modal("clients".into());
                }
            }
            Frame::Sessions { stage, info, items } => {
                app.set_session_stage(stage.as_str().into());
                app.set_session_info(labels::session_info(&stage, &info, english).into());
                app.set_session_rows(rows(&items, List::Session(stage == "select"), english));
                if stage == "clear" {
                    if app.get_modal() == "sessions" {
                        app.set_modal("".into());
                    }
                } else if self.confirmation.is_none() {
                    app.set_modal("sessions".into());
                }
            }
            Frame::Library {
                stage,
                label,
                info,
                id,
                items,
                source,
                body,
                query,
                more,
                previous,
            } => {
                app.set_library_stage(stage.as_str().into());
                app.set_library_items(rows(&items, List::Memory(stage == "sources"), english));
                app.set_library_label(
                    if english && matches!(stage.as_str(), "preview" | "results" | "local-preview")
                    {
                        labels::memory_source(&label).into()
                    } else {
                        label.into()
                    },
                );
                app.set_library_id(id.into());
                app.set_library_info(labels::memory_info(&stage, &info, english).into());
                app.set_library_source(source.into());
                app.set_library_body(body.into());
                app.set_library_query(query.into());
                app.set_library_more(more);
                app.set_library_previous(previous);
                if stage == "clear" {
                    if app.get_modal() == "library" {
                        app.set_modal("".into());
                    }
                } else if self.confirmation.is_none() {
                    app.set_modal("library".into());
                }
            }
            Frame::Local {
                stage,
                label,
                id,
                body,
                items,
            } => {
                let lower = label.to_ascii_lowercase();
                app.set_file_original(false);
                app.set_file_parts(if stage == "preview" && (lower.ends_with(".md") || lower.ends_with(".markdown")) {
                    typography::markdown(&body)
                } else { Default::default() });
                app.set_file_name(
                    if english
                        && id.starts_with("memory-")
                        && let Some(file) = label.strip_prefix("记忆 · ")
                    {
                        labels::fill("记忆 · {0}", &[file]).into()
                    } else {
                        label.into()
                    },
                );
                app.set_file_key(id.as_str().into());
                app.set_file_body(body.into());
                app.set_file_meta(items.first().map(|x| x.title.as_str()).unwrap_or("").into());
                app.set_files(rows(&items, List::Raw, english));
                app.set_citation("".into());
                match stage.as_str() {
                    "browse" => app.set_modal("browse".into()),
                    "preview" => app.set_modal("file".into()),
                    "selected" => {
                        app.set_citation(id.into());
                        app.set_interject(false);
                        app.set_notice("".into());
                        app.invoke_focus_input();
                    }
                    _ => {
                        if matches!(app.get_modal().as_str(), "file" | "browse" | "reading") {
                            app.set_modal("".into());
                        }
                    }
                }
            }
            Frame::Picked { target, path } => {
                window_frame::release(app);
                if path.is_empty() {
                    return;
                }
                if target == "project" {
                    let mut form = app.get_client_form();
                    form.folder = path.into();
                    app.set_client_form(form);
                } else if app.get_modal().is_empty() {
                    app.set_modal("reading".into());
                    act_later(app, "drop", path);
                }
            }
            Frame::Workspace {page,heading,context,preview,items,filters,buttons,hint,send,draft,live} => {
                // A background update never opens or reopens the panel.
                if self.confirmation.is_some()||live&&app.get_modal()!="project"{return;}
                app.set_project_page(page.into());
                app.set_project_heading(heading.into());
                app.set_project_context(context.into());
                app.set_project_preview(preview.into());
                app.set_project_items(ModelRc::new(VecModel::from(items.iter().map(project_row).collect::<Vec<_>>())));
                app.set_project_filters(ModelRc::new(VecModel::from(filters.iter().map(row).collect::<Vec<_>>())));
                app.set_project_buttons(ModelRc::new(VecModel::from(buttons.iter().map(row).collect::<Vec<_>>())));
                app.set_project_hint(hint.into());
                app.set_project_send(send.into());
                // A background update never replaces words being typed.
                if let Some(text) = draft { app.set_project_goal(text.into()); }
                app.set_modal("project".into());
            }
            Frame::Note { title, body, panel, summary, fields, technical, pools, trail } => {
                app.set_quota_refreshing(false);
                app.set_receipt_trail(ModelRc::new(VecModel::from(trail.iter().map(row).collect::<Vec<_>>())));
                app.set_receipt_fields(ModelRc::new(VecModel::from(fields.iter().map(report_row).collect::<Vec<_>>())));
                app.set_technical_fields(ModelRc::new(VecModel::from(technical.iter().map(report_row).collect::<Vec<_>>())));
                app.set_report_pools(ModelRc::new(VecModel::from(pools.iter().map(|pool| PoolGroup {
                    name: pool.name.as_str().into(),
                    stamp: pool.stamp.as_str().into(),
                    state: pool.state.as_str().into(),
                    meters: ModelRc::new(VecModel::from(pool.meters.iter().map(meter).collect::<Vec<_>>())),
                }).collect::<Vec<_>>())));
                app.set_summary(summary.into());
                app.set_expanded_report(false);
                if !matches!(title.as_str(),"任务详情" | "任务进度") {
                    app.set_ticket("".into());
                    app.set_ticket_state("".into());
                }
                if app.get_modal() == "reading" {
                    app.set_modal("".into());
                }
                let note = reports::Note { title, body };
                note.paint(app);
                self.note = Some(note);
                if panel && self.confirmation.is_none() {
                    app.set_modal("detail".into());
                }
            }
            Frame::Update {
                enabled,
                available,
                label,
                next,
                notes,
                token,
                stage,
                progress,
            } => {
                app.set_up_auto(enabled);
                app.set_up_supported(available);
                self.update_label = label;
                app.set_up_caption(labels::update(&self.update_label, english).into());
                app.set_up_version(next.into());
                app.set_up_notes(notes.into());
                app.set_up_stage(stage.into());
                app.set_up_progress(progress);
                if !token.is_empty() && app.get_modal() == "update" {
                    app.set_modal("upgrade".into());
                } else if token.is_empty() && app.get_modal() == "upgrade" {
                    app.set_modal("update".into());
                }
                app.set_up_token(token.into());
            }
            Frame::Show => app.invoke_signal("show".into()),
            Frame::Yield => act_later(app, "yield", "".into()),
            Frame::Notify { event } => app.invoke_signal(event.into()),
            Frame::Quit => quit(),
        }
        app.invoke_signal("update".into());
    }
    fn action(&mut self, app: &App, pipe: &Pipe, action: &str, arg: &str) {
        let group = app.get_group().to_string();
        match action {
            "language" => {
                // Local presentation only. Never forward a setting as a command,
                // replay a preview or request a new controller snapshot.
                if language::valid(arg) {
                    app.set_language(arg.into());
                    app.set_english(language::english(arg));
                    if let Some(s) = &self.view {
                        present(app, s);
                    }
                    if app.get_modal() == "clients" {
                        self.catalog.paint(app);
                    }
                    if !app.get_notice().is_empty()
                        && let Some(note) = &self.note
                    {
                        note.paint(app);
                    }
                    app.set_up_caption(
                        labels::update(&self.update_label, app.get_english()).into(),
                    );
                    app.invoke_signal("update".into());
                    if language::save(arg).is_err() {
                        app.set_notice(if app.get_english() {
                            "Language changed for this window only. Could not save the preference."
                        } else {
                            "语言只在本窗口生效，无法保存偏好。"
                        }.into());
                    }
                }
            }
            "guide-finished" => {
                if guide::remember().is_err() {
                    app.set_notice(
                        label("无法保存引导偏好，下次可再跳过。", app.get_english()).into(),
                    );
                }
            }
            "yield" => {
                window_frame::hand_over();
                let mut drafts = std::mem::take(&mut self.drafts);
                drafts.insert(group, app.get_draft().into());
                let (at, size) = (app.window().position(), app.window().size());
                pipe.send(json!({"action":"stash","drafts":drafts,
                    "goal":if app.get_modal()=="project"{json!(app.get_project_goal().as_str())}else{serde_json::Value::Null},
                    "place":[at.x,at.y,size.width,size.height,app.window().is_maximized() as i32]}));
                pipe.flush();
                quit();
            }
            "exit" => quit(),
            "mini" => app.invoke_signal("mini".into()),
            "hide" => {
                app.set_obscured(true);
                let _ = app.hide();
            }
            "update" => pipe.send(json!({"action":"update","op":arg,"group":group,
                "token":app.get_up_token().as_str()})),
            "remember" => {
                pipe.send(json!({"action":"remember","on":!app.get_remember(),"group":group}))
            }
            "access" => pipe.send(json!({"action":"access","id":arg,"group":group})),
            "workspace" => {
                // An older chat notice does not belong to the page being opened.
                if arg != "draft" {
                    app.set_notice("".into());
                }
                pipe.send(json!({"action":"workspace","group":group,"op":arg,"english":app.get_english(),"goal":app.get_project_goal().as_str()}))
            }
            "member-note" => {
                let who = app.get_who();
                pipe.send(json!({"action":"send","group":group,"noteKey":who.note_key.as_str(),
                    "line":format!("/skill {} {}",who.key,if arg.is_empty() { "-" } else { arg })}));
            }
            "open-demo" => {
                let launched = std::env::current_exe().ok().and_then(|exe| {
                    let dir = exe.parent()?;
                    if dir.join("scripts").join("desktop.cjs").is_file() {
                        let mut cmd = std::process::Command::new(&exe);
                        cmd.arg("--demo").current_dir(dir);
                        #[cfg(windows)]
                        {
                            use std::os::windows::process::CommandExt;
                            cmd.creation_flags(0x08000000);
                        }
                        return Some(cmd.spawn().is_ok());
                    }
                    let mut root = dir;
                    while let Some(parent) = root.parent() {
                        let script = parent.join("scripts").join("desktop.cjs");
                        if script.is_file() {
                            let mut cmd = std::process::Command::new("node");
                            cmd.arg(script).arg("--demo").current_dir(parent);
                            #[cfg(windows)]
                            {
                                use std::os::windows::process::CommandExt;
                                cmd.creation_flags(0x08000000);
                            }
                            return Some(cmd.spawn().is_ok());
                        }
                        root = parent;
                    }
                    None
                });
                if launched == Some(true) {
                    app.set_modal("".into());
                } else {
                    app.set_notice(
                        label("无法启动离线演示，请从启动器或命令行运行 --demo。", app.get_english())
                            .into(),
                    );
                }
            }
            "team-model" => {
                if let Some((id, seat)) = arg.split_once('|')
                    && let Some(person) = self.view.as_ref().and_then(|v| v.jobs.iter()
                        .filter_map(|j| j.draft.as_ref()).find(|d| d.id == id))
                        .and_then(|d| d.seats.iter().find(|s| s.seat == seat && s.adjustable))
                {
                    app.set_model_seat(Row {
                        key: seat.into(), title: seat.into(), cli: person.client.as_str().into(),
                        model: person.model.as_str().into(), effort: person.effort.as_str().into(),
                        proposal: id.into(), ..Default::default()
                    });
                    app.set_modal("models".into());
                    self.models.act(app, pipe, "open", "model");
                }
            }
            op if op.starts_with("team-") => {
                if let Some((id, seat)) = arg.split_once('|') {
                    pipe.send(json!({"action":"team","group":group,"op":&op[5..],"id":id,"seat":seat}));
                }
            }
            op if op.starts_with("models-") => {
                self.models.act(app, pipe, &op[7..], arg);
            }
            "handoff" => pipe.send(json!({"action":"handoff","group":group,"id":arg})),
            // The Windows file dialog; what it returns arrives like a dropped file.
            "meet" if arg == "addfile" => {
                pipe.send(json!({"action":"pick","target":"file","group":group}))
            }
            "meet" => pipe.send(json!({"action":"discussion","group":group,"op":arg,"english":app.get_english(),
                "topic":app.get_meet_topic().as_str(),"files":app.get_meet_files().as_str()})),
            // Put the reference in the editor. Nothing is sent until the person does.
            "meet-quote" => {
                let draft = format!("#{} {}", arg.trim_start_matches('m'), app.get_draft());
                let end = draft.len() as i32;
                app.invoke_place(draft.into(), end);
            }
            "shutdown" => pipe.send(json!({"action":"shutdown","confirmed":true})),
            "approve" | "reject" | "edit-night" => {
                if let Some(id) = self.confirmation.take() {
                    pipe.send(
                        json!({"action":"answer","yes":action=="approve","subscriptions":slint::Model::iter(&app.get_subscriptions()).map(|x|x.allowed).collect::<Vec<_>>(),"paid":app.get_paid_night(),"group":group,"id":id,"edit":action=="edit-night"}),
                    );
                }
            }
            op if op.starts_with("cli-") => {
                let d = app.get_client_form();
                let op = &op[4..];
                let mut req = json!({"action":"catalog","op":op,"group":group,"id":arg});
                match op {
                    "project" | "scan" => req["folder"] = json!(arg),
                    "approve" => {
                        req["readOnly"] = json!(d.read_only);
                        req["noOverage"] = json!(d.subscription && !d.paid);
                        if d.paid { req["metered"] = json!(d.subscription); }
                    }
                    "balance" => req["amount"] = json!(d.amount.as_str()),
                    "prepare" => {
                        let roles = [(d.desk, "desk"), (d.lead, "lead"), (d.work, "work"), (d.review, "review")]
                            .into_iter()
                            .filter_map(|(on, id)| on.then_some(id))
                            .collect::<Vec<_>>()
                            .join(" ");
                        req["form"] = json!({
                            "label":d.label.as_str(),"profile":d.profile.as_str(),
                            "executable":d.executable.as_str(),"script":d.script.as_str(),
                            "home":d.home.as_str(),"protocol":d.protocol.as_str(),
                            "model":d.model.as_str(),"effort":d.effort.as_str(),
                            "sessionRoot":d.session_root.as_str(),"args":d.args.as_str(),
                            "billing":if d.paid {"metered"} else {"subscription"},
                            "currency":if d.yuan {"CNY"} else {"USD"},
                            "source":if d.live_balance {"deepseek"} else {"manual"},
                            "account":d.account.as_str(),"floor":d.floor.as_str(),"rate":d.rate.as_str(),
                            "tier":d.tier.as_str(),"timeout":d.timeout.as_str(),"roles":roles
                        });
                    }
                    _ => {}
                }
                pipe.send(req);
            }
            op if op.starts_with("sess-") => {
                pipe.send(json!({"action":"sessions","op":&op[5..],"group":group,"id":arg}));
            }
            op if op.starts_with("lib-") => {
                pipe.send(
                    json!({"action":"library","op":&op[4..],"group":group,"id":arg,
                    "arg":app.get_library_query().as_str()}),
                );
            }
            "pick" => pipe.send(json!({"action":"pick","target":arg,"group":group})),
            "drop" => pipe.send(
                json!({"action":"drop","path":arg,"group":group,"english":app.get_english()}),
            ),
            "clear" | "choose" | "use" => {
                pipe.send(json!({"action":action,"id":arg,"group":group}))
            }
            "send" | "interject" | "compose" => {
                let stop = stopping(arg);
                if stop {
                    app.set_has_thinking(false);
                    app.set_modal("".into());
                    app.set_interject(false);
                    app.set_quote(Default::default());
                    app.set_picked(Default::default());
                }
                if !arg.starts_with("/summon show ") && !arg.starts_with("/summon check ") {
                    app.set_ticket("".into());
                }
                let mut request = json!({"action":"send","line":arg,"group":group,"teamCards":true,"interject":!stop && action=="interject"});
                let quote = app.get_quote();
                if !stop && action != "send" && !quote.key.is_empty() {
                    let number = quote.key.parse::<u64>().ok().filter(|_| {
                        action == "compose"
                            && quote.quotable
                            && !app.get_library_only()
                            && app.get_citation().is_empty()
                            && !arg.trim_start().starts_with('/')
                            && self.view.as_ref().is_some_and(|s| current(&quote, s))
                    });
                    let Some(number) = number else {
                        app.set_summary("".into());
                        app.set_detail_title(label("未发送", app.get_english()).into());
                        app.set_detail_text(label("请从本群选择可用消息，点名一个岗位并写明任务。引用不能与其他资料、插话或命令合用。",app.get_english()).into());
                        app.set_ticket("".into());
                        app.set_modal("detail".into());
                        return;
                    };
                    request["quote"] = json!({
                        "number": number, "part":quote.part.as_str(), "shown":quote.shown.as_str()
                    });
                    app.set_quote(Default::default());
                } else if !stop && action == "compose" && !app.get_citation().is_empty() {
                    request["citation"] = json!(app.get_citation().as_str());
                }
                if app.get_meet().on {
                    request["english"] = json!(app.get_english());
                }
                pipe.send(request);
                if action != "send" {
                    app.set_draft("".into());
                    app.set_interject(false);
                    app.invoke_focus_input();
                }
            }
            "chat-pin" | "chat-rename" | "chat-archive" | "chat-delete" | "chat-restore" | "chat-fork" => {
                let chat = app.get_chosen_chat();
                pipe.send(json!({"action":"group-edit","group":group,"id":chat.key.as_str(),"op":&action[5..],"name":arg}));
            }
            "create" => pipe.send(json!({"action":"create","name":arg})),
            "jump" => {
                let target = app.get_selected_group().to_string();
                if self.view.as_ref().is_some_and(|state| {
                    state
                        .activity
                        .iter()
                        .any(|j| j.key == arg && j.origin == target)
                }) {
                    self.jump = Some((target.clone(), arg.into()));
                    pipe.send(json!({"action":"switch","group":target}));
                    pipe.send(json!({"action":"send","line":format!("/summon show {arg}"),"group":target}));
                }
            }
            "switch" => pipe.send(json!({"action":"switch","group":arg})),
            "refresh" | "theme" => pipe.send(json!({"action":action})),
            "member" => {
                if let Some(v) = &self.view {
                    if v.members.iter().any(|p| p.key == arg && p.busy) {
                        self.note = None;
                    }
                    member(app, v, arg)
                }
            }
            "mention" => {
                if let Some(m) = self
                    .view
                    .as_ref()
                    .and_then(|s| s.members.iter().find(|m| m.key == arg))
                    .filter(|m| composer::eligible(&row(m), &app.get_mode()))
                {
                    let mut draft = app.get_draft().to_string();
                    if !draft.is_empty() && !draft.ends_with(char::is_whitespace) {
                        draft.push(' ');
                    }
                    draft.push_str(&format!("@{} ", m.title));
                    let end = draft.len() as i32;
                    app.invoke_place(draft.into(), end);
                }
            }
            _ => {}
        }
    }
}

fn shortcuts(app: &App) {
    use winit::event::{ElementState, WindowEvent};
    use winit::keyboard::{Key, KeyCode, ModifiersState, NamedKey, PhysicalKey};
    #[cfg(windows)]
    use winit::platform::modifier_supplement::KeyEventExtModifierSupplement;
    let weak = app.as_weak();
    let mut mods = ModifiersState::empty();
    let mut first_frame = true;
    app.window().on_winit_window_event(move |_, event| {
        let Some(a) = weak.upgrade() else {
            return EventResult::Propagate;
        };
        match event {
            WindowEvent::Occluded(obscured) => a.set_obscured(*obscured),
            WindowEvent::CloseRequested => a.set_obscured(true),
            WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => {
                #[cfg(windows)]
                {
                    let weak = a.as_weak();
                    let _ = slint::invoke_from_event_loop(move || {
                        if let Some(app) = weak.upgrade() {
                            window_frame::sync(&app);
                        }
                    });
                }
            }
            WindowEvent::RedrawRequested => {
                if first_frame {
                    first_frame = false;
                    fit_display(&a);
                }
                #[cfg(windows)]
                window_frame::sync(&a);
            }
            WindowEvent::DroppedFile(path)
                if a.get_modal() == "clients"
                    && matches!(a.get_client_stage().as_str(), "project" | "scan" | "form") =>
            {
                if let Some(local) = path.to_str() {
                    let mut d = a.get_client_form();
                    match a.get_client_stage().as_str() {
                        "project" => d.folder = local.into(),
                        "scan" => {
                            a.set_client_items(Default::default());
                            a.set_client_info("".into());
                            d.scan_dir = local.into();
                        }
                        _ => d.executable = local.into(),
                    }
                    a.set_client_form(d);
                }
                return EventResult::PreventDefault;
            }
            WindowEvent::DroppedFile(path)
                if a.get_modal() == "library"
                    && matches!(a.get_library_stage().as_str(), "root" | "sources") =>
            {
                if let Some(local) = path.to_str() {
                    a.set_library_query(local.into());
                }
                return EventResult::PreventDefault;
            }
            WindowEvent::DroppedFile(path)
                if a.get_modal().is_empty()
                    && a.get_citation().is_empty()
                    && a.get_quote().key.is_empty() =>
            {
                if let Some(local) = path.to_str() {
                    a.set_modal("reading".into());
                    a.invoke_act("drop".into(), local.into());
                }
                return EventResult::PreventDefault;
            }
            WindowEvent::ModifiersChanged(m) => mods = m.state(),
            // Wine 12 RC3 can map scan code 002e (C) to e02e (volume down).
            // Only correct a real Ctrl+C with ETX, leaving actual media keys,
            // text entry, IME composition and native copy handling untouched.
            #[cfg(windows)]
            WindowEvent::KeyboardInput {
                event: e,
                is_synthetic: false,
                ..
            } if e.state == ElementState::Pressed
                && !e.repeat
                && mods == ModifiersState::CONTROL
                && e.physical_key == PhysicalKey::Code(KeyCode::KeyC)
                && e.logical_key == Key::Named(NamedKey::AudioVolumeDown)
                && e.text_with_all_modifiers() == Some("\u{3}") =>
            {
                use slint::platform::WindowEvent::{KeyPressed, KeyReleased};
                let _ = a
                    .window()
                    .dispatch_event_with_result(KeyPressed { text: "c".into() });
                let _ = a
                    .window()
                    .dispatch_event_with_result(KeyReleased { text: "c".into() });
                return EventResult::PreventDefault;
            }
            WindowEvent::KeyboardInput { event: e, .. }
                if e.state == ElementState::Pressed && !e.repeat =>
            {
                if a.get_stop_confirm() {
                    if e.logical_key == Key::Named(NamedKey::Escape) {
                        a.set_stop_confirm(false);
                        return EventResult::PreventDefault;
                    }
                    return EventResult::Propagate;
                }
                if mods.control_key() && e.physical_key == PhysicalKey::Code(KeyCode::KeyQ) {
                    quit();
                } else if mods.control_key() && e.physical_key == PhysicalKey::Code(KeyCode::KeyM) {
                    a.invoke_signal("mini".into());
                } else if mods.control_key()
                    && mods.shift_key()
                    && e.physical_key == PhysicalKey::Code(KeyCode::KeyS)
                {
                    a.set_stop_confirm(true);
                } else if e.logical_key == Key::Named(NamedKey::Escape)
                    && a.get_modal().is_empty()
                    && !a.get_editing()
                    && a.get_guide_step() > 0
                {
                    a.set_guide_step(0);
                    a.invoke_act("guide-finished".into(), "".into());
                } else if e.logical_key == Key::Named(NamedKey::Escape) && !a.get_modal().is_empty()
                {
                    if matches!(a.get_modal().as_str(), "reading" | "file" | "browse") {
                        a.invoke_act("clear".into(), "".into());
                    }
                    if a.get_modal() == "upgrade" {
                        a.invoke_act("update".into(), "cancel".into());
                    } else if a.get_modal() == "clients" {
                        a.invoke_act("cli-dismiss".into(), "".into());
                    } else if a.get_modal() == "sessions" {
                        a.invoke_act("sess-dismiss".into(), "".into());
                    } else if a.get_modal() == "library" {
                        a.invoke_act("lib-dismiss".into(), "".into());
                    }
                    if a.get_modal() == "confirm" {
                        a.invoke_act("reject".into(), "".into());
                    }
                    a.set_modal("".into());
                    a.invoke_focus_input();
                } else {
                    return EventResult::Propagate;
                }
                return EventResult::PreventDefault;
            }
            _ => {}
        }
        EventResult::Propagate
    });
}
fn main() -> Result<(), slint::PlatformError> {
    let health = std::env::args_os().nth(1).is_some_and(|v| v == "--health");
    if !health
        && !std::env::args_os()
            .nth(1)
            .is_some_and(|arg| arg == "--attached")
    {
        return launcher::run();
    }
    let backend = slint::BackendSelector::new();
    #[cfg(windows)]
    let backend = {
        launcher::ensure_default_font();
        win_idle::configure(backend)
    };
    backend
        .with_winit_window_attributes_hook(|attrs| {
            if attrs.title == "Summon Notice" {
                attrs.with_active(false)
            } else {
                attrs
            }
        })
        .select()?;
    let app = App::new()?;
    app.set_windows_frame(cfg!(windows));
    #[cfg(windows)]
    launcher::set_ui_fonts(&app);
    #[cfg(not(windows))]
    if std::env::var_os("SLINT_DEFAULT_FONT").is_none()
        && std::env::var_os("SLINT_FONT_PATH").is_none()
    {
        app.set_chinese_font("Noto Sans CJK SC".into());
    }
    app.on_has_cjk(|text| typography::cjk(&text));
    if health {
        if std::env::args().nth(2).as_deref() != Some(env!("CARGO_PKG_VERSION")) {
            std::process::exit(2);
        }
        return Ok(());
    }
    let mode = language::current();
    app.set_english(language::english(&mode));
    app.set_language(mode.into());
    app.set_reduced_motion(reduced_motion());
    composer::bind(&app);
    app.global::<Portrait>().on_render(portrait::render);
    app.global::<Portrait>()
        .on_round(|who, image, size| portrait::round(&who, image, size));
    app.set_version(concat!(env!("CARGO_PKG_VERSION"), " · Snapshot 4.0").into());
    if guide::first() {
        app.set_guide_step(1);
    }
    let shell = shell::Shell::new(&app)?;
    shell.update(&app);
    let owner = app.as_weak();
    app.on_signal(move |event| {
        let Some(main) = owner.upgrade() else { return };
        match event.as_str() {
            "show" => shell.show(&main),
            "mini" => shell.open_mini(&main),
            "update" => shell.update(&main),
            event => shell.notify(&main, event),
        }
    });
    let state = Arc::new(Mutex::new(Display::default()));
    let allow = state.clone();
    let view = app.as_weak();
    let pipe = Pipe::connect(move |event| {
        if let Some(a) = view.upgrade() {
            state.lock().unwrap().receive(&a, event)
        }
    });
    let actions = pipe.clone();
    let weak = app.as_weak();
    app.on_act(move |action: SharedString, arg: SharedString| {
        if let Some(a) = weak.upgrade() {
            allow.lock().unwrap().action(&a, &actions, &action, &arg);
        }
    });
    app.window()
        .on_close_requested(|| slint::CloseRequestResponse::HideWindow);
    app.show()?;
    // Taking over from another project: the user just asked for this window.
    // Its monitors are known only once the event loop has created it.
    if std::env::args().len() > 2 {
        let weak = app.as_weak();
        slint::Timer::single_shot(std::time::Duration::from_millis(20), move || {
            if let Some(app) = weak.upgrade() {
                place(&app);
                app.window().with_winit_window(|w| w.focus_window());
            }
        });
    }
    #[cfg(windows)]
    window_frame::sync(&app);
    shortcuts(&app);
    pipe.send(json!({"action":"ready"}));
    slint::run_event_loop_until_quit()
}

#[cfg(test)]
mod catalog_tests;
#[cfg(test)]
mod frame_tests;
