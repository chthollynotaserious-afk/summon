"""Exercise an actual native window + detached host in a dedicated Xvfb.
No driver APIs in the product. Only the isolated test ledger is observed.
"""
import hashlib
import json
import os
import re
import shutil
import sqlite3
import subprocess as sp
import sys
import tempfile
import time
from pathlib import Path, PureWindowsPath
import psutil

ROOT = Path(__file__).resolve().parents[1]
APP = Path(os.environ.get('SUMMON_PACKAGE_ROOT', ROOT)).resolve()
OUT = Path(os.environ['SUMMON_SHOTS']).resolve() if os.environ.get('SUMMON_SHOTS') else None
if OUT:
    OUT.mkdir(parents=True, exist_ok=True)
WIN = os.environ.get('SUMMON_WINE_NODE')
DEMO = '--demo' in sys.argv
MANAGE = '--manage' in sys.argv
loader = os.environ.get('WINELOADER')
operator_cmd = ['node','tests/fixtures/cli-catalog.cjs']
trial = None
tray_host = None
if '--check-wine-idle' in sys.argv and not (WIN and '--measure' in sys.argv and
                                            not DEMO and '--rooms' not in sys.argv):
    raise RuntimeError('--check-wine-idle requires a full Wine run with --measure')
if '--wine-tray' in sys.argv:
    if not (WIN and DEMO and 'window id' in sp.check_output(
            ['xprop','-root','_NET_SUPPORTING_WM_CHECK'],text=True,timeout=5)):
        raise RuntimeError('--wine-tray requires --demo in an isolated Wine desktop with a window manager')
if WIN:
    assert APP!=ROOT and loader
    if DEMO or MANAGE:
        # Wine replaces USERPROFILE on launch. Give it a new Windows profile
        # and a fresh Unix home, never the caller's existing Wine user.
        trial=tempfile.TemporaryDirectory(prefix='summon-wine-demo-')
        os.environ.update(HOME=trial.name,WINEPREFIX=str(Path(trial.name)/'wine'))
        if '--wine-tray' in sys.argv:
            # Wine 10 can keep GetWindowRect for an embedded Explorer icon at
            # (0, 0) even when XEmbed has moved it elsewhere. Use the same
            # origin for both and still click the real X11 icon below.
            tray_host=sp.Popen(['stalonetray','-c','/dev/null','--geometry','1x1+0+0','--icon-size','20',
                               '--icon-gravity','NW','--grow-gravity','NW'])
    operator_cmd = [loader,WIN,r'tests\fixtures\cli-catalog.cjs']
if '--sessions' in sys.argv:
    assert not WIN and not DEMO
    operator_cmd=['node','tests/fixtures/session-catalog.cjs']
if MANAGE:
    assert not DEMO and '--sessions' not in sys.argv
    operator_cmd.append('--forms')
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
live_home = local(data['env']['SUMMON_ROOM_HOME'])
ledger_home = local(data['root'])/'.summon/desktop-demo' if DEMO else live_home
ledger = (ledger_home/'room.sqlite').as_uri()+'?mode=ro'
env = {k:v for k,v in os.environ.items() if not k.startswith('SUMMON_')}
env.update(data['env'], HOME=data['root'], USERPROFILE=data['root'])
# This fixture asserts Chinese labels. ui-languages.py covers both system settings.
if not WIN: env['LC_ALL']='zh_CN.UTF-8'
env['SLINT_SCALE_FACTOR'] = '1.5' if '--guide-scale' in sys.argv else '1'
env['SUMMON_DESKTOP_OFFLINE'] = '1'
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
    # A Wine window can update its X11 clipboard after the key event
    # returns. Refuse stale contents rather than checking our pasted input.
    marker='waiting for an actual copy from the Summon window'
    selection(marker)
    for _ in range(3):
        click(x1,y1,.12)
        key('ctrl+a')
        key('ctrl+c')
        current=run('xclip','-o','-selection','clipboard')
        if current!=marker:
            return current
    raise AssertionError('native copy did not replace clipboard')


def selection(line):
    sp.run(['xclip','-in','-selection','clipboard'], text=True, input=line, check=True)
    until(lambda:sp.run(['xclip','-o','-selection','clipboard'],text=True,
                        capture_output=True,timeout=3).stdout==line,3)


def paste(line):
    selection(line)
    key('ctrl+v')


def enter(line):
    click(233,661,.08)
    # A declined preview restores its draft. Each new request here replaces it.
    key('ctrl+a')
    paste(line)
    key('ctrl+Return')
    time.sleep(.45)


def drag(path):
    source_app=os.environ['SUMMON_DRAG_SOURCE']
    if WIN:
        target=PureWindowsPath(data['root']).joinpath(*path.relative_to(local(data['root'])).parts)
        source=sp.Popen([loader,source_app,str(target)])
    else:
        source=sp.Popen([source_app,str(path)])
    try:
        title='Summon OLE fixture' if WIN else 'Summon XDND fixture'
        handle=x('search','--sync','--onlyvisible','--name',title)
        x('mousemove','--window',handle,47,30)
        time.sleep(.15)
        x('mousedown',1)
        time.sleep(.24)
        for tx in [1305,1240,1100,930,700,470]:
            x('mousemove',tx,340)
            time.sleep(.065)
        x('mouseup',1)
        assert source.wait(timeout=8)==0,source.returncode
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
    try:
        return p and p.is_running() and p.status()!=psutil.STATUS_ZOMBIE
    except psutil.NoSuchProcess:
        return False


