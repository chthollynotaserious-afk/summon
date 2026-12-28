//! Draft-only helpers. Suggestions never parse a dispatch or issue a host command.
use super::{App, Choice, ComposeMode, Row};
use slint::{ComponentHandle, Model, ModelRc, VecModel};

struct Token<'a> {
    start: usize,
    tail: &'a str,
    command: bool,
}

// Slint reports UTF-8 byte offsets. Only complete the word touching the
// caret and leave the rest of the draft (including later lines) untouched.
fn token(line: &str, caret: usize) -> Option<Token<'_>> {
    let left = line.get(..caret)?;
    let name = |c: char| c.is_ascii_alphanumeric() || "_.-".contains(c);
    if line[caret..].starts_with(name) {
        return None;
    }
    let start = left.trim_start();
    if let Some(tail) = start.strip_prefix('/') {
        let tail = tail.strip_prefix("summon ").unwrap_or(tail);
        return tail
            .chars()
            .all(|c| c.is_ascii_alphabetic())
            .then_some(Token {
                start: left.len() - start.len(),
                tail,
                command: true,
            });
    }
    let i = left.rfind(['@', '＠'])?;
    let prefix = &left[..i];
    let current = prefix.rsplit('\n').next()?.trim_start();
    if prefix.ends_with(|c| name(c) || "%+@＠".contains(c))
        || current.starts_with(['>', '＞', '`'])
        || current.ends_with(['“', '「', '"', '`'])
    {
        return None;
    }
    let tail = left[i..].trim_start_matches(['@', '＠']);
    tail.chars().all(name).then_some(Token {
        start: i,
        tail,
        command: false,
    })
}

pub fn eligible(row: &Row, mode: &ComposeMode) -> bool {
    let triage = row.key == "triage";
    !mode.restricted
        && !mode.paused
        && row.enabled
        && (row.mentionable && !row.busy || row.controlled && row.busy && mode.interject)
        && (!triage || mode.desk && !mode.interject && !mode.single)
        && (!mode.single || !row.controlled)
}

fn candidates(line: &str, caret: i32, members: ModelRc<Row>, mode: ComposeMode) -> ModelRc<Choice> {
    let Some(prefix) = token(line, caret as usize) else {
        return ModelRc::default();
    };
    let mut values = Vec::new();
    let query = prefix.tail.to_ascii_lowercase();
    let mut add = |label: String, hint: String| {
        values.push(Choice {
            token: label.into(),
            hint: hint.into(),
        })
    };
    if prefix.command {
        if mode.interject || mode.single || mode.restricted {
            return ModelRc::default();
        }
        let ready = |key: &str| {
            members
                .iter()
                .any(|m| m.key == key && !m.controlled && eligible(&m, &mode))
        };
        let scoped = line[..caret as usize].trim_start().starts_with("/summon ");
        let lead = ready("lead");
        let work = ready("work");
        for (cmd, hint, available) in [
            ("summon status", "查看项目状态", true),
            ("summon usage", "查看用量", true),
            ("summon show", "查看工单 · 填单号", true),
            ("summon check", "核对原单 · 填单号", true),
            ("limits", "配置停派线与次数", mode.desk),
            ("night", "只读值守 · 次数 HH:MM 需求", mode.desk),
            ("add", "补充值守任务 · #单号 内容", mode.desk),
            ("skill", "用户印象 · 岗位 备注", mode.desk),
            ("chat", "交给 Lead 讨论", lead),
            ("work", "交给 Work 执行", work),
            ("mixed", "交给 Lead 综合处理", lead),
            (
                "summon once",
                "Desk 一次 · 填只读任务",
                mode.can_once && ready("triage") && (lead || work),
            ),
            ("summon verify", "验证工单 · 填单号", mode.can_verify),
            ("summon review", "验收工单 · 填单号", mode.can_verify),
            ("summon close", "结束工单 · 填单号", true),
            ("summon clients", "已授权的 CLI", true),
            ("summon slot", "查看岗位绑定", true),
            ("summon floor", "设置周停派线 · 填百分比", true),
            ("summon pause", "暂停新派发", !mode.paused),
            ("summon resume", "申请恢复派发", mode.paused),
            ("summon stop", "急停", true),
        ] {
            let short = cmd.strip_prefix("summon ").unwrap_or(cmd);
            if available
                && (!scoped || cmd.starts_with("summon "))
                && (short.starts_with(&query) || (query.len() > 1 && cmd.starts_with(&query)))
            {
                add(
                    format!("/{cmd}"),
                    super::labels::label(hint, mode.english).into(),
                );
            }
        }
    } else {
        for m in members.iter() {
            if !eligible(&m, &mode)
                || !m.title.to_ascii_lowercase().starts_with(&query)
                || (m.key == "triage" && !line[..prefix.start].trim().is_empty())
            {
                continue;
            }
            let note = if m.controlled {
                super::labels::label("已绑定会话", mode.english)
            } else if m.key == "triage" {
                super::labels::label("Desk", mode.english)
            } else {
                m.body.as_str()
            };
            add(
                format!("@{}", m.title),
                format!("{}  {}", m.subtitle, note).trim().into(),
            );
        }
    }
    ModelRc::new(VecModel::from(values))
}

