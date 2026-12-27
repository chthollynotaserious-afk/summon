"""Run from repository root with Playwright Python and Chromium."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import shutil,os,tempfile

def theme(page):
    page.emulate_media(color_scheme='light')
    expect(page.locator('html')).to_have_attribute('data-theme','light')
    page.click('#theme')
    expect(page.locator('html')).to_have_attribute('data-theme','dark')
    page.reload()
    expect(page.locator('html')).to_have_attribute('data-theme','dark')
    page.click('#theme')
    expect(page.locator('html')).to_have_attribute('data-theme','light')

def prototype(page,locale):
    from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
    from threading import Thread
    class Handler(SimpleHTTPRequestHandler):
        def log_message(self,*args): pass
    server=ThreadingHTTPServer(("127.0.0.1",0),lambda *args:Handler(*args,directory="ui"))
    Thread(target=server.serve_forever,daemon=True).start()
    url=f"http://127.0.0.1:{server.server_port}/summon.html"
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(url)
    page.set_default_timeout(5000)
    alternate='en' if locale=='zh-CN' else 'zh-CN'
    expect(page.locator('html')).to_have_attribute('lang',locale)
    expect(page.locator('#language')).to_have_value('system')
    page.fill('#in','Draft · 草稿 {0}')
    page.click('[data-demo="deny"]')
    original=page.locator('#confirm pre').text_content()
    page.click('#open')
    page.select_option('#language',alternate)
    expect(page.locator('html')).to_have_attribute('lang',alternate)
    expect(page.locator('#in')).to_have_value('Draft · 草稿 {0}')
    expect(page.locator('#confirm pre')).to_have_text(original)
    assert not page.evaluate('jobs.length')
    page.keyboard.press('Escape')
    page.click('#no')
    page.reload()
    expect(page.locator('html')).to_have_attribute('lang',alternate)
    page.click('#open')
    page.select_option('#language','system')
    page.keyboard.press('Escape')
    expect(page.locator('html')).to_have_attribute('lang',locale)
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
        assert not errors,errors
        print('demo',locale,scenario)
    page.close()
    server.shutdown()
    server.server_close()

import subprocess,json,sys
def live(browser,width,desk=False,context=False,mentions=False,locale='zh-CN',scale=1,language_case=False,cli=False,demo=False):
    user=tempfile.TemporaryDirectory(prefix='summon-browser-test-')
    env=dict(os.environ,HOME=user.name,USERPROFILE=user.name,PI_OFFLINE='1')
    for key in ('SUMMON_PI_CONFIG','SUMMON_PI_CLIENTS','CODEX_HOME','CLAUDE_CONFIG_DIR'):
        env.pop(key,None)
    fixture='tests/fixtures/ui-language.cjs' if cli or demo else 'tests/fixtures/ui-pi.cjs'
    proc=subprocess.Popen(['node',fixture]+(['--demo'] if demo else [])+(['--desk'] if desk else [])+(['--context'] if context else [])+(['--mentions'] if mentions else []),stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,env=env)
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
    page=browser.new_page(viewport=dict(width=width,height=900),locale=locale,device_scale_factor=scale)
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
    initial='zh-CN' if locale.lower().startswith('zh') else 'en'
    def capture(scene):
        folder=os.environ.get('SUMMON_WEB_SHOTS')
        if folder:
            dest=Path(folder)
            dest.mkdir(parents=True,exist_ok=True)
            page.evaluate('document.fonts.ready')
            page.screenshot(path=dest/f'{scene}-{initial}-{width}.png')
    try:
        open_ui()
        if demo:
            en=initial=='en'
            expect(page.locator('header')).to_contain_text('Pi offline demo' if en else 'Pi 离线演示')
            lead=('@Lead Total the event budget: ' if en else '@Lead 请合计活动预算：')+'150 + 320 + 90'
            review=('@Review Check the event budget: ' if en else '@Review 请复核活动预算：')+'150 + 320 + 90 = 560'
            send(lead)
            page.click('#no')
            expect(page.locator('#chat .m:not(.me) .bub')).to_have_count(1)
            assert not jobs()
            for i,(line,role,reply) in enumerate([
                (lead,'codex','Offline sum' if en else '离线算例'),
                (review,'claude','Offline check · Match' if en else '离线复核 · 合计一致')
            ],1):
                send(line)
                expect(page.locator('#confirm > pre')).to_contain_text(line)
                if i==2:capture('demo-review')
                agree()
                task=page.locator('#tickets .task').first
                expect(task).to_contain_text(f'#{i} ·',timeout=14000)
                expect(task).to_contain_text('Ready for review' if en else '等你检查',timeout=14000)
                task.get_by_role('button',name='Details' if en else '详情').click()
                expect(page.locator('#chat')).to_contain_text('[DEMO '+role+'] '+reply)
                assert len(jobs())==i
                assert page.evaluate("i=>resultKind('/summon show '+i,'show')",i)==('lead' if i==1 else 'record')
            assert page.evaluate('state.demo') and all(j['route'].startswith('demo-') and not j.get('accepted') for j in jobs())
            assert not errors,errors
            print('PASS built-in demo',locale,'declined, Lead and Review exact demo receipts')
            return
        if cli:
            def profile():
                return json.loads(read('cli'))
            def switch(mode):
                page.click('#open')
                with page.expect_response(lambda r:r.url.endswith('/language')) as saved:
                    page.select_option('#language',mode)
                assert saved.value.json()=={'mode':mode}
                page.keyboard.press('Escape')
                expect(page.locator('#set')).to_be_hidden()
            first=profile()['first']
            second=profile()['second']
            page.click('#open')
            expect(page.locator('#set')).to_contain_text('Paper Crane')
            expect(page.locator('#set')).to_contain_text('Login unverified')
            expect(page.locator('#set')).to_contain_text('Quota unknown')
            select=page.locator('[data-slot="lead"]')
            select.select_option(first)
            page.locator('#set .row').filter(has=select).get_by_role('button',name='Bind',exact=True).click()
            preview=page.locator('#confirm > pre')
            expect(preview).to_contain_text('profile blue')
            expect(preview).to_contain_text('/summon slot set lead '+first)
            assert '确认绑定' not in preview.text_content()
            agree()
            expect(page.locator('#seats')).to_contain_text('blue')
            assert profile()['bound']==first and profile()['calls']==[0,0]
            payload='@Lead Verify {0} $&\n原话　仅本次只读文本\n材料　仅文本\n群 设置 · 路线 原单'
            send(payload)
            expect(preview).to_contain_text('profile blue')
            original=page.evaluate('question')
            for mode in ['zh-CN','en']:
                switch(mode)
                assert page.evaluate('question')==original
                assert preview.text_content().endswith(payload)
                assert page.locator('#confirm details pre').text_content().endswith(payload)
            page.click('#no')
            expect(page.locator('#confirm')).to_be_hidden()
            assert not profile()['jobs'] and profile()['calls']==[0,0]
            send(payload)
            agree()
            expect(page.locator('#tickets')).to_contain_text('Ready for review',timeout=14000)
            page.click('#open')
            expect(select).to_be_disabled()
            page.keyboard.press('Escape')
            assert profile()['calls']==[1,0]
            page.locator('#tickets').get_by_role('button',name='Close task').click()
            agree()
            expect(page.locator('#tickets')).to_contain_text('Closed without approval')
            for allow in [False,True]:
                send('/summon slot set lead '+second)
                expect(preview).to_contain_text('profile green')
                expect(preview).to_contain_text('stone-v2')
                expect(preview).to_contain_text('json-v1')
                if allow:
                    agree()
                    expect(page.locator('#seats')).to_contain_text('green')
                else:
                    page.click('#no')
                    expect(page.locator('#confirm')).to_be_hidden()
                    assert profile()['bound']==first
                assert profile()['calls']==[1,0]
            send('@Lead __command__')
            expect(preview).to_contain_text('profile green')
            agree()
            task=page.locator('#tickets .task').first
            expect(task).to_contain_text('Ready for review',timeout=14000)
            task.get_by_role('button',name='Details').click()
            raw='/summon clients refresh\n@Lead 和 @Claude 各自检查'
            expect(page.locator('#chat')).to_contain_text(raw)
            switch('zh-CN')
            assert raw in page.locator('#chat').text_content()
            actual=profile()
            assert actual['calls']==[1,1] and len(actual['jobs'])==2 and actual['bound']==second,actual
            assert [j['route'] for j in actual['jobs']]==[second,first]
            assert not errors,errors
            print('PASS real offline CLI · text blue → json-v1 green · two calls, two tasks, approval, raw payload and receipt unchanged')
            return
        if language_case:
            other='en' if initial=='zh-CN' else 'zh-CN'
            assert page.evaluate('devicePixelRatio')==scale
            def check_ui(code):
                expect(page.locator('html')).to_have_attribute('lang',code)
                expect(page.locator('#open')).to_have_text('Settings' if code=='en' else '设置')
                expect(page.locator('#in')).to_have_attribute('aria-label','Message' if code=='en' else '消息')
                expect(page.locator('#yes')).to_have_text('Approve' if code=='en' else '同意')
                expect(page.locator('#stop')).to_be_visible()
                overflows=page.evaluate("""() => [...document.querySelectorAll(
                  'body,header,header button,section,#seats,#quota,#tickets,#set,.language,#f button,#confirm button,#stop'
                )].filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1).map(el=>el.id||el.tagName)""")
                assert not overflows,(width,scale,overflows)
            def change(mode,code,unbound=False):
                page.click('#open')
                selector=page.locator('[data-slot="lead"]')
                if unbound: selector.select_option('B')
                with page.expect_response(lambda r:r.url.endswith('/language')) as saved:
                    page.select_option('#language',mode)
                assert saved.value.json()=={'mode':mode}
                expect(page.locator('#set')).to_be_visible()
                expect(page.locator('#language')).to_have_value(mode)
                if unbound: expect(selector).to_have_value('B')
                check_ui(code)
                page.keyboard.press('Escape')
                expect(page.locator('#set')).to_be_hidden()
            check_ui(initial)
            expect(page.locator('#language')).to_have_value('system')
            if locale=='en-US':
                page.route('**/language',lambda route:route.fulfill(status=403,body=''),times=1)
                page.click('#open')
                page.select_option('#language','zh-CN')
                expect(page.locator('#languageNotice')).to_be_visible()
                page.keyboard.press('Escape')
                assert not jobs() and not calls
                change('system',initial)
            line='@Lead Check GBP formatting for £42.00 using en-GB.'
            draft='草稿 $& {0} · 审核 A · /.config/test'
            page.fill('#in',draft)
            page.dispatch_event('#in','keydown',dict(key='Enter',isComposing=True))
            expect(page.locator('#in')).to_have_value(draft)
            assert not jobs() and not calls
            send(line)
            expect(page.locator('#confirm > pre')).to_contain_text(line)
            expect(page.locator('#confirm > pre')).to_contain_text('A · claude')
            check_ui(initial)
            capture('confirm')
            pre=page.locator('#confirm > pre').text_content()
            question=page.evaluate('question')
            assert pre.endswith(line) and (('原话' in pre)==(initial=='zh-CN'))
            page.click('#confirm summary')
            expect(page.locator('#confirm details pre')).to_contain_text(line)
            page.fill('#in',draft)
            change(other,other,unbound=True)
            assert page.evaluate('question')==question
            assert page.locator('#confirm > pre').text_content()!=pre
            assert page.locator('#confirm > pre').text_content().endswith(line)
            assert page.evaluate('document.querySelector("#confirm details").open')
            expect(page.locator('#confirm > pre')).to_contain_text(line)
            expect(page.locator('#confirm details pre')).to_contain_text(line)
            expect(page.locator('#in')).to_have_value(draft)
            assert not jobs() and not calls
            page.click('#no')
            expect(page.locator('#confirm')).to_be_hidden()
            expect(page.locator('#chat .m:not(.me) .bub')).to_have_count(1)
            assert not jobs() and not calls
            page.goto(read('restart'))
            page.wait_for_selector('#groups button')
            check_ui(other)
            expect(page.locator('#language')).to_have_value(other)
            change('system',initial)
            send(line)
            expect(page.locator('#confirm > pre')).to_have_text(pre)
            agree()
            expect(page.locator('#tickets')).to_contain_text('Ready for review' if initial=='en' else '等你检查')
            assert len(jobs())==1 and calls==['CALL 1 A 1']
            check_ui(initial)
            capture('receipt')
            task=page.locator('#tickets .task')
            task.get_by_role('button',name='Run tests' if initial=='en' else '跑测试').click()
            agree()
            task.get_by_role('button',name='Approve result' if initial=='en' else '确认通过').click()
            agree()
            expect(task).to_contain_text('Accepted' if initial=='en' else '已通过')
            capture('accepted')
            assert jobs()[0]['accepted']
            page.locator('#groups button').last.click()
            room='设置 · {0} · $&'
            page.fill('#gname',room)
            page.click('#gf .pri')
            expect(page.locator('#groups .on')).to_have_text(room)
            send('@Lead 审核 {0}  ·  $& · 仅本次只读文本')
            expect(page.locator('#confirm > pre')).to_contain_text(room)
            expect(page.locator('#confirm > pre')).to_contain_text('审核 {0}  ·  $& · 仅本次只读文本')
            page.click('#no')
            expect(page.locator('#chat .m:not(.me) .bub')).to_have_count(1)
            assert len(jobs())==1 and len(calls)==1
            page.click('#stop')
            expect(page.locator('header')).to_contain_text('New tasks paused' if initial=='en' else '已暂停')
            assert len(jobs())==1 and len(calls)==1 and not errors,(jobs(),calls,errors)
            print('PASS language',locale,initial,width,scale,'approval, draft, IME, decline, restart, verify, accept, STOP',calls)
            return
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
            expect(page.locator('#tickets')).to_contain_text('等你检查')
            assert len(jobs())==2 and calls==['CALL 1 A 1','CALL 2 B 1'],calls
            send('STOP')
            expect(page.locator('header')).to_contain_text('已暂停')
            assert len(jobs())==2 and len(calls)==2 and not errors,(calls,errors)
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
            print('PASS addressing',width,'Desk',desk,i,'blocked, multiline, decline, aliases, STOP',calls)
            return
        if context:
            def text(zh,en):
                return en if locale.startswith('en') else zh
            def library():
                page.get_by_role('button',name=text('本地','Local'),exact=True).click()
                expect(page.locator('.library')).to_contain_text('Antigravity')
            def row(name):
                return page.locator('.library .row').filter(has_text=name)
            for name in ['Codex','Claude Code','Antigravity']:
                library()
                role=name+' · '+text('任务','Tasks')
                row(role).get_by_text(text('启用','Enable')).click()
                preview=page.locator('#confirm > pre')
                expect(preview).to_contain_text(text('仅本次 Pi 会话只读','Read-only for this Pi session'))
                agree()
                library()
                row(role).get_by_text(text('进度','Progress')).click()
                expect(page.locator('.source-view')).to_contain_text(
                    text('已完成','Completed') if name=='Antigravity' else text('回合结束','Turn ended'))
                row(role).get_by_text(text('取消授权','Revoke access')).click()
                expect(page.locator('#chat')).to_contain_text(text('已撤销','Revoked'))
            library()
            memory='Claude Code · '+text('记忆','Memory')
            row(memory).get_by_text(text('启用','Enable')).click()
            agree()
            library()
            row(memory).get_by_text(text('检索','Browse')).click()
            page.fill('.source-view input','英镑')
            def action(zh,en):
                page.locator('.source-view').get_by_role('button',name=text(zh,en),exact=True).click()
            action('搜索','Search')
            expect(page.locator('.source-view .card')).to_have_count(1)
            action('选择片段','Select excerpt')
            page.select_option('.source-view select','lead')
            page.fill('.source-view .card input','核对单位')
            if '--capture' in sys.argv and locale=='zh-CN': page.screenshot(path=f'docs/absorb/local-{width}.png')
            action('预览派发','Review dispatch')
            expect(preview).to_contain_text('使用英镑显示')
            expect(preview).to_contain_text(text('仅向以下收件人发送本条引用','Share this quote only with the recipient below'))
            assert not jobs() and not calls
            agree()
            expect(page.locator('#tickets')).to_contain_text(text('等你检查','Ready for review'))
            assert len(jobs())==1 and calls==['CALL 1 A 1']
            assert not errors,errors
            print('PASS local sources',locale,width,'three progress reads, revoke, search, single quotation')
            return
        if desk:
            send('复杂任务')
            page.click('#yes')
            page.wait_for_selector('#yes')
            expect(page.locator('#confirm > pre')).to_contain_text('lead')
            assert read('swap')=='swapped'
            if page.is_visible('#yes'):
                page.click('#yes')
            expect(page.locator('#chat')).to_contain_text('已变')
            assert len(jobs())==1 and calls==['CALL 1 desk 1']
            assert page.evaluate("resultKind('/summon show 1','show')")=='raw'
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
        page.click('#tickets button:has-text("查看回复")')
        page.click('#tickets button:has-text("跑测试")')
        agree()
        page.click('#tickets button:has-text("确认通过")')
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
        expect(page.locator('#tickets')).to_contain_text('已结束，未通过')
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
        user.cleanup()

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=shutil.which("chromium"))
    for locale in ['zh-CN','en-US']:live(browser,1280,locale=locale,demo=True)
    live(browser,1280,locale='en-US',cli=True)
    for locale,width,scale in [('en-US',1280,1),('zh-CN',1280,1),('fr-FR',390,1.25),('zh-TW',390,1.5)]:
        live(browser,width,locale=locale,scale=scale,language_case=True)
    for desk in [False,True]: live(browser,390 if desk else 1280,desk=desk,mentions=True)
    for width in [1280,390]: live(browser,width,context=True)
    live(browser,390,locale='en-US',context=True)
    live(browser,1280,True)
    for width in [1280,390]: live(browser,width)
    for locale in ['zh-CN','en']:prototype(browser.new_page(locale=locale),locale)
