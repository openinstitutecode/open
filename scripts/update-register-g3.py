#!/usr/bin/env python3
"""Batch G3: writes docs/G3-REGISTER.json and docs/G3-REGISTER.md and updates the G3 rows of docs/MEASUR-Frontend-Register.md and .xlsx.
A row is only 'Verified' when scripts/g3-browser-flows*.py click through it and check the result. Rows FE-DSK-270 to 272 were added in G3."""
import json, re, pathlib, collections
import openpyxl
root = pathlib.Path(__file__).resolve().parent.parent
md_path, xlsx_path = root / 'docs/MEASUR-Frontend-Register.md', root / 'docs/MEASUR-Frontend-Register.xlsx'
B, V, U = 'Built', 'Verified', 'Built, untestable here'
ICON = {B: '🟩 Built', V: '🟦 Verified', U: '⬛ Built, untestable here'}
LOADED = 'Loaded in Chromium with seeded data, no errors; API tested'
SVC = lambda n: f'PRO-G3-DSK-{n}'
# code -> (status, how it was checked, honest note, frontend file, back end)
R = {
 201: (V, 'Browser: changed tile size, root attribute followed; settings page loads; API test saves per person', 'Tile layout on a real wall display was not judged.', 'g3-board.js, g3-queues.js', SVC(201) + '; /v1/g3/desk/prefs'),
 202: (V, 'Browser: filtered to red, searched by name, cleared; API test', 'Filtering is on the server over the tiles this person may see.', 'g3-board.js', SVC(202) + '; /v1/g3/desk/board'),
 203: (B, LOADED + '; API test orders three ways', 'Order choice was not clicked in the browser.', 'g3-board.js', SVC(202) + '; /v1/g3/desk/board'),
 204: (V, 'Browser: ArrowRight moved focus to the next tile', 'Screen-reader reading of the tiles was not tried.', 'g3-kit.js, g3-board.js', 'none (runs in the browser)'),
 205: (V, 'Browser: saved a view and the button named it; API test: limits, default, privacy', 'Applying a saved view by menu was not clicked.', 'g3-board.js, g3-queues.js', SVC(205) + '; /v1/g3/desk/views'),
 206: (U, 'Browser: the new red tile banner appeared; API test: once per red, again after it calms', 'The sound (Web Audio) and the flash were not heard or seen by a person.', 'g3-kit.js, g3-board.js', SVC(206) + '; /v1/g3/desk/attention'),
 208: (B, LOADED, 'Counts all enrolled candidates; names only for sessions the person can see.', 'g3-roster.js', SVC(208)),
 209: (B, LOADED + '; API test: grace, waiting too long, window arithmetic', 'Recording a call outcome was not clicked.', 'g3-roster.js', SVC(209)),
 210: (V, 'Browser: ticked a ready candidate, typed the count, gave a reason, group admitted; held candidates never admitted (API test)', 'A bulk admit of many people was not tried.', 'g3-roster.js', SVC(210)),
 211: (V, 'Browser: drawer listed every check in words; API test', 'Required checks follow the waiting-room rules for the exam.', 'g3-roster.js', SVC(211)),
 212: (V, 'Browser: all four cards present', 'Layout on a phone was not judged.', 'g3-session.js', SVC(212)),
 213: (V, 'Browser: filtered the timeline to alerts and back; API test: jump, severity, search', 'Typing a jump time was not exercised.', 'g3-session.js', SVC(213)),
 214: (V, 'Browser: risk in words shown with "does not mean" and no numbers; API test', 'Wording was written by the developers, not by the College.', 'g3-session.js', SVC(214)),
 215: (B, LOADED, 'Clock, tamper and upload each get a state and a sentence.', 'g3-session.js', SVC(215)),
 216: (B, LOADED + '; API test: reason required, hourly limit, trail', 'The seeded session has no evidence, so opening was not clicked.', 'g3-session.js', SVC(216)),
 217: (U, LOADED + '; API test: policy, time box, limit', 'The live video feed was not watched; it needs the media service and a real candidate.', 'g3-session.js', SVC(217)),
 218: (U, LOADED + '; API test', 'The live second-camera feed was not watched; it needs a real phone.', 'g3-session.js', SVC(217)),
 219: (V, 'Browser: previewed exact text with recent count, sent; API test refuses accusing wording', 'Templates are English only.', 'g3-session-act.js', SVC(219)),
 220: (V, 'Browser: history showed "Not seen yet"; API test', '"Seen" means the page reported it, not proof of reading.', 'g3-session-act.js', SVC(220)),
 221: (V, 'Browser: marked a moment with a tag and it was listed; API test', None, 'g3-session-act.js', SVC(221)),
 222: (B, LOADED + '; API test: tag, search, mine filters', 'CSV download was not clicked.', 'g3-queues.js', SVC(222)),
 223: (V, 'Browser: filled a template and saved the note; API test: mentions, private notes, unknown names', 'An @mention was not typed in the browser.', 'g3-session-act.js, g3-queues.js', SVC(223)),
 224: (V, 'Browser: ticked, unticked with a reason, history showed it; API test', None, 'g3-session-act.js', SVC(224)),
 225: (V, 'Browser: guide showed the candidate\'s words and advice, approved; API test', 'Declining with a quick reason was not clicked.', 'g3-session-act.js', SVC(225)),
 226: (V, 'Browser: preview showed time credit and new end time, resumed; API test', None, 'g3-session-act.js', SVC(226)),
 227: (V, 'Browser: chose a category, handed up; API test', None, 'g3-session-act.js', SVC(227)),
 228: (V, 'Browser: chose moments, drafted, opened the incident; API test', None, 'g3-session-act.js', SVC(228)),
 229: (V, 'Browser: landed on the triage page with a suggested route', None, 'g3-alerts.js', SVC(229)),
 230: (V, 'Browser: detail drawer showed what it may and may not mean; API test', 'Dismissing a high alert with a note was only API tested.', 'g3-alerts.js', SVC(230)),
 231: (B, LOADED, 'Grouping by kind and one list were not clicked.', 'g3-alerts.js', SVC(231)),
 232: (V, 'Browser: default duration chosen, snoozed with a reason, listed under snoozed; API test: caps', None, 'g3-alerts.js', SVC(232)),
 234: (B, LOADED + '; API test: open and close together', 'The group form was not clicked.', 'g3-queues.js', SVC(234)),
 236: (B, LOADED, 'Strip drawn from seeded events only.', 'g3-queues.js', SVC(236)),
 238: (B, LOADED + '; API test: suggestions, edited counted, calm wording', 'Kiswahili answers have not been reviewed by a translator.', 'g3-queues.js', SVC(238)),
 242: (B, LOADED + '; API test: compose, read, accept', 'Composing a handover was not clicked.', 'g3-queues.js', SVC(242)),
 245: (B, LOADED, 'Wording written by the developers.', 'g3-alerts.js', SVC(245)),
 246: (V, 'Browser: the pop-out window opened and showed the board without the menu', None, 'g3-board.js', 'none (runs in the browser)'),
 247: (U, 'Button present; full screen was not entered (headless browser)', 'Entering and leaving full screen needs a real window.', 'g3-board.js', 'none (runs in the browser)'),
 249: (U, LOADED + '; API test: budget and per-tile overrides', 'Real video quality and the measured connection were not checked.', 'g3-queues.js', SVC(249)),
 252: (V, 'Browser: counts and links shown; API test', None, 'g3-supervisor.js', SVC(252)),
 254: (V, 'Browser: took it, resolved with an outcome, summary showed it; API test', None, 'g3-supervisor.js', SVC(254)),
 255: (B, LOADED + '; API test: breaches', 'Waiting-time targets are defaults set by the developers.', 'g3-supervisor.js', SVC(255)),
 257: (V, 'Browser: chose half, previewed load, typed the count, moved; API test', 'The two people are not told by the system.', 'g3-supervisor.js', SVC(257)),
 260: (B, LOADED + '; API test: suggestions, review once, not your own', 'Recording a view was not clicked.', 'g3-supervisor.js', SVC(260)),
 261: (V, 'Browser: all four options listed meaning, next step and what they are not for', 'Text written by the developers, not a policy document.', 'g3-examday.js', SVC(261)),
 262: (V, 'Browser: pre-check said not ready and why; API test', 'Recording a finding was not clicked.', 'g3-examday.js', SVC(262)),
 263: (V, 'Browser: explanation section shown before the options', None, 'g3-examday.js', SVC(263)),
 264: (V, 'Browser: sign-off blocked while candidates sit; API test: waivers', 'Signing was only API tested.', 'g3-examday.js', SVC(264)),
 265: (B, LOADED, None, 'g3-examday.js', SVC(265)),
 266: (V, 'Browser: planned a break and it was flagged as having nobody covering; API test: conflicts', None, 'g3-examday.js, g3-queues.js', SVC(266)),
 267: (V, 'Browser: previewed, typed the count, sent; API test', 'Candidates see it by polling, not push.', 'g3-examday.js', SVC(267)),
 268: (V, 'Browser: played a scenario and saw scored feedback', 'Scenarios have not been reviewed by an experienced supervisor.', 'g3-examday.js', SVC(268)),
 269: (V, 'Browser: saved a draft; filing refused while alerts were open; API test', 'Text download was only API tested.', 'g3-examday.js', SVC(269)),
 270: (B, LOADED + '; API test: pin, limit, private, dropped when the session ends', 'The pin button was not clicked.', 'g3-session-extras.js, g3-board.js', SVC(270)),
 271: (B, LOADED + '; API test: private reason never returned', 'Wording written by the developers.', 'g3-session-extras.js', SVC(271)),
 272: (B, LOADED + '; API test: only low alerts, stale count refused', 'The button was not clicked.', 'g3-alerts.js', SVC(272)),
}
EXTRA = {270: ('Invigilator', 'Keep an eye on a session (pin to the top of my board)', '#/desk/session/:sid'), 271: ('Invigilator', "The candidate's arrangements in plain words, without the private reason", '#/desk/session/:sid'), 272: ('Invigilator', 'Mark a group of low alerts as seen together', '#/desk/alerts')}
md = md_path.read_text(); lines = md.splitlines(); rows = []
for line in lines:
    m = re.match(r'\| \[(.)\] \| (FE-DSK-(\d+)) \| (\w+) \| (.*?) \| `(.*?)` \| (.*?) \|(.*)\|$', line)
    if m and 201 <= int(m.group(3)) <= 269: rows.append(dict(n=int(m.group(3)), code=m.group(2), role=m.group(4), title=m.group(5), route=m.group(6), planned=('Built' in m.group(7))))