def launch(copies=1):
    global wid,gui,core
    cmd=[APP/'Summon'] if APP!=ROOT else ['node','scripts/desktop.cjs']
    if WIN:
        cmd=[loader,APP/'Summon.exe']
    if MANAGE:
        cmd+=['--workspace',data['project']]
    elif '--memory-local' in sys.argv:
        cmd+=['--project',env['SUMMON_PROJECT_ROOT']]
    elif APP!=ROOT and not DEMO:
        cmd.append('--live')
    if APP==ROOT and DEMO:
        cmd.append('--demo')
    launchers=[]
    try:
        for _ in range(copies):
            launchers.append(sp.Popen(cmd,cwd=APP,env=env,stdout=sp.DEVNULL))
        assert all(p.wait(timeout=30)==0 for p in launchers)
    finally:
        # A missing runtime can leave an error dialog in each launcher.
        for p in launchers:
            if p.poll() is None:
                p.terminate()
                p.wait(timeout=5)
    handles=x('search','--sync','--onlyvisible','--name','^Summon$').splitlines()
    assert len(handles)==1,'multiple desktop instances'
    wid=handles[0]
    x('windowfocus',wid)
    gui=psutil.Process(int(x('getwindowpid',wid)))
    if WIN:
        # Wine's children are reparented to init. Match only this extracted
        # package's controller, and require exactly one, even after a reopen.
        expected='Z:'+str(APP/'scripts/desktop.cjs').replace('/','\\')
        owners=[]
        for p in psutil.process_iter(['name']):
            if p.info['name']!='node.exe' or not alive(p):
                continue
            try:
                suffix=['--workspace',data['project']] if MANAGE else ['--demo'] if DEMO else []
                if list(filter(bool,p.cmdline()[1:]))==[expected,'--serve',*suffix]:
                    owners.append(p)
            except psutil.NoSuchProcess:
                continue  # an exiting Wine bootstrapper is not a live owner
        assert len(owners)==1 and (core is None or core.pid==owners[0].pid)
        core=owners[0]
    else:
        if core is None:
            core=gui.parent()
        assert gui.ppid()==core.pid and alive(core)
    if '--guide-scale' in sys.argv:
        # With a small virtual display winit may initially reserve space
        # for panels. Exercise the same logical size at 150% device scale.
        assert '1704x' in x('getwindowgeometry',wid)
        x('windowsize',wid,1704,1170)
        time.sleep(.3)
    expected='1704x1170' if '--guide-scale' in sys.argv else '1136x780'
    assert expected in x('getwindowgeometry',wid),x('getwindowgeometry',wid)
    time.sleep(.32)


def end_gui(abrupt=False):
    if abrupt:
        gui.kill()
    else:
        key('ctrl+q')
    until(lambda:not alive(gui))
    assert alive(core)


def hidden():
    return sp.run(['xdotool','search','--onlyvisible','--name','^Summon$'],
                  capture_output=True,timeout=5).returncode==1


def tray_restore(pid):
    until(hidden,6)
    assert alive(core) and alive(gui) and tray_host.poll() is None
    # The WM positions the tray. Find the icon actually published by the
    # isolated Wine shell instead of assuming requested screen coordinates.
    time.sleep(3)
    tree=run('xwininfo','-name','stalonetray','-tree')
    icons=re.findall(r'\("explorer\.exe" "explorer\.exe"\)\s+(\d+)x(\d+)\S+\s+\+(\d+)\+(\d+)',tree)
    assert len(icons)==1,tree
    width,height,left,top=map(int,icons[0])
    if OUT:
        run('import','-window','root',OUT/'00-tray.png')
    print('ICON',width,height,left,top,flush=True)
    # Let Wine transfer the pointer to the embedded Explorer icon before
    # pressing. A move and a click in the same instant can miss the icon.
    x('mousemove',left+width//2,top+height//2,'sleep','.25','mousedown',1,
      'sleep','.12','mouseup',1)
    # Allow Explorer and the WM to complete the foreground transfer before
    # opening any new X11 connections in this isolated compatibility test.
    time.sleep(1.8)
    until(lambda:not hidden(),6)
    assert x('search','--onlyvisible','--name','^Summon$')==wid
    assert int(x('getwindowpid',wid))==pid
    x('windowfocus',wid)
    time.sleep(.35)


def close_job():
    click(930,424)
    click(883 if DEMO or MANAGE else 818,652)
    prompt=read_text(354,258)
    assert '结束' in prompt and '释放岗位' in prompt and '/summon close' in prompt,prompt
    approve()
    until(lambda:jobs()[-1].get('closed'))


def more(item,scale=1):
    # Use the actual top-bar menu. Native window controls remain available.
    y={'theme':85,'refresh':126,'update':166,'guide':211,'about':252,'window':296}
    click(round(904*scale),round(33*scale))
    click(round(904*scale),round(y[item]*scale))


def shutdown(busy=False):
    more('window')
    click(541,462)
    click(762,488)
    if busy:
        assert alive(core) and alive(gui) and jobs()[-1]['state']=='running'
    else:
        until(lambda:not alive(core) and not alive(gui))


