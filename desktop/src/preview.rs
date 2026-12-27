//! The existing pipe sends a human-readable envelope with the original
//! request at the end. Localize the known header only. No replacement is
//! applied to the group name, account identifiers, evidence, or prompt.
use super::{
    labels::{self, en, fill},
    presentation::inventory,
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
