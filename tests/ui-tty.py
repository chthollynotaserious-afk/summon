"""Optional Linux smoke check. Keep the one-use URL off stdout and disk."""
import os
import shutil
from playwright.sync_api import sync_playwright, expect
import time
import tempfile
from urllib.request import urlopen
from urllib.error import URLError
import pexpect

with tempfile.TemporaryDirectory() as home:
    host = pexpect.spawn('node', ['scripts/pi-start.cjs', '--demo'],
        env={**os.environ,'HOME':home,'TERM':'xterm-256color'},
        encoding='utf8',dimensions=(44,150),timeout=10)
    try:
        host.expect('直接输入')
        time.sleep(.5)
        host.send('/summon ui')
        time.sleep(.4)
        host.send('\r')
        host.expect(r'127\.0\.0\.1:(\d+)/#([0-9a-f-]{36})')
        url = 'http://127.0.0.1:' + host.match[1] + '/'
        with urlopen(url,timeout=3) as page:
            assert b'/live.js' in page.read()
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path=shutil.which('chromium'))
            page=browser.new_page()
            page.set_default_timeout(6500)
            try:
                page.goto(url+'#'+host.match[2])
            except Exception:
                raise AssertionError('Pi launch link unavailable') from None
            expect(page.locator('header')).to_contain_text('离线演示')
            page.fill('#in','@codex offline smoke')
            page.press('#in','Enter')
            page.click('#yes')
            expect(page.locator('#tickets')).to_contain_text('已返回',timeout=10000)
            page.click('#tickets button:has-text("详情")')
            expect(page.locator('#chat')).to_contain_text('[DEMO codex] offline smoke')
            host.send('/summon status')
            time.sleep(.35)
            host.send('\r')
            host.expect('demo-codex')
            browser.close()
        host.sendcontrol('c')
        time.sleep(.3)
        host.sendcontrol('c')
        host.expect(pexpect.EOF)
        try:
            urlopen(url,timeout=1)
        except URLError:
            print('PASS Pi TTY /summon ui, Chromium, demo worker, status and shutdown')
        else:
            raise AssertionError('listener survived exit')
    except pexpect.ExceptionPexpect:
        raise AssertionError('Pi UI did not start or exit cleanly') from None
    finally:
        host.close()