def weekly(used):
    # Synthetic quota metadata in the same temporary project. Never use the
    # platform's quota reader, an installed provider or a real user's home.
    js="""const q=require('./src/pi/quota.cjs'),config=require('./src/pi/config.cjs').readConfig();
    q.save(process.argv[2],config.project,'synthetic',[{id:'weekly',
    remaining:(100-Number(process.argv[1]))/100,resetAt:Date.now()+900000}],Date.now());"""
    exe=[loader,WIN] if WIN else ['node']
    sp.run([*exe,'-e',js,str(used),data['a']],cwd=APP,env=env,check=True,timeout=15,stdout=sp.DEVNULL)
    time.sleep(.55)


def metric(p):
    return [p.memory_info().rss,sum(p.cpu_times()[:2])]


def measure(label,**processes):
    time.sleep(2)
    start=time.monotonic()
    before={name:metric(p) for name,p in processes.items()}
    time.sleep(12)
    duration=time.monotonic()-start
    for name,p in processes.items():
        rss,cpu=before[name]
        end,used=metric(p)
        print('IDLE',label,name,'rss_bytes',rss,end,'cpu_seconds',
              round(used-cpu,4),'wall_seconds',round(duration,2),flush=True)
        # Detect the continuously waking Wine paint queue (~45% of a core).
        # This opt-in regression check is independent of the memory targets.
        if '--check-wine-idle' in sys.argv and name=='gui':
            assert (used-cpu)/duration<.20, 'unexpected GUI activity while '+label


def baseline():
    # The ordinary CLI exits when finished. For a like-for-like in-memory
    # comparison, keep just the same Pi runtime after one local status query.
    code="""const r=require('./src/pi/runtime.cjs').runtime(require('./src/pi/config.cjs').readConfig());
    r.c.status();
    process.stdin.resume();
    process.stdout.write('ready\\n');"""
    p=sp.Popen(['node','-e',code],env=env,cwd=APP,stdin=sp.PIPE,stdout=sp.PIPE,text=True)
    try:
        assert p.stdout.readline().strip()=='ready'
        measure('runtime-only',node=psutil.Process(p.pid))
    finally:
        p.communicate(timeout=5)


def manage():
    """Two external CLIs added in the actual UI, without a prepared live catalog."""
    approvals=local(scope['file'])
    original=core.pid
    def clients():
        return json.loads(approvals.read_text())['clients']
    def approve_catalog(count, *, delay=False):
        # The controller verifies the executable and publishes the catalog and
        # its grant separately. Observe both files after a single approval.
        grant=Path(str(approvals)+'.trusted')
        previous=grant.read_bytes() if grant.exists() else None
        start=time.monotonic()
        if delay:
            # Hold the first removal behind a competing writer in this
            # disposable Linux project only. Never replay the click.
            if WIN or not ledger_home.is_relative_to(local(data['root'])):
                raise RuntimeError('the lock check requires an isolated native test ledger')
            active=clients()
            lock=sqlite3.connect(ledger.replace('?mode=ro','?mode=rw'),uri=True)
            try:
                lock.execute('BEGIN IMMEDIATE')
                approve()
                assert clients()==active and grant.read_bytes()==previous
                print('PASS no catalog or trust change while the test ledger is locked',flush=True)
            finally:
                lock.close()
        else:
            approve()
        until(lambda:len(clients())==count and grant.is_file() and grant.read_bytes()!=previous)
        print('CATALOG entries',count,'approval to observed commit (s)',round(time.monotonic()-start,2),flush=True)
    def fill(x,y,value):
        click(x,y,.09)
        key('ctrl+a')
        paste(value)
    def add(item,discover):
        if discover:
            click(774,658)
            click(410,221)
            paste(data['folder'])
            click(878,221)
            shot('20-untrusted')
            click(407,286)
            assert read_text(390,234)==data['executable']
        else:
            click(862,658)
            fill(399,234,data['executable'])
        fill(377,189,item['label'])
        fill(737,189,item['profile'])
        fill(395,279,item['script'])
        fill(395,324,item['home'])
        if item['protocol']=='json-v1':
            click(554,370)
            key('Down')
            key('Return')
        fill(757,370,'18')
        if item['args']:
            fill(372,414,item['args'])
        fill(376,459,item['model'])
        fill(645,459,'low')
        click(335,503)  # Lead only
        shot('21-'+item['profile'])
        before=clients()
        click(856,656,.62)
        summary=read_text(403,272)
        for field in ['label','profile','home','script','model','protocol','args']:
            assert item[field] in summary,(field,summary)
        assert data['executable'] in summary and '额度未知' in summary
        click(234,591)
        click(866,657)
        assert summary==read_text(403,272) and clients()==before
        click(234,620)
        click(866,657)
        shot('22-'+item['profile'])
        question=read_text(411,267)
        assert '保存本机授权' in question and data['project'] in question and item['profile'] in question,question
        assert clients()==before and exchange('counts')==[0,0,0]
        approve_catalog(len(before)+1)
        after=clients()
        assert len(after)==len(before)+1 and after[:-1]==before
        assert after[-1]['roles']==['lead'] and after[-1]['profile']==item['profile']
        assert after[-1]['protocol']==item['protocol']
        return after[-1]['id']+'.v1'
    def blocked(label):
        click(926,163)
        shot(label)
        body=read_text(424,254)
        assert '无法换绑' in body and '结束任务' in body,body
        key('Escape')
    def paused():
        with sqlite3.connect(ledger,uri=True) as db:
            return db.execute("select json_extract(v,'$.paused') from records where k glob 'pi:project:*'").fetchone()==(1,)
    assert not clients() and not jobs() and not any(local(data['project']).iterdir())
    click(831,33)
    shot('19-initial')
    blue=add(data['blue'],True)
    green=add(data['green'],False)
    click(270,653,.65)  # Explicit recheck of this project's catalog.
    shot('23-two')
    click(462,255,.55)
    info=read_text(409,270)
    assert 'blue' in info and 'Standard client.cjs' in info
    key('Escape')
    assert not jobs() and exchange('counts')==[0,0,0]
    print('PASS native CLI discovery, manual JSON form, declarations, project approval and inspection without execution',flush=True)
    click(922,163)
    click(472,317)
    assert 'profile blue' in read_text(402,269)
    approve()
    enter('@Lead 蓝色账号核对 __reopen__')
    assert 'profile blue' in read_text(379,268)
    approve()
    until(lambda:exchange('counts')==[1,0,0])
    status(1,'running')
    blocked('24-running')
    status(1,'returned')
    assert jobs()[0]['route']==blue
    time.sleep(.36)
    blocked('25-waiting')
    click(641,32)
    shot('26-pending')
    click(461,293)
    shot('27-detail')
    body=read_text(374,269)
    assert jobs()[0]['id'] in body and 'plain blue' in body,body
    key('Escape')
    close_job()
    click(923,161)
    shot('28-seat')
    click(471,401)
    preview=read_text(383,270)
    assert '原绑定  Paper Crane / blue' in preview and '新绑定  Orbit · profile green' in preview,preview
    approve()
    click(986,33)
    until(paused)
    enter('@Lead 暂停中不要发送')
    click(853,651)
    assert len(jobs())==1 and exchange('counts')==[1,0,0]
    key('Escape')
    click(986,33)
    assert '/summon resume' in read_text(384,270)
    approve()
    until(lambda:not paused())
    enter('@Lead 绿色账号只核对数量')
    assert 'profile green' in read_text(383,270)
    approve()
    status(2,'returned')
    time.sleep(.36)
    shot('29-after')
    assert jobs()[0]['route']==blue and jobs()[0]['closed']
    assert jobs()[1]['route']==green
    click(932,424)
    receipt=read_text(365,256)
    assert jobs()[1]['id'] in receipt and 'json green stone' in receipt,receipt
    key('Escape')
    close_job()
    click(923,161)
    click(576,594)
    assert '解除' in read_text(366,271)
    approve()
    click(832,33)
    for count in (2,1):
        click(468,258,.51)
        click(857,655)
        question=read_text(396,265)
        assert '移除' in question and '保留' in question,question
        before=clients()
        assert len(before)==count and before[0]['id'] in question and before[0]['profile'] in question
        approve_catalog(count-1,delay=not WIN and count==2)
        assert clients()==before[1:]
    key('Escape')
    click(1081,33)
    until(paused)
    shot('30-removed')
    assert alive(core) and core.pid==original and len(jobs())==2 and exchange('counts')==[1,1,0]
    assert all(local(data[key]['script']).exists() for key in ('blue','green'))
    assert not any(local(data['project']).iterdir()) and not (live_home/'room.sqlite').exists()
    shutdown()
    print('PASS managed workspace, busy and returned locks, pause, rebind, unbind, remove, STOP, same core, calls 1/1/0',flush=True)