done_g1 = {r['n'] for r in rows if r['planned']}
for n, (role, title, route) in EXTRA.items(): rows.append(dict(n=n, code=f'FE-DSK-{n}', role=role, title=title, route=route, planned=False))
out = []
for r in sorted(rows, key=lambda x: x['n']):
    if r['n'] in done_g1 or r['n'] not in R: out.append({**r, 'status': 'Built (G1)', 'checked': 'Delivered in G1', 'note': '', 'files': 'see G1', 'backend': 'existing'}); continue
    st, chk, note, files, back = R[r['n']]
    out.append({**r, 'status': st, 'checked': chk, 'note': note or '', 'files': files, 'backend': back})
new = [o for o in out if o['status'] != 'Built (G1)']; counts = collections.Counter(o['status'] for o in new)
(root / 'docs/G3-REGISTER.json').write_text(json.dumps({'batch': 'G3', 'title': 'Invigilator and supervisor live desk depth', 'rows': out, 'counts': dict(counts)}, indent=2, ensure_ascii=False))
md_out = ['# Batch G3 register', '', f'Invigilator and supervisor live desk depth: FE-DSK-201 to FE-DSK-272. {len(new)} rows built in this batch (3 were added during the build because a back end was missing); the rest were already built in G1.', '', '| Status | Rows |', '|---|---|'] + [f'| {ICON[k]} | {counts.get(k, 0)} |' for k in (V, B, U)] + ['', 'Status meanings follow `MEASUR-Frontend-Register.md`. **Verified** means `scripts/g3-browser-flows.py` or `g3-browser-flows-2.py` clicked through the feature in Chromium and checked the result. **Built** means the page loads in Chromium with seeded data and no errors and the service is API tested. **Untestable here** means it needs a real person, camera, sound or full-screen window.', '',
          '| Done | Code | Role | Feature | Route | Status | Checked | Files | Back end | Note |', '|---|---|---|---|---|---|---|---|---|---|']
