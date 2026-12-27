"""Real X11 input method and keyboard exercise. Use only a fresh Xvfb and private session bus."""
import os
import psutil
import sqlite3
import subprocess as sp
import tempfile
import time
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
APP=Path(os.environ.get('SUMMON_PACKAGE_ROOT', ROOT)).resolve()
SCALE=float(os.environ.get('SLINT_SCALE_FACTOR','1.5'))
OUT=Path(os.environ['SUMMON_SHOTS']).resolve() if os.environ.get('SUMMON_SHOTS') else None


def run(*args,**kwargs):
    return sp.check_output(list(map(str,args)),text=True,timeout=15,**kwargs).strip()


def x(*args):
    return run('xdotool',*args)


def key(*keys):
    # xdotool's combined shortcut may release Ctrl before the letter. XIM
    # can then insert a literal "c" instead of performing a copy. Keep the
    # modifier held for the whole keystroke as on a physical keyboard.
    for chord in keys:
        if chord.startswith('ctrl+'):
            x('keydown','Control_L','sleep','.12','key','--delay',85,
              chord[5:],'sleep','.12','keyup','Control_L')
        else:
            x('key','--clearmodifiers','--delay',85,chord)
        time.sleep(.10)
    time.sleep(.15)


def click(left,top):
    x('mousemove','--window',win,round(left*SCALE),round(top*SCALE),'click',1)
    time.sleep(.38)


def shot(name,root=False):
    if OUT:
        OUT.mkdir(exist_ok=True,parents=True)
        run('import','-window','root' if root else win,OUT/(name+'.png'))


def text():
    key('ctrl+a','ctrl+c')
    return run('xclip','-selection','clipboard','-o')


def clipboard(value):
    # xclip forks and claims the X selection asynchronously. Never press
    # Paste while the previous assertion still owns the clipboard.
    sp.run(['xclip','-in','-selection','clipboard'],text=True,input=value,check=True)
    until=time.monotonic()+3
    while time.monotonic()<until:
        read=sp.run(['xclip','-o','-selection','clipboard'],text=True,capture_output=True,timeout=3)
        if read.returncode==0 and read.stdout==value:
            return
        time.sleep(.04)
    raise AssertionError('X clipboard ownership did not transfer')


def enter(line):
    clipboard(line)
    key('ctrl+a','ctrl+v')
    clipboard('draft must be read back from the native editor')
    actual=text()
    assert actual==line,(actual,line)
    key('Right','ctrl+Return')


with tempfile.TemporaryDirectory(prefix='summon-input-') as h:
    home=Path(h)
    env={k:v for k,v in os.environ.items() if not k.startswith('SUMMON_')}
    cfg=home/'.config/fcitx5'
    cfg.mkdir(parents=True)
    (cfg/'profile').write_text("""[Groups/0]
Name=Default
Default Layout=us
DefaultIM=pinyin

[Groups/0/Items/0]
Name=keyboard-us
Layout=

[Groups/0/Items/1]
Name=pinyin
Layout=

[GroupOrder]
0=Default
""")
    env.update(HOME=h,XDG_CONFIG_HOME=str(home/'.config'),XDG_DATA_HOME=str(home/'.local/share'),
               XMODIFIERS='@im=fcitx',SLINT_SCALE_FACTOR=str(SCALE))
    if APP!=ROOT:
        env.pop('CARGO_TARGET_DIR',None)
    ime=sp.Popen(['fcitx5','-D','--disable','all','--enable','keyboard,dbus,xcb,xim,classicui,pinyin,punctuation'],
                 env=env,stdout=sp.DEVNULL,stderr=sp.DEVNULL)
    gui=host=None
    try:
        time.sleep(1)
        assert ime.poll() is None
        args=[APP/'Summon'] if APP!=ROOT else ['node','scripts/desktop.cjs','--demo']
        run(*args,cwd=APP,env=env)
        win=x('search','--sync','--onlyvisible','--name','^Summon$')
        gui=psutil.Process(int(x('getwindowpid',win)))
        host=gui.parent()
        time.sleep(.4)
        dim=dict(line.split('=',1) for line in x('getwindowgeometry','--shell',win).splitlines())
        sw,sh=map(int,x('getdisplaygeometry').split())
        w,h=int(dim['WIDTH'])/SCALE,int(dim['HEIGHT'])/SCALE
        print('SCREEN',sw,sh,'SCALE',SCALE,'WINDOW',dim,flush=True)
        x('windowfocus',win)
        click(160,h-114)
        x('type','--delay',60,'@Lead ')
        key('ctrl+space')
        assert run('fcitx5-remote','-n',env=env)=='pinyin'
        key(*'zhongwen')
        shot('candidate',True)
        key('space','ctrl+space')
        shot('input')
        assert text()=='@Lead 中文'
        key('Right','ctrl+Return')
        time.sleep(.45)
        shot('approval')
        click(w/2-145,h/2-111)
        assert '@Lead 中文' in text()
        key('Escape')
        for line in ['@Lead 和 @Claude 不要并行，按顺序处理',
                     '@Lead 和 @Claude 各自检查，Claude 不用看。',
                     '@Lead 和 @Claude 各自检查，Lead 先做，Claude 后做',
                     '@Codex and @Claude independently review. Choose just one.',
                     '@Lead、Claude：各自检查',
                     '/mixed @Lead 如果审批通过就交付配置，否则报告进度。',
                     '@Codex and @Claude independently review. Leave Claude out.']:
            click(160,h-114)
            enter(line)
            time.sleep(.35)
            # Click where a mistaken affirmative button would appear.
            click(w/2+288,h/2+min((h-26)/2,307)-42)
            click(w-(333 if w>1040 else 296)-45,h-(182 if h>=700 else 158))
            click(w/2-145,h/2-100)
            response=text()
            assert '澄清' in response,(line,response)
            key('Escape')
        print('PASS 7 native draft readbacks, canonical, rescoped, partial list, sequential, conditional and English dispatch guards')
        key('ctrl+shift+s')
        time.sleep(.4)
        with sqlite3.connect((home/'.summon/desktop-demo/room.sqlite').as_uri()+'?mode=ro',uri=True) as db:
            assert db.execute("select count(*) from records where k glob 'pi:slot:*'").fetchone()[0]==0
            assert db.execute("select json_extract(v,'$.paused') from records where k glob 'pi:project:*'").fetchone()==(1,)
        shot('paused')
        print('PASS Fcitx Pinyin composition, Chinese approval, keyboard rejection, emergency stop and zero sends')
        click(w-(232 if w>=960 else 194),32)
        click(w-226,296)
        click(w/2,h/2+72)
        click(w/2+188,h/2+98)
        _,alive=psutil.wait_procs([gui,host],timeout=4)
        assert not [p for p in alive if p.status()!=psutil.STATUS_ZOMBIE]
        assert int(dim['WIDTH'])<=sw and int(dim['HEIGHT'])<=sh,'controls below screen'
    except Exception:
        if gui and gui.is_running() and gui.status()!=psutil.STATUS_ZOMBIE:
            shot('failure')
        raise
    finally:
        for proc in [gui,host]:
            if proc and proc.is_running() and proc.status()!=psutil.STATUS_ZOMBIE:
                proc.terminate()
        sp.run(['fcitx5-remote','-e'],env=env,timeout=4)
        ime.wait(timeout=5)
