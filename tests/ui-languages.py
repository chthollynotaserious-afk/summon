"""Run the real desktop offline demo on a private Xvfb display with a clean home.

Optional SUMMON_PACKAGE_ROOT points at an extracted Linux Summon folder.
Inputs, clipboard and records are synthetic. No real project or CLI is used.
"""
import importlib.util
import json
import os
from pathlib import Path
import sqlite3
import subprocess as sp
import tempfile
import time
import psutil

spec = importlib.util.spec_from_file_location("composer", Path(__file__).with_name("ui-composer.py"))
ui = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ui)

def check(lang):
    en=lang=='en'
    alternate='zh-CN' if en else 'en'
    bundle=os.environ.get('SUMMON_PACKAGE_ROOT')
    root=Path(bundle).resolve() if bundle else ui.ROOT
    with tempfile.TemporaryDirectory(prefix='summon-lang-') as home:
        env=ui.environment(home)
        env.update(LC_ALL='en_US.UTF-8' if en else 'zh_CN.UTF-8',USERPROFILE=home,PI_OFFLINE='1')
        settings=Path(home)/'.summon'
        (settings/'desktop-intro-v1').unlink()  # remove the marker the composer fixture added
        pref=settings/'desktop-language-v1'
        db=settings/'desktop-demo/room.sqlite'
        if bundle:
            env['SUMMON_DESKTOP_BIN']=str(root/'Summon')
        def records():
            with sqlite3.connect(db.as_uri()+'?mode=ro',uri=True) as conn:
                rows=conn.execute("select v from records where k glob 'pi:job:*'").fetchall()
            return sorted([json.loads(row[0]) for row in rows],key=lambda j:j['number'])
        def returned(n,position,result):
            end=time.monotonic()+10
            while True:
                jobs=records()
                if len(jobs)==n and jobs[-1]['state']=='returned':
                    j=jobs[-1]
                    assert j['position']==position and j['source']=='demo' and j['output']==result
                    break
                assert time.monotonic()<end and len(jobs)<=n,jobs
                time.sleep(.1)
            time.sleep(.5)
        def snap(name):
            ui.shot(f'{lang}-{name}')
        def start():
            sp.run(['node','scripts/desktop.cjs','--demo'],cwd=root,env=env,check=True,timeout=30)
            ui.focus()
            gui=psutil.Process(int(ui.x('getwindowpid',ui.win)))
            return gui,gui.parent()
        def mode(value):
            ui.click(815,34)
            time.sleep(.22)
            ui.click({'en':809,'zh-CN':725,'system':622}[value],121)
            time.sleep(.38)
            assert pref.read_text().strip()==value
            snap('settings-'+value)
            ui.key('Escape')
            time.sleep(.25)
        def read_at(y):
            ui.click(338,y)
            return ui.copied()
        def submit():
            ui.key('ctrl+Return')
            time.sleep(.5)
        def approve():
            ui.click(855,656)
            time.sleep(.35)
        def stop_ui():
            ui.key('ctrl+q')
            _,alive=psutil.wait_procs([gui],timeout=5)
            assert all(p.status()==psutil.STATUS_ZOMBIE for p in alive)
        def alive(p):
            return p.is_running() and p.status()!=psutil.STATUS_ZOMBIE
        lead=('@Lead Total the event budget: ' if en else '@Lead 请合计活动预算：')+'800 + 350 + 120'
        check_line=('@Review Check the event budget: ' if en else '@Review 请复核活动预算：')+'800 + 350 + 120 = 1270'
        draft='@Lead 进度原文 · {0} $&  /summon stop'
        gui,host=start()
        try:
            assert not pref.exists() and records()==[]
            snap('welcome')
            ui.click(372,552)
            time.sleep(.4)
            ui.click(163,650)
            assert ui.copied()==lead
            snap('draft')
            submit()
            assert lead in read_at(240) and lead in read_at(486)
            snap('review-request')
            ui.key('Escape')
            time.sleep(.3)
            assert ui.copied()==lead and records()==[]
            snap('rejected')
            submit()
            approve()
            returned(1,'lead','[DEMO codex] '+('Offline sum' if en else '离线算例')+' · 800 + 350 + 120 = 1270')
            snap('lead')
            ui.key('Escape')
            ui.click(120,650)
            ui.key('ctrl+a')
            ui.paste(check_line)
            submit()
            assert check_line in read_at(240) and check_line in read_at(486)
            snap('handoff')
            approve()
            returned(2,'review','[DEMO claude] '+('Offline check · Match · 3 items total 1270' if en else '离线复核 · 合计一致，3 项共 1270'))
            snap('receipts')
            before=records()
            ui.click(120,650)
            ui.paste(draft)
            mode(alternate)
            assert records()==before
            ui.click(140,650)
            assert ui.copied()==draft
            snap('switched')
            stop_ui()
            assert alive(host)
            gui,parent=start()
            assert parent.pid==host.pid and pref.read_text().strip()==alternate
            assert (settings/'desktop-intro-v1').exists()
            assert records()==before
            snap('reopened')
            mode('system')
            assert records()==before
            ui.click(120,650)
            ui.key('ctrl+a')
            ui.paste('@Lead no action')
            submit()
            snap('pending')
            stop_ui()
            gui,parent=start()
            assert parent.pid==host.pid and records()==before
            snap('safe-return')
            ui.key('ctrl+shift+s')
            time.sleep(.5)
            assert len(records())==2
            snap('stopped')
            ui.click(902,34)
            ui.click(902,296)
            ui.click(568,462)
            ui.click(756,488)
            psutil.wait_procs([gui,host],timeout=5)
            assert not alive(gui) and not alive(host)
            print('PASS',lang,ui.SCALE,'clean system locale, tour, reject 0, Lead 1, Review 2, draft, settings, restart, pending invalidated, STOP')
        except BaseException:
            if alive(gui):
                snap('failure')
            raise
        finally:
            for proc in [gui,host]:
                if alive(proc):
                    proc.terminate()

if __name__=='__main__':
    for language in ['zh-CN','en']:
        check(language)
