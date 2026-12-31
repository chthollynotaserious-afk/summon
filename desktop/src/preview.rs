//! The existing pipe sends a human-readable envelope with the original
//! request at the end. Localize the known header only. No replacement is
//! applied to the group name, account identifiers, evidence, or prompt.
use super::{
    Ask,
    labels::{self, en, fill},
    presentation::inventory,
    wire,
};

fn between<'a>(s: &'a str, left: &str, right: &str) -> Option<&'a str> {
    s.strip_prefix(left)?.strip_suffix(right)
}

fn heading(line: &str) -> String {
    for (prefix, key) in [
        ("确认修改项目控制 ", "确认修改项目控制 {0}"),
        (
            "确认结束该组任务并释放岗位，不标记产物验收通过 · ",
            "确认结束该组任务并释放岗位，不标记产物验收通过 · {0}",
        ),
        ("本次引用 · ", "本次引用 · {0}"),
    ] {
        if let Some(value) = line.strip_prefix(prefix) {
            return fill(key, &[value]);
        }
    }
    for (left, right, key) in [
        (
            "确认绑定空闲岗位 ",
            " · 不派发任务",
            "确认绑定空闲岗位 {0} · 不派发任务",
        ),
        ("解除 @", " 的岗位绑定？", "解除 @{0} 的岗位绑定？"),
        (
            "项目 ",
            " · 仅本次 Pi 会话只读，不自动发送",
            "项目 {0} · 仅本次 Pi 会话只读，不自动发送",
        ),
    ] {
        if let Some(value) = between(line, left, right) {
            return fill(key, &[value]);
        }
    }
    if let Some(quote) = between(line, "引用本群可见消息 ", " · 仅发送以下文字给一个岗位")
        && let Some((ticket, part)) = quote.split_once(" · ")
    {
        return fill(
            "引用本群可见消息 {0} · {1} · 仅发送以下文字给一个岗位",
            &[ticket, en(part)],
        );
    }
    if let Some(cap) = between(
        line,
        "仅本次只读文本 · 最多调用 Kimi 一次、",
        "。允许转交本次原文、计划和结果，仅释放本单岗位，产物另行验收。",
    ) {
        return fill(
            "仅本次只读文本 · 最多调用 Kimi 一次、{0}。允许转交本次原文、计划和结果，仅释放本单岗位，产物另行验收。",
            &[en(cap)],
        );
    }
    if line.starts_with("Kimi #")
        && let Some(tag) = line.strip_suffix("确认改变项目暂停状态？")
    {
        return format!("{tag}{}", en("确认改变项目暂停状态？"));
    }
    if let Some(value) = between(line, "撤销 ", " · 停止新派单，已发出的任务继续收尾")
        && let Some((name, id)) = value.split_once(" · ")
    {
        return fill(
            "撤销 {0} · {1} · 停止新派单，已发出的任务继续收尾",
            &[name, id],
        );
    }
    if let Some(tag) = line.strip_suffix(" · 已核实原生 IDE 和其他入口状态") {
        return format!("{tag} · {}", en("已核实原生 IDE 和其他入口状态"));
    }
    en(line).to_owned()
}

fn once(lines: &mut [String]) {
    // A partial candidate list always starts with exactly two routes.
    if lines.len() < 4 {
        return;
    }
    let Some(reason) = between(&lines[3], "本次不授权 ", "，需要时暂停本单，不改派。")
    else {
        return;
    };
    let reason = if let Some((seat, id)) = reason.split_once(" 忙 #") {
        fill("{0} 忙 #{1}", &[seat, id])
    } else if let Some(seat) = reason.strip_suffix(" 暂不可用") {
        fill("{0} 暂不可用", &[seat])
    } else {
        return;
    };
    lines[3] = fill("本次不授权 {0}，需要时暂停本单，不改派。", &[&reason]);
    if let Some(line) = lines.get_mut(4)
        && let Some(id) = between(line, "保留前台原单 #", "，本次独立后台处理。")
    {
        *line = fill("保留前台原单 #{0}，本次独立后台处理。", &[id])
    }
}

