"""Wine smoke for the Windows renderer. Use a private Xvfb and xfwm4.

Capture the *root* window so the frame, including any OS decoration, is visible.
Only synthetic state is sent through the renderer pipe. No managed workspace,
model, ledger, system Wine prefix or real CLI profile is opened.
"""
import importlib.util
import json
import os
from pathlib import Path, PureWindowsPath
import select
import shutil
import subprocess as sp
import sys
import tempfile
import time

spec = importlib.util.spec_from_file_location("typography", Path(__file__).with_name("ui-typography.py"))
typography = importlib.util.module_from_spec(spec)
spec.loader.exec_module(typography)
ui = typography.ui
loader = os.environ['WINELOADER']
node = os.environ['SUMMON_WINE_NODE']
folder = Path(os.environ['SUMMON_SHOTS'])
before = '--before' in sys.argv


def shot(label):
    time.sleep(.45)
    ui.run('import', '-window', 'root', folder / (label + '.png'))


def bounds():
    return {k: int(v) for k, v in (line.split('=') for line in ui.x(
        'getwindowgeometry', '--shell', ui.win).splitlines())}


def wait_for(check, seconds=5):
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        try:
            answer = check()
            if answer:
                return answer
        except sp.CalledProcessError:
            pass
        time.sleep(.08)
    raise AssertionError('Timed out waiting for native window state')


def press(x, y, count=1):
    ui.x('mousemove', '--window', ui.win, x, y)
    time.sleep(.12)
    for _ in range(count):
        ui.x('mousedown', 1, 'sleep', '.06', 'mouseup', 1)
        time.sleep(.06)
    time.sleep(.65)


def drag(x, y, dx, dy):
    ui.x('mousemove', '--window', ui.win, x, y, 'mousedown', 1)
    time.sleep(.2)
    for _ in range(5):
        ui.x('mousemove_relative', '--', dx, dy)
        time.sleep(.06)
    ui.x('mouseup', 1)
    time.sleep(.38)


def inspect(child, lang, percent):
    tag = f'{lang}-{percent}'
    assert select.select([child.stdout], [], [], 20)[0]
    assert json.loads(child.stdout.readline())['action'] == 'ready'
    ui.win = wait_for(lambda: ui.x('search', '--onlyvisible', '--name', '^Summon$').splitlines()[-1])
    ui.x('windowactivate', '--sync', ui.win)
    data = typography.fixture()
    data.update(projectName='Studio', dark=lang == 'zh-CN')
    print(json.dumps(data), file=child.stdin, flush=True)
    ui.x('windowmove', ui.win, 88, 70)
    time.sleep(.45)
    initial = bounds()
    print('INFO', tag, 'normal', initial)
    shot(tag + '-normal')
    if before:
        return
    if percent == 100:
        drag(100, 32, 12, 8)
        moved = bounds()
        print('INFO', tag, 'moved', moved)
        assert moved['X'] != initial['X'] and moved['Y'] != initial['Y']
        drag(moved['WIDTH']-3, moved['HEIGHT']-3, 8, 4)
        resized = bounds()
        print('INFO', tag, 'resized', resized)
        assert resized['WIDTH'] > initial['WIDTH'] and resized['HEIGHT'] > initial['HEIGHT']
        ui.key('alt+space')
        shot(tag + '-system-menu')
        ui.key('Escape')
        ui.x('windowactivate', '--sync', ui.win)
        time.sleep(.5)
    normal = bounds()
    press(ui.px(100), ui.px(32), 2)
    full = bounds()
    print('INFO', tag, 'maximized', full)
    shot(tag + '-maximized')
    assert full['WIDTH'] > normal['WIDTH'] and full['HEIGHT'] > normal['HEIGHT']
    assert full['X'] == 0 and full['Y'] == 0
    assert [full['WIDTH'], full['HEIGHT']] == list(map(int, ui.x('getdisplaygeometry').split()))
    press(full['WIDTH'] - ui.px(63), ui.px(20))
    restored = bounds()
    print('INFO', tag, 'restored', restored)
    assert abs(restored['WIDTH'] - normal['WIDTH']) <= 2
    press(restored['WIDTH'] - ui.px(63), ui.px(20))
    assert bounds()['WIDTH'] == full['WIDTH']
    press(ui.px(100), ui.px(32), 2)
    assert abs(bounds()['WIDTH'] - normal['WIDTH']) <= 2
    assert not select.select([child.stdout], [], [], .1)[0]
    press(normal['WIDTH'] - ui.px(105), ui.px(20))
    wait_for(lambda: 'IsUnMapped' in ui.run('xwininfo', '-id', ui.win))
    ui.x('windowactivate', '--sync', ui.win)
    wait_for(lambda: 'IsViewable' in ui.run('xwininfo', '-id', ui.win))
    assert not select.select([child.stdout], [], [], .1)[0]
    press(normal['WIDTH'] - ui.px(176), ui.px(34))
    assert select.select([child.stdout], [], [], 2)[0]
    action = json.loads(child.stdout.readline())
    print('INFO', tag, 'stop', action)
    assert action.get('action') == 'send' and action.get('line') == 'STOP'
    press(normal['WIDTH'] - ui.px(21), ui.px(20))
    wait_for(lambda: sp.run(['xdotool','search','--onlyvisible','--name','^Summon$'],
                             stdout=sp.DEVNULL).returncode == 1)
    assert child.poll() is None
    print('PASS', tag, 'whole display, zoom/restore, minimize, emergency stop, close to tray')


