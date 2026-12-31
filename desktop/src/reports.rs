//! Translate Summon-owned report labels only. The host does not receive
//! language preferences and still verifies the original commands and payloads.
use super::{
    App,
    labels::{self, en, fill, label, report_text},
};

fn record(line: &str) -> String {
    // Match delimiters of an individual metadata row. Job IDs, route IDs,
    // model names, evidence, hashes and file paths are opaque.
    if let Some((title, rest)) = line.split_once(' ') {
        let split = match title {
            "群" | "本次证据" => return format!("{} {rest}", en(title)),
            "岗位" => "路线",
            "请求" => "实际",
            "材料" => "回执",
            "上次测试" => "口径",
            _ => return line.into(),
        };
        if let Some((a, b)) = rest.split_once(&format!(" · {split} ")) {
            let mut v = format!("{} {a} · {} ", en(title), en(split));
            if title == "请求" {
                let meta = b.replacen(" · 人工报告 ", " · Reported ", 1).replacen(
                    " · 原单 ",
                    " · Original ticket ",
                    1,
                );
                v.push_str(&meta);
            } else if title == "岗位"
                && let Some(route) = b.strip_suffix(" · 已结束")
            {
                v.push_str(&format!("{route} · {}", en("已结束")));
            } else {
                v.push_str(if title == "上次测试" && b == "默认" {
                    en(b)
                } else {
                    b
                })
            }
            return v;
        }
    }
    en(line).into()
}

fn ticket(raw: &str) -> String {
    // Kimi's direct reply has no record section. A literal delimiter in
    // that reply must not cause part of the message to be interpreted as UI.
    if raw.starts_with("Kimi #") || raw.starts_with("Desk · ") {
        return raw.into();
    }
    const HINT: &str = "看完后可点「结束」释放岗位。结束不会标记为验收通过。";
    const NOTICE: &str = "回复待核 · 未验收 · 不能直接用作产物";
    let (mut answer, rows) = match raw.rsplit_once("\n\n任务记录\n") {
        Some((body, rows)) => (Some(body), rows),
        None if raw.starts_with("群 ") || raw.starts_with("岗位 ") => (None, raw),
        None => return raw.into(),
    };
    let Some((prefix, _)) = rows.split_once("\n材料 ") else {
        return raw.into();
    };
    let lead = prefix
        .lines()
        .any(|s| s.starts_with("岗位 lead · ") || s.starts_with("岗位 lead."));
    let mut output = String::new();
    if let Some(text) = answer.take() {
        let (mut text, hint) = text
            .strip_suffix(HINT)
            .and_then(|v| v.strip_suffix('\n'))
            .map_or((text, false), |v| (v, true));
        if lead && let Some(original) = text.strip_prefix(NOTICE).and_then(|v| v.strip_prefix('\n'))
        {
            output.push_str(en(NOTICE));
            output.push('\n');
            text = original;
        }
        output.push_str(text);
        if hint {
            output.push('\n');
            output.push_str(en(HINT));
        }
        output.push_str(&format!("\n\n{}\n", en("任务记录")));
    }
    output.push_str(&rows.split('\n').map(record).collect::<Vec<_>>().join("\n"));
    output
}

fn usage(line: &str) -> String {
    if let Some((head, counts)) = line.rsplit_once(" 次  Input ")
        && let Some((model, n)) = head.rsplit_once(" · ")
    {
        return format!(
            "{model} · {n}{}{}",
            if n == "1" {
                " call  Input "
            } else {
                en(" 次  Input ")
            },
            report_text("usage", counts)
        );
    }
    report_text("usage", line)
}

fn status(raw: &str) -> String {
    let mut routes = false;
    raw.split('\n')
        .enumerate()
        .map(|(i, line)| {
            if let Some(value) = line
                .strip_prefix("周剩余停工线 ")
                .and_then(|v| v.strip_suffix('%'))
            {
                routes = true;
                return fill("周剩余停工线 {0}%", &[value]);
            }
            if !routes {
                if i == 0
                    && let Some((project, rest)) = line.rsplit_once(" · ")
                {
                    return format!("{project} · {}", report_text("status", rest));
                }
                return report_text("status", line);
            }
            if let Some((identity, tail)) = line.rsplit_once(" pool=") {
                format!("{identity} pool={}", report_text("meta", tail))
            } else {
                en(line).into()
            }
        })
        .collect::<Vec<_>>()
        .join("\n")
}
fn quota(line: &str) -> String {
    if let Some(pct) = line
        .strip_prefix("周余量低于 ")
        .and_then(|v| v.strip_suffix("% 时仅暂停对应订阅池"))
    {
        return fill("周余量低于 {0}% 时仅暂停对应订阅池", &[pct]);
    }
    report_text("quota", line)
}