def rooms():
    """One named room, two real CLI protocols, then a complete host restart."""
    global core,gui
    more('about')
    shot('10-about')
    key('Escape')
    enter('/summon slot set review '+data['b']+'.entry')
    assert 'Orbit' in read_text(354,273)
    approve()
    click(735,101)
    click(412,588)
    paste('离线核对')
    shot('10-create')
    click(773,586)
    click(55,744)
    shot('10-mentions')
    click(397,272)
    assert read_text(219,654).strip()=='@Lead'
    key('Right')
    paste(' 仅供第一张单 __reopen__')
    key('ctrl+Return')
    time.sleep(.55)
    content=read_text(354,273)
    assert '离线核对' in content and '第一张单' in content and 'profile blue' in content,content
    approve()
    status(1,'running')
    initial=jobs()[0]
    assert initial['group']!='default'
    click(131,743,.08)
    enter('@Review 只核对第二段')
    content=read_text(354,273)
    assert '另发独立只读单' in content and 'Orbit' in content,content
    assert '第一张单' not in read_text(354,473)
    shot('11-interjection')
    assert jobs()[0]['state']=='running'
    approve()
    until(lambda:len(jobs())==2 and all(j['state']=='returned' for j in jobs()))
    assert exchange('counts')==[1,1,0]
    assert all(j['group']==initial['group'] for j in jobs())
    shot('11-messages')
    click(931,422)
    detail=read_text(356,253)
    assert '第一张单' not in detail and 'json green stone' in detail and '第二段' in detail,detail
    key('Escape')
    ids=[j['id'] for j in jobs()]
    more('theme')
    click(993,29)
    shot('12-paused')
    before=core.pid
    shutdown()
    core=gui=None
    launch()
    assert core.pid!=before and ids==[j['id'] for j in jobs()]
    with sqlite3.connect(ledger,uri=True) as db:
        assert db.execute("select json_extract(v,'$.paused') from records where k glob 'pi:project:*'").fetchone()==(1,)
        settings=json.loads(db.execute("select v from records where k glob 'pi:desktop:*'").fetchone()[0])
        assert settings=={'group':initial['group'],'dark':True,'access':'ask'},settings
    shot('13-restored')
    click(993,29)
    prompt=read_text(354,273)
    assert '离线核对' in prompt and '/summon resume' in prompt,prompt
    approve()
    click(735,101)
    shot('13-groups')
    click(435,277)
    enter('/summon show #1')
    click(752,597)
    answer=read_text(356,273)
    assert '切回原群' in answer and initial['id'] not in answer,answer
    key('Escape')
    click(735,101)
    click(435,322)
    for n in (2,1):
        enter('/summon close #'+str(n))
        approve()
        until(lambda:jobs()[n-1].get('closed'))
    assert exchange('counts')==[1,1,0]
    enter('@Lead 和 @Review 各自检查新版说明')
    preview=read_text(354,273)
    assert all(x in preview for x in ['各自独立处理','Paper Crane','Orbit','离线核对']),preview
    shot('14-explicit')
    approve()
    until(lambda:len(jobs())==4 and all(j['state']=='returned' for j in jobs()[2:]))
    assert all(j['group']==initial['group'] for j in jobs())
    assert sorted(j['position'] for j in jobs()[2:])==['lead','review']
    assert exchange('counts')==[2,2,0]
    shot('15-pair')
    shutdown()
    print('PASS native group, mention picker, isolated interjection, pause, full core restart, '
          'group isolation, resume, explicit pair, two real CLI calls per profile, no replay',flush=True)


