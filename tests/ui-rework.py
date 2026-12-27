"""Cloud-only replay on a private Xvfb screen. No real CLI, account or OS readings."""
import importlib.util
import json
from pathlib import Path
import os
import select
import shutil
import subprocess as sp
import sys
import tempfile
import time

spec = importlib.util.spec_from_file_location("composer", Path(__file__).with_name("ui-composer.py"))
ui = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ui)

def lines(en):
    return (["Can you scan my computer to check RAM usage? At most 2 Work seats.",
             "Yes, that's right", "OK, go ahead", "Has Work started?", "yes", "hi"]
            if en else ["帮我把电脑扫描一下，我想看看内存占比多少，work席位上限2",
                        "是，你的判断没问题", "可以，开始吧", "现在work开工了吗", "是的", "hi"])

def read(p, cmd="stats"):
    if cmd:
        print(cmd, file=p.stdin, flush=True)
    assert select.select([p.stdout], [], [], 9)[0], cmd
    data = p.stdout.readline().strip()
    assert data, (cmd,p.poll())
    return json.loads(data) if cmd else data

def until(p, predicate):
    start=time.monotonic()
    while True:
        state=read(p)
        if predicate(state):
            return state
        assert time.monotonic()-start<9, state
        time.sleep(.08)

def native(p,lang):
    en=lang=='en'
    ui.focus()
    time.sleep(.4)
    def send(value):
        ui.click(120,650)
        ui.key("ctrl+a")
        ui.paste(value)
        ui.key("ctrl+Return")
        time.sleep(.22)
    def wait_question(n):
        until(p,lambda s:sum(x[0]=='question' for x in s['events'])>=n)
        time.sleep(.22)
    def approve():
        ui.click(855,656)
    def snap(name):
        ui.shot(lang+"-"+name)
    def latest(body):
        state=until(p,lambda s:body in (s.get('latest') or {}).get('body',''))
        time.sleep(.28)
        return state
    try:
        chat=lines(en)
        for i,line in enumerate(chat[:3]):
            send(line)
            wait_question(i+1)
            if i==0:
                snap('consent')
            approve()
            until(p,lambda s:len(s['calls'])==i+1)
            if i==0:
                until(p,lambda s:s.get('latest',{}).get('thinking'))
                for frame in range(3):
                    snap(f'waiting-{frame}')
                    time.sleep(.19)
            until(p,lambda s:s['jobs'][0][2]=='returned')
            time.sleep(.35)
        wait_question(4)
        snap('local-permission')
        assert not read(p)['reads']
        approve()
        state=latest('62.5%')
        assert state['reads']==1 and state['calls']==['triage']*3
        snap('reading')
        for line,term in zip(chat[3:],['Work 未启动','没有等待确认','你好']):
            send(line)
            assert latest(term)['calls']==['triage']*3
        snap('progress')
        send('@work DSML-TEST')
        wait_question(5)
        ui.key('Escape')
        time.sleep(.32)
        assert read(p)['calls']==['triage']*3
        assert ui.copied()=='@work DSML-TEST'
        snap('decline')
        send('@work DSML-TEST')
        wait_question(6)
        approve()
        state=latest('工具请求')
        assert state['jobs'][0][2]=='failed'
        snap('failed')
        send('@work TYPE-TEST')
        wait_question(7)
        approve()
        state=latest('Invoice')
        assert state['jobs'][0][2]=='returned' and state['calls']==['triage']*3+['work']*2
        snap('reply')
        read(p,'low')
        time.sleep(.42)
        snap('quota')
        ui.key('ctrl+shift+s')
        until(p,lambda s:s.get('paused'))
        time.sleep(.4)
        snap('stop')
        print('PASS',lang,'native · 3 Desk calls, one local read, 0 query/greeting/decline calls, 1 rejected tool reply, 1 simulated text reply, quota, STOP')
    except BaseException:
        snap('failure')
        raise

