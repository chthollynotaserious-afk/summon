"""Exercise an actual native window + detached host in a dedicated Xvfb.
No driver APIs in the product. Only the isolated test ledger is observed.
"""
import hashlib
import json
import os
import sqlite3
import subprocess as sp
import sys
import time
from pathlib import Path, PureWindowsPath
import psutil

ROOT = Path(__file__).resolve().parents[1]
APP = Path(os.environ.get('SUMMON_PACKAGE_ROOT', ROOT)).resolve()
OUT = Path(os.environ['SUMMON_SHOTS']).resolve() if os.environ.get('SUMMON_SHOTS') else None
if OUT:
    OUT.mkdir(parents=True, exist_ok=True)
WIN = os.environ.get('SUMMON_WINE_NODE')
loader = os.environ.get('WINELOADER')
operator_cmd = ['node','tests/fixtures/cli-catalog.cjs']
if WIN:
    assert APP!=ROOT and loader and '--drag' not in sys.argv
    operator_cmd = [loader,WIN,r'tests\fixtures\cli-catalog.cjs']
operator = sp.Popen(operator_cmd, cwd=ROOT, stdin=sp.PIPE, stdout=sp.PIPE, text=True)


def local(name):
    if not WIN:
        return Path(name)
    p=PureWindowsPath(name)
    return (Path(os.environ['WINEPREFIX'])/'dosdevices'/p.drive.lower()).joinpath(*p.parts[1:]).resolve()


def exchange(cmd=''):
    if cmd:
        operator.stdin.write(cmd+'\n')
        operator.stdin.flush()
    return json.loads(operator.stdout.readline())


data = exchange()
ledger = (local(data['env']['SUMMON_ROOM_HOME']) / 'room.sqlite').as_uri()+'?mode=ro'
env = {k:v for k,v in os.environ.items() if not k.startswith('SUMMON_')}
env.update(data['env'], HOME=data['root'], USERPROFILE=data['root'])
env['SLINT_SCALE_FACTOR'] = '1'
suite=local(data['root'])/'reviewed suite.cjs'
suite.write_text("""const test=require('node:test'),assert=require('node:assert/strict');
test('run',t=>{
 const raw=require('node:fs').readFileSync(process.env.SUMMON_TEST_PRODUCT);
 assert.deepEqual(JSON.parse(raw),{locale:'en-GB',style:'currency',currency:'GBP'});
 t.diagnostic('summon-product '+require('node:crypto').createHash('sha256').update(raw).digest('hex'));
});""",encoding='utf8')
suite_name=PureWindowsPath(data['root'])/suite.name if WIN else suite
env.update(SUMMON_PI_SUITE=str(suite_name),SUMMON_PI_SUITE_SHA256=hashlib.sha256(suite.read_bytes()).hexdigest())
if WIN:
    env['HOME']=os.environ['HOME']
env.pop('NODE_OPTIONS',None)
if APP != ROOT:
    env.pop('CARGO_TARGET_DIR', None)
gui = core = wid = None


def until(fn, timeout=12):
    end = time.monotonic()+timeout
    while time.monotonic() < end:
        result = fn()
        if result:
            return result
        time.sleep(.08)
    raise AssertionError('native condition timed out')


def run(*args, **kwargs):
    return sp.check_output([str(a) for a in args], timeout=15, text=True, **kwargs).strip()


def x(*args):
    return run('xdotool', *args)


def shot(label):
    if OUT and wid:
        time.sleep(.2)
        run('import','-window',wid,OUT/(label+'.png'))


def click(left, top, wait=.26):
    x('mousemove','--window',wid,left,top,'click',1)
    time.sleep(wait)


def key(combo):
    x('key','--clearmodifiers',combo)
    time.sleep(.12)


def read_text(x1,y1):
    click(x1,y1,.08)
    key('ctrl+a')
    key('ctrl+c')
    return run('xclip','-o','-selection','clipboard')


def enter(line):
    click(233,661,.08)
    sp.run(['xclip','-in','-selection','clipboard'], text=True, input=line, check=True)
    key('ctrl+v')
    key('ctrl+Return')
    time.sleep(.45)


