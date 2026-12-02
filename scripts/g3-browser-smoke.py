"""Batch G3 browser smoke: opens every G3 page as the right role in Chromium and reports page errors, console errors and failed API calls.
Needs: python3 with playwright and Chromium, and scripts/dev-server-g3.js running (see scripts/g3-browser-check.sh)."""
import json, os, sys, time
from playwright.sync_api import sync_playwright

d = json.load(open(os.environ.get('DEV_OUT', '/tmp/dev-tokens-g3.json')))
base, sid, sid3, sidw, inc = d['base'], d['sessionId'], d['sessionId3'], d['sessionIdWaiting'], d['incidentId']
INV = ['/desk', '/desk/board', '/desk/board-popout', '/desk/roster', '/desk/waiting', f'/desk/session/{sid}', f'/desk/session/{sid3}', '/desk/alerts',
       '/desk/snoozed', '/desk/alert-guide', '/desk/interruptions', '/desk/connections', '/desk/help-requests', '/desk/handover', '/desk/wall',
       '/desk/bookmarks', '/desk/mentions', '/desk/cover', '/desk/preferences', f'/desk/incident/{inc}/triage']
SUP = ['/desk/supervisor', '/desk/escalations', '/desk/reassign', '/desk/interventions-review', '/desk/signoff', '/desk/exam-timeline',
       '/desk/cover-plan', '/desk/broadcast', '/desk/scenarios', '/desk/report']
EO = [f'/desk/incident/{inc}/finding']
problems = []

def visit(browser, role, paths, click_tabs=False):
    ctx = browser.new_context(viewport={'width': 1280, 'height': 900})
    page = ctx.new_page()
    cur = {'path': ''}
    page.on('pageerror', lambda e: problems.append((role, cur['path'], 'pageerror', str(e)[:220])))
    page.on('console', lambda m: m.type == 'error' and '429' not in m.text and problems.append((role, cur['path'], 'console', m.text[:220])))
    page.on('response', lambda r: r.status >= 400 and r.status != 429 and problems.append((role, cur['path'], f'HTTP {r.status}', r.url.split('127.0.0.1:4311')[-1][:140])))
    page.goto(f"{base}/app/g1.html#token={d['tokens'][role]}")
    time.sleep(1.5)
    for p in paths:
        cur['path'] = p
        page.evaluate(f"location.hash = '#{p}'")
        time.sleep(2.2)
        text = page.locator('main').inner_text() if page.locator('main').count() else page.content()
        status = 'ok' if len(text.strip()) > 40 else 'EMPTY'
        if status == 'EMPTY': problems.append((role, p, 'empty page', text[:100]))
        print(f'{status:6} {role:10} {p[:60]:60} {len(text):5} chars')
        if click_tabs and '/desk/session/' in p:
            for tab in page.get_by_role('tab').all():
                name = tab.inner_text()
                tab.click(); time.sleep(1.4)
                cur['path'] = f'{p} [{name}]'
                body = page.locator('main').inner_text()
                print(f'       tab {name:24} {len(body):5} chars')
    page.screenshot(path=f'/tmp/shots/g3_{role}.png')
    ctx.close()

with sync_playwright() as pw:
    b = pw.chromium.launch(args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
    visit(b, 'invigilator', INV, click_tabs=True)
    visit(b, 'supervisor', SUP + [f'/desk/session/{sid}'], click_tabs=True)
    time.sleep(12)  # the dev server limits static files per address, so let the allowance refill
    visit(b, 'exam_officer', EO)
    b.close()
print()
for p in problems: print('PROBLEM', p)
print(len(problems), 'problems')
sys.exit(1 if problems else 0)
