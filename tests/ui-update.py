"""Run with a dedicated Linux Xvfb, two local Linux builds in increasing version order."""
import os,sys,time,tempfile,shutil,subprocess as sp,hashlib,json,zipfile,sqlite3,psutil
from pathlib import Path
tree=Path(__file__).resolve().parents[1]
out=Path(os.environ['SUMMON_SHOTS']).resolve()
out.mkdir(parents=True,exist_ok=True)
def run(*args,**kw):return sp.check_output([str(a) for a in args],timeout=30,text=True,**kw).strip()
def x(*args):return run('xdotool',*args)
def until(f,timeout=32):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        value=f()
        if value:return value
        time.sleep(.12)
    raise AssertionError('update test timed out')
def exercise(home,fail):
    app=home/'Fresh App'/'Summon'
    shutil.copytree(Path(sys.argv[1]).resolve(),app)
    update=Path(sys.argv[2]).resolve()
    mode='rollback' if fail else 'upgrade'
    current=json.loads((app/'UPDATE.json').read_text())
    with zipfile.ZipFile(update) as z:
        target=json.loads(z.read('Summon/UPDATE.json'))
    assert current['package']==target['package']=='Summon-linux-x64.zip'
    old,new=current['version'],target['version']
    assert old!=new
    if fail:
        # The test target passes the real native health probe and fails
        # only when starting the actual installed host after both renames.
        with zipfile.ZipFile(update) as z:
            entries={i.filename:(i,z.read(i)) for i in z.infolist()}
        name='Summon/scripts/desktop.cjs'
        info,body=entries[name]
        entries[name]=(info,body.replace(b"'use strict';",b"'use strict';if(process.argv[2]==='--serve')process.exit(73);",1))
        m='Summon/MANIFEST.sha256'
        entries[m]=(entries[m][0],entries[m][1].replace(hashlib.sha256(body).hexdigest().encode(),hashlib.sha256(entries[name][1]).hexdigest().encode()))
        update=home/'bad-start.zip'
        with zipfile.ZipFile(update,'w') as z:
            for info,body in entries.values():z.writestr(info,body)
    env={k:v for k,v in os.environ.items() if not k.startswith(('SUMMON_','NODE_'))}
    env.update(HOME=str(home),USERPROFILE=str(home),SLINT_SCALE_FACTOR='1',
               SUMMON_OLD_FIXTURE=str(app),SUMMON_UPDATE_FIXTURE=str(update),SUMMON_UPDATE_FIXTURE_VERSION=new,SUMMON_DESKTOP_OFFLINE='1')
    control=home/'.summon'
    control.mkdir(mode=0o700)
    saved={name:hashlib.sha256(name.encode()).digest() for name in ['settings','profiles','memory','sessions','queue']}
    saved['desktop-language-v1']=b'zh-CN\n'
    for name,val in saved.items():(control/name).write_bytes(val)
    ledger=(control/'desktop-demo'/'room.sqlite').as_uri()+'?mode=ro'
    def jobs():
        with sqlite3.connect(ledger,uri=True) as db:return [json.loads(row[0]) for row in db.execute("select v from records where k glob 'pi:slot:*'")]
    def choose():
        nonlocal wid
        wid=x('search','--sync','--onlyvisible','--name','^Summon$').splitlines()[-1]
        x('windowfocus',wid)
        time.sleep(.5)
        return psutil.Process(int(x('getwindowpid',wid)))
    def click(a,b,delay=.38):
        x('mousemove','--window',wid,a,b,'click',1)
        time.sleep(delay)
    def menu(action,version=old):
        if version in ('1.1.0-rc.2','1.1.0-rc.3','1.1.0-rc.4'):
            click({'update':690,'about':876,'window':935}[action],32)
        else:
            click(904,33)
            click(904,{'update':166,'about':252,'window':296}[action])
    def shot(label):
        run('import','-window',wid,out/(mode+'-'+label+'.png'))
    def alive(p):
        return p.is_running() and p.status()!=psutil.STATUS_ZOMBIE
    wid=None
    assert run('node',tree/'tests/fixtures/update-host.cjs',env=env)=='opened'
    gui=choose()
    core=gui.parent()
    def stop():
        x('key','Escape')
        time.sleep(.3)
        menu('window',json.loads((app/'UPDATE.json').read_text())['version'])
        click(541,462)
        click(762,488)
        until(lambda:not alive(core),8)
    try:
        x('key','Escape')
        intro=control/'desktop-intro-v1'
        until(intro.is_file)
        intro_time=intro.stat().st_mtime_ns
        shot('00-team')
        menu('update')
        shot('01-staged')
        click(770,251)
        click(770,251)
        click(675,596)
        x('key','Escape')
        time.sleep(.35)
        assert not jobs()
        click(334,676)
        x('type','--delay',12,'@Lead Total the event budget: 800 + 350 + 120')
        x('key','ctrl+Return')
        time.sleep(.65)
        click(855,656,.86)
        until(lambda:len(jobs())==1 and jobs()[0]['state']=='returned')
        menu('update')
        click(776,590)
        shot('02-deferred')
        assert alive(core) and alive(gui)
        x('key','Escape')
        time.sleep(.3)
        click(930,424)
        click(760 if old in ('1.1.0-rc.2','1.1.0-rc.3','1.1.0-rc.4') else 883,652)
        click(855,656,.78)
        until(lambda:jobs()[0].get('closed'))
        before=jobs()
        menu('update')
        click(776,590)
        shot('03-confirm')
        click(700,591,.04)
        if alive(gui):shot('04-preparing')
        until(lambda:not alive(core) and not alive(gui),18)
        gui=choose()
        core=gui.parent()
        until(lambda:next((p for p in app.parent.glob('.summon-update-*/result.txt') if p.is_file()),None))
        result=list(app.parent.glob('.summon-update-*/result.txt'))
        assert len(result)==1 and result[0].read_text().strip()==('restored' if fail else 'updated')
        version=json.loads((app/'UPDATE.json').read_text())['version']
        assert version==(old if fail else new)
        assert jobs()==before and len(jobs())==1
        assert intro.stat().st_mtime_ns==intro_time
        # A repeated guide would fill this draft. Check the
        # sample button area without attempting a second dispatch.
        def button_pixels():
            return sp.check_output(['import','-window',wid,'-crop','65x19+358+543','-depth','8','gray:-'],timeout=8)
        assert sum(p<130 for p in button_pixels())<25
        for name,val in saved.items():assert (control/name).read_bytes()==val
        menu('about',version)
        shot('05-restarted')
        print('PASS',mode,version,'same closed task, no replay, settings, profiles, memory, sessions and queue unchanged',flush=True)
    finally:
        if alive(gui):stop()
if __name__=='__main__':
    for fail in [False,True]:
        with tempfile.TemporaryDirectory(prefix='Summon Update ') as tmp:exercise(Path(tmp).resolve(),fail)
