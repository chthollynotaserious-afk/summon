//! Labels shared with Pi. Only call these helpers for Summon-owned fields.
//! Strings inserted as arguments are copied once, never used as templates.
use serde::Deserialize;
use std::{collections::HashMap, sync::OnceLock};

#[derive(Deserialize)]
struct Entry<'a>(
    &'a str,
    &'a str,
    #[serde(default, borrow)] Option<&'a str>,
    #[serde(default, borrow)] Option<&'a str>,
);

const SOURCE: &str = include_str!("../../src/pi/ui-strings.json");
fn terms() -> &'static HashMap<&'static str, Entry<'static>> {
    static TABLE: OnceLock<HashMap<&str, Entry<'_>>> = OnceLock::new();
    TABLE.get_or_init(|| {
        let entries: Vec<Entry> = serde_json::from_str(SOURCE).expect("built-in UI labels");
        entries.into_iter().map(|item| (item.0, item)).collect()
    })
}

// Only fixed spans of a particular built-in report can contain these
// fragments. Keep longest matches first (e.g. Opus weekly before weekly).
pub fn report_text(kind: &str, source: &str) -> String {
    static FRAGMENTS: OnceLock<Vec<(&str, &str, &str)>> = OnceLock::new();
    let fragments = FRAGMENTS.get_or_init(|| {
        let mut ordered = terms()
            .values()
            .filter_map(|e| Some((e.3?, e.0, e.1)))
            .collect::<Vec<_>>();
        ordered.sort_by_key(|v| std::cmp::Reverse(v.1.len()));
        ordered
    });
    if terms().get(source).is_some_and(|v| v.3.is_none()) {
        return en(source).into();
    }
    let mut out = source.to_string();
    for &(area, old, new) in fragments {
        if area == kind && out.contains(old) {
            out = out.replace(old, new)
        }
    }
    out
}

pub fn label(key: &str, en: bool) -> &str {
    match terms().get(key) {
        Some(entry) if en => entry.1,
        Some(entry) => entry.2.unwrap_or(key),
        None => key,
    }
}
pub fn en(key: &str) -> &str {
    label(key, true)
}

pub(crate) fn local_text(raw: &str, en: bool) -> String {
    let (summary, excerpt) = raw.split_once("\n\n").unwrap_or((raw, ""));
    let mut out = summary
        .split('\n')
        .map(|line| error(line, en))
        .collect::<Vec<_>>()
        .join("\n");
    if !excerpt.is_empty() {
        out.push_str("\n\n");
        out.push_str(excerpt);
    }
    out
}

pub fn fill(key: &str, args: &[&str]) -> String {
    fill_local(key, args, true)
}
fn fill_local(key: &str, args: &[&str], english: bool) -> String {
    let mut rest = label(key, english);
    let mut out = String::with_capacity(rest.len());
    while let Some((before, tail)) = rest.split_once('{') {
        let Some((slot, after)) = tail.split_once('}') else {
            break;
        };
        let Some(value) = slot.parse::<usize>().ok().and_then(|i| args.get(i)) else {
            break;
        };
        out.push_str(before);
        out.push_str(value);
        rest = after;
    }
    out.push_str(rest);
    out
}

pub fn group(id: &str, name: &str, english: bool) -> String {
    if id == "default" && name == "默认群 · 终端与旧单" {
        label(name, english).into()
    } else {
        name.into()
    }
}

pub fn error(raw: &str, english: bool) -> String {
    if let Some(target) =
        raw.strip_suffix(" 的周余量低于停派线。请点名其他空闲成员，或等额度恢复。")
    {
        return fill_local(
            "{0} 的周余量低于停派线。请点名其他空闲成员，或等额度恢复。",
            &[target],
            english,
        );
    }
    if !english {
        return label(raw, false).to_owned();
    }
    if let Some(rest) = raw.strip_prefix("请先处理 @")
        && let Some(rest) = rest.strip_suffix("，再更改 CLI。")
        && let Some((name, number)) = rest.split_once(" 的工单 #")
    {
        return fill("请先处理 @{0} 的工单 #{1}，再更改 CLI。", &[name, number]);
    }
    if let Some(name) = raw
        .strip_prefix("新增档位前请先解绑 ")
        .and_then(|x| x.strip_suffix('。'))
    {
        return fill("新增档位前请先解绑 {0}。", &[name]);
    }
    if let Some(name) = raw
        .strip_prefix("已绑定 ")
        .and_then(|x| x.strip_suffix("，移除前请先解绑。"))
    {
        return fill("已绑定 {0}，移除前请先解绑。", &[name]);
    }
    en(raw).into()
}

