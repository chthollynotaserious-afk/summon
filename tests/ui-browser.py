"""Run from repository root with Playwright Python and Chromium."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import shutil

def theme(page):
    page.emulate_media(color_scheme='light')
    expect(page.locator('html')).to_have_attribute('data-theme','light')
    page.click('#theme')
    expect(page.locator('html')).to_have_attribute('data-theme','dark')
    page.reload()
    expect(page.locator('html')).to_have_attribute('data-theme','dark')
    page.click('#theme')
    expect(page.locator('html')).to_have_attribute('data-theme','light')

def prototype(page):
    from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
    from threading import Thread
    class Handler(SimpleHTTPRequestHandler):
        def log_message(self,*args): pass
    server=ThreadingHTTPServer(("127.0.0.1",0),lambda *args:Handler(*args,directory="ui"))
    Thread(target=server.serve_forever,daemon=True).start()
    url=f"http://127.0.0.1:{server.server_port}/summon.html"
    page.goto(url)
    page.set_default_timeout(5000)
    theme(page)
    page.evaluate("send('STOP')")
    stopped = page.evaluate("paused")
    page.reload()
    page.click("#deskSw")
    page.select_option("#fake", "lead")
    page.evaluate("send('复杂任务')")
    page.click("#yes")
    page.click("#open")
    page.select_option('[data-slot="lead"]', 'codex')
    page.locator("#set form button").click()
    if page.is_visible("#yes"):
        page.click("#yes")
    assert (stopped, page.evaluate("jobs.length")) == (True, 0), (stopped, page.evaluate("jobs.map(j=>j.route)"))
    for scenario in ['direct','deny','review','busy','unknown','rework']:
        page.reload()
        page.click(f'[data-demo="{scenario}"]')
        if scenario == "review":
            page.click("#yes")
        if scenario == "deny":
            page.click("#no")
        page.wait_for_function(dict(deny="jobs.length===0",busy="document.querySelector('#set').open",
            unknown="jobs.some(j=>j.state==='unknown')",rework="jobs.length>1 || document.querySelector('#yes').offsetWidth").get(scenario,"jobs.length>0"),timeout=4000)
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        print('demo', scenario)

import subprocess,json,sys
def live(browser,width,desk=False,context=False,mentions=False):
    proc=subprocess.Popen(['node','tests/fixtures/ui-pi.cjs']+(['--desk'] if desk else [])+(['--context'] if context else [])+(['--mentions'] if mentions else []),stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
    calls=[]
    def read(op=''):
        if op:
            proc.stdin.write(op+'\n')
            proc.stdin.flush()
        while True:
            v=proc.stdout.readline().strip()
            assert v
            if v.startswith('CALL '):
                calls.append(v)
            else: return v
    page=browser.new_page(viewport=dict(width=width,height=900))
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_default_timeout(4000)
    def open_ui():
        page.goto(read())
        page.wait_for_selector('#groups button')
    def send(s):
        page.fill('#in',s)
        page.press('#in','Enter')
    def agree():
        page.click('#yes')
        page.wait_for_selector('#confirm',state='hidden')
    def jobs():
        return json.loads(read('jobs'))
    try:
        open_ui()
        if mentions:
            for i,line in enumerate([
                '@Lead 和 @Claude 不要并行，按顺序处理','@Lead 先查，失败才交给 @Claude',
                '只让 @Lead 看，不要发给 @Claude','@Lead 和 @Claude 不要分别执行',
                '请 @Lead、＠Claude 各自检查。\n只是例子，不要执行',
                '~~~js\n@Lead 和 @Claude 各自检查\n~~~',
                'She said: @Codex and @Claude independently check.',
                '/chat @Codex and @Claude do not work independently.',
                '@Codex and @Claude independently review only after approval.',
                '/summon run lead @Claude 不要并行',
                '@Lead 和 @Claude 各自检查，A 先做，B 后做',
                '@Codex and @Claude independently review. Choose just one.',
                '@Lead 和 Claude 各自检查',
                '@Lead 和 @Claude 各自检查，Claude 不用看。',
            ],1):
                send(line)
                expect(page.locator('#chat .m:not(.me) .bub',has_text='分步')).to_have_count(i)
                assert not page.is_visible('#confirm') and not jobs() and not calls,(line,calls)
            page.fill('#in','@Lead 和 @Claude 各自检查')
            page.press('#in','Shift+Enter')
            page.keyboard.insert_text('不要改代码')
            expect(page.locator('#in')).to_have_value('@Lead 和 @Claude 各自检查\n不要改代码')
            page.press('#in','Enter')
            expect(page.locator('#confirm > pre')).to_contain_text('各自独立处理')
            assert '\n不要改代码' in page.locator('#confirm > pre').text_content()
            page.click('#no')
            expect(page.locator('#chat')).to_contain_text('未授权')
            assert not jobs() and not calls
            send('请 @Lead、@Codex 和 ＠Claude 各自检查，不要提交')
            preview=page.locator('#confirm > pre')
            expect(preview).to_contain_text('A · codex')
            expect(preview).to_contain_text('B · claude')
            assert not jobs() and not calls
            agree()
            expect(page.locator('#tickets')).to_contain_text('已返回')
            assert len(jobs())==2 and calls==['CALL 1 A 1','CALL 2 B 1'],calls
            send('STOP')
            expect(page.locator('header')).to_contain_text('已暂停')
            assert len(jobs())==2 and len(calls)==2 and not errors,(calls,errors)
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
            print('PASS addressing',width,'Desk',desk,i,'blocked, multiline, decline, aliases, STOP',calls)
            return
        if context:
            def library():
                page.get_by_role('button',name='本地',exact=True).click()
                expect(page.locator('.library')).to_contain_text('Antigravity')
            def row(name):
                return page.locator('.library .row').filter(has_text=name)
            for name in ['Codex','Claude Code','Antigravity']:
                library()
                row(name+' · 任务').get_by_text('启用').click()
                agree()
                library()
                row(name+' · 任务').get_by_text('进度').click()
                expect(page.locator('.source-view')).to_contain_text('已完成' if name=='Antigravity' else '回合结束')
                row(name+' · 任务').get_by_text('撤权').click()
                expect(page.locator('#chat')).to_contain_text('已撤销')
            library()
            row('Claude Code · 记忆').get_by_text('启用').click()
            agree()
            library()
            row('Claude Code · 记忆').get_by_text('检索').click()
            page.fill('.source-view input','英镑')
            page.click('.source-view button:has-text("搜索")')
            expect(page.locator('.source-view .card')).to_have_count(1)
            page.click('.source-view button:has-text("选择片段")')
            page.select_option('.source-view select','lead')
            page.fill('.source-view .card input','核对单位')
            if '--capture' in sys.argv: page.screenshot(path=f'docs/absorb/local-{width}.png')
            page.click('.source-view button:has-text("预览派发")')
            expect(page.locator('#confirm > pre')).to_contain_text('使用英镑显示')
            assert not jobs() and not calls
            agree()
            expect(page.locator('#tickets')).to_contain_text('已返回')
            assert len(jobs())==1 and calls==['CALL 1 A 1']
            assert not errors,errors
            print('PASS local sources',width,'three progress reads, revoke, search, single quotation')
            return
        if desk:
            send('复杂任务')
            page.click('#yes')
            page.click('#yes')
            page.wait_for_selector('#yes')
            expect(page.locator('#confirm > pre')).to_contain_text('lead')
            assert read('swap')=='swapped'
            if page.is_visible('#yes'):
                page.click('#yes')
            expect(page.locator('#chat')).to_contain_text('已变')
            assert len(jobs())==1 and calls==['CALL 1 desk 1']
            send('STOP')
            expect(page.locator('header')).to_contain_text('已暂停')
            assert len(jobs())==1
            print('PASS Desk stale confirmation and STOP, no Lead call')
            return
        theme(page)
        page.locator('#groups button').last.click()
        page.fill('#gname','交付组')
        page.click('#gf .pri')
        page.wait_for_selector('#groups .on:has-text("交付组")')
        send('请 @Lead 交付货币配置')
        page.click('#no')
        assert not jobs() and not calls
        send('@Lead 断线')
        page.wait_for_selector('#yes')
        page.reload()
        page.wait_for_selector('#groups .on')
        assert not jobs() and not calls
        send('请 @Lead 交付货币配置')
        page.wait_for_selector('#yes')
        if '--capture' in sys.argv: page.screenshot(path=f'docs/absorb/confirm-{width}.png')
        # Two tabs with the same session race the same pending capability.
        other=browser.new_page()
        other.goto(page.url)
        data=page.evaluate('({token,group:state.group,id:question.id})')
        js="""async data=>fetch('/api',{method:'POST',headers:{'Content-Type':'application/json',Authorization:data.token},
          body:JSON.stringify({...data,action:'answer',yes:true})}).then(x=>x.json())"""
        other.evaluate('d=>{window.response=('+js+')(d)}',data)
        out=[page.evaluate(js,data),other.evaluate('window.response')]
        assert sum('result' in x for x in out)==1,out
        page.evaluate('clear();refresh()')
        other.close()
        page.click('#tickets button:has-text("查回执")')
        page.click('#tickets button:has-text("跑测试")')
        agree()
        page.click('#tickets button:has-text("人工通过")')
        agree()
        expect(page.locator('#tickets')).to_contain_text('已通过')
        assert jobs()[0]['accepted'] and calls==['CALL 1 A 1']
        page.click('#open')
        page.select_option('[data-slot="lead"]','B')
        page.locator('#set .row').filter(has_text='lead').first.locator('button').first.click()
        expect(page.locator('#seats')).to_contain_text('· B')
        expect(page.locator('#seats')).to_contain_text('空闲')
        page.goto(read('restart'))
        page.click('#groups button:has-text("交付组")')
        expect(page.locator('#tickets')).to_contain_text('已通过')
        expect(page.locator('#seats')).to_contain_text('· B')
        expect(page.locator('#seats')).to_contain_text('空闲')
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        if '--capture' in sys.argv: page.screenshot(path=f'docs/absorb/accepted-{width}.png')
        page.click('#theme')
        if '--capture' in sys.argv: page.screenshot(path=f'docs/absorb/dark-{width}.png')
        page.click('#theme')
        send('@Lead 延迟 HTML')
        agree()
        page.click('#groups button:has-text("默认群")')
        page.wait_for_timeout(950)
        expect(page.locator('#tickets .task')).to_have_count(0)
        page.click('#groups button:has-text("交付组")')
        page.locator('#tickets button:has-text("详情")').first.click()
        expect(page.locator('#chat')).to_contain_text('<img')
        assert not page.locator('#chat img').count()
        page.locator('#tickets button:has-text("结束任务")').first.click()
        agree()
        expect(page.locator('#tickets')).to_contain_text('结束未通过')
        send('@Lead 失联')
        agree()
        expect(page.locator('#tickets')).to_contain_text('结果不明')
        send('STOP')
        expect(page.locator('header')).to_contain_text('已暂停')
        page.reload()
        page.click('#groups button:has-text("交付组")')
        expect(page.locator('#tickets')).to_contain_text('结果不明')
        assert len(jobs())==3 and calls==['CALL 1 A 1','CALL 2 B 1','CALL 3 B 1']
        assert not errors,errors
        print('PASS browser',width,calls)
    except Exception:
        print('ERROR',errors,page.locator('body').inner_text()[-1100:],file=sys.stderr)
        raise
    finally:
        page.close()
        proc.communicate('quit\n',timeout=4)

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=shutil.which("chromium"))
    for desk in [False,True]: live(browser,390 if desk else 1280,desk=desk,mentions=True)
    for width in [1280,390]: live(browser,width,context=True)
    live(browser,1280,True)
    for width in [1280,390]: live(browser,width)
    prototype(browser.new_page())
