//! Render fields according to provenance. Never feed human text, clipboard
//! selections, account labels, filenames or command arguments to a translator.
use super::{
    Item, Meter, Row,
    labels::{self, en, fill},
    row, wire,
};
use slint::{ModelRc, VecModel};

#[derive(Clone, Copy)]
pub enum List {
    Activity,
    Task,
    Event,
    Group,
    Member,
    Ticket,
    Chat,
    Route,
    Catalog,
    Session(bool),
    Memory(bool),
    Raw,
}

fn member_body(raw: &str) -> String {
    let session = |value: &str| {
        if let Some(id) = value.strip_prefix("原会话 · ") {
            fill("原会话 · {0}", &[id])
        } else {
            en(value).to_owned()
        }
    };
    if let Some((binding, suffix)) = raw.rsplit_once("  ·  ")
        && (suffix == "原会话已断开" || suffix.starts_with("原会话 · "))
    {
        return format!("{}  ·  {}", labels::tier(binding), session(suffix));
    }
    if raw == "原绑定失效，请核对账号" {
        return en(raw).into();
    }
    labels::tier(raw)
}

// What this member is doing, in one line. The state comes from the host.
fn activity(item: &Item, english: bool) -> String {
    let say = |zh: &str, en: &str| if english { en } else { zh }.to_owned();
    if let Some((zh, en)) = item.doing.strip_prefix("hold:").and_then(|x| x.split_once('|')) {
        return say(zh, en);
    }
    // In a meeting the member list shows what each one is doing there.
    if let Some((zh, en)) = item.doing.strip_prefix("meet:").and_then(|x| x.split_once('|')) {
        return say(zh, en);
    }
    match item.mood.as_str() {
        "busy" if !item.doing.is_empty() => {
            format!("{}{}", say("正在做：", "Working on: "), item.doing)
        }
        "busy" => say("正在做", "Working"),
        "done" => say("做完了，等你看", "Done. Ready for you"),
        "bad" => say("没收到结果", "No result received"),
        "held" => say("额度不够，先停下来了", "Paused. Low quota"),
        "off" if !item.route.is_empty() => say("原绑定失效，点击核对", "Check invalid binding"),
        "off" => say("还没设置，点这里选一个", "Not set up. Select to choose"),
        _ => say("空闲", "Free"),
    }
}