def synthetic_memory():
    assert not WIN and not DEMO
    home=Path(data['root'])
    root=home/'Reading Club'
    root.mkdir()
    env.update(SUMMON_PROJECT_ROOT=str(root),CODEX_HOME=str(home/'.codex'),CLAUDE_CONFIG_DIR=str(home/'.claude'))
    stores=[
        ('.codex/memories/MEMORY.md',f'# Task Group: 读书会\nscope: 当前活动\napplies_to: cwd={root}; reuse_rule=local\n\n## 复盘\n- 预算要预留场地押金 200 元。\n'),
        ('.codex/memories/memory_summary.md','个人偏好示例，需单独授权。'),
        ('.claude/projects/'+re.sub(r'[^A-Za-z0-9]','-',str(root))+'/memory/MEMORY.md','活动报名上限为 36 人。'),
        ('.gemini/antigravity/knowledge/bookclub/metadata.json',json.dumps({'title':'会场安排','summary':'本周使用二楼阅读室。','references':[{'type':'workspace','value':str(root)}]})),
        ('.gemini/antigravity/knowledge/bookclub/artifacts/entry.md','核对签到表，保留三个机动名额。')
    ]
    for name,body in stores:
        item=home/name
        item.parent.mkdir(parents=True,exist_ok=True)
        item.write_text(body,encoding='utf8')
    return home/stores[0][0]


def budget_demo():
    """Record only the clean demo window. Keep the off-screen test ledger private."""
    if WIN or not OUT or not DEMO:
        raise RuntimeError('Use --demo, SUMMON_SHOTS and a fresh isolated Linux Xvfb')
    assert not jobs()
    x('mousemove','--window',wid,240,656)
    video=sp.Popen(['ffmpeg','-nostdin','-hide_banner','-loglevel','error','-n',
                    '-f','x11grab','-window_id',wid,'-framerate','8','-i',os.environ['DISPLAY'],
                    '-c:v','ffv1','-threads','2',str(OUT/'budget.mkv')])
    try:
        time.sleep(.85)
        for n,role,line,result in [
            (1,'lead','@Lead 请合计活动预算：800 + 350 + 120','[DEMO codex] 离线算例 · 800 + 350 + 120 = 1270'),
            (2,'review','@Review 请复核活动预算：800 + 350 + 120 = 1270','[DEMO claude] 离线复核 · 合计一致，3 项共 1270')
        ]:
            click(233,661,.1)
            paste(line)
            time.sleep(1.35)
            x('mousemove','--window',wid,729,744)
            time.sleep(.45)
            click(729,744,.45)
            shot('budget-'+role+'-confirm')
            time.sleep(1.7)
            assert len(jobs())==n-1
            x('mousemove','--window',wid,855,656)
            time.sleep(.4)
            approve()
            status(n,'returned')
            with sqlite3.connect(ledger,uri=True) as db:
                rows=db.execute("select v from records where k glob 'pi:job:*'").fetchall()
            job=next(j for j in (json.loads(row[0]) for row in rows) if j['number']==n)
            assert job['id']==jobs()[-1]['id']
            assert job['position']==role and job['source']=='demo' and job['output']==result
            x('mousemove','--window',wid,788,587)
            time.sleep(.6)
            shot('budget-'+role+'-receipt')
            time.sleep(1.6 if n==1 else 3)
            print('PASS demo',n,role,result,flush=True)
    finally:
        if video.poll() is None:
            video.send_signal(2)
        assert video.wait(timeout=10) in (0,255)
    assert len(jobs())==2 and exchange('counts')==[0,0,0]
    assert not (live_home/'room.sqlite').exists()
    for n in (2,1):
        enter('/summon close '+str(n))
        approve()
        until(lambda:jobs()[n-1].get('closed'))
    shutdown()