fn replace(line: &str, caret: usize, choice: &str) -> Option<(String, i32)> {
    let prefix = token(line, caret)?;
    if prefix.command != choice.starts_with('/') {
        return None;
    }
    let after = &line[caret..];
    let mut value = format!("{}{choice} ", &line[..prefix.start]);
    let offset = i32::try_from(value.len()).ok()?;
    value.push_str(after.strip_prefix(' ').unwrap_or(after));
    Some((value, offset))
}

pub fn bind(app: &App) {
    app.on_can_address(|member, mode| eligible(&member, &mode));
    app.on_events_of(|task, events| {
        ModelRc::new(VecModel::from(
            events.iter().filter(|e| e.origin == task).collect::<Vec<_>>(),
        ))
    });
    app.on_suggest(|line, caret, members, mode| candidates(&line, caret, members, mode));
    let weak = app.as_weak();
    app.on_insert(move |caret, value| {
        if let Some(app) = weak.upgrade()
            && let Some((line, new_caret)) = replace(&app.get_draft(), caret as usize, &value)
        {
            app.invoke_place(line.into(), new_caret);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn completion_edits_one_token_in_a_unicode_draft() {
        let before = "请先\n＠Le";
        let after = " 看一下\n保留下一行";
        let line = format!("{before}{after}");
        let (text, caret) = replace(&line, before.len(), "@Lead").unwrap();
        assert_eq!(text, "请先\n@Lead 看一下\n保留下一行");
        assert_eq!(&text[caret as usize..], "看一下\n保留下一行");
        assert_eq!(
            replace(" /usa", 5, "/summon usage"),
            Some((" /summon usage ".into(), 15))
        );
        assert!(token("中文", 1).is_none());
        assert!(token("@Lead", 2).is_none());
        for line in [
            "a@b",
            "name+@",
            "> @Le",
            "「@L",
            "`@W",
            "介绍 /wo",
            " /summon floor 3",
        ] {
            assert!(token(line, line.len()).is_none(), "{line}");
        }
    }

    #[test]
    fn once_requires_the_host_contract_and_a_path() {
        let options = |configured: bool, intake: bool, lead: bool, work: bool| {
            let mode = ComposeMode {
                desk: true,
                can_once: configured,
                ..Default::default()
            };
            let seats = [("triage", intake), ("lead", lead), ("work", work)]
                .into_iter()
                .map(|(key, idle)| Row {
                    key: key.into(),
                    enabled: true,
                    mentionable: idle,
                    busy: !idle,
                    ..Default::default()
                })
                .collect::<Vec<_>>();
            candidates("/on", 3, ModelRc::new(VecModel::from(seats)), mode).row_count()
        };
        assert_eq!(options(false, true, true, true), 0);
        assert_eq!(options(true, false, true, true), 0);
        assert_eq!(options(true, true, false, false), 0);
        assert_eq!(options(true, true, false, true), 1);
        assert_eq!(options(true, true, true, false), 1);
        assert_eq!(options(true, true, true, true), 1);
    }

    #[test]
    fn slot_and_command_choices_follow_capabilities() {
        let row = |key: &str, title: &str| Row {
            key: key.into(),
            title: title.into(),
            enabled: true,
            mentionable: true,
            ..Default::default()
        };
        let list = vec![
            row("lead.red", "Lead.red"),
            row("triage", "Kimi"),
            Row {
                mentionable: false,
                ..row("work", "Work")
            },
            Row {
                mentionable: false,
                busy: true,
                controlled: true,
                ..row("review", "Review")
            },
            Row {
                controlled: true,
                ..row("lead", "Lead")
            },
        ];
        let members = ModelRc::new(VecModel::from(list));
        let choices = |line: &str, mode: ComposeMode| {
            candidates(line, line.len() as i32, members.clone(), mode)
                .iter()
                .map(|c| c.token.to_string())
                .collect::<Vec<_>>()
        };
        let mode = ComposeMode::default();
        let desk = ComposeMode {
            desk: true,
            ..mode.clone()
        };
        let quote = ComposeMode {
            single: true,
            ..desk.clone()
        };
        let interject = ComposeMode {
            interject: true,
            ..desk.clone()
        };
        let paused = ComposeMode {
            paused: true,
            ..desk.clone()
        };
        assert_eq!(choices("@", mode.clone()), ["@Lead.red", "@Lead"]);
        assert_eq!(choices("@", desk.clone()), ["@Lead.red", "@Kimi", "@Lead"]);
        assert_eq!(choices("＠lead.r", desk.clone()), ["@Lead.red"]);
        assert_eq!(choices("@", quote.clone()), ["@Lead.red"]);
        assert_eq!(
            choices("@", interject.clone()),
            ["@Lead.red", "@Review", "@Lead"]
        );
        assert!(choices("@", paused.clone()).is_empty());
        assert_eq!(choices("/summon re", paused), ["/summon resume"]);
        assert!(choices("/on", desk.clone()).is_empty());
        assert!(
            choices(
                "/on",
                ComposeMode {
                    can_once: true,
                    ..desk
                }
            )
            .is_empty()
        );
        assert!(choices("/once", mode.clone()).is_empty());
        assert!(choices("/wo", mode.clone()).is_empty());
        assert!(choices("/ver", mode).is_empty());
        assert!(choices("/", quote).is_empty());
        assert!(choices("/", interject).is_empty());
    }
}