def web(p,lang,browser):
    from playwright.sync_api import expect
    en=lang=='en'
    page=browser.new_page(viewport={'width':1320,'height':900},locale=lang)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    def send(value):
        page.fill('#in',value)
        page.press('#in','Enter')
    def snap(name):
        if ui.OUT:
            ui.OUT.mkdir(exist_ok=True,parents=True)
            page.screenshot(path=ui.OUT/f"web-{lang}-{name}.png")
    def approve():
        expect(page.locator('#confirm')).to_be_visible()
        page.click('#yes')
    try:
        page.goto(read(p,None))
        page.wait_for_selector('#groups button')
        chat=lines(en)
        area=page.locator('#chat')
        waiting=page.locator('.thinking')
        for i,line in enumerate(chat[:3]):
            send(line)
            expect(page.locator('#confirm')).to_be_visible()
            expect(waiting).not_to_be_visible()
            approve()
            if i==0:
                expect(waiting).to_be_visible()
                for k in range(3):
                    snap('waiting-'+str(k))
                    page.wait_for_timeout(140)
            until(p,lambda s:len(s['jobs'])==1+i and s['jobs'][0][2]=='returned')
            if i<2:
                expect(waiting).not_to_be_visible()
        expect(page.locator('#confirm > pre')).to_contain_text('available memory' if en else '仅读取本机')
        snap('permission')
        approve()
        expect(area).to_contain_text('62.5%')
        snap('reading')
        for line,phrase in zip(chat[3:],['hasn’t started','Nothing needs','Hi!'] if en else ['Work 未启动','没有等待确认','你好']):
            send(line)
            expect(area).to_contain_text(phrase)
        assert read(p)['calls']==['triage']*3 and read(p)['reads']==1
        snap('progress')
        for word in ['dispatch ·','可以交给','你想查看进度','已记录原单']:
            expect(area).not_to_contain_text(word)
        send('@Work DSML-TEST')
        page.click('#no')
        expect(page.locator('#confirm')).not_to_be_visible()
        assert len(read(p)['calls'])==3
        snap('decline')
        send('@Work DSML-TEST')
        approve()
        expect(area).to_contain_text('asked to run a tool' if en else '工具请求',timeout=10000)
        expect(area).not_to_contain_text('synthetic-path')
        expect(waiting).not_to_be_visible()
        snap('failure-handled')
        send('@Work TYPE-TEST')
        approve()
        expect(area).to_contain_text('Invoice',timeout=10000)
        snap('receipt')
        read(p,'low')
        page.evaluate('refresh()')
        expect(page.locator('#quota')).to_contain_text('7.0%')
        snap('quota')
        page.click('#stop')
        expect(page.locator('header')).to_contain_text('paused' if en else '暂停')
        expect(waiting).not_to_be_visible()
        assert read(p)['calls']==['triage']*3+['work']*2
        assert not errors,errors
        print('PASS',lang,'Pi Web · confirmations, waiting, local status, simulated memory read, decline, failed tool frame, receipt, quota, STOP')
    except BaseException:
        snap('failure')
        raise
    finally:
        page.close()

def run(lang,browser=None):
    with tempfile.TemporaryDirectory(prefix='summon-rw-test-') as home:
        env=ui.environment(home)
        env.update(PI_OFFLINE='1',LC_ALL='en_US.UTF-8' if lang=='en' else 'zh_CN.UTF-8')
        args=['node','tests/fixtures/rework-ui.cjs']+(['--web'] if browser else [])+(['--en'] if lang=='en' else [])
        with sp.Popen(args,env=env,stdin=sp.PIPE,stdout=sp.PIPE,text=True,cwd=ui.ROOT) as proc:
            try:
                if browser:
                    web(proc,lang,browser)
                else:
                    native(proc,lang)
            finally:
                if proc.poll() is None:
                    print('quit',file=proc.stdin,flush=True)
                    proc.stdin.close()
                    proc.wait(timeout=10)

if __name__=='__main__':
    languages=['zh-CN','en']
    if '--web' in sys.argv:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            instance=p.chromium.launch(executable_path=shutil.which('chromium'))
            try:
                for lang in languages:
                    run(lang,instance)
            finally:
                instance.close()
    else:
        for lang in languages:
            run(lang)
