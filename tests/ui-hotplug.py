"""One real Pi TTY, one Chromium, two external programs. No live credentials."""
import json
import os
import re
import shutil
import subprocess
import sys
import time

import pexpect
from playwright.sync_api import sync_playwright, expect

operator = subprocess.Popen(['node','tests/fixtures/cli-catalog.cjs'],
    stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
def exchange(op=''):
    if op:
        operator.stdin.write(op+'\n')
        operator.stdin.flush()
    return json.loads(operator.stdout.readline())

data=exchange()
a,b=data['a'],data['b']
env={**os.environ,**data['env'],'HOME':data['root'],'USERPROFILE':data['root'],'TERM':'xterm-256color'}
for key in ('SUMMON_PI_CONTEXT','SUMMON_PI_LEVELS','SUMMON_PI_SUITE','SUMMON_PI_TRIAGE'):
    env.pop(key,None)
tty=pexpect.spawn('node',['scripts/pi-start.cjs'],env=env,encoding='utf8',dimensions=(115,190),timeout=16)
pid=tty.pid
stage='Pi launch'
def wait(pattern):
    try:
        tty.expect(pattern)
    except (pexpect.TIMEOUT,pexpect.EOF):
        tail=re.sub(r'\x1b\[[\d;?]*[A-Za-z]','',tty.before)
        tail=re.sub(r'[0-9a-f-]{18,}','…',tail)
        raise AssertionError((stage,pattern,tail[-350:])) from None
def enter(s):
    tty.send(s)
    time.sleep(.24)
    tty.send('\r')
def agree_tty(s):
    enter(s)
    wait('人工确认')
    wait('Yes')
    tty.send('\r')
    time.sleep(.45)

try:
    wait('直接输入')
    time.sleep(.4)
    enter('/summon ui')
    wait(r'127\.0\.0\.1:(\d+)/#([0-9a-f-]{36})')
    url='http://127.0.0.1:'+tty.match[1]+'/#'+tty.match[2]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=shutil.which("chromium"))
        page=browser.new_page(locale='zh-CN',viewport={'width':1280,'height':900})
        page.set_default_timeout(8500)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        try:
            page.goto(url)
        except Exception:
            raise AssertionError('private Pi link unavailable') from None
        def agree():
            page.click('#yes')
            page.wait_for_selector('#confirm',state='hidden')
        def send(s):
            page.fill('#in',s)
            page.press('#in','Enter')
        page.wait_for_selector('#groups .on')
        assert page.evaluate('state.clients.items.length')==0
        stage='install from outside, refresh from Pi'
        assert exchange('add')
        enter('/summon clients refresh')
        wait('Paper Crane')
        expect(page.locator('.pools .card')).to_have_count(4)
        assert exchange('counts')==[0,0,0]
        page.click('#open')
        expect(page.locator('.client')).to_have_count(4)
        page.select_option('[data-slot="lead"]',a+'.entry')
        page.locator('#set .row').filter(has_text='lead').first.get_by_text('绑定').click()
        expect(page.locator('#confirm > pre')).to_contain_text('profile blue')
        agree()
        expect(page.locator('#seats')).to_contain_text(a+'.entry')
        stage='reject, unsafe request, then approve the plain CLI'
        send('@'+a+' 和 @'+b+' 不要分别处理')
        expect(page.locator('#chat')).to_contain_text('未派发')
        send('@Lead 简单检查')
        page.click('#no')
        expect(page.locator('#chat')).to_contain_text('未授权')
        assert exchange('counts')==[0,0,0]
        send('@'+a+' 核对报告 __hold__')
        expect(page.locator('#confirm > pre')).to_contain_text('profile blue')
        agree()
        expect(page.locator('#seats button',has_text='更换绑定')).to_be_disabled()
        expect(page.locator('#tickets')).to_contain_text('等你检查')
        assert exchange('counts')==[1,0,0]
        expect(page.locator('#seats button',has_text='更换绑定')).to_be_disabled()
        page.click('#tickets button:has-text("详情")')
        expect(page.locator('#chat')).to_contain_text('plain blue')
        page.click('#tickets button:has-text("结束任务")')
        agree()
        expect(page.locator('#seats button',has_text='更换绑定')).to_be_enabled()
        print('PASS Pi started empty, installed 3 profiles on 2 programs, UI preview/deny/dispatch/receipt/close',flush=True)
        stage='terminal rebind'
        agree_tty('/summon slot set lead '+b+'.plus')
        expect(page.locator('#seats')).to_contain_text('stone-v2')
        stage='terminal dispatch'
        agree_tty('@'+b+' confirm the envelope')
        expect(page.locator('#tickets .task')).to_have_count(2)
        expect(page.locator('#tickets .task').first).to_contain_text('等你检查')
        page.locator('#tickets .task').first.get_by_text('详情').click()
        expect(page.locator('#chat')).to_contain_text('json green stone-v2')
        assert exchange('counts')==[1,1,0]
        stage='settle and remove'
        agree_tty('/summon close 2')
        expect(page.locator('#seats button',has_text='更换绑定')).to_be_enabled()
        page.click('#seats button:has-text("更换绑定")')
        if '--capture' in sys.argv:
            page.screenshot(path='docs/absorb/cli-profile.png')
        page.locator('#set .row').filter(has_text='lead').first.get_by_text('移除').click()
        expect(page.locator('#seats .seat')).to_have_count(0)
        assert exchange('empty')
        page.click('#open')
        page.click('#set button:has-text("刷新 CLI")')
        expect(page.locator('.pools .card')).to_have_count(0)
        expect(page.locator('.client')).to_have_count(0)
        assert tty.isalive() and tty.pid==pid and exchange('counts')==[1,1,0]
        assert not errors,errors
        print('PASS same Pi TTY rebind, approval, JSON receipt, close and UI unload, calls 1/1/0',flush=True)
        browser.close()
finally:
    if tty.isalive():
        tty.sendcontrol('c')
        time.sleep(.3)
        tty.sendcontrol('c')
        try:
            tty.expect(pexpect.EOF,timeout=5)
        except pexpect.TIMEOUT:
            tty.close(force=True)
    operator.communicate('quit\n',timeout=5)
