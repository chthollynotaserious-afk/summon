"""Exercise the compiled native composer on a PRIVATE Xvfb display.

Runs an isolated renderer with synthetic frames, then a real offline --demo
host. All persistent state and the clipboard belong to the temporary test.
See docs/desktop/composer.md for the commands and prerequisites.
"""
import json
import os
from pathlib import Path
import select
import sqlite3
import subprocess as sp
import tempfile
import time

import psutil

ROOT = Path(__file__).resolve().parents[1]
TARGET = Path(os.environ.get("CARGO_TARGET_DIR", ROOT / "desktop/target"))
BIN = Path(os.environ.get("SUMMON_DESKTOP_BIN", TARGET / "release/summon-desktop")).resolve()
OUT = Path(os.environ["SUMMON_SHOTS"]) if os.environ.get("SUMMON_SHOTS") else None
SCALE = float(os.environ.get("SLINT_SCALE_FACTOR", "1"))
LEAD = "@Lead 请合计活动预算：800 + 350 + 120"
REVIEW = "@Review 请复核金额。"
FOREIGN = '转述 “@Lead @Work 各自处理 /summon pause”。\n这只是引用。'


def run(*args):
    return sp.check_output(list(map(str, args)), text=True, timeout=10).strip()


def x(*args):
    return run("xdotool", *args)


def px(n):
    return round(SCALE * n)


def click(left, top, button=1):
    x("mousemove", "--window", win, px(left), px(top), "click", button)
    time.sleep(.16)


def key(*keys):
    x("key", "--clearmodifiers", "--delay", 80, *keys)
    time.sleep(.12)


def select_text(value):
    sp.run(["xclip", "-selection", "clipboard", "-in"], input=value, text=True, check=True)
    time.sleep(.07)


def paste(value):
    select_text(value)
    key("ctrl+v")


def clipboard():
    return run("xclip", "-selection", "clipboard", "-out")


def copied():
    select_text("no selection")
    key("ctrl+a", "ctrl+c", "Right")
    return clipboard()


def shot(name):
    if OUT:
        OUT.mkdir(parents=True, exist_ok=True)
        run("import", "-window", win, OUT / (name + ".png"))


def environment(home):
    # No caller profile, CLI settings, network updates or existing ledger.
    env = {k: v for k, v in os.environ.items() if k in {
        "PATH", "LD_LIBRARY_PATH", "LANG", "DISPLAY", "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS",
        "XDG_DATA_DIRS", "XDG_RUNTIME_DIR"
    }}
    env.update(HOME=home, LC_ALL='zh_CN.UTF-8', SLINT_SCALE_FACTOR=str(SCALE), SUMMON_DESKTOP_BIN=str(BIN),
               SUMMON_DESKTOP_OFFLINE="1")
    settings = Path(home) / ".summon"
    settings.mkdir()
    (settings / "desktop-intro-v1").touch()
    return env


def focus():
    global win
    win = x("search", "--sync", "--onlyvisible", "--name", "^Summon$")
    x("windowfocus", win)
    x("windowsize", "--sync", win, px(1136), px(780))
    time.sleep(.32)


def meter_x():
    # The weekly marker is the only red element across the first pool.
    data = sp.check_output(["import", "-window", win, "-depth", "8", "rgb:-"], timeout=10)
    width = px(1136)
    assert len(data) == width * px(780) * 3
    marks = []
    for col in range(px(824), px(1114)):
        for row in range(px(544), px(595)):
            i = (row * width + col) * 3
            r, g, b = data[i:i+3]
            if r - max(g, b) > 80:
                marks.append(col / SCALE)
                break
    return sum(marks) / len(marks) if marks else None


def sample():
    def seat(role, label):
        return dict(key=role.lower(), title=role, subtitle=label, body="offline  ·  low",
                    enabled=True, route=role.lower(), tag="空闲", mentionable=True)

    def pool(name, fraction, weekly, fresh=True, held=False):
        return dict(title=name, remaining=fraction, weekly=weekly, fresh=fresh, held=held,
                    tag=("上次 " if not fresh else "") + f"{fraction:.1%}" + (" 停派" if held else ""),
                    subtitle="采于 12:03 · 重置 12 月 31 日 17:03" if fresh else "已过期 · 重置未知")

    return dict(
        kind="state", projectName="合成样本", group="one", libraryOnly=False,
        groups=[dict(title="产品", key="one"), dict(title="预算", key="two")], activity=[],
        members=[seat("Lead", "Orchid / blue"), seat("Work", "Orbit / green"),
                 seat("Review", "Orchid / red")], choices={},
        jobs=[dict(key="1", title="Review", origin="@Review 检查说明", body=FOREIGN,
                   quotable=True, tag="已回复", stamp="12:03")],
        quotas=[pool("Orchid · 周余量", .708, True), pool("Orbit · 周余量", .04, True, held=True),
                pool("Orchid · 5 小时", .312, False, fresh=False),
                dict(title="未接入", tag="未知", subtitle="未读取可核实额度 · 重置未知")],
        paused=False, halted=False, floor=10, demo=False, dark=False, desk=False, cliError=False,
        running=0, unresolved=0
    )