def smoke(base):
    env = {k: v for k, v in os.environ.items() if k in {
        'PATH', 'DISPLAY', 'XAUTHORITY', 'LD_LIBRARY_PATH', 'LANG', 'WINEPATH', 'WINELOADER',
        'WINESERVER', 'WINEDLLPATH', 'WINEDLLOVERRIDES', 'WINEDEBUG', 'WINEARCH', 'XDG_RUNTIME_DIR'}}
    prefix = base / 'wine'
    env.update(HOME=str(base), WINEPREFIX=str(prefix), SUMMON_DESKTOP_OFFLINE='1', PI_OFFLINE='1')
    name = sp.check_output([loader, node, '-e',
        'require("node:fs").writeSync(1,require("node:os").homedir())'], env=env, text=True, timeout=60)
    home = prefix / 'drive_c/users' / PureWindowsPath(name).name
    assert home.is_dir() and home.parent == prefix / 'drive_c/users'
    settings = home / '.summon'
    settings.mkdir()
    (settings / 'desktop-intro-v1').touch()
    system = prefix / 'drive_c/windows'
    if 'SUMMON_TEST_WINE_ZLIB' in os.environ and not (system / 'system32/zlib1.dll').exists():
        shutil.copyfile(os.environ['SUMMON_TEST_WINE_ZLIB'], system / 'system32/zlib1.dll')
    if 'SUMMON_TEST_WINE_NOTO' in os.environ:
        shutil.copyfile(os.environ['SUMMON_TEST_WINE_NOTO'], system / 'Fonts/NotoSansCJK-Regular.ttc')
    for percent in ([100] if '--short' in sys.argv else [100, 125, 150]):
        ui.SCALE = percent / 100
        for lang in ['zh-CN', 'en']:
            (settings / 'desktop-language-v1').write_text(lang)
            env.update(SLINT_SCALE_FACTOR=str(ui.SCALE))
            with sp.Popen([loader, ui.BIN, '--attached'], stdin=sp.PIPE, stdout=sp.PIPE,
                          env=env, text=True) as child:
                try:
                    inspect(child, lang, percent)
                finally:
                    child.stdin.close()
                    child.wait(timeout=10)
    sp.run([env['WINESERVER'], '-w'], env=env, timeout=20, check=True)


with tempfile.TemporaryDirectory(prefix='summon-wine-frame-') as base:
    smoke(Path(base))
