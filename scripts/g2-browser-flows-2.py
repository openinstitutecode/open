"""Batch G2 browser checks. Needs: python3 with playwright and Chromium, and the dev server running (see scripts/g2-browser-check.sh).
Each PASS line is a result the script actually looked at in the page."""
import json, os, time
from playwright.sync_api import sync_playwright
d = json.load(open(os.environ.get('DEV_OUT', '/tmp/dev-tokens.json'))); base = d['base']; sid = d['sessionId']; tok = d['tokens']['candidate']
res = {}
def check(name, cond, extra=''):
    res[name] = bool(cond); print(('PASS ' if cond else 'FAIL ') + name + (f'  [{extra}]' if extra and not cond else ''))
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, permissions=['camera', 'microphone'], accept_downloads=True)
    page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)[:200]))
    page.goto(f'{base}/app/g1.html#token={tok}'); time.sleep(1.2)
    page.evaluate("([k,v]) => sessionStorage.setItem(k, v)", [f'g1.live.{sid}', json.dumps(d['liveSession'])])

    # offline queue
    page.evaluate(f"location.hash = '#/candidate/session/{sid}/exam'"); time.sleep(2.5)
    ctx.set_offline(True); time.sleep(0.5)
    page.evaluate("window.dispatchEvent(new Event('offline'))")
    ta = page.locator('textarea.q-answer'); ta.click(); ta.fill('Written while offline'); time.sleep(2.5)
    txt = page.locator('.save-panel').inner_text()
    check('offline: queue message with count', 'kept on this computer' in txt or 'waiting' in txt.lower(), txt)
    ctx.set_offline(False); page.evaluate("window.dispatchEvent(new Event('online'))"); time.sleep(4)
    txt2 = page.locator('.save-panel').inner_text()
    check('offline: saved after reconnect', 'All saved' in txt2, txt2)
    # extra time display
    page.evaluate(f"location.hash = '#/candidate/session/{sid}/exam'"); time.sleep(0.2)

    # practice: Kiswahili + extra time
    page.evaluate("location.hash = '#/candidate/practice'"); time.sleep(1.5)
    page.get_by_role('button', name='Kiswahili').first.click(); time.sleep(0.8)
    page.locator('select[aria-label="Extra time simulation"]').select_option('100'); time.sleep(0.6)
    check('practice: extra-time text', '10 min' in page.locator('main').inner_text() or '10 h' in page.locator('main').inner_text(), page.locator('main').inner_text()[:300])
    page.get_by_role('button', name='Anza mazoezi').click(); time.sleep(0.8)
    check('practice: Kiswahili question', 'Swali 1' in page.content() and 'Duka linanunua' in page.content())
    page.get_by_label('25%').check(); page.get_by_role('button', name='Mbele').click(); time.sleep(0.4)
    check('practice: moves to question 2', 'Swali 2' in page.content())

    # FAQ
    page.evaluate("location.hash = '#/candidate/faq'"); time.sleep(1.2)
    page.locator('#faq-q').fill('camera black'); time.sleep(1.2)
    check('faq: finds camera answer', 'camera picture is black' in page.content().lower())

    # contact preferences
    page.evaluate("location.hash = '#/candidate/contact-preferences'"); time.sleep(1.5)
    page.get_by_label('Email', exact=True).first.check() if page.get_by_label('Email', exact=True).count() else None
    page.locator('#cp-email').fill('amina@example.com'); page.get_by_role('button', name='Save').click(); time.sleep(1.2)
    check('contact prefs: saved toast', 'Saved' in page.content())
    # trusted person
    page.evaluate("location.hash = '#/candidate/emergency-contact'"); time.sleep(1.5)
    page.locator('#tp-name').fill('Wanjiru Kamau'); page.locator('#tp-rel').fill('Sister'); page.locator('#tp-phone').fill('+254 712 345 678')
    page.locator('#tp-c').check(); page.get_by_role('button', name='Save').click(); time.sleep(1.4)
    check('trusted person: saved', page.locator('#tp-name').input_value() == 'Wanjiru Kamau' and 'Remove them' in page.content())
    # data download
    page.evaluate("location.hash = '#/candidate/privacy/download'"); time.sleep(1.5)
    with page.expect_download(timeout=15000) as dl: page.get_by_role('button', name='Download my data').click()
    fn = dl.value.suggested_filename; check('download: json file', fn.endswith('.json'), fn)
    body = open(dl.value.path()).read(); check('download: contains my data', '"subject": "S1"' in body and 'Wanjiru' in body)
    # privacy request
    page.evaluate("location.hash = '#/candidate/privacy/request'"); time.sleep(1.3)
    page.locator('#req-access').fill('Everything recorded during my exam last week.'); page.get_by_role('button', name='Send request').click(); time.sleep(1.5)
    check('privacy request: listed', 'Your requests' in page.content())
    # tour
    page.evaluate("location.hash = '#/candidate/tour'"); time.sleep(1.2)
    page.get_by_role('button', name='Next').click(); time.sleep(0.5)
    check('tour: step 2', '2. Getting ready' in page.content())
    b.close()
print('page errors:', errs[:4]); print('FAILED:', [k for k, v in res.items() if not v])