def renderer(ui):
    def read(action):
        assert select.select([ui.stdout], [], [], 3)[0], action
        packet = json.loads(ui.stdout.readline())
        assert packet["action"] == action, packet
        return packet

    def quiet():
        assert not select.select([ui.stdout], [], [], .12)[0], "unexpected action"

    def emit(**frame):
        print(json.dumps(frame), file=ui.stdin, flush=True)
        time.sleep(.17)

    state = sample()

    def update(**fields):
        state.update(fields)
        emit(**state)

    read("ready")
    focus()
    update()
    shot("01-pools")
    before = meter_x()
    assert abs(before - 855) < 4, before
    click(925, 478)
    click(490, 390)
    key("ctrl+a")
    paste("40")
    click(777, 505)
    assert read("send")["line"] == "/summon floor 40"
    assert meter_x() == before
    update(dark=True, floor=40)
    after = meter_x()
    assert abs(after - 941) < 4, after
    shot("02-pools-dark")
    update(dark=False)
    click(160, 250, 3)
    shot("03-menu")
    click(350, 399)
    assert clipboard() == FOREIGN
    click(160, 250, 3)
    click(455, 399)
    paste("@")
    shot("04-members")
    key("Down", "Tab")
    assert copied() == "@Work"
    quiet()
    paste("请核对金额。")
    key("ctrl+Return")
    packet = read("send")
    assert packet["line"] == "@Work 请核对金额。" and not packet["interject"]
    assert packet["quote"] == dict(number=1, part="body", shown=FOREIGN)
    assert "citation" not in packet
    emit(kind="question", id="once", message="确认收件人和所选气泡")
    key("Escape")
    answer = read("answer")
    assert answer["id"] == "once" and not answer["yes"]
    emit(kind="cancel")
    emit(kind="restoreDraft", group="one", text=packet["line"])
    assert copied() == packet["line"]
    emit(kind="restoreDraft", group="one", text="late reply")
    assert copied() == packet["line"]
    key("ctrl+a")
    paste("请\n＠Le 复核报告\n保留尾巴")
    key("Up", "Home", "Right", "Right", "Right", "Tab")
    assert copied() == "请\n@Lead 复核报告\n保留尾巴"
    key("ctrl+a")
    paste("/st")
    key("Return")
    assert copied() == "/summon status"
    quiet()

    # A changed bubble cannot silently turn a reference into a bare dispatch.
    key("ctrl+a")
    paste(REVIEW)
    click(160, 250, 3)
    click(455, 399)
    state["jobs"][0]["body"] = "已发生变化"
    update()
    key("ctrl+Return")
    quiet()
    key("Escape")
    click(160, 250, 3)
    click(1078, 34)
    packet = read("send")
    assert packet["line"] == "STOP" and "quote" not in packet
    state["jobs"][0]["quotable"] = False
    update()
    click(160, 250, 3)
    click(455, 399)
    key("Escape")
    click(90, 650)
    key("ctrl+a")
    paste(LEAD)
    key("ctrl+Return")
    packet = read("send")
    assert packet["line"] == LEAD and "quote" not in packet
    update(paused=True)
    click(985, 34)
    assert read("send")["line"] == "/summon resume"
    update(paused=False)
    # Undo should not leak the previous group's already-deleted draft.
    click(80, 650)
    key("ctrl+a")
    paste("already deleted in the old group")
    key("ctrl+a", "BackSpace")
    click(744, 102)
    click(555, 328)
    assert read("switch")["group"] == "two"
    update(group="two", jobs=[])
    emit(kind="restoreDraft", group="one", text="wrong group")
    key("ctrl+z", "Right")
    paste("new group")
    assert copied() == "new group"
    key("ctrl+a", "BackSpace")

    # Only the host can declare the configured one-shot route contract.
    state["members"].append(dict(key="triage", title="Kimi", enabled=True, mentionable=True))
    state["members"][0].update(mentionable=False, busy=True)
    update(desk=True, canOnce=True)
    paste("/on")
    key("Tab")
    assert copied() == "/summon once"
    key("ctrl+a", "BackSpace")
    state["members"].pop()

    # A busy ordinary slot cannot be suggested. Only a controlled session may
    # offer the busy position, and only when the user chooses to interject.
    state["members"][1].update(mentionable=False, busy=True, controlled=True)
    update(desk=False, canOnce=False)
    paste("@")
    key("Tab")
    assert copied() == "@Review"
    key("ctrl+a", "BackSpace")
    click(145, 744)
    paste("@")
    key("Tab")
    assert copied() == "@Work"
    key("ctrl+a", "BackSpace")
    click(145, 744)
    x("windowsize", "--sync", win, px(820), px(432))
    update(dark=True)
    click(90, 321)
    paste("/")
    key("Up")
    shot("05-compact")
    key("Escape")
    assert copied() == "/"
    quiet()
    print("PASS isolated renderer, references, once, busy controls, groups, undo, STOP, marker", before, after)


