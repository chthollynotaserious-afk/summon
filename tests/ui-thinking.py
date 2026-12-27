"""Check the native chat renderer on a private Xvfb display with synthetic frames.

Reuse the composer harness. No controller, CLI or subscription is accessed.
Set SUMMON_SHOTS for consecutive frames from each language.
"""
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


def capture():
    # Save exactly the frame whose pixels are checked. A second screenshot
    # can land on a different animation phase, especially on a shared runner.
    png = sp.check_output(["import", "-window", ui.win, "png:-"], timeout=8)
    area = f"{ui.px(752)}x{ui.px(230)}+{ui.px(20)}+{ui.px(145)}"
    # Compare only the message area, excluding the editor's blinking caret.
    pixels = sp.check_output(["convert", "png:-", "-depth", "8", "-crop", area, "rgb:-"],
                             input=png, timeout=5)
    assert len(pixels) == ui.px(752) * ui.px(230) * 3
    return pixels, png


def check(child, language, reduced):
    def read(action):
        assert select.select([child.stdout], [], [], 3)[0], action
        packet = json.loads(child.stdout.readline())
        assert packet["action"] == action, packet
        return packet

    def quiet():
        assert not select.select([child.stdout], [], [], .12)[0], "unexpected action"

    def emit(**fields):
        print(json.dumps(fields), file=child.stdin, flush=True)
        time.sleep(.17)

    def update(*jobs, **fields):
        state = ui.sample()
        state["quotas"] = state["quotas"][:2]
        for q in state["quotas"]:
            q["subtitle"] = "采于 12:03 · 重置 12-31 17:03"
        active = [j for j in jobs if j.get("busy") and not j.get("local")]
        activity = [dict(j, origin="one", enabled=True) for j in active]
        emit(**(state | dict(jobs=jobs, desk=True, dark=language == "zh-CN",
                            activity=activity, running=len(active)) | fields))

    def observe(name, moving=False):
        # Allow the asynchronous pipe and the first repaint of the new
        # state to complete. Then inspect more than two full pulse steps.
        time.sleep(.35)
        frames = {}
        for _ in range(12 if moving else 4):
            shot, png = capture()
            if shot not in frames:
                frames[shot] = len(frames) + 1
                if ui.OUT:
                    ui.OUT.mkdir(parents=True, exist_ok=True)
                    file = f"{language}-{'quiet-' if reduced else ''}{name}-{len(frames)}.png"
                    (ui.OUT / file).write_bytes(png)
            if moving and len(frames) == 3:
                break
            time.sleep(.11 if moving else .21)
        assert len(frames) == (3 if moving else 1), (name, len(frames))
        return next(iter(frames))

    read("ready")
    ui.focus()
    request = dict(key="23", provider="kimi", title="Kimi", origin="hi", stamp="12:03",
                   tag="忙", body="", thinking=True, busy=True, pending=True)
    update(request)
    observe("thinking", not reduced)
    if reduced:
        quiet()
        return
    update(request | dict(thinking=False, busy=False, tag="已回复", body="Hi!"))
    done = observe("reply")
    update(request | dict(thinking=False, tag="待核实", body="Execution timed out"))
    assert done != observe("timeout")
    # Inconsistent flags must never obscure a real diagnostic.
    update(request | dict(body="Permission denied"))
    observe("blocked")
    update(request)
    emit(kind="question", message="Check @Work", id="offer", details="@Work test")
    observe("approval")
    ui.key("Escape")
    assert not read("answer")["yes"]
    emit(kind="cancel")
    update(request | dict(thinking=False, busy=False, pending=False, tag="已取消", body="Cancelled"))
    observe("cancelled")
    update(request)
    ui.key("ctrl+shift+s")
    assert read("send")["line"] == "STOP"
    observe("stopped")
    update(request)
    update(group="two")
    observe("other-group")
    local = dict(key="local-1", title="Summon", origin="hi", body="Hi!", local=True)
    update(local)
    observe("local")
    ui.click(125, 245)
    ui.click(125, 245, 3)
    quiet()
    # The user turn remains visible and links to the same ticket. Changing
    # the hidden handoff text must not change a single pixel of the feed.
    relay = request | dict(hiddenChat=True, thinking=False, busy=False, origin="@Work test",
                           body="Routing detail A", tag="已回复")
    update(relay)
    original = observe("silent")
    update(relay | dict(body="Routing detail B"))
    assert capture()[0] == original
    ui.click(686, 172)
    assert read("send")["line"] == "/summon show 23"
    update(request)
    quiet()
    # Disconnect while thinking. The view exits and does not reconnect.
    child.stdin.close()
    assert child.wait(timeout=5) == 0


def launch(language, reduced=False):
    with tempfile.TemporaryDirectory(prefix="summon-thinking-") as home:
        env = ui.environment(home)
        env["SUMMON_REDUCED_MOTION"] = "1" if reduced else "0"
        (Path(home) / ".summon/desktop-language-v1").write_text(language)
        with sp.Popen([ui.BIN, "--attached"], stdin=sp.PIPE, stdout=sp.PIPE, text=True, env=env) as child:
            try:
                check(child, language, reduced)
            finally:
                if not child.stdin.closed:
                    child.stdin.close()
                child.wait(timeout=5)
    print("PASS", language, "reduced motion" if reduced else "chat lifecycle and silent handoff")


if __name__ == "__main__":
    launch("zh-CN")
    launch("en")
    launch("en", True)
