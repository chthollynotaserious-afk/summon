"""Exercise bilingual desktop labels on a private Xvfb display.

Use the renderer only, isolated from the host, CLI profiles and ledgers.
SUMMON_DESKTOP_BIN selects the build. SUMMON_SHOTS saves the visible states.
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


def run(child, language):
    def read(action):
        assert select.select([child.stdout], [], [], 5)[0], action
        packet = json.loads(child.stdout.readline())
        assert packet["action"] == action, packet
        return packet

    def emit(**packet):
        print(json.dumps(packet), file=child.stdin, flush=True)
        time.sleep(.22)

    def quiet():
        assert not select.select([child.stdout], [], [], .15)[0], "unexpected command"

    def capture(name):
        ui.shot(f"{language}-{round(ui.SCALE * 100)}-{name}")

    read("ready")
    ui.focus()
    state = ui.sample()
    state.update(jobs=[], desk=True, access="ask")
    emit(**state)
    capture("start")
    ui.click(925, 478)
    capture("weekly")
    ui.key("Escape")
    quiet()

    ui.x("windowsize", "--sync", ui.win, ui.px(820), ui.px(432))
    time.sleep(.3)
    # The controls can move with translation but must retain stable IDs.
    for mode, y in [("ask", 131), ("smart", 197), ("full", 263), ("kimi", 329)]:
        ui.click(348, 392)
        if mode == "ask":
            capture("permissions")
        ui.click(361, y)
        packet = read("access")
        assert packet["id"] == mode and packet["group"] == "one", packet
        state.update(access=mode)
        emit(**state)
        quiet()

    # Ordinary chat and settings prompts share a surface, but the exact
    # answer must refer to that prompt, once, with no additional action.
    for name, yes in [("decline", False), ("settings", False), ("approve", True)]:
        emit(kind="question", id=name, setting=name == "settings",
             message="@Lead Original 原文", details="12 GiB / 32 GiB")
        capture(name)
        ui.click(699 if yes else 577, 385)
        packet = read("answer")
        assert packet["id"] == name and packet["yes"] is yes, packet
        emit(kind="cancel")
        quiet()

    emit(kind="sessions", stage="list", info="Acorn", items=[])
    capture("sessions")
    emit(kind="sessions", stage="clear", info="", items=[])
    emit(kind="catalog", stage="list", project="Acorn", id="local", info="",
         editable=True, items=[], body="", folder="/opt/example")
    capture("cli-settings")
    ui.key("ctrl+shift+s")
    assert read("send")["line"] == "STOP"
    quiet()


if __name__ == "__main__":
    for lang in ("zh-CN", "en"):
        with tempfile.TemporaryDirectory(prefix="summon-labels-") as home:
            env = ui.environment(home)
            (Path(home) / ".summon/desktop-language-v1").write_text(lang)
            with sp.Popen([ui.BIN, "--attached"], stdin=sp.PIPE, stdout=sp.PIPE,
                          text=True, env=env) as child:
                try:
                    run(child, lang)
                finally:
                    child.stdin.close()
                    child.wait(timeout=5)
        print("PASS", lang, "permission IDs, single-use answers, settings, STOP")
