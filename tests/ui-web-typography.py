"""Capture identical offline group messages on each side of a typography change."""
import os, sys, tempfile, json, shutil, subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
before = '--before' in sys.argv
folder = Path(os.environ['SUMMON_SHOTS'])
folder.mkdir(parents=True, exist_ok=True)

def trial(browser, language, scale, width, height):
    en=language=='en'
    with tempfile.TemporaryDirectory(prefix='summon-type-') as home:
        env={k:v for k,v in os.environ.items() if k in ['PATH','LD_LIBRARY_PATH','LANG','SYSTEMROOT']}
        env.update(HOME=home,USERPROFILE=home,PI_OFFLINE='1')
        cmd=['node','tests/fixtures/rework-ui.cjs','--web','--type']+(['--en'] if en else [])
        with subprocess.Popen(cmd,cwd=root,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True) as proc:
            page=browser.new_page(locale=language,viewport={'width':width,'height':height},device_scale_factor=scale)
            try:
                page.goto(proc.stdout.readline().strip())
                page.wait_for_selector('#groups button')
                def send(text):
                    page.fill('#in',text)
                    page.press('#in','Enter')
                send('hi')
                expect(page.locator('#chat .bub')).to_have_count(2)
                goal='@Work TYPE-TEST  请帮我复核活动的这三项预算，保留 800 + 350 + 120 的计算过程。 Check the numbers in the invoice, including travel, supplies and venue costs.'
                send(goal)
                page.click('#yes')
                expect(page.locator('.receipt')).to_contain_text('Invoice',timeout=8000)
                expect(page.locator('.receipt')).to_contain_text('const total')
                assert 'fixture-multilingual' in page.locator('#seats').text_content()
                draft='@Lead 复核第 2 项：Please check 350 + 120…'
                page.fill('#in',draft)
                page.press('#in','End')
                page.evaluate('document.fonts.ready')
                page.evaluate("document.querySelector('#chat').scrollTop=99999")
                data=page.evaluate("""()=>{
                    const text=document.querySelector('#in'), room=document.querySelector('#chat .receipt').parentElement;
                    const box=n=>n.getBoundingClientRect();
                    return {width:box(room).width,margin:box(room).left-box(text).left,
                      caret:text.selectionEnd===text.value.length,active:document.activeElement===text,
                      clipped:[...document.querySelectorAll('#chat, #f, .bub, .card, pre, .who, .seat small')].filter(
                         n=>n.clientWidth>0&&n.scrollWidth>n.clientWidth+1).map(n=>n.className||n.id)};
                }""")
                page.screenshot(path=folder/f'{language}-{width}-{round(scale*100)}.png')
                print('MEASURE',language,scale,width,json.dumps(data),flush=True)
                assert page.input_value('#in')==draft and data['caret'] and data['active']
                if not before:
                    assert data['width']<=801 and abs(data['margin'])<3 and not data['clipped'],data
                    assert page.locator('#chat code').count()==1
                    assert 'mono' in page.locator('#chat code').evaluate('(el)=>getComputedStyle(el).fontFamily')
                    assert page.locator('#chat .me').last.text_content()==goal
                print('stats',file=proc.stdin,flush=True)
                assert json.loads(proc.stdout.readline())['calls']==['work']
            finally:
                page.close()
                if proc.poll() is None:
                    print('quit',file=proc.stdin,flush=True)
                    proc.stdin.close()
                    proc.wait(timeout=12)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=shutil.which('chromium'))
    try:
        for lang in ['zh-CN','en']:
            for scale in [1,1.25,1.5]:
                for width,height in [(1600,960),(820,740)]:
                    trial(b,lang,scale,width,height)
        print('PASS 12 matched renderer cases')
    finally:
        b.close()
