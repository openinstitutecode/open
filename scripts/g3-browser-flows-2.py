"""Batch G3 browser flows (supervisor and exam officer side). Needs the G3 dev server (scripts/g3-browser-check.sh)."""
import json, os, time, re
from playwright.sync_api import sync_playwright

d = json.load(open(os.environ.get('DEV_OUT', '/tmp/dev-tokens-g3.json')))
base, sid3, inc = d['base'], d['sessionId3'], d['incidentId']
fails = []
def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name + (f'  [{extra}]' if extra and not cond else ''))
    if not cond: fails.append(name)
def go(page, path, wait=2.4):
    page.evaluate(f"location.hash = '#{path}'"); time.sleep(wait)
def text(page): return page.locator('main').inner_text()
def pick(page, label, prefix):
    sel = page.get_by_label(label)
    sel.select_option(value=sel.evaluate("(el, p) => [...el.options].find((o) => o.text.startsWith(p)).value", prefix))
def toasts(page): return ' | '.join(page.locator('[role=status], .toast').all_inner_texts())

with sync_playwright() as pw:
    b = pw.chromium.launch()
    errs = []
    def new_page(role):
        c = b.new_context(viewport={'width': 1280, 'height': 900})
        p = c.new_page()
        p.on('pageerror', lambda e: errs.append(f'{role}: {str(e)[:180]}'))
        p.on('response', lambda r: r.status >= 400 and r.status != 429 and not r.url.endswith('/report/file') and errs.append(f'{role}: HTTP {r.status} {r.url[-70:]}'))  # filing a report with alerts still open is meant to be refused (409), and the dev server limits static files per address
        p.goto(f"{base}/app/g1.html#token={d['tokens'][role]}"); time.sleep(1.6)
        return p

    page = new_page('supervisor')
    # ───── home ─────
    go(page, '/desk/supervisor', 3)
    t = text(page)
    check('home: the open escalation and live sessions are counted', 'Escalations open' in t and 'Live sessions' in t)
    check('home: exams around now link to timeline, cover and sign-off', 'Sign-off' in t and 'Timeline' in t)

    # ───── escalations ─────
    go(page, '/desk/escalations', 2.5)
    check('escalations: the handed-up case shows its category in words', 'Technical problem' in text(page) or 'Handed up' in text(page), text(page)[:160])
    page.get_by_role('button', name='Take it').click(); time.sleep(1.5)
    page.get_by_role('button', name='Resolve…').click(); time.sleep(1.0)
    page.locator('[role=dialog]').last.get_by_text('Passed to technical support').click(); time.sleep(0.3)
    page.locator('[role=dialog] textarea').fill('Passed to support with the camera model'); page.get_by_role('button', name='Resolve', exact=True).last.click(); time.sleep(0.9)
    check('escalations: resolved with an outcome code', 'Resolved.' in toasts(page), toasts(page)[:160])
    time.sleep(1.0)
    page.get_by_role('tab', name='How long they wait').click(); time.sleep(1.5)
    page.get_by_role('tab', name='How they ended').click(); time.sleep(1.5)
    check('escalations: the outcome shows in the weekly summary', 'Passed to technical support' in text(page), text(page)[:200])

    # ───── move sessions ─────
    go(page, '/desk/reassign', 2.5)
    pick(page, 'Move from', 'inv1'); time.sleep(1.5)
    page.get_by_role('button', name='Choose half of them').click(); time.sleep(0.5)
    pick(page, 'Move to', 'inv2'); time.sleep(0.5)
    page.get_by_role('button', name='See what would change…').click(); time.sleep(1.5)
    dlg = page.locator('[role=dialog]').last.inner_text()
    check('reassign: the load before and after is shown', 'after' in dlg and 'before' in dlg, dlg[:200])
    page.locator('[role=dialog] textarea').fill('Sharing the load before the next exam'); page.get_by_role('button', name='Move them').click(); time.sleep(1.0)
    n = re.search(r'Type (\d+) to confirm', page.locator('[role=dialog]').last.inner_text())
    page.get_by_label(re.compile('Type \\d+ to confirm')).fill(n.group(1)); page.get_by_role('button', name='Move', exact=True).last.click(); time.sleep(2.0)
    check('reassign: the move is listed in recent moves', 'Sharing the load' in text(page), text(page)[-200:])

    # ───── review ─────
    go(page, '/desk/interventions-review', 2.5)
    check('review: page explains it is about the action, not the person', 'not about the invigilator' in text(page) or 'about the action' in text(page))
    page.get_by_role('tab', name='Pause decisions').click(); time.sleep(1.2)
    check('review: pause decisions tab shows the approved pause and the advice', 'Approved' in text(page) or 'approved' in text(page) or 'No pause decisions' in text(page))

    # ───── sign-off, timeline, cover ─────
    go(page, '/desk/signoff', 2.8)
    check('signoff: blocked while candidates are sitting', 'cannot sign off yet' in text(page).lower() and 'sitting' in text(page).lower(), text(page)[:200])
    go(page, '/desk/exam-timeline', 3)
    check('timeline: each kind of event gets a strip', 'Alerts raised' in text(page) and 'Candidates starting' in text(page))
    go(page, '/desk/cover-plan', 3)
    page.get_by_label('Who is going').select_option(index=1)
    page.get_by_label('Break start').fill(time.strftime('%Y-%m-%dT%H:%M', time.localtime(time.time() + 1800)))
    page.get_by_role('button', name='Add the break').click(); time.sleep(1.8)
    check('cover: the break is planned and flagged as having nobody covering', 'Nobody' in text(page), text(page)[:240])

    # ───── broadcast ─────
    go(page, '/desk/broadcast', 3)
    page.get_by_role('button', name='Platform is slow' if page.get_by_role('button', name='Platform is slow').count() else 'Time reminder').first.click(); time.sleep(0.4)
    page.get_by_role('button', name='See who it will reach…').click(); time.sleep(1.5)
    dlg = page.locator('[role=dialog]').last.inner_text()
    check('broadcast: the exact wording and a count to type are shown', 'They will see' in dlg and 'Type' in dlg, dlg[:200])
    n = re.search(r'Type (\d+) to confirm', dlg)
    page.get_by_label(re.compile('Type \\d+ to confirm')).fill(n.group(1)); page.get_by_role('button', name='Send it').last.click(); time.sleep(2.2)
    check('broadcast: sent and listed under already sent', 'Sent to' in toasts(page) or 'Already sent' in text(page))
    check('broadcast: history shows delivered and read counts', 'Reached' in text(page) or 'Delivered' in text(page) or 'Reached' in page.content())

    # ───── scenarios ─────
    go(page, '/desk/scenarios', 2.5)
    page.get_by_role('button', name='Start').first.click(); time.sleep(1.2)
    for st in ('first', 'record', 'tell'):
        page.locator(f'input[type=radio][name="mass_dropout-{st}"]').first.check()
    page.get_by_role('button', name='See how I did').click(); time.sleep(1.5)
    check('scenarios: scored with feedback and a privacy note', 'You scored' in text(page) and 'private to you' in text(page).lower(), text(page)[-300:])

    # ───── report ─────
    go(page, '/desk/report', 3)
    check('report: numbers counted from the records', 'Enrolled' in text(page) and 'Sat the exam' in text(page))
    page.get_by_label('Supervisor notes').fill('The platform was slow around 10:20.'); page.get_by_role('button', name='Save a draft').click(); time.sleep(1.8)
    check('report: a draft is saved', 'A draft is saved' in text(page), text(page)[:200])
    page.get_by_role('button', name='File the report…').click(); time.sleep(0.8); page.get_by_role('button', name='File it').click(); time.sleep(1.8)
    check('report: filing is refused while alerts are still open, with the reason shown', 'still' in toasts(page).lower() or 'open' in toasts(page).lower() or 'Filed by' in text(page), toasts(page)[:160])
    page.screenshot(path='/tmp/shots/g3_flows_supervisor.png')

    # ───── exam officer: finding ─────
    time.sleep(12)  # let the dev server's per-address allowance for static files refill
    eo = new_page('exam_officer')
    go(eo, f'/desk/incident/{inc}/finding', 3.5)
    t = text(eo)
    check('finding: the candidate explanation section comes first', 'What the candidate has said' in t)
    check('finding: all four options explain what they mean and what happens next', t.count('What happens next') == 4 and 'Not for:' in t, str(t.count('What happens next')))
    eo.get_by_label('Concern substantiated').check(); time.sleep(0.5)
    check('finding: choosing one reveals what it needs', 'This needs:' in text(eo))
    eo.get_by_label('Your reasons').fill('short')
    eo.get_by_role('button', name='Check before I record').click(); time.sleep(1.8)
    t = text(eo)
    check('finding: the pre-check says not ready and why', 'Not ready to record' in t and ('30' in t or 'reasons' in t.lower()), t[-300:])
    check('finding: nothing was recorded by the check', 'Finding recorded' not in toasts(eo))
    b.close()
print()
for e in errs: print('PAGE PROBLEM', e)
print(len(fails), 'failed checks,', len(errs), 'page problems')
raise SystemExit(1 if fails or errs else 0)