try:
    if DEMO or MANAGE:
        # Never start a managed workspace or demo in the operator's home. Verify Node's actual
        # resolution of the temporary Windows/Linux home before launching.
        exe=[loader,WIN] if WIN else ['node']
        # Wine's inherited stdout is a synchronous pipe, as in cli-catalog.
        actual_home=run(*exe,'-e','require("node:fs").writeSync(1,require("node:os").homedir())',env=env)
        home=local(actual_home)
        if trial:
            if home.parent!=Path(trial.name)/'wine/drive_c/users':
                raise RuntimeError('Refusing a demo outside the temporary Wine prefix')
            ledger_home=home/'.summon/desktop-demo'
            ledger=(ledger_home/'room.sqlite').as_uri()+'?mode=ro'
            # A relocated Debian Wine install may omit its zlib dependency
            # from newly created prefixes. Only touch our own temporary one.
            dll=Path(trial.name)/'wine/drive_c/windows/system32/zlib1.dll'
            if not dll.exists() and os.environ.get('SUMMON_TEST_WINE_ZLIB'):
                shutil.copyfile(os.environ['SUMMON_TEST_WINE_ZLIB'],dll)
            # Minimal Wine images have neither Arial nor Segoe UI. Exercise
            # ordinary launch with an installed CJK font and no Slint override.
            if 'SUMMON_TEST_WINE_NOTO' in os.environ:
                fonts=Path(trial.name)/'wine/drive_c/windows/Fonts'
                fonts.mkdir(exist_ok=True)
                shutil.copyfile(os.environ['SUMMON_TEST_WINE_NOTO'],fonts/'NotoSansCJK-Regular.ttc')
                env.pop('SLINT_DEFAULT_FONT',None)
                env.pop('SLINT_FONT_PATH',None)
                print('SETUP disposable Windows user, installed Noto CJK, no Slint font override',flush=True)
        elif home!=local(data['root']):
            raise RuntimeError('Refusing a demo outside the temporary user directory')
        if MANAGE:
            # Ask the real locator about the private workspace. Read only
            # this test's own synthetic ledger, never select a user's home.
            probe="const s=require('./src/pi/desktop-project.cjs').locate(process.argv[1]);require('node:fs').writeSync(1,JSON.stringify(s))"
            scope=json.loads(run(*exe,'-e',probe,data['project'],cwd=APP,env=env))
            ledger_home=local(scope['ledger'])
            assert ledger_home.parent.parent==home/'.summon/desktop-workspaces'
            ledger=(ledger_home/'room.sqlite').as_uri()+'?mode=ro'
        if ledger_home.parent.exists():
            raise RuntimeError('Refusing launch outside the fresh test home')
    if '--memory' in sys.argv or '--memory-local' in sys.argv:
        memory_doc=synthetic_memory()
        if '--memory-local' in sys.argv:
            identity=hashlib.sha256(env['SUMMON_PROJECT_ROOT'].encode()).hexdigest()
            ledger_home=local(data['root'])/'.summon/desktop-projects'/identity
            ledger=(ledger_home/'room.sqlite').as_uri()+'?mode=ro'
    launch(3)
    initial=gui.pid
    launch()
    assert gui.pid==initial
    print('PASS three simultaneous launches and a subsequent activation share one GUI and controller',flush=True)
    if '--guide-scale' in sys.argv:
        assert DEMO and not WIN
        shot('01-scaled')
        click(562,830)
        shot('02-scaled-roles')
        assert '800 + 350 + 120' in read_text(301,996)
        key('Escape')
        assert (home/'.summon/desktop-intro-v1').is_file() and not jobs()
        more('window',1.5)
        click(812,693)
        click(1143,732)
        until(lambda:not alive(core) and not alive(gui))
        print('PASS 150% scale, physical 1704 x 1170, sample, Escape and no task',flush=True)
        sys.exit(0)
    if '--onboarding' in sys.argv:
        assert DEMO and not WIN
        marker=home/'.summon/desktop-intro-v1'
        assert not marker.exists() and not jobs()
        def card_visible():
            # This area of a new, empty chat is otherwise white.
            pixels=sp.check_output(['import','-window',wid,'-crop','416x78+35+449','-depth','8','gray:-'],timeout=8)
            return sum(p<100 for p in pixels)>100
        shot('01-first')
        assert card_visible()
        click(474,465)
        until(marker.is_file)
        assert not card_visible() and not jobs()
        shutdown()
        gui=core=None
        launch()
        assert not card_visible()
        shot('02-return')
        more('about')
        shot('03-about')
        click(433,394)
        assert card_visible()
        print('PASS clean first launch, explicit skip, restart and reopen through About',flush=True)
        # This is our newly created zero-byte marker inside the temporary home.
        assert marker.stat().st_size==0
        marker.unlink()
        click(374,554)
        shot('04-roles')
        request='@Lead 请合计活动预算：800 + 350 + 120'
        assert read_text(213,663)==request and not jobs()
        click(678,244)
        assert card_visible()
        click(459,555)
        click(749,243)
        shot('05-review')
        click(735,740)
        assert request in read_text(350,269)
        shot('06-approval')
        assert not jobs()
        click(734,658)
        assert not jobs()
        shot('07-declined')
        click(662,551)
        click(747,244)
        click(735,740)
        assert request in read_text(350,269)
        approve()
        status(1,'returned')
        shot('08-receipt')
        click(933,424)
        receipt=read_text(355,275)
        assert '1270' in receipt and 'DEMO' in receipt,receipt
        key('Escape')
        click(745,430)
        shot('09-intervene')
        click(458,553)
        shot('10-connect')
        click(687,433)
        shot('11-setup')
        # The current setup wizard opens a real per-project settings form.
        project=home/'示例项目'
        project.mkdir()
        click(359,290)
        paste(str(project))
        click(855,653)
        prompt=read_text(354,270)
        assert str(project) in prompt and '独立的本机项目窗口' in prompt and '不会添加或运行新程序' in prompt,prompt
        click(730,654)
        assert not any(project.iterdir()) and not (home/'.summon/desktop-workspaces').exists()
        key('Escape')
        assert marker.is_file() and len(jobs())==1 and exchange('counts')==[0,0,0]
        close_job()
        print('PASS draft, back/next, explicit refusal, actual demo approval, 1270, CLI settings and completion',flush=True)
        shutdown()
        core=gui=None
        launch()
        shot('12-completed')
        more('about')
        click(430,394)
        x('windowsize',wid,820,432)
        time.sleep(.4)
        assert '820x432' in x('getwindowgeometry',wid)
        shot('13-small')
        click(364,241)
        shot('14-small-example')
        x('windowsize',wid,1136,780)
        time.sleep(.4)
        assert read_text(213,665)==request
        click(1073,33,.6)
        shot('15-stop')
        with sqlite3.connect(ledger,uri=True) as db:
            assert db.execute("""select 1 from records where v like '%"paused":true%'""").fetchone()
        assert len(jobs())==1 and exchange('counts')==[0,0,0]
        key('Escape')
        shutdown()
        print('PASS minimum window, actual STOP during guide, zero external calls',flush=True)
        sys.exit(0)
    key('Escape')
    if MANAGE:
        manage()
        sys.exit(0)
    if '--sessions' in sys.argv:
        shot('00-sessions')
        click(1028,103)
        shot('01-seats')
        click(847,290)
        shot('02-consent')
        assert '发现原生会话' in read_text(352,271)
        approve()
        time.sleep(.75)
        shot('03-list')
        click(847,290)
        shot('04-bind')
        assert '控制此会话' in read_text(352,271)
        approve()
        time.sleep(.45)
        shot('05-bound')
        key('Escape')
        enter('@Lead 优先检查 PINE-FIRST')
        shot('06-steer')
        preview=read_text(352,271)
        assert '实时插话' in preview and '当前回合' in preview,preview
        assert exchange('methods')==[]
        approve()
        status(1,'returned')
        shot('07-steered')
        assert exchange('methods')==['turn/steer']
        close_job()
        enter('@Lead 在原会话继续核对')
        shot('08-continue')
        assert '空闲续聊' in read_text(352,271)
        approve()
        status(2,'returned')
        shot('09-resumed')
        assert exchange('methods')==['turn/steer','turn/start']
        close_job()
        click(1028,103)
        click(874,281,.45)
        shot('10-unbound')
        key('Escape')
        enter('@Lead 解绑后检查')
        assert exchange('methods')==['turn/steer','turn/start'] and len(jobs())==2
        shutdown()
        print('PASS Slint discover, grant, steer, same-session continuation, revoke, no fallback')
        sys.exit(0)
    if '--memory-local' in sys.argv:
        assert not jobs()
        click(192,744)
        shot('01-local')
        click(874,252)
        auth=read_text(355,272)
        assert 'Reading Club' in auth and 'Codex' in auth,auth
        approve()
        click(813,252)
        click(359,246)
        paste('预算')
        key('Return')
        time.sleep(.5)
        click(400,300)
        shot('02-only')
        assert '押金 200' in read_text(360,282)
        # Refresh from the original file in place. No import step.
        memory_doc.write_text(memory_doc.read_text().replace('押金 200','押金 350'))
        click(260,657)
        click(400,300)
        shot('03-new')
        body=read_text(360,282)
        assert '押金 350' in body and '200' not in body,body
        click(355,657)
        click(874,252)
        assert '不自动发送' in read_text(355,272)
        key('Escape')
        key('Escape')
        assert not jobs() and exchange('counts')==[0,0,0]
        shutdown()
        assert not (live_home/'room.sqlite').exists()
        print('PASS --project, grant, original file refresh 200 to 350, revoke, no live ledger or CLI')
        sys.exit(0)
    if '--record-demo' in sys.argv:
        budget_demo()
        sys.exit(0)
    if DEMO:
        shot('00-welcome')
        if tray_host:
            more('window')
            shot('00-window')
            click(530,368)
            tray_restore(initial)
            print('PASS Windows tray click restored hidden GUI, same PID and window',flush=True)
            for turn in range(3):
                key('alt+F4')
                tray_restore(initial)
                print('PASS Windows Alt+F4 and tray restored the same window, cycle',turn+1,flush=True)
        request='@Lead 核对交付清单'
        enter(request)
        preview=read_text(354,273)
        assert 'demo-codex' in preview and request in preview,preview
        approve()
        status(1,'returned')
        click(932,421)
        receipt=read_text(356,253)
        assert '[DEMO codex]' in receipt and request in receipt,receipt
        key('Escape')
        shot('00-demo')
        close_job()
        shutdown()
        assert not (live_home/'room.sqlite').exists() and exchange('counts')==[0,0,0]
        print('PASS default offline demo opens, previews and closes one local echo without touching live settings')
        sys.exit(0)
    assert exchange('add')
    click(1098,104,.8)
    click(268,654,.65)  # Only an explicit refresh adopts the trusted change.
    click(460,253,.65)
    info=read_text(350,260)
    assert 'Paper Crane' in info and 'blue' in info and 'Standard client.cjs' in info,info
    key('Escape')
    click(924,157)
    shot('01-profiles')
    click(477,316,.6)
    assert 'profile blue' in read_text(356,270)
    approve()
    if '--memory' in sys.argv:
        click(192,744)
        shot('01-sources')
        def enable_at(y, label):
            click(872,y)
            auth=read_text(350,270)
            assert label in auth and 'Reading Club' in auth and '不自动发送' in auth,auth
            approve()
            click(813,y)
        def lookup(word,expect,num=1):
            click(355,246)
            key('ctrl+a')
            paste(word)
            key('Return')
            time.sleep(.45)
            shot('02-search-'+str(num))
            click(395,300)
            shot('03-preview-'+str(num))
            body=read_text(360,282)
            assert expect in body,body
        enable_at(252,'Codex')
        lookup('预算','押金 200')
        click(857,657)
        shot('04-choice')
        enter('@Lead 请核对活动预算')
        shot('05-confirm')
        preview=read_text(333,522)
        assert '押金 200' in preview and 'profile blue' in preview,preview
        approve()
        shot('06-result')
        status(1,'returned')
        assert exchange('counts')==[1,0,0]
        with sqlite3.connect(ledger,uri=True) as db:
            assert not db.execute("select 1 from records where v like '%押金%'").fetchone()
        close_job()
        click(192,744)
        click(872,252)
        shot('07-revoked')
        enable_at(393,'Claude')
        lookup('报名','36 人',2)
        click(355,657)
        enable_at(464,'Antigravity')
        lookup('签到','机动名额',3)
        click(355,657)
        key('Escape')
        assert exchange('counts')==[1,0,0]
        shutdown()
        print('PASS native memory, three separate grants, search and preview, one CLI quote, no private body in ledger, revoke')
        sys.exit(0)
    if '--rooms' in sys.argv:
        rooms()
        sys.exit(0)
    if '--quota' in sys.argv:
        request='@Lead 核对本周费用表中的合计'
        enter(request)
        preview=read_text(354,273)
        assert request in preview and 'profile blue' in preview and '仅本次只读文本' in preview,preview
        shot('01-before-weekly')
        weekly(90.1)
        main=wid
        wid=x('search','--sync','--onlyvisible','--name','^Summon Notice$').splitlines()[-1]
        assert int(x('getwindowpid',wid))==gui.pid
        shot('01-private-quota')
        wid=main
        x('windowfocus',wid)
        approve()
        assert not jobs() and exchange('counts')==[0,0,0]
        shot('01-low-weekly')
        click(754,597)
        blocked=read_text(359,253)
        assert '周余量低于停派线' in blocked,blocked
        key('Escape')
        weekly(40)
        print('PASS 9.9% weekly synthetic balance stopped previewed dispatch',flush=True)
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
    more('theme')
    enter('@Lead 这条拒绝')
    rejected=read_text(354,273)
    assert '这条拒绝' in rejected and 'Orbit' in rejected,rejected
    click(739,659)
    assert len(jobs())==1 and exchange('counts')==[1,0,0]
    enter('@Lead 第二次核实')
    assert '第二次核实' in read_text(354,273)
    end_gui(abrupt=True)
    launch()
    click(853,651)
    assert len(jobs())==1 and exchange('counts')==[1,0,0]
    if '--drag' in sys.argv:
        folder=local(data['root'])/'说明材料'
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
    if '--measure' in sys.argv:
        until(lambda:sp.run(['xdotool','search','--onlyvisible','--name','^Summon Notice$'],
                            capture_output=True,timeout=5).returncode==1,9)
        print('PASS receipt notice timer dismissed the window without any user input',flush=True)
    wid=main
    x('windowfocus',wid)
    assert jobs()[-1]['route']==data['b']+'.plus'
    assert exchange('counts')==[1,1,0]
    shot('05-dark')
    print('PASS same host restored one receipt, rebind, reject, disconnect, JSON CLI #2',flush=True)
    click(929,420)
    click(885,654)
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
    shutdown(busy=True)
    shot('06-busy')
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
        measure('foreground',gui=gui,core=core)
        more('window')
        click(530,367)
        until(hidden,6)
        measure('hidden',gui=gui,core=core)
        hidden_pid=gui.pid
        launch()
        assert gui.pid==hidden_pid and exchange('counts')==[2,1,0]
        print('PASS activation after idle restored the hidden GUI without repeating a task',flush=True)
        end_gui()
        measure('detached',core=core)
        launch()
    shutdown()
    print('PASS explicit core exit; real CLI calls 2/1/0; no live accounts',flush=True)
    if '--measure' in sys.argv and not WIN:
        baseline()
except Exception:
    if alive(gui) and OUT:
        sp.run(['import','-window','root',OUT/'failure.png'],timeout=10)
    raise
finally:
    for p in [gui,core]:
        if alive(p):
            p.terminate()
            psutil.wait_procs([p],timeout=2)
    operator.communicate('quit\n',timeout=15)
    if trial:
        try:
            sp.run([env.get('WINESERVER','wineserver'),'-w'],env=env,check=True,timeout=30)
        finally:
            if tray_host:
                tray_host.terminate()
                tray_host.wait(timeout=5)
            trial.cleanup()
