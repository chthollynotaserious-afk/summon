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
        text: source[start..].into(),
    });
    ModelRc::new(VecModel::from(parts))
}

#[cfg(test)]
mod tests {
    use super::*;
    use slint::Model;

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