fn review(lines: &mut [String]) {
    let Some(end) = lines.iter().rposition(|v| v == "}") else {
        return;
    };
    let footer = &mut lines[end + 1..];
    if footer.len() < 4 {
        return;
    }
    let Some(num) = between(
        &footer[0],
        "已核本地模块 ",
        " 项 · 另请核对外部依赖、数据和环境未变",
    ) else {
        return;
    };
    footer[0] = fill(
        "已核本地模块 {0} 项 · 另请核对外部依赖、数据和环境未变",
        &[num],
    );
    for line in &mut footer[1..] {
        if let Some((title, rest)) = line.split_once(' ') {
            if let Some((val, profile)) = rest.split_once(" · 口径 ") {
                let name = if profile == "默认" {
                    en(profile)
                } else {
                    profile
                };
                *line = format!("{} {val} · {} {name}", en(title), en("口径"));
            } else if let Some((val, log)) = rest.split_once(" · 记录 ") {
                *line = format!("{} {val} · {} {log}", en(title), en("记录"));
            } else {
                *line = format!("{} {rest}", en(title));
            }
        }
    }
}

fn translate_line(line: &mut String) {
    *line = en(line).to_owned()
}
fn field(line: &mut String, key: &str) {
    if let Some(value) = line.strip_prefix(key) {
        *line = format!("{}{value}", en(key))
    }
}

fn panel(lines: &mut Vec<String>, kind: &str) {
    let n = lines.len();
    match kind {
        "确认已核对原文和摘要，必测项覆盖目标、方法和版本" => review(lines),
        "请用原始证据独立核对前提和实际版本，无法确认请取消。" if n > 1 =>
        {
            let action = lines[1].clone();
            translate_line(&mut lines[1]);
            if action.starts_with("确认已核对原文") {
                review(lines)
            }
        }
        "保存本机授权？" | "移除此 CLI 和该 profile 下的全部档位？" if n >= 4 => {
            translate_line(&mut lines[1]);
            field(&mut lines[2], "项目");
            let body = inventory(&lines.split_off(3).join("\n"));
            lines.push(body)
        }
        "确认只读权限和计费并加入？先核对服务商条款是否允许非交互调用及自动化。新程序仅按套餐无额外扣费或本机离线登记，按量付费请先到设置单独添加。已登记程序沿用原授权。未运行任何程序。"
            if n >= 2 =>
        {
            let body = inventory(&lines.split_off(1).join("\n"));
            lines.push(body);
        }
        "打开独立的本机项目窗口？" if n >= 3 => translate_line(&mut lines[n - 1]),
        "仅当前窗口和群 · 原地只读 · 不自动发送" if n == 5 => {
            lines[2] = labels::memory_source(&lines[2]);
            translate_line(&mut lines[4])
        }
        "允许按项目发现原生会话？" if n == 6 => {
            field(&mut lines[2], "项目");
            field(&mut lines[3], "配置");
            translate_line(&mut lines[4]);
            translate_line(&mut lines[5]);
        }
        "允许当前群的岗位控制此会话？" if n == 6 => {
            lines[3] = labels::origin(&lines[3]);
            if let Some((mode, condition)) = lines[4].rsplit_once(" · ") {
                lines[4] = format!("{} · {}", en(mode), en(condition));
            }
            translate_line(&mut lines[5]);
        }
        "实时插话 · 仅当前回合" | "空闲续聊 · 在原会话开始下一轮" if n >= 4 =>
        {
            lines[2] = labels::origin(&lines[2]);
            for line in &mut lines[3..] {
                if let Some(turn) = line.strip_prefix("当前回合 ") {
                    *line = fill("当前回合 {0}", &[turn])
                } else if let Some(turn) = line.strip_prefix("上一回合 ") {
                    *line = fill("上一回合 {0}", &[turn])
                } else if let Some(ticket) = line.strip_prefix("追加到本群原单 #") {
                    *line = fill("追加到本群原单 #{0}", &[ticket])
                } else {
                    translate_line(line)
                }
            }
        }
        _ if kind.starts_with("解除 @") && n == 3 => translate_line(&mut lines[2]),
        _ if kind.starts_with("确认绑定空闲岗位 ") && n == 5 => {
            if lines[1] == "原绑定  无" {
                lines[1] = format!("{}  {}", en("原绑定"), en("无"))
            } else {
                field(&mut lines[1], "原绑定")
            }
            field(&mut lines[2], "新绑定");
            lines[2] = labels::tier(&lines[2]);
            translate_line(&mut lines[4]);
        }
        _ if kind.starts_with("本次引用 · ") && n >= 4 => {
            // The quoted lines above this warning may themselves contain UI words.
            translate_line(&mut lines[n - 2]);
        }
        _ if kind.starts_with("仅本次只读文本 · 最多调用 Kimi ")
            && !kind.contains("Lead 两次、Work 一次") =>
        {
            once(lines)
        }
        _ => {}
    }
}