fn localized(item: &Item, kind: List, english: bool) -> Row {
    let mut r = translated(item, kind, english);
    if let Some(d) = item.draft.as_ref().filter(|_| matches!(kind, List::Chat)) {
        r.proposal = d.id.as_str().into();
        r.plan_notice = d.notice.as_str().into();
        r.plan_blocked = d.blocked;
        r.plan_available = ModelRc::new(VecModel::from(d.available.iter().map(|x| x.as_str().into()).collect::<Vec<_>>()));
        r.plan_goal = d.text.as_str().into();
        let limit = if english { format!("Up to {} more calls", d.calls) } else { format!("最多再用 {} 次调用", d.calls) };
        let material = match d.material.as_str() {
            "仅本单文字 / Task text only" => if english { "Task text only" } else { "仅本单文字" },
            scope => scope,
        };
        let mut meta = vec![format!("Desk · {}", d.desk), format!("{limit} · {material}")];
        if d.locked {
            meta.push(if english { "File access is tied to these routes. Start a new request to change models." }
                      else { "材料授权限定了本次路线。更换模型请重新发起并授权。" }.to_owned());
        }
        if !d.facts.is_empty() { meta.push(d.facts.clone()); }
        r.plan_meta = meta.join("\n").into();
        r.plan_seats = ModelRc::new(VecModel::from(d.seats.iter().map(|s| {
            let mut notes = vec![];
            if !s.why.is_empty() { notes.push(s.why.clone()); }
            if s.blind { notes.push(if english { "Blind review" } else { "独立盲审" }.to_owned()); }
            if !s.after.is_empty() {
                notes.push(format!("{} {}", if english { "After" } else { "等待" },s.after.join(", ")));
            }
            if s.web { notes.push(if english { "Web search" } else { "可联网搜索" }.to_owned()); }
            if !s.waiting.is_empty() { notes.push(s.waiting.clone()); }
            let effort = match s.effort.as_str() {
                "" | "default" => if english { "CLI default" } else { "由 CLI 决定" },
                level => level,
            };
            let billing = if !english && s.billing == "subscription" { "订阅" } else { &s.billing };
            super::TeamEntry {
                adjustable: s.adjustable,
                seat: s.seat.as_str().into(),
                heading: format!("{} · {} · {}",s.seat,s.client,s.route).into(),
                choice: format!("{} · {} · {}",s.model,effort,billing).into(),
                assignment: s.ask.as_str().into(),
                notes: notes.join(" · ").into(),
            }
        }).collect::<Vec<_>>()));
    }
    if matches!(kind, List::Chat) && item.local && item.key.starts_with("group-") && item.actual.starts_with("thread:") {
        let shown = if english && !item.group_en.is_empty() { &item.group_en } else { &item.body };
        if let Some((header, text)) = shown.split_once('\n')
            && let Some((state, rest)) = header.split_once(" · ")
            && let Some((id, team)) = rest.split_once("  ")
            && id.strip_prefix('T').is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
            && !text.trim().is_empty() {
            r.batch_state = state.into();
            r.batch_id = id.into();
            r.batch_team = team.into();
            r.display_body = text.into();
            r.parts = super::typography::markdown(text);
            return r;
        }
    }
    if english && matches!(kind, List::Chat) && item.local && item.key.starts_with("group-") && !item.group_en.is_empty() {
        r.display_body = item.group_en.as_str().into();
        r.parts = super::typography::markdown(&r.display_body);
        return r;
    }
    match kind {
        List::Group => r.title = labels::group(&item.key, &item.title, english).into(),
        List::Member => r.note = activity(item, english).into(),
        List::Task | List::Event => {
            // "Kimi" + fixed phrase + names, all from the ledger.
            let who = if matches!(kind, List::Task) { &item.origin } else { &item.title };
            let who = labels::label(who, english);
            let phrase = labels::label(&item.route, english);
            let gap = if english || !phrase.starts_with('的') { " " } else { "" };
            let names = if !english {
                item.subtitle.clone()
            } else if item.origin == "meet-flow" || item.key == "meet-flow" {
                let each = item.subtitle.split('、').map(|x| labels::label(x, true));
                each.collect::<Vec<_>>().join(", ")
            } else {
                item.subtitle.replace('、', ", ")
            };
            r.note = format!("{who}{gap}{phrase} {names}").trim_end().into();
            r.tag = labels::label(&item.tag, english).into();
            r.state = super::ticket_state(&item.actual).into();
        }
        List::Activity => {
            if let Some((name, group)) = item.title.split_once("   ·   ") {
                r.note = name.into();
                r.subtitle = if item.origin == "default" {
                    labels::group("default", group, english).into()
                } else {
                    group.into()
                };
            }
        }
        List::Chat if !item.full.is_empty() && !item.hidden_chat => {
            // Longer than the excerpt. Show all of it under the same warning.
            let warning = "回复待核 · 未验收 · 不能直接用作产物";
            r.display_body = match item.full.strip_prefix(warning) {
                Some(rest) if item.quotable => {
                    format!("{}{rest}", labels::label(warning, english)).into()
                }
                _ => item.full.as_str().into(),
            };
            r.parts = super::typography::markdown(&r.display_body);
        }
        _ => {}
    }
    r
}