def drag(path):
    source=sp.Popen([os.environ['SUMMON_DRAG_SOURCE'],str(path)])
    try:
        handle=x('search','--sync','--onlyvisible','--name','Summon XDND fixture')
        x('mousemove','--window',handle,47,30)
        time.sleep(.15)
        x('mousedown',1)
        time.sleep(.24)
        for tx in [1305,1240,1100,930,700,470]:
            x('mousemove',tx,340)
            time.sleep(.065)
        x('mouseup',1)
        assert source.wait(timeout=8)==0
        time.sleep(.28)
        x('windowfocus',wid)
    finally:
        if source.poll() is None:
            source.terminate()


def approve():
    click(855,656,.65)


def jobs():
    with sqlite3.connect(ledger, uri=True) as db:
        rows = db.execute("select v from records where k glob 'pi:slot:*'").fetchall()
    return sorted([json.loads(r[0]) for r in rows], key=lambda j:j['number'])


def status(n, value):
    def matches():
        current=jobs()
        return len(current)==n and current[-1]['state']==value
    until(matches)


def alive(p):
    return p and p.is_running() and p.status() != psutil.STATUS_ZOMBIE


def launch():
    global wid,gui,core
    cmd=[APP/'Summon','--live'] if APP!=ROOT else ['node','scripts/desktop.cjs']
    if WIN:
        cmd=[loader,APP/'Summon.exe','--live']
    if WIN:
        # The detached host owns private Win32 pipes. Only the outer Wine
        # launcher inherits the test runner's Unix file descriptors.
        sp.run(cmd,cwd=APP,env=env,timeout=30,stdout=sp.DEVNULL,check=True)
    else:
        run(*cmd,cwd=APP,env=env)
    handles=x('search','--sync','--onlyvisible','--name','^Summon$').splitlines()
    assert len(handles)==1,'multiple desktop instances'
    wid=handles[0]
    x('windowfocus',wid)
    gui=psutil.Process(int(x('getwindowpid',wid)))
    if WIN:
        # Wine's children are reparented to init. Match only this extracted
        # package's controller, and require exactly one, even after a reopen.
        expected='Z:'+str(APP/'scripts/desktop.cjs').replace('/','\\')
        owners=[p for p in psutil.process_iter() if p.name()=='node.exe' and alive(p)
                and list(filter(bool,p.cmdline()[1:]))==[expected,'--serve']]
        assert len(owners)==1 and (core is None or core.pid==owners[0].pid)
        core=owners[0]
    else:
        if core is None:
            core=gui.parent()
        assert gui.ppid()==core.pid and alive(core)
    assert '1136x780' in x('getwindowgeometry',wid)
    time.sleep(.32)


def end_gui():
    key('ctrl+q')
    until(lambda:not alive(gui))
    assert alive(core)


def close_job():
    click(930,424)
    click(760,652)
    approve()
    until(lambda:jobs()[-1].get('closed'))


def shutdown():
    click(935,32)
    click(541,462)
    click(762,488)
    until(lambda:not alive(core) and not alive(gui))


def metric(p):
    return [p.memory_info().rss,sum(p.cpu_times()[:2])]