pub fn question(raw: &str, id: &str, name: &str, english: bool) -> String {
    if !english || name.is_empty() {
        return raw.into();
    }
    let Some(msg) = raw.strip_prefix(name).and_then(|s| s.strip_prefix(" · ")) else {
        return raw.into();
    };
    let group = labels::group(id, name, true);
    let first = msg.split('\n').next().unwrap_or_default();
    let translated = heading(first);
    if translated == first {
        return format!("{group} · {msg}");
    }
    let (envelope, tail) = msg
        .split_once("\n原话　")
        .map_or((msg, None), |(a, b)| (a, Some(b)));
    let mut lines: Vec<_> = envelope.split('\n').map(str::to_owned).collect();
    lines[0] = translated;
    panel(&mut lines, first);
    if let Some(original) = tail {
        // Only these three actions have a controller-generated footer. A
        // typed line that happens to be identical must stay byte-for-byte.
        let generated = match original {
            "本机设置 · 不派发任务" => {
                first.starts_with("解除 @")
                    || matches!(
                        first,
                        "打开独立的本机项目窗口？"
                            | "保存本机授权？"
                            | "移除此 CLI 和该 profile 下的全部档位？"
                    )
            }
            "启用本地记忆 · 仅本次窗口" => {
                first == "仅当前窗口和群 · 原地只读 · 不自动发送"
            }
            "原生会话 · 仅本次操作" => matches!(
                first,
                "允许按项目发现原生会话？"
                    | "允许当前群的岗位控制此会话？"
                    | "中断原生回合？此操作会影响外部客户端。"
            ),
            _ => false,
        };
        lines.push(fill(
            "原话　{0}",
            &[if generated { en(original) } else { original }],
        ));
    }
    format!("{group} · {}", lines.join("\n"))
}

