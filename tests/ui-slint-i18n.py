"""Offline lint of the desktop's inline bilingual resources. No GUI needed."""
from collections import Counter
from pathlib import Path
import re

UI = Path(__file__).resolve().parents[1] / "desktop/ui"
STRING = r'"((?:[^"\\]|\\.)*)"'
CALL = r"\b(?:L|self)\.t\("
PAIR = re.compile(CALL + r"\s*" + STRING + r"\s*,\s*" + STRING + r"\s*\)")
HAN = re.compile(r"[\u3400-\u9fff]")
LITERAL_LABEL = re.compile(r"(?<![-\w])(?:placeholder-text|label|text|hint|description|title)\s*:\s*" + STRING)
# Brand and role names, native window identifiers, and keyboard shortcuts.
UNCHANGED = {
    "English", "Profile", "Lead", "Work", "Review", "Codex", "Claude", "AGY",
    "Summon", "Summon Mini", "Summon Notice", "Summon Desktop   /", "Ctrl + Enter",
    "STOP", "Ctrl + Shift + S  STOP",
}
# Includes the anchors for dynamic values appended outside the call. Preserve
# counts even when the two languages put a value in a different position.
TOKENS = re.compile(
    r"\\n|\{[^{}]*\}|%|#|\d+|@\w*|--[a-z-]+|[↑↓→←]|Ctrl|Tab|Esc|\+ Enter"
    r"|chthollynotaserious-afk/summon|GitHub|Kimi|Lead|Work|Claude|AGY|JSON|Python|Node"
)
EXAMPLES = {
    "example-text": "@Lead 请合计活动预算：800 + 350 + 120",
    "example-en": "@Lead Total the event budget: 800 + 350 + 120",
}


def check(name, source):
    # Preserve both sides of Slint's interpolated count as checked placeholders.
    def normalize_count(match):
        call = re.sub(r'"\s*\+\s*(root\.[\w-]+)\s*\+\s*"', r'{\1}', match[0])
        return re.sub(r'"\s*\+\s*(root\.[\w-]+)(?=\s*[,)])', r'{\1}"', call)
    source = re.sub(CALL + r'(?:"(?:[^"\\]|\\.)*"|[^"()])*\)', normalize_count, source)
    pairs = PAIR.findall(source)
    assert len(pairs) == len(re.findall(CALL, source)), f"{name}: expected two literal strings"
    for zh, en in pairs:
        assert HAN.search(zh) and en.strip() and not HAN.search(en), (name, zh, en)
        assert Counter(TOKENS.findall(zh.replace("一次额度", "1次额度") if "1 call" in en else zh)) == Counter(TOKENS.findall(en)), (name, zh, en)
    untranslated = PAIR.sub('""', source)
    for label in LITERAL_LABEL.findall(untranslated):
        if re.search(r"[a-zA-Z]", label):
            assert label.strip() in UNCHANGED, (name, "unpaired label", label)
    for line_no, line in enumerate(untranslated.splitlines(), 1):
        for text in re.findall(STRING, line):
            if not HAN.search(text):
                continue
            # Language names always use the user's own script. Demo drafts are
            # literal protocol examples, chosen once at click time.
            assert (text == "简体中文" and name in ("app", "guide")) or (
                name == "app" and text == EXAMPLES["example-text"]
            ), (name, line_no, text)
    for call in re.findall(r"\b(?:act|command|request)\([^;]*;", source):
        assert not re.search(CALL, call), (name, "translated command", call)
    return len(pairs)


def main():
    total = 0
    files = sorted(UI.glob("*.slint"))
    for path in files:
        total += check(path.stem, path.read_text(encoding="utf-8"))
    app = (UI / "app.slint").read_text(encoding="utf-8")
    for field, value in EXAMPLES.items():
        assert f'{field}: "{value}"' in app, field
    for key in ("system", "zh-CN", "en"):
        assert f'root.choose("{key}")' in app
    for path in ("app", "mini", "notice", "tray"):
        text = (UI / f"{path}.slint").read_text(encoding="utf-8")
        assert "english <=> L.english" in text, path
    states = re.findall(r'ticket-state\s*==\s*"([^"]+)"', app)
    assert set(states) == {"pending", "verified", "replied", "unknown"}
    assert not re.search(r"ticket-state\s*==\s*(?:L|self)\.t\(", app)
    assert not re.search(r"root\.inspect\([^)]*\.tag", app)
    # The localized summary and the original selection are separate.
    kit = (UI / "kit.slint").read_text(encoding="utf-8")
    for part in ("body", "origin"):
        assert re.search(rf'root\.selected\("{part}",\s*root\.info\.{part},', kit)
    assert "display-body" not in app
    for bad in ['L.t("任务")', 'L.t("任务", "")', 'L.t("票 #", "Ticket")',
                'L.t("会用一次额度", "Uses 2 calls")',
                'L.t("邀请 " + root.chosen-count + " 位", "Invite " + root.other-count)',
                'L.t("邀请 " + root.chosen-count + " 位", "Invite")',
                'L.t("60 秒", "5 seconds")', 'text: "遗漏"', 'label: "Missing"']:
        try:
            check("example", bad)
        except AssertionError:
            continue
        raise AssertionError(f"lint accepted {bad}")
    print(f"PASS {total} bilingual pairs in {len(files)} Slint files, templates and placeholders")


if __name__ == "__main__":
    main()
