//! Plain-text fenced code styling for visible reply previews. Never parse
//! rich text, follow links, infer a language or turn an example into a command.
use crate::TextPart;
use slint::{ModelRc, VecModel};

pub fn cjk(text: &str) -> bool {
    // CJK punctuation can inherit the wrong glyph placement from the UI's
    // Latin face. Pick a single system face for the entire mixed run.
    text.chars().any(|c| {
        matches!(c as u32,
        0x3000..=0x303f | 0x3400..=0x9fff | 0xf900..=0xfaff |
        0xff01..=0xff65 | 0x20000..=0x323af)
    })
}

pub fn code_parts(source: &str) -> ModelRc<TextPart> {
    // The host already bounds previews. Fall back to one unstyled text item
    // for oversized input or an unusual number of transitions.
    if source.len() > 4096 || !(source.contains("```") || source.contains("~~~")) {
        return Default::default();
    }
    let mut parts = Vec::new();
    let mut fence = None;
    let mut start = 0;
    let mut offset = 0;
    let mut code = false;
    for line in source.split('\n') {
        let trimmed = line.trim();
        let was_fenced = fence.is_some();
        if let Some(marker) = fence {
            if trimmed == marker {
                fence = None;
            }
        } else {
            fence = ["```", "~~~"]
                .into_iter()
                .find(|marker| trimmed.starts_with(marker));
        }
        let current = was_fenced || fence.is_some();
        if current != code && offset > 0 {
            if parts.len() == 12 {
                return Default::default();
            }
            parts.push(TextPart {
                code,
                strong: false,
                text: source[start..offset - 1].into(),
            });
            start = offset;
        }
        code = current;
        offset += line.len() + 1;
    }
    if parts.is_empty() && !code {
        return Default::default();
    }
    parts.push(TextPart {
        code,
        strong: false,
        text: source[start..].into(),
    });
    ModelRc::new(VecModel::from(parts))
}