fn translated(item: &Item, kind: List, english: bool) -> Row {    if matches!(kind, List::Chat) {
        // Decorate just the visible feed. No formatting of the ledger,
        // previews, selected bytes, commands, or hidden handoff body.
        let mut result = translated(item, List::Ticket, english);
        if !item.hidden_chat {
            let shown = if result.display_body.is_empty() {
                &result.body
            } else {
                &result.display_body
            };
            result.parts = super::typography::markdown(shown);
        }
        return result;
    }
    let mut r = row(item);
    if matches!(kind, List::Ticket) && (item.local || item.generated) {
        r.tag = labels::label(&item.tag, english).into();
        r.display_body = labels::local_text(&item.body, english).into();
        return r;
    }
    if (!english && !matches!(kind, List::Ticket))
        || matches!(kind, List::Raw | List::Memory(false))
    {
        return r;
    }
    r.tag = labels::label(&item.tag, english).into();
    match kind {
        List::Activity => {
            if item.origin == "default"
                && let Some((name, group)) = item.title.split_once("   ·   ")
            {
                r.title = format!("{name}   ·   {}", labels::group("default", group, true)).into();
            }
        }
        List::Group => r.title = labels::group(&item.key, &item.title, true).into(),
        List::Member => {
            // The title is also the verbatim @mention. Never translate it.
            if !item.enabled && item.subtitle == "选择 CLI 和档位" {
                r.subtitle = en(&item.subtitle).into();
            }
            r.body = member_body(&item.body).into();
            r.origin = en(&item.origin).into();
        }
        List::Ticket => {
            // A real reply, even if it equals an interface string, must match
            // the byte-exact fragment independently verified by the host.
            if item.quotable
                && (item.seat == "lead" || item.seat.is_empty() && item.title == "Lead")
                && let Some(answer) = item
                    .body
                    .strip_prefix("回复待核 · 未验收 · 不能直接用作产物\n")
            {
                // Display the host's warning above the original reply. The
                // selectable quote and its preview both retain the raw bytes.
                r.display_body = format!(
                    "{}\n{answer}",
                    labels::label("回复待核 · 未验收 · 不能直接用作产物", english)
                )
                .into();
            }
            if !item.quotable
                && (item.busy
                    || matches!(
                        item.tag.as_str(),
                        "待核实" | "失败" | "阻塞" | "已取消" | "请求中断"
                    ))
            {
                r.body = labels::error(&item.body, english).into();
            }
        }
        List::Route => r.subtitle = labels::tier(&item.subtitle).into(),
        List::Catalog => {
            if !item.enabled {
                r.body = en(&item.body).into();
            } else if item.body.contains("默认档位") || item.body.contains("按量付费") {
                r.body = item
                    .body
                    .replace("默认档位", "Default effort")
                    .replace("按量付费", "Metered")
                    .into();
            } else if let Some((protocol, roles)) = item.body.split_once("    ·    ") {
                r.body = format!("{}    ·    {roles}", en(protocol)).into();
            }
            if let Some((state, quota)) = item.stamp.split_once("  ·  ") {
                r.stamp = format!("{}  ·  {}", en(state), en(quota)).into();
            }
            if item.route == "暂无绑定" {
                r.route = en(&item.route).into()
            }
            // A discovered path has no tier.
            if item.tag != "未授权" || !item.origin.is_empty() {
                r.subtitle = labels::tier(&item.subtitle).into();
            }
        }
        List::Session(select) => {
            if select {
                r.title = labels::session_title(&item.title).into();
            } else if item.enabled {
                r.subtitle = labels::origin(&item.subtitle).into();
            }
            r.body = en(&item.body).into();
        }
        List::Memory(true) => {
            r.title = labels::memory_source(&item.title).into();
            r.body = en(&item.body).into();
        }
        _ => {}
    }
    r
}

pub fn rows<'a>(
    items: impl IntoIterator<Item = &'a Item>,
    kind: List,
    english: bool,
) -> ModelRc<Row> {
    ModelRc::new(VecModel::from(
        items
            .into_iter()
            .map(|item| localized(item, kind, english))
            .collect::<Vec<_>>(),
    ))
}

fn reset(value: &str) -> String {
    if let Some(time) = value.strip_prefix("重置 ") {
        return fill("重置 {0}", &[time]);
    }
    en(value).into()
}
pub fn meter(q: &wire::Quota, english: bool) -> Meter {
    let mut result = super::meter(q);
    if !english {
        result.tag = if let Some(base) = q
            .tag
            .strip_suffix(" · 停派")
            .or_else(|| q.tag.strip_suffix(" 停派"))
        {
            format!("{base} · 已暂停").into()
        } else {
            labels::label(&q.tag, false).into()
        };
        result.detail = labels::label(&q.subtitle, false).into();
        return result;
    }
    // Built-in time windows use a sampled date. A user-supplied pool title
    // (label and profile) is opaque even if it looks like a time window.
    if (q.weekly || q.subtitle.starts_with("采于 "))
        && let Some((pool, window)) = q.title.rsplit_once(" · ")
    {
        let name = if let Some(min) = window.strip_suffix(" 分钟") {
            fill("{0} 分钟", &[min])
        } else {
            en(window).to_owned()
        };
        result.title = format!("{pool} · {name}").into();
    }
    let (base, suffix) = if let Some(t) = q
        .tag
        .strip_suffix(" · 停派")
        .or_else(|| q.tag.strip_suffix(" 停派"))
    {
        (t, format!(" · {}", en("停派")))
    } else {
        (q.tag.as_str(), String::new())
    };
    let value = if let Some(pct) = base.strip_prefix("上次 ") {
        fill("上次 {0}", &[pct])
    } else {
        en(base).to_owned()
    };
    result.tag = format!("{value}{suffix}").into();
    result.detail = if let Some((source, when)) = q.subtitle.rsplit_once(" · ") {
        if let Some(at) = source.strip_prefix("采于 ") {
            format!("{} · {}", fill("采于 {0}", &[at]), reset(when))
        } else if let Some(pool) = source.strip_prefix("池 ") {
            format!("{} · {}", fill("池 {0}", &[pool]), reset(when))
        } else {
            en(&q.subtitle).to_owned()
        }
    } else {
        reset(&q.subtitle)
    }
    .into();
    result
}