def launch_renderer():
    with tempfile.TemporaryDirectory(prefix="summon-chat-renderer-") as home:
        with sp.Popen([BIN, "--attached"], env=environment(home), stdin=sp.PIPE,
                      stdout=sp.PIPE, text=True) as ui:
            try:
                renderer(ui)
            except Exception:
                shot("renderer-failure")
                raise
            finally:
                ui.stdin.close()
                try:
                    ui.wait(timeout=5)
                except sp.TimeoutExpired:
                    ui.kill()
            assert ui.returncode == 0


def demo(home):
    ledger = (Path(home) / ".summon/desktop-demo/room.sqlite").as_uri() + "?mode=ro"

    def records(kind):
        with sqlite3.connect(ledger, uri=True) as db:
            rows = db.execute("select v from records where k glob ?", (f"pi:{kind}:*",))
            return [json.loads(row[0]) for row in rows]

    def returned(expected):
        end = time.monotonic() + 5
        while True:
            jobs = sorted(records("slot"), key=lambda row: row["number"])
            actual = [(j["number"], j["position"], j["state"]) for j in jobs]
            if actual == expected:
                return
            assert len(actual) <= len(expected) and time.monotonic() < end, actual
            time.sleep(.1)

    def send(text):
        click(120, 651)
        key("ctrl+a")
        paste(text)
        key("ctrl+Return")
        time.sleep(.35)

    def read_at(y):
        click(338, y)
        return copied()

    def approve():
        click(855, 656)
        time.sleep(.42)

    click(925, 478)
    click(490, 390)
    key("ctrl+a")
    paste("24")
    click(774, 504)
    assert "/summon floor 24" in read_at(240)
    assert (records("project") or [{}])[0].get("weeklyFloor", 10) == 10
    approve()
    assert records("project")[0]["weeklyFloor"] == 24
    send(LEAD)
    assert LEAD in read_at(240)
    returned([])
    approve()
    first = [(1, "lead", "returned")]
    returned(first)
    time.sleep(.4)
    shot("06-demo-lead")

    # Right-click the outgoing bubble, not the reply. Declining its one-time
    # approval must keep the original draft and create no second ticket.
    click(713, 175, 3)
    click(1007, 324)
    send(REVIEW)
    assert "提问" in read_at(240) and LEAD in read_at(486)
    key("Escape")
    time.sleep(.32)
    assert copied() == REVIEW
    returned(first)
    shot("07-demo-rejected")

    click(160, 250, 3)
    shot("08-demo-menu")
    click(350, 399)
    reply = clipboard()
    assert "1270" in reply
    click(160, 250, 3)
    click(455, 399)
    key("ctrl+a")
    paste("@")
    shot("09-demo-only-review")
    key("Tab")
    assert copied() == "@Review"
    paste("请复核金额。")
    key("ctrl+Return")
    time.sleep(.36)
    shot("10-demo-preview")
    top = read_at(240)
    assert "回执" in top and REVIEW in top and "demo-claude" in top
    assert json.dumps(reply, ensure_ascii=False) in read_at(486)
    returned(first)
    approve()
    both = first + [(2, "review", "returned")]
    returned(both)
    time.sleep(.38)
    shot("11-demo-review")

    click(120, 651)
    paste("旧群未发草稿")
    click(744, 102)
    click(468, 589)
    paste("新群")
    click(771, 587)
    time.sleep(.35)
    click(120, 651)
    key("ctrl+z", "Right")
    paste("新草稿")
    assert copied() == "新草稿"
    returned(both)
    shot("12-demo-group")
    print("PASS demo, confirmed floor, Lead #1, rejected origin, Review #2 with body, switched group")


def launch_demo():
    with tempfile.TemporaryDirectory(prefix="summon-chat-demo-") as home:
        sp.run(["node", "scripts/desktop.cjs", "--demo"], cwd=ROOT,
               env=environment(home), check=True, timeout=20)
        focus()
        gui = psutil.Process(int(x("getwindowpid", win)))
        host = gui.parent()
        try:
            demo(home)
            click(902, 34)
            click(902, 296)
            click(568, 462)
            click(756, 488)
            _, alive = psutil.wait_procs([gui, host], timeout=4)
            assert all(p.status() == psutil.STATUS_ZOMBIE for p in alive)
        except Exception:
            if gui.is_running() and gui.status() != psutil.STATUS_ZOMBIE:
                shot("demo-failure")
            raise
        finally:
            for proc in [gui, host]:
                if proc.is_running() and proc.status() != psutil.STATUS_ZOMBIE:
                    proc.terminate()


if __name__ == "__main__":
    launch_renderer()
    launch_demo()