pub fn update(raw: &str, english: bool) -> String {
    if english && let Some(name) = raw.strip_prefix("正在暂存 ") {
        return fill("正在暂存 {0}", &[name]);
    }
    label(raw, english).into()
}

pub fn tier(raw: &str) -> String {
    if let Some((prefix, level)) = raw.strip_suffix(" 档").and_then(|r| r.rsplit_once("第 "))
        && level.parse::<u8>().is_ok()
    {
        return format!("{}{}", prefix, fill("第 {0} 档", &[level]));
    }
    raw.into()
}

pub fn memory_source(raw: &str) -> String {
    // Generated profile and scope names, never the source filename or path.
    raw.split(" · ").map(en).collect::<Vec<_>>().join(" · ")
}

pub fn memory_info(stage: &str, raw: &str, english: bool) -> String {
    if !english || matches!(stage, "preview" | "local-preview") {
        return raw.into();
    }
    if stage == "results"
        && let Some((total, rest)) = raw.split_once(" 条 · 第 ")
        && let Some((page, note)) = rest.split_once(" 页 · ")
    {
        return fill(
            "{0} 条 · 第 {1} 页 · {2}",
            &[total, page, &memory_source(note)],
        );
    }
    en(raw).into()
}

pub fn session_info(stage: &str, raw: &str, english: bool) -> String {
    if english
        && stage == "seats"
        && let Some(value) = raw.strip_prefix("已绑定 · ")
        && let Some((mode, seat)) = value.split_once("。关闭面板后 @")
        && let Some(seat) = seat.strip_suffix(" 发送，先核对原文和回合。")
    {
        return fill(
            "已绑定 · {0}。关闭面板后 @{1} 发送，先核对原文和回合。",
            &[en(mode), seat],
        );
    }
    label(raw, english).into()
}

pub fn origin(value: &str) -> String {
    if let Some((who, id)) = value.rsplit_once(" · ") {
        return format!("{} · {}", en(who), id);
    }
    value.into()
}
pub fn session_title(value: &str) -> String {
    for mode in ["运行中 · 可核验插话", "空闲续聊", "外部运行中", "只读列表"]
    {
        if let Some(who) = value.strip_suffix(mode).and_then(|s| s.strip_suffix(" · ")) {
            return format!("{} · {}", en(who), en(mode));
        }
    }
    value.into()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn slots(source: &str) -> Vec<usize> {
        let mut v = vec![];
        for p in source.split('{').skip(1) {
            let (index, _) = p.split_once('}').unwrap();
            v.push(index.parse().unwrap());
        }
        v.sort_unstable();
        v
    }
    #[test]
    fn bilingual_inventory_is_total_and_arguments_are_opaque() {
        let entries: Vec<Entry> = serde_json::from_str(SOURCE).unwrap();
        assert_eq!(entries.len(), terms().len(), "duplicate label");
        for Entry(key, value, zh, _) in entries {
            assert!(!key.trim().is_empty() && !value.trim().is_empty(), "{key}");
            assert_eq!(slots(key), slots(value), "{key}");
            assert!(zh.is_none_or(|text| !text.is_empty() && slots(key) == slots(text)));
        }
        assert_eq!(
            fill(
                "请先处理 @{0} 的工单 #{1}，再更改 CLI。",
                &["{1}💡$&", "42"]
            ),
            "Resolve ticket #42 for @{1}💡$& before changing the CLI."
        );
        assert_eq!(en("future-token"), "future-token");
    }
}