try:
    launch()
    initial=gui.pid
    launch()
    assert gui.pid==initial
    assert exchange('add')
    click(1098,104,.8)
    assert 'Paper Crane' in read_text(350,260)
    key('Escape')
    click(924,157)
    shot('01-profiles')
    click(477,316,.6)
    assert 'profile blue' in read_text(356,270)
    approve()
    enter('@Lead 只核对下面这组离线样本 __reopen__')
    shot('02-approval')
    content=read_text(354,273)
    assert 'profile blue' in content and '只核对' in content
    approve()
    until(lambda:exchange('counts')==[1,0,0])
    status(1,'running')
    first=jobs()[0]
    shot('03-running')
    end_gui()
    assert jobs()[0]['state']=='running'
    print('PASS GUI exited during CLI #1, original host alive',flush=True)
    status(1,'returned')
    assert exchange('counts')==[1,0,0]
    launch()
    assert gui.pid!=initial
    assert jobs()[0]['id']==first['id']
    shot('04-restored')
    click(935,420)
    shot('04-detail')
    detail=read_text(356,253)
    assert first['id'] in detail and detail.count('plain blue')==1
    key('Escape')
    close_job()
    click(923,155)
    click(469,481,.7)
    assert 'stone-v2' in read_text(354,270)
    approve()
    click(749,34)
    enter('@Lead 这条拒绝')
    click(739,659)
    assert len(jobs())==1 and exchange('counts')==[1,0,0]
    enter('@Lead 第二次核实')
    end_gui()
    launch()
    click(853,651)
    assert len(jobs())==1 and exchange('counts')==[1,0,0]
    if '--drag' in sys.argv:
        folder=Path(data['root'])/'说明材料'
        folder.mkdir()
        target=folder/'试用样本.txt'
        target.write_text('本机合成资料。@Review 不应收到此单。',encoding='utf8')
        drag(target)
        assert '本机合成资料' in read_text(353,271)
        key('Escape')
        assert exchange('counts')==[1,0,0]
        drag(folder)
        shot('05-directory')
        click(411,314)
        shot('05-preview')
        click(851,654)
        assert exchange('counts')==[1,0,0]
        shot('05-attached')
    enter('@Lead 核对英镑显示的配置')
    if '--drag' in sys.argv:
        assert 'Orbit' in read_text(351,271)
        outgoing=read_text(352,475)
        assert '本机合成资料' in outgoing and '试用样本.txt' in outgoing
        assert data['root'] not in outgoing
        print('PASS real file and directory drops, dismiss, per-file opt-in and exact outbound preview',flush=True)
    approve()
    status(2,'returned')
    main=wid
    wid=x('search','--sync','--onlyvisible','--name','^Summon Notice$').splitlines()[-1]
    assert int(x('getwindowpid',wid))==gui.pid
    shot('05-notification')
    wid=main
    x('windowfocus',wid)
    assert jobs()[-1]['route']==data['b']+'.plus'
    assert exchange('counts')==[1,1,0]
    shot('05-dark')
    print('PASS same host restored one receipt, rebind, reject, disconnect, JSON CLI #2',flush=True)
    click(929,420)
    click(821,654)
    assert '预先审核' in read_text(354,239)
    approve()
    until(lambda:jobs()[-1].get('verification')=='passed')
    key('Escape')
    click(929,420)
    click(883,654)
    assert '必测项' in read_text(354,239)
    shot('05-review')
    approve()
    until(lambda:jobs()[-1].get('accepted'))
    key('Escape')
    shot('05-accepted')
    print('PASS real reviewed suite + explicit acceptance released the original role',flush=True)
    click(920,157)
    click(480,315,.6)
    approve()
    enter('@Lead 进行急停测试 __timeout__')
    approve()
    until(lambda:exchange('counts')==[2,1,0])
    key('ctrl+m')
    main=wid
    wid=x('search','--sync','--onlyvisible','--name','^Summon Mini$').splitlines()[-1]
    assert int(x('getwindowpid',wid))==gui.pid
    shot('06-mini')
    click(266,94)
    status(3,'unknown')
    shot('07-interrupted')
    click(43,96)
    wid=main
    x('windowfocus',wid)
    assert jobs()[-1]['reason']=='cli_interrupted'
    shot('08-stop')
    click(998,33)
    approve()
    assert len(jobs())==3 and exchange('counts')==[2,1,0]
    print('PASS STOP interrupted a running CLI, resume did not resubmit',flush=True)
    if '--measure' in sys.argv:
        time.sleep(2)
        start=time.monotonic()
        before=[metric(p) for p in [gui,core]]
        time.sleep(12)
        duration=time.monotonic()-start
        for p,(rss,cpu) in zip([gui,core],before):
            end,used=metric(p)
            print('IDLE', 'GUI' if p==gui else 'core','rss_bytes',rss,end,'cpu_seconds',
                  round(used-cpu,4),'wall_seconds',round(duration,2))
        end_gui()
        time.sleep(2)
        print('CORE alone rss_bytes',metric(core)[0])
        launch()
    shutdown()
    print('PASS explicit core exit; real CLI calls 2/1/0; no live accounts',flush=True)
except Exception:
    if alive(gui):
        shot('failure')
    raise
finally:
    for p in [gui,core]:
        if alive(p):
            p.terminate()
            psutil.wait_procs([p],timeout=2)
    operator.communicate('quit\n',timeout=15)
