//! Display only. Never execute an example, load external images or follow links.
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
                ..Default::default()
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
        ..Default::default()
    });
    ModelRc::new(VecModel::from(parts))
}

// Use the same safe, display-only parser for short and long replies, meeting
// answers and reports. Do not render HTML or load link/image targets.
pub fn markdown(source: &str) -> ModelRc<TextPart> {
    use pulldown_cmark::{Event as E, Options, Parser, Tag, TagEnd};
    if source.is_empty() || source.len() > 100_000 {
        return Default::default();
    }
    let opts = Options::ENABLE_TABLES | Options::ENABLE_TASKLISTS | Options::ENABLE_STRIKETHROUGH;
    let mut out = Vec::<TextPart>::new();
    let mut buf = String::new();
    let mut block = TextPart::default();
    let mut lists = Vec::<Option<u64>>::new();
    let mut heading = Vec::<String>::new();
    let mut cells = Vec::<String>::new();
    let mut quote = 0usize;
    let mut inside = false;
    let mut header = false;
    let mut stripe = false;
    let mut link: Option<(String, usize)> = None;
    let mut bold_start = None;
    let mut bold_end = None;
    fn finish(out: &mut Vec<TextPart>, buf: &mut String, block: &mut TextPart, bold: &mut Option<usize>) {
        let s = if block.code { buf.strip_suffix('\n').unwrap_or(buf) } else { buf.trim_end() };
        if !s.is_empty() {
            if !block.code && bold.is_some_and(|n| n >= s.len()) {
                block.strong = true;
            }
            block.text = s.into();
            out.push(std::mem::take(block));
        } else {
            *block = TextPart::default();
        }
        *bold = None;
        buf.clear();
    }
    for (event, range) in Parser::new_ext(source, opts).into_offset_iter() {
        // CommonMark treats paired power operators and globstars as bold.
        if matches!(event, E::Start(Tag::Strong) | E::End(TagEnd::Strong)) {
            let before = source[..range.start].chars().next_back();
            let raw = &source[range.clone()];
            let power = before.is_some_and(|c| c.is_ascii_alphanumeric() || c == ')')
                && raw.as_bytes().get(2).is_some_and(u8::is_ascii_digit)
                && source[range.end..].as_bytes().first().is_some_and(u8::is_ascii_digit);
            if raw.starts_with("**") && (power || before == Some('/') && raw.starts_with("**/")) {
                buf.push_str("**");
                continue;
            }
        }
        if out.len() > 200 { return Default::default(); }
        match event {
            E::Start(Tag::Heading{level,..}) => {
                finish(&mut out, &mut buf, &mut block, &mut bold_end);
                block.strong = true;
                block.level = (level as i32).min(3);
            }
            E::Start(Tag::BlockQuote(_)) => {
                finish(&mut out, &mut buf, &mut block, &mut bold_end);
                quote += 1;
            }
            E::End(TagEnd::BlockQuote(_)) => {
                finish(&mut out, &mut buf, &mut block, &mut bold_end);
                quote = quote.saturating_sub(1);
            }
            E::Start(Tag::Paragraph) => block.quoted = quote > 0,
            E::Start(Tag::List(start)) => {
                finish(&mut out, &mut buf, &mut block, &mut bold_end);
                lists.push(start);
            }
            E::End(TagEnd::List(_)) => { lists.pop(); }
            E::Start(Tag::Item) => {
                finish(&mut out, &mut buf, &mut block, &mut bold_end);
                block.indent = (lists.len().saturating_sub(1) as i32).min(4);
                block.quoted = quote > 0;
                if let Some(Some(n)) = lists.last_mut() {
                    buf = format!("{}. ",n);
                    *n = n.saturating_add(1);
                } else { buf.push_str("•  "); }
            }
            E::Start(Tag::CodeBlock(_)) => {
                finish(&mut out, &mut buf, &mut block, &mut bold_end);
                block.code = true;
            }
            E::Start(Tag::Table(_)) => {
                finish(&mut out, &mut buf, &mut block, &mut bold_end);
                heading.clear(); stripe = false;
            }
            E::Start(Tag::TableHead) => { header = true; cells.clear(); }
            E::Start(Tag::TableRow) => { header = false; cells.clear(); }
            E::Start(Tag::TableCell) => { inside = true; buf.clear(); }
            E::End(TagEnd::TableCell) => {
                inside = false;
                cells.push(buf.trim().to_owned());
                buf.clear();
            }
            E::End(TagEnd::TableHead | TagEnd::TableRow) => {
                if cells.is_empty() || cells.len()>24 { return Default::default(); }
                if header { heading = cells.clone(); }
                let compact = if header { String::new() } else {
                    cells.iter().enumerate().map(|(i,v)|{
                        let label = heading.get(i).map(String::as_str).unwrap_or("");
                        format!("{}   {}",label,if v.is_empty(){"—"}else{v})
                    }).collect::<Vec<_>>().join("\n")
                };
                let values = cells.iter().map(|v| slint::SharedString::from(v.as_str())).collect::<Vec<_>>();
                out.push(TextPart{ cells: ModelRc::new(VecModel::from(values)), text:compact.into(), stripe, header, ..Default::default() });
                if !header {stripe = !stripe;}
                bold_end = None;
            }
            E::Start(Tag::Strong) => bold_start = Some(buf.len()),
            E::End(TagEnd::Strong) => {
                if let Some(n)=bold_start.take() {
                    if !inside && n==0 { bold_end = Some(buf.len()); }
                }
            }
            E::Start(Tag::Strikethrough) => buf.push_str("〔已划去 "),
            E::End(TagEnd::Strikethrough) => buf.push('〕'),
            E::Start(Tag::Link{dest_url,..}) => link = Some((dest_url.to_string(),buf.len())),
            E::End(TagEnd::Link) => {
                if let Some((dest,i))=link.take() {
                    if (dest.starts_with("https://") || dest.starts_with("http://")) &&
                        buf.get(i..)!=Some(dest.as_str()) && dest.len()<1500 {
                        buf.push_str(" (");buf.push_str(&dest);buf.push(')');
                    }
                }
            }
            E::Start(Tag::Image{..}) => buf.push_str("〔图片 "),
            E::End(TagEnd::Image) => buf.push('〕'),
            E::Text(t)|E::Code(t)|E::Html(t)|E::InlineHtml(t)|E::InlineMath(t)|E::DisplayMath(t) => buf.push_str(&t),
            E::TaskListMarker(done) => {
                if buf=="•  " {buf.clear();}
                buf.push_str(if done {"☑  "} else {"☐  "});
            }
            E::HardBreak | E::SoftBreak if !inside && bold_end == Some(buf.len()) => {
                finish(&mut out, &mut buf, &mut block, &mut bold_end);
                block.quoted = quote > 0;
            }
            E::HardBreak | E::SoftBreak => buf.push('\n'),
            E::Rule => {
                finish(&mut out, &mut buf, &mut block, &mut bold_end);
                out.push(TextPart{ divider:true, ..Default::default() });
            }
            E::End(TagEnd::Paragraph | TagEnd::Item | TagEnd::Heading(_) | TagEnd::CodeBlock | TagEnd::HtmlBlock) if !inside =>
                finish(&mut out, &mut buf, &mut block, &mut bold_end),
            _ => {}
        }
    }
    finish(&mut out, &mut buf, &mut block, &mut bold_end);
    if out.len()==1 && out[0].text.as_str()==source && !out[0].code && !out[0].strong && !out[0].quoted {
        return Default::default();
    }
    ModelRc::new(VecModel::from(out))
}