/// Drop `**` only where it is clearly emphasis. Powers, globs and paths keep it.
fn unbold(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let pair = |i: usize| chars.get(i) == Some(&'*') && chars.get(i + 1) == Some(&'*');
    let at = |i: Option<usize>| i.and_then(|i| chars.get(i)).copied().unwrap_or(' ');
    let joined = |c: char| c == '/' || c == '*';
    let opens = |i: usize| {
        let (before, after) = (at(i.checked_sub(1)), at(Some(i + 2)));
        pair(i) && !before.is_ascii_alphanumeric() && !joined(before) && !after.is_whitespace() && !joined(after)
    };
    let closes = |i: usize| {
        let (before, after) = (at(i.checked_sub(1)), at(Some(i + 2)));
        pair(i) && !before.is_whitespace() && !joined(before) && !after.is_ascii_alphanumeric() && !joined(after)
    };
    let mut out = String::new();
    let mut i = 0;
    while i < chars.len() {
        if opens(i)
            && let Some(end) = (i + 3..chars.len()).find(|&j| closes(j))
        {
            out.extend(&chars[i + 2..end]);
            i = end + 2;
            continue;
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

/// The words of one line without its Markdown markers. Code spans are kept as written.
fn unmarked(line: &str) -> String {
    let pieces: Vec<&str> = line.split('`').collect();
    // An odd number of backticks leaves the last one as ordinary text.
    let loose = pieces.len() % 2 == 0;
    let mut out = String::new();
    let mut plain = String::new();
    for (i, piece) in pieces.iter().enumerate() {
        if i % 2 == 0 {
            plain.push_str(piece);
        } else if loose && i == pieces.len() - 1 {
            plain.push('`');
            plain.push_str(piece);
        } else {
            out.push_str(&unbold(&plain));
            plain.clear();
            out.push_str(piece);
        }
    }
    out.push_str(&unbold(&plain));
    out
}

/// Meeting replies are written in light Markdown. Headings and whole-line bold
/// become bold blocks, code fences stay code, and the markers are not shown.
pub fn meet_parts(source: &str) -> ModelRc<TextPart> {
    if source.len() > 40_000 {
        return Default::default();
    }
    let mut parts: Vec<TextPart> = Vec::new();
    let mut plain: Vec<String> = Vec::new();
    let mut code: Vec<&str> = Vec::new();
    let mut fence: Option<&str> = None;
    fn flush(parts: &mut Vec<TextPart>, plain: &mut Vec<String>) {
        let text = plain.join("\n");
        plain.clear();
        let text = text.trim_matches('\n');
        if !text.is_empty() {
            parts.push(TextPart { code: false, strong: false, text: text.into() });
        }
    }
    for line in source.split('\n') {
        let line = line.trim_end_matches('\r');
        let trimmed = line.trim();
        if let Some(marker) = fence {
            if trimmed == marker {
                fence = None;
                parts.push(TextPart { code: true, strong: false, text: code.join("\n").into() });
                code.clear();
            } else {
                code.push(line);
            }
            continue;
        }
        if let Some(marker) = ["```", "~~~"].into_iter().find(|m| trimmed.starts_with(m)) {
            flush(&mut parts, &mut plain);
            fence = Some(marker);
            continue;
        }
        let heading = trimmed.trim_start_matches('#');
        let heading = (heading.len() < trimmed.len() && heading.starts_with(' ')).then(|| heading.trim());
        let bold = trimmed
            .strip_prefix("**")
            .and_then(|x| x.strip_suffix("**"))
            .filter(|x| !x.is_empty() && !x.contains("**"));
        if let Some(title) = heading.or(bold) {
            flush(&mut parts, &mut plain);
            parts.push(TextPart { code: false, strong: true, text: unmarked(title).into() });
        } else {
            plain.push(unmarked(line));
        }
    }
    if fence.is_some() {
        parts.push(TextPart { code: true, strong: false, text: code.join("\n").into() });
    }
    flush(&mut parts, &mut plain);
    // Nothing to restyle: keep the ordinary bubble.
    let same = parts.len() == 1 && !parts[0].code && !parts[0].strong && parts[0].text.as_str() == source;
    if same || parts.len() > 80 {
        return Default::default();
    }
    ModelRc::new(VecModel::from(parts))
}

#[cfg(test)]
mod tests {
    use super::*;
    use slint::Model;

    #[test]
    fn meeting_markdown_is_shown_not_spelled_out() {
        let parts = meet_parts("**一、回应**\n正文 **重点** 和 `p(t)`，2**10\n## 小结\n```\nx = `y`\n```");
        let got: Vec<_> = parts.iter().map(|x| (x.strong, x.code, x.text.to_string())).collect();
        assert_eq!(
            got,
            vec![
                (true, false, "一、回应".to_string()),
                (false, false, "正文 重点 和 p(t)，2**10".to_string()),
                (true, false, "小结".to_string()),
                (false, true, "x = `y`".to_string()),
            ]
        );
        assert_eq!(meet_parts("plain words").row_count(), 0);
        for kept in ["a**2 + b**2", "src/**/*.ts and test/**", "`2**10` and `3**2`"] {
            assert_eq!(unmarked(kept), kept.replace('`', ""));
        }
        assert_eq!(unmarked("结论：**可行**，但 `x ** y` 要查"), "结论：可行，但 x ** y 要查");
    }

    #[test]
    fn code_styling_only_changes_presentation() {
        assert!(cjk("Memory 12 GiB，37.5%。"));
        assert!(!cjk("Memory 12 GiB, 37.5%."));
        for original in [
            "混排 37.5%\n```python\nprint('@Lead')\n```\nNext line",
            "~~~\n/summon stop\n~~~",
            "\r\n  ```\r\n  <tag>原文</tag>\r\n  ```\r\n",
            "Test\n```shell\ntruncated…",
        ] {
            let parts = code_parts(original);
            assert!(parts.iter().any(|x| x.code));
            let bytes = parts
                .iter()
                .map(|x| x.text.to_string())
                .collect::<Vec<_>>()
                .join("\n");
            assert_eq!(bytes, original);
        }
        assert_eq!(code_parts("No ``` block").row_count(), 0);
        assert_eq!(code_parts(&"```\n```\na\n".repeat(30)).row_count(), 0);
    }
}