for o in out: md_out.append(f"| [x] | {o['code']} | {o['role']} | {o['title']} | `{o['route']}` | {ICON.get(o['status'], '🟩 Built (G1)')} | {o['checked']} | {o['files']} | {o['backend']} | {o['note']} |")
(root / 'docs/G3-REGISTER.md').write_text('\n'.join(md_out) + '\n')
def fix(line):
    m = re.match(r'\| \[(.)\] \| (FE-DSK-(\d+)) \| (\w+) \| (.*?) \| `(.*?)` \| (.*?) \|(.*)\|$', line)
    if not (m and 201 <= int(m.group(3)) <= 269): return line
    o = next((x for x in new if x['n'] == int(m.group(3))), None)
    if not o: return line
    return f"| [x] | {o['code']} | {o['role']} | {o['title']} | `{o['route']}` | {ICON[o['status']]} | {(o['note'] or o['checked']).replace('|', '/')} |"
new_lines = [fix(l) for l in lines]
anchor = max(i for i, l in enumerate(new_lines) if l.startswith('| [') and 'FE-DSK-269' in l)
for n in (270, 271, 272):
    o = next(x for x in new if x['n'] == n); anchor += 1
    new_lines.insert(anchor, f"| [x] | {o['code']} | {o['role']} | {o['title']} | `{o['route']}` | {ICON[o['status']]} | {(o['note'] or o['checked']).replace('|', '/')} |")
md_path.write_text('\n'.join(new_lines) + '\n')
wb = openpyxl.load_workbook(xlsx_path); ws = wb['Register']; have = set()
for row in ws.iter_rows(min_row=2):
    o = next((x for x in new if x['code'] == row[2].value), None)
    if o: have.add(o['code']); row[0].value = '☑'; row[8].value = o['status']; row[9].value = o['checked']; row[10].value = o['note'] or None; row[11].value = o['files']; row[7].value = o['backend']
for o in new:
    if o['code'] not in have: ws.append(['☑', 'G3', o['code'], 'Invigilator / supervisor desk', o['role'], o['title'], o['route'], o['backend'], o['status'], o['checked'], o['note'] or None, o['files']])
wb.save(xlsx_path)
print('G3 rows:', dict(counts), 'total', len(new))