// Only the catalog is also the language settings panel. Cache its displayed
// values until dismissed. Redrawing must not reconstruct the form, change its
// stage or clear any checked declarations.
#[derive(Default)]
pub struct Catalog {
    pub info: String,
    pub items: Vec<Item>,
    pub body: String,
}
impl Catalog {
    pub fn paint(&self, app: &super::App) {
        let english = app.get_english();
        app.set_client_info(labels::error(&self.info, english).into());
        app.set_client_chosen(
            self.items.iter().filter(|x| x.enabled && x.busy).count() as i32,
        );
        app.set_client_items(rows(&self.items, List::Catalog, english));
        app.set_client_body(if english {
            inventory(&self.body).into()
        } else {
            self.body.as_str().into()
        });
    }
}

pub fn inventory(value: &str) -> String {
    value
        .split('\n')
        .enumerate()
        .map(|(i, line)| {
            if i == 0 {
                return line.to_owned();
            } // CLI label, profile, protocol
            if let Some((title, rest)) = line.split_once("  ") {
                match title {
                    "程序"
                    | "固定脚本"
                    | "会话目录"
                    | "稳定 ID"
                    | "固定参数"
                    | "程序和配置指纹" => return format!("{}  {rest}", en(title)),
                    "账号目录" => {
                        let dir = if rest == "当前用户默认目录，使用原 CLI 登录" {
                            en(rest)
                        } else {
                            rest
                        };
                        return format!("{}  {dir}", en(title));
                    }
                    "岗位" => {
                        if let Some((roles, seconds)) = rest
                            .strip_suffix(" 秒")
                            .and_then(|s| s.rsplit_once("     ·     超时 "))
                        {
                            return format!(
                                "{}  {roles}     ·     {}",
                                en(title),
                                fill("超时 {0} 秒", &[seconds])
                            );
                        }
                    }
                    _ => {}
                }
            }
            if line.ends_with(" 档") {
                return labels::tier(line);
            }
            en(line).to_owned()
        })
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn team_card_preserves_assignment_and_scope_in_chat_only() {
        use slint::Model;
        let item: Item = serde_json::from_value(serde_json::json!({
            "draft":{"id":"confirmed-version", "available":["review"], "text":"goal",
            "seats":[{"seat":"work","client":"OpenCode Go","ask":"current role",
            "model":"moon/long-version","effort":"default","after":["lead"],"adjustable":true}]}
        })).unwrap();
        for english in [true,false] {
            let chat = localized(&item, List::Chat, english);
            assert_eq!(chat.proposal, "confirmed-version");
            let person = chat.plan_seats.row_data(0).unwrap();
            assert!(person.adjustable && person.notes.contains("lead"));
            assert!(person.choice.contains(if english { "CLI default" } else { "由 CLI 决定" }));
            assert_eq!(person.assignment, "current role");
            assert_eq!(chat.plan_available.row_data(0).unwrap(), "review");
            assert!(localized(&item, List::Ticket, english).proposal.is_empty());
        }
    }

    #[test]
    fn shared_client_shows_the_ticket_until_it_is_closed() {
        let row = Item {
            mood: "done".into(),
            doing: "hold:#8 已交回，待结单 · lead|#8 Awaiting closure · lead".into(),
            ..Default::default()
        };
        assert_eq!(activity(&row, false), "#8 已交回，待结单 · lead");
        assert_eq!(activity(&row, true), "#8 Awaiting closure · lead");
    }

    #[test]
    fn statuses_use_stable_identifiers_and_never_translate_originals() {
        for (tag, state) in [
            ("已回复", "replied"),
            ("待验收", "pending"),
            ("已验证", "verified"),
        ] {
            let raw = Item {
                key: "7".into(),
                tag: tag.into(),
                title: "Lead".into(),
                body: "选择 CLI 和档位".into(),
                origin: "已回复".into(),
                quotable: true,
                ..Default::default()
            };
            let zh = localized(&raw, List::Ticket, false);
            let english = localized(&raw, List::Ticket, true);
            assert_ne!(zh.tag, english.tag);
            assert_eq!(english.state, state);
            assert_eq!(zh.state, english.state);
            assert_eq!(english.origin, "已回复");
            assert_eq!(english.body, zh.body);
            assert_eq!(localized(&raw, List::Memory(false), true).body, zh.body);
        }
        let user = Item {
            key: "123".into(),
            title: "默认群 · 终端与旧单".into(),
            ..Default::default()
        };
        assert_eq!(
            localized(&user, List::Group, true).title,
            user.title.as_str()
        );
    }

    #[test]
    fn localized_warning_keeps_the_original_quote_and_quota_name() {
        let raw = Item {
            title: "Lead".into(),
            body: "回复待核 · 未验收 · 不能直接用作产物\n已回复 {0}".into(),
            quotable: true,
            ..Default::default()
        };
        for english in [false, true] {
            let shown = localized(&raw, List::Ticket, english);
            assert_eq!(shown.body.as_str(), raw.body);
            assert!(shown.display_body.ends_with("\n已回复 {0}"));
            assert!(!shown.display_body.starts_with("回复待核"));
            let message = labels::error(
                "A{0} 的周余量低于停派线。请点名其他空闲成员，或等额度恢复。",
                english,
            );
            assert!(message.starts_with("A{0}"));
            assert!(!message.contains("停派线"));
        }
    }

    #[test]
    fn presentation_does_not_change_quota_policy_or_fake_dates() {
        let q = wire::Quota {
            title: "Codex · 周余量".into(),
            tag: "上次 9.9% 停派".into(),
            subtitle: "采于 08:00 · 重置未知".into(),
            remaining: Some(0.099),
            weekly: true,
            held: true,
            ..Default::default()
        };
        let value = meter(&q, true);
        assert_eq!(meter(&q, false).tag, "上次 9.9% · 已暂停");
        assert_eq!(value.title, "Codex · Weekly");
        assert_eq!(value.tag, "Last 9.9% · On hold");
        assert_eq!(value.detail, "As of 08:00 · Reset unknown");
        assert!(value.held && !value.fresh && value.known && value.weekly);
        assert_eq!(value.fraction, meter(&q, false).fraction);
        let unknown = meter(
            &wire::Quota {
                title: "My CLI / 默认".into(),
                tag: "未知".into(),
                subtitle: "未读取可核实额度 · 重置未知".into(),
                ..Default::default()
            },
            true,
        );
        assert!(!unknown.known);
        assert_eq!(unknown.title, "My CLI / 默认");
        assert_eq!(unknown.detail, "Quota and reset time unknown");
    }

    #[test]
    fn reviewed_cli_inventory_preserves_all_user_values() {
        let v = "固定参数  x / profile     ·     text\n程序  C:\\工具 登录\\程序.exe\n固定参数  [\"已授权\", \"{0}\",\"$&\"]\n稳定 ID  a.b";
        assert_eq!(
            inventory(v),
            "固定参数  x / profile     ·     text\nProgram  C:\\工具 登录\\程序.exe\nFixed arguments  [\"已授权\", \"{0}\",\"$&\"]\nStable ID  a.b"
        );
    }

    #[test]
    fn thread_markdown_and_batch_headers_are_scoped() {
        use slint::Model;
        let body = "### 二、检查日期\n- **输入**：周四\n- 预期结果：提醒";
        let mut raw = Item {body:body.into(), mood:"say".into(), ..Default::default()};
        assert!(crate::project_row(&raw).parts.row_count() >= 3);
        raw.mood = "code".into();
        assert_eq!(crate::project_row(&raw).parts.row_count(), 0);
        raw.body = format!("已验收 · T3  Codex 起草，Gemini 复核\n{body}");
        raw.key = "group-123".into();
        raw.actual = "thread:123".into();
        assert!(localized(&raw,List::Chat,false).batch_id.is_empty());
        raw.local = true;
        let r = localized(&raw,List::Chat,false);
        assert_eq!(r.batch_id.as_str(),"T3");
        assert_eq!(r.display_body.as_str(),body);
        assert_eq!(r.body.as_str(),raw.body);
    }
    #[test]
    fn long_meeting_reply_keeps_markdown_parts() {
        use slint::Model;
        let raw = Item {
            key: "m1".into(),
            tag: "meet".into(),
            title: "Lead".into(),
            body: "## 小结\n正文 **重点**".into(),
            full: "## 小结\n正文 **重点**\n更多细节".into(),
            ..Default::default()
        };
        let row = localized(&raw, List::Chat, false);
        assert!(row.parts.row_count() >= 2);
        let first = row.parts.row_data(0).unwrap();
        assert!(first.strong && first.text == "小结");
    }
}