fn result(raw: &str) -> String {
    if let Some(floor) = raw
        .strip_prefix("周剩余停工线 ")
        .and_then(|v| v.strip_suffix('%'))
    {
        return fill("周剩余停工线 {0}%", &[floor]);
    }
    if let Some(rest) = raw.strip_prefix("原单 #")
        && let Some((id, seq)) = rest.split_once(" · 同轮已接收 · 事件 ")
    {
        return fill("原单 #{0} · 同轮已接收 · 事件 {1}", &[id, seq]);
    }
    if let Some(rest) = raw.strip_prefix("未转交 · ")
        && let Some((role, cli)) = rest
            .strip_suffix("）额度停派，未转交。可点名其他可用成员。")
            .and_then(|v| v.split_once('（'))
    {
        return fill(
            "未转交 · {0}（{1}）额度停派，未转交。可点名其他可用成员。",
            &[role, cli],
        );
    }
    en(raw).into()
}

fn note_body(title: &str, body: &str, english: bool) -> String {
    // Never translate the model's text even when it equals a label.
    if title == "Kimi" || title == "Desk" {
        return body.into();
    }
    if matches!(title, "未执行" | "设置未完成" | "会话操作未完成") {
        return labels::error(body, english);
    }
    if !english {
        return body.into();
    }
    match title {
        "任务详情" | "任务进度" => ticket(body),
        "用量明细" => body.split('\n').map(usage).collect::<Vec<_>>().join("\n"),
        "订阅额度" => body.split('\n').map(quota).collect::<Vec<_>>().join("\n"),
        "运行状态" => status(body),
        "参考资料" => body.into(),
        "本机工具检查" => body
            .split('\n')
            .enumerate()
            .map(|(i, s)| {
                if i == 0 || s == "没有匹配的路线" {
                    en(s)
                } else {
                    s
                }
            })
            .collect::<Vec<_>>()
            .join("\n"),
        _ if title.starts_with("工单已登记 ") => {
            if let Some((heading, rest)) = body.split_once('\n') {
                return format!("{}\n{rest}", en(heading));
            }
            body.into()
        }
        _ => result(body),
    }
}

// Keep only the current on-screen note. It is dropped upon group changes.
// Repainting never synthesizes a question, notification or ticket action.
pub struct Note {
    pub title: String,
    pub body: String,
}
impl Note {
    pub fn paint(&self, app: &App) {
        let english = app.get_english();
        let title = if english && self.title == "交接详情" {
            "Handoff".to_string()
        } else if english && self.title == "讨论记录" {
            "Discussion transcript".to_string()
        } else if english && self.title == "简报" {
            "Brief".to_string()
        } else if english && let Some(ids) = self.title.strip_prefix("工单已登记 ") {
            fill("工单已登记 {0}", &[&ids.replace('、', ", ")])
        } else {
            label(&self.title, english).to_owned()
        };
        let body = note_body(&self.title, &self.body, english);
        let first = body.lines().next().unwrap_or_default();
        let hint = if first.is_empty() || first.starts_with(['{', '[']) {
            title.clone()
        } else {
            format!("{title}   ·   {first}")
        };
        app.set_notice(hint.into());
        app.set_detail_title(title.into());
        app.set_detail_text(body.into());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reply_and_lookalike_metadata_stay_verbatim() {
        let raw = "记忆 · STOP\n已结束\n\n任务记录\n岗位 lead · 路线 设置\n材料 1 · 回执 2";
        assert_eq!(note_body("Kimi", raw, true), raw);
        let record = "群 default\n岗位 work · 路线 work.1\n请求 模型 · 实际 OpenAI · 原单 1\n材料 1 · 回执 2";
        let text = format!("{raw}\n\n任务记录\n{record}");
        assert_eq!(
            ticket(&text),
            format!(
                "{raw}\n\nTicket record\nGroup default\nRole work · Route work.1\nRequested 模型 · Actual OpenAI · Original ticket 1\nMaterials 1 · Reply 2"
            )
        );
        assert_eq!(
            usage("a / 额度池 模型 · 1 次  Input 2 · 命中 30%"),
            "a / 额度池 模型 · 1 call  Input 2 · Hit rate 30%"
        );
    }
}
