"""Use the same offline renderer fixtures on both sides of a layout change.

Run on a private 2600x1800 Xvfb display. Set SUMMON_SHOTS for native PNGs
and SUMMON_DESKTOP_BIN to the renderer to compare. Use --before to check
the original full-width layout. No CLI or model runs.
"""
import argparse
import importlib.util
import json
from pathlib import Path
import select
import subprocess as sp
import tempfile
import time

spec = importlib.util.spec_from_file_location("composer", Path(__file__).with_name("ui-composer.py"))
ui = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ui)

DRAFT = "@Lead 请把结果和 12 GiB 对照，补一句 English summary。"


def fixture():
    data = ui.sample()
    data.update(projectName="Acorn", demo=True)
    data["groups"][0]["title"] = "发布准备 · Release review"
    data["members"][0].update(provider="codex", subtitle="Codex / blue",
                               body="local-offline-checkpoint-2026-12 · balanced")
    data["members"][1].update(provider="ds", subtitle="Work / green",
                               body="memory-report · low")
    data["members"][2].update(provider="claude", subtitle="Claude / red",
                               body="text-review · standard")
    data["quotas"] = data["quotas"][:2]
    for pool in data["quotas"]:
        pool["subtitle"] = "采于 12:03 · 重置 12-31 17:03"
    data["jobs"] = [
        dict(key="3", title="Review", provider="claude", stamp="12:08", tag="已回复",
             origin="@Review 复核数字与单位。",
             subtitle="Claude / red · text-review · standard",
             body="通过。12 GiB ÷ 32 GiB = 37.5%。The units match."),
        dict(key="2", title="Work", provider="ds", stamp="12:06", tag="已回复",
             origin="@Work Show the calculation in Python.",
             subtitle="Work / green · memory-report · low",
             body="仅用示例数据。Sample values only.\n```python\nused, total = 12, 32\nprint(f'{used / total:.1%}')\n```"),
        dict(key="1", title="Lead", provider="codex", stamp="12:04", tag="已回复",
             origin="@Lead 在本地样例中，32 GiB 内存已使用 12 GiB。请计算内存占比，再用一句话解释为什么不能把这个样例当作真实电脑的结果。",
             subtitle="Codex / blue · local-offline-checkpoint-2026-12-candidate · balanced",
             body="样本的内存使用率为 37.5%。这里用的是你给出的数字，没有读取系统状态。"
                  "\nThis sample uses the supplied values. A live reading depends on the device and the time of measurement."),
    ]
    return data


def check_column(width, height, before):
    # The input's edge is distinct from the paper in both themes. Sample
    # through the editor, clear of the top/bottom radius and sidebar.
    length = ui.px(width - (333 if width > 1040 else 296) - 1)
    row = sp.check_output(["import", "-window", ui.win, "-depth", "8", "-crop",
                           f"{length}x1+0+{ui.px(height - 120)}", "rgb:-"], timeout=5)
    assert len(row) == length * 3
    edges = [x for x in range(length) if row[3*x:3*x+3] != row[:3]]
    expected = ui.px(24) if before else max(ui.px(24), (length - ui.px(800)) / 2)
    assert abs(edges[0] - expected) <= 2 and abs(length - edges[-1] - 1 - expected) <= 2, (
        width, ui.SCALE, edges[0], edges[-1], expected)


def run(child, language, scale, before):
    assert select.select([child.stdout], [], [], 5)[0]
    assert json.loads(child.stdout.readline())["action"] == "ready"
    ui.focus()
    data = fixture()
    data["dark"] = language == "zh-CN"
    print(json.dumps(data), file=child.stdin, flush=True)
    time.sleep(.25)
    ui.paste(DRAFT)
    for width, height in [(1600, 1120), (1600, 960), (820, 620)]:
        ui.x("windowsize", "--sync", ui.win, ui.px(width), ui.px(height))
        time.sleep(.35)
        ui.key("End")
        ui.shot(f"{language}-{scale}-{width}x{height}")
        check_column(width, height, before)
        assert ui.copied() == DRAFT
    assert not select.select([child.stdout], [], [], .15)[0]


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--before", action="store_true")
    args = parser.parse_args()
    for percent in [100, 125, 150]:
        ui.SCALE = percent / 100
        for lang in ["zh-CN", "en"]:
            with tempfile.TemporaryDirectory(prefix="summon-layout-") as home:
                env = ui.environment(home)
                (Path(home) / ".summon/desktop-language-v1").write_text(lang)
                with sp.Popen([ui.BIN, "--attached"], stdin=sp.PIPE, stdout=sp.PIPE,
                              text=True, env=env) as child:
                    try:
                        run(child, lang, percent, args.before)
                    finally:
                        child.stdin.close()
                        child.wait(timeout=5)
                print("PASS", lang, percent, "wide, narrow and original draft")