#[cfg(test)]
mod tests {
    use super::*;
    use slint::Model;

    fn unmarked(s: &str) -> String {
        let m = markdown(s);
        if m.row_count()==0 { return s.to_owned(); }
        m.iter().map(|v|v.text.to_string()).collect::<Vec<_>>().join("\\n")
    }
    #[test]
    fn markdown_tables_respect_boundaries_and_narrow_labels() {
        let m=markdown("## 交付\n\n| 情形 | 级别 | 处理 |\n|:---|---:|---|\n| 取消 | BLOCK | 不发送 |\n| 存疑 | WARN | 记录 \\| 回查 |");
        assert_eq!(m.row_count(),4);
        assert_eq!(m.row_data(0).unwrap().level,2);
        assert!(m.row_data(1).unwrap().header);
        let r=m.row_data(3).unwrap();
        assert_eq!(r.cells.row_count(),3);
        assert!(r.text.contains("级别   WARN"));
        assert!(r.text.contains("记录 | 回查"));
        assert_eq!(markdown("plain | text").row_count(),0);
    }
    #[test]
    fn meeting_markdown_is_shown_not_spelled_out() {
        let parts = markdown("**一、回应**\n正文 **重点** 和 `p(t)`，2**10\n## 小结\n```\nx = `y`\n```");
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
        assert_eq!(markdown("plain words").row_count(), 0);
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