/// The short approval card, from facts the host resolved. An unknown kind or
/// an incomplete recipient returns None and the card shows the full envelope.
pub fn card(b: &wire::Brief, english: bool) -> Option<Ask> {
    let say = |zh: &str, en: &str| if english { en } else { zh }.to_owned();
    let and = if english { ", " } else { "、" };
    let role = |seat: &wire::Seat| match seat.seat.as_str() {
        "" => seat.target.clone(),
        "triage" if seat.target == "kimi" => "Kimi".into(),
        "triage" => "Desk".into(),
        s => s[..1].to_uppercase() + &s[1..],
    };
    let names = b.seats.iter().map(role).collect::<Vec<_>>().join(and);
    let mut ask = Ask {
        face: b.seats.first().map(|s| s.target.as_str()).unwrap_or("").into(),
        yes: say("发送", "Send").into(),
        no: say("先不", "Not now").into(),
        ..Default::default()
    };
    if b.kind == "resume" {
        ask.title = say("恢复任务？", "Resume new tasks?").into();
        ask.note = say(
            "之前停住的任务不会自动重发。",
            "Tasks stopped earlier are not sent again.",
        )
        .into();
        ask.yes = say("恢复", "Resume").into();
        return Some(ask);
    }
    if names.is_empty() || b.seats.iter().any(|s| s.target.is_empty()) {
        return None;
    }
    if b.kind == "abandon" {
        ask.title = say(
            &format!("不等 #{} 了？", b.number),
            &format!("Stop waiting for #{}?", b.number),
        )
        .into();
        ask.note = say(
            &format!("{names} 就能接新活了。这里不会停掉可能还在原客户端里运行的任务，迟来的结果也不会再显示。"),
            &format!("{names} can take new work. This does not stop anything still running in the original client, and a late result will not be shown."),
        )
        .into();
        ask.yes = say("不等了", "Stop waiting").into();
        return Some(ask);
    }
    if b.kind == "end" {
        ask.title = say(&format!("结束 #{}？", b.number), &format!("End #{}?", b.number)).into();
        ask.note = say(
            &format!("{names} 就能接新活了。这不代表结果已经检查通过。"),
            &format!("{names} can take new work. This does not mark the result as checked."),
        )
        .into();
        ask.yes = say("结束", "End").into();
        return Some(ask);
    }
    if b.kind == "gather" && !b.text.is_empty() {
        let alone = b.seats.len() == 1 && b.calls <= 1;
        let n = b.calls.max(b.seats.len() as u32 + 1);
        ask.title = if alone {
            say(&format!("请 {names} 看一看？"), &format!("Ask {names} to look into it?"))
        } else {
            say(&format!("召集 {names} 一起看？"), &format!("Ask {names} to look into it?"))
        }
        .into();
        ask.text = b.text.as_str().into();
        if !alone {
            ask.note = say(
            &format!("Desk 看过回复后可能再追问他们，最后给你一个结论。最多再用 {n} 次额度，做完自动放人。"),
            &format!("Desk may ask them again after reading the replies, then gives you one conclusion. At most {n} more calls. Members are freed afterwards."),
        )
        .into();
        }
        ask.who = b
            .seats
            .iter()
            .map(|s| format!("{} · {} · {}\n{}", role(s), s.client, s.model, s.ask))
            .collect::<Vec<_>>()
            .join("\n")
            .into();
        ask.with = if b.machine.is_empty() {
            say("你的原话，没有文件", "your message, no files")
        } else {
            format!("{}{}", say("你的原话；这台电脑的配置：", "your message; this computer: "), b.machine)
        }
        .into();
        ask.can = say("只能读，不安装、不下载、不改文件", "Read-only. No installs, downloads or file changes").into();
        let online: Vec<_> = b.seats.iter().filter(|s| s.web).map(role).collect();
        if !online.is_empty() {
            let who = online.join(say("、", ", ").as_str());
            ask.can.push_str(&say(
                &format!("。{who} 可以联网搜索公开资料"),
                &format!(". {who} can search the public web"),
            ));
        }
        ask.yes = say("开始", "Start").into();
        ask.no = say("先不", "Not now").into();
        return Some(ask);
    }
    if !matches!(b.kind.as_str(), "send" | "redo" | "aside") || b.text.is_empty() {
        return None;
    }
    let number = b.number;
    ask.title = match b.kind.as_str() {
        "redo" => say(
            &format!("让 {names} 重做 #{number}？"),
            &format!("Ask {names} to redo #{number}?"),
        ),
        _ => say(&format!("发给 {names}？"), &format!("Send to {names}?")),
    }
    .into();
    if b.kind == "redo" {
        ask.yes = say("重做", "Redo").into();
        ask.note = say(
            "按你的原话再做一遍。现在这版会作废，记录还在。",
            "Runs your original request again. This version is replaced and stays on record.",
        )
        .into();
    } else {
        ask.no = say("先不发", "Don’t send").into();
    }
    if b.kind == "aside" {
        ask.note = say(
            "这是另开的一件事，不会改动正在做的任务。",
            "This starts a separate task. The running one is not changed.",
        )
        .into();
    }
    ask.text = b.text.as_str().into();
    ask.who = b
        .seats
        .iter()
        .map(|s| {
            let effort = if matches!(s.effort.as_str(), "" | "default") {
                say("由 CLI 决定", "CLI default")
            } else {
                s.effort.clone()
            };
            let mut parts = vec![s.client.as_str(), s.model.as_str(), effort.as_str()];
            let cloud = say("云端", "cloud");
            if s.cloud {
                parts.push(&cloud);
            }
            parts.retain(|p| !p.is_empty());
            parts.join(" · ")
        })
        .collect::<Vec<_>>()
        .join("\n")
        .into();
    let mut with = Vec::new();
    if b.seats.iter().any(|s| s.rules) {
        with.push(say("固定说明", "standard instructions"));
    }
    if b.rounds > 0 {
        with.push(say(
            &format!("最近最多 {} 轮对话", b.rounds),
            &format!("up to {} recent exchanges", b.rounds),
        ));
    }
    if b.earlier {
        with.push(say("你上一条的要求", "your previous request"));
    }
    let files: u32 = b.seats.iter().map(|s| s.files).max().unwrap_or(0);
    with.push(if files > 0 {
        say(&format!("{files} 份材料"), &format!("{files} attachments"))
    } else {
        say("没有文件", "no files")
    });
    ask.with = with.join(and).into();
    ask.can = if b.seats.iter().any(|s| s.plugins) {
        say(
            "Lead 可以用自己的插件，不允许额外收费",
            "Lead can use its own plugins. No extra charges allowed",
        )
    } else {
        say("只能读，不会改你的文件", "Read-only. Your files are not changed")
    }
    .into();
    Some(ask)
}
pub fn join_card(message: &str, english: bool) -> Option<Ask> {
    const HEADER: &str = "确认只读权限和计费并加入？先核对服务商条款是否允许非交互调用及自动化。新程序仅按套餐无额外扣费或本机离线登记，按量付费请先到设置单独添加。已登记程序沿用原授权。未运行任何程序。";
    let (_, rest) = message.split_once(HEADER)?;
    let body = rest.trim_start_matches('\n');
    let body = body.split_once("\n原话　").map_or(body, |(a, _)| a);
    let say = |zh: &str, en: &str| if english { en } else { zh }.to_owned();
    let and = if english { ", " } else { "、" };
    let mut is_desk = false;
    let mut names = Vec::new();
    let mut face = String::new();
    for block in body.split("\n\n") {
        let mut lines = block.lines();
        let Some(head) = lines.next() else { continue };
        let Some((seat, model_info)) = head.split_once(" · ") else {
            continue;
        };
        if seat.trim() == "triage" {
            is_desk = true;
        }
        let model = model_info.split_whitespace().next().unwrap_or(model_info);
        let label = lines
            .next()
            .and_then(|l| l.split_once("  /  "))
            .map(|(l, _)| l.trim())
            .filter(|l| !l.is_empty())
            .unwrap_or(seat.trim());
        if face.is_empty() {
            let low = label.to_lowercase();
            face = if low.contains("codex") {
                "codex"
            } else if low.contains("claude") {
                "claude"
            } else if low.contains("kimi") {
                "kimi"
            } else if low.contains("gemini") || low.contains("agy") || low.contains("antigravity") {
                "agy"
            } else if low.contains("deepseek") || low == "ds" {
                "ds"
            } else {
                ""
            }
            .into();
        }
        names.push(format!("{label} ({model})"));
    }
    if names.is_empty() {
        return None;
    }
    let joined = names.join(and);
    let only_desk = is_desk && names.len() == 1;
    Some(Ask {
        face: face.into(),
        title: if only_desk {
            say(
                &format!("确认将 {joined} 设为 Desk？"),
                &format!("Set {joined} as your Desk?"),
            )
        } else {
            say(
                &format!("确认邀请 {joined} 加入？"),
                &format!("Invite {joined} to join?"),
            )
        }
        .into(),
        text: say(
            &format!("{joined} 将加入当前项目。尚未运行任何程序，按量付费请到设置单独添加。"),
            &format!("{joined} will join this project. No program has been run. Add metered billing separately in Settings."),
        )
        .into(),
        who: say(
            "请确认每个程序都已限制为只读",
            "Please confirm each program is restricted to read-only access.",
        )
        .into(),
        with: say(
            "请确认新程序使用现有套餐且无额外扣费，或仅在本机离线运行",
            "Please confirm new programs run offline or use your plan at no extra cost.",
        )
        .into(),
        can: say(
            "请确认服务商允许非交互调用和自动化操作",
            "Please confirm your providers allow non-interactive and automated use.",
        )
        .into(),
        note: say(
            "路径、参数和指纹已收进「完整内容」，可随时展开核对。",
            "Path, arguments and fingerprint are under Show full text.",
        )
        .into(),
        yes: say("确认加入", "Confirm & add").into(),
        no: say("先不", "Cancel").into(),
    })
}
pub fn details(raw: &str, question: &str, english: bool) -> String {
    if english
        && let Some((route, tail)) = raw.split_once("\n材料　")
        && !route.contains('\n')
        && question.split('\n').any(|line| line == route)
        && let Some((material, payload)) = tail.split_once('\n')
    {
        let material = if material == "仅文本" {
            en(material)
        } else {
            material
        };
        return format!("{route}\n{}  {material}\n{payload}", en("材料"));
    }
    raw.into()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn brief(value: serde_json::Value) -> wire::Brief {
        serde_json::from_value(value).unwrap()
    }

    #[test]
    fn join_card_requests_confirmation_in_both_languages() {
        let message = "确认只读权限和计费并加入？先核对服务商条款是否允许非交互调用及自动化。新程序仅按套餐无额外扣费或本机离线登记，按量付费请先到设置单独添加。已登记程序沿用原授权。未运行任何程序。\nreview · m1 low\nA  /  default\n\nreview.b · m2 high\nB  /  default";
        for (english, prefix) in [(false, "请确认"), (true, "Please confirm")] {
            let ask = join_card(message, english).unwrap();
            assert!(ask.title.contains("A (m1)") && ask.title.contains("B (m2)"));
            for field in [ask.who, ask.with, ask.can] {
                assert!(field.starts_with(prefix));
            }
        }
    }

    #[test]
    fn approval_card_names_everything_that_leaves_and_never_guesses() {
        let seat = json!({"seat":"triage","target":"kimi","client":"kimi","model":"k3","effort":"high","rules":true});
        let ask = card(
            &brief(json!({"kind":"send","seats":[seat],"text":"原话 · 发给 X","rounds":3,"earlier":true})),
            false,
        )
        .unwrap();
        assert_eq!(ask.title, "发给 Kimi？");
        assert_eq!(ask.text, "原话 · 发给 X");
        assert_eq!(ask.who, "kimi · k3 · high");
        for part in ["固定说明", "3 轮对话", "上一条", "没有文件"] {
            assert!(ask.with.contains(part), "{part}");
        }
        let plugins = json!({"seat":"lead","target":"agy","client":"agy","plugins":true,"files":2,"cloud":true});
        let ask = card(&brief(json!({"kind":"send","seats":[plugins],"text":"x"})), false).unwrap();
        assert!(ask.can.contains("插件") && ask.with.contains("2 份材料") && ask.who.contains("云端"));
        let end = json!({"kind":"end","number":7,"seats":[{"seat":"work","target":"ds"}]});
        assert!(card(&brief(end), false).unwrap().note.contains("不代表"));
        let lost = json!({"kind":"abandon","number":7,"seats":[{"seat":"lead","target":"agy"}]});
        assert!(card(&brief(lost), false).unwrap().note.contains("不会停掉"));
        let panel = json!({"kind":"gather","text":"请召集人手","machine":"显存 16 GB","seats":[
            {"seat":"work","target":"ds","client":"ds","model":"v4","ask":"查做法"},
            {"seat":"review","target":"claude","client":"claude","model":"opus","ask":"查风险"}]});
        let ask = card(&brief(panel), false).unwrap();
        assert_eq!(ask.title, "召集 Work、Review 一起看？");
        assert!(ask.note.contains("3 次") && ask.who.contains("查风险"));
        assert!(ask.with.contains("16 GB") && ask.can.contains("不安装"));
        for bad in [
            json!({"kind":"floor"}),
            json!({"kind":"send","text":"x"}),
            json!({"kind":"send","text":"x","seats":[{"seat":"lead"}]}),
            json!({"kind":"new-kind","text":"x","seats":[{"seat":"lead","target":"agy"}]}),
        ] {
            assert!(card(&brief(bad), false).is_none());
        }
    }
}