"""Batch G2 browser checks. Needs: python3 with playwright and Chromium, and the dev server running (see scripts/g2-browser-check.sh).
Each PASS line is a result the script actually looked at in the page."""
import json, os, time
from playwright.sync_api import sync_playwright
d = json.load(open(os.environ.get('DEV_OUT', '/tmp/dev-tokens.json'))); base = d['base']; sid = d['sessionId']; tok = d['tokens']['candidate']
fails = []
def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name + (f'  [{extra}]' if extra and not cond else ''))
    if not cond: fails.append(name)
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
    page = b.new_context(viewport={'width': 1280, 'height': 900}, permissions=['camera', 'microphone']).new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)[:200]))
    page.goto(f'{base}/app/g1.html#token={tok}'); time.sleep(1.2)
    page.evaluate("([k,v]) => sessionStorage.setItem(k, v)", [f'g1.live.{sid}', json.dumps(d['liveSession'])])

    # ---- instructions
    page.evaluate(f"location.hash = '#/candidate/session/{sid}/instructions'"); time.sleep(2)
    n = page.locator('section.instruction').count()
    check('instructions: sections shown', n >= 4, str(n))
    for i in range(n):
        sec = page.locator('section.instruction').nth(i)
        sec.scroll_into_view_if_needed(); time.sleep(0.5)
        btn = sec.get_by_role('button', name='I have read this part')
        btn.scroll_into_view_if_needed(); time.sleep(0.3)
        btn.click(); time.sleep(0.6)
    check('instructions: progress full', 'of' in page.locator('#instr-progress').inner_text() and page.locator('#instr-progress').inner_text().startswith(f'{n} of {n}'), page.locator('#instr-progress').inner_text())
    page.get_by_role('button', name='I have read everything').click(); time.sleep(1)
    code = page.locator('.receipt-code').inner_text() if page.locator('.receipt-code').count() else ''
    check('instructions: receipt code', code.startswith('R-'), code)
    # Kiswahili toggle
    page.get_by_role('button', name='Kiswahili').first.click(); time.sleep(1.2)
    check('instructions: Kiswahili text', 'Kaa peke yako' in page.content() or 'Kabla ya kuanza' in page.content())
    page.get_by_role('button', name='English').first.click(); time.sleep(0.8)

    # ---- exam
    page.evaluate(f"location.hash = '#/candidate/session/{sid}/exam'"); time.sleep(2.5)
    ta = page.locator('textarea.q-answer'); ta.click(); ta.fill('The profit margin is 25 percent.'); time.sleep(2.5)
    check('exam: autosave shown', 'saved' in page.locator('.save-panel').inner_text().lower(), page.locator('.save-panel').inner_text())
    page.locator('.q-grid .q-dot').first.wait_for(); time.sleep(0.4)
    check('exam: question 1 marked answered', 'q-answered' in (page.locator('.q-grid .q-dot').first.get_attribute('class') or ''), page.locator('.q-grid .q-dot').first.get_attribute('class'))
    page.get_by_role('button', name='Next').click(); time.sleep(0.6)
    page.get_by_role('button', name='Flag for review').click(); time.sleep(1.0)
    check('exam: question 2 flagged', 'q-flagged' in (page.locator('.q-grid .q-dot').nth(1).get_attribute('class') or ''))
    page.keyboard.press('Alt+ArrowRight'); time.sleep(0.6)
    check('exam: keyboard next', 'Question 3' in page.locator('.q-main').inner_text())
    # ask a question
    page.get_by_role('button', name='Ask a question').click(); time.sleep(0.8)
    page.locator('input[aria-label="What is it about"]').fill('Wording of question 3')
    page.locator('textarea[aria-label="Your question"]').fill('Does net mean after tax?')
    page.get_by_role('button', name='Send').last.click(); time.sleep(1.2)
    # break request
    page.get_by_role('button', name='Break', exact=True).click(); time.sleep(0.8)
    page.locator('input[aria-label="Why you need a break"]').fill('Toilet')
    page.get_by_role('button', name='Ask for a break').click(); time.sleep(1.2)
    check('exam: break requested', 'Waiting for the invigilator' in page.content(), '')
    page.keyboard.press('Escape'); time.sleep(0.5)
    print('DIALOGS', page.locator('[role=dialog]').count(), [t[:40] for t in page.locator('[role=dialog] h2').all_inner_texts()]); page.screenshot(path='/tmp/shots/before_problem.png')
    # problem sheet
    page.get_by_role('button', name='I have a problem').click(); time.sleep(0.8)
    page.locator('.prob-btn').first.click(); time.sleep(0.4)
    check('exam: problem self-help shown', 'Try this first' in page.content())
    page.keyboard.press('Escape'); time.sleep(0.4)

    # ---- review and submit
    page.evaluate(f"location.hash = '#/candidate/session/{sid}/review'"); time.sleep(2.2)
    txt = page.locator('main').inner_text() if page.locator('main').count() else page.content()
    check('review: shows unanswered', 'Not answered' in txt, txt[:200])
    check('review: flagged list', 'Flagged for review' in txt)
    check('review: early finish word', 'FINISH' in txt)
    page.locator('#phrase').fill('FINISH')
    page.get_by_role('button', name='Submit my exam').click(); time.sleep(0.8)
    page.get_by_role('button', name='Yes, submit').click(); time.sleep(9)
    h = page.evaluate('location.hash'); check('submit: reached receipt or submitting', '/receipt' in h or '/submitting' in h or '/done' in h, h)
    time.sleep(3)
    page.screenshot(path='/tmp/shots/after_submit.png')
    print('URL', page.url)
    page.evaluate(f"location.hash = '#/candidate/session/{sid}/receipt'"); time.sleep(2)
    check('receipt: code shown', page.locator('#receipt-code').count() > 0 and page.locator('#receipt-code').inner_text().strip() != '')
    page.screenshot(path='/tmp/shots/receipt.png')
    page.evaluate(f"location.hash = '#/candidate/session/{sid}/done'"); time.sleep(2)
    page.get_by_role('button', name='Very easy').click(); time.sleep(0.8)
    check('done: pulse thanks', 'Thank you' in page.content())
    b.close()
print('page errors:', errs[:5]); print('FAILED:', fails)
