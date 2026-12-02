#!/usr/bin/env python3
"""Batch G2: writes docs/G2-REGISTER.json and docs/G2-REGISTER.md, and updates the G2 rows of docs/MEASUR-Frontend-Register.md and .xlsx.
Statuses follow the register legend. A row is only 'Verified' when the browser scripts in scripts/g2-browser-flows*.py check its result."""
import json, re, sys, pathlib, collections
import openpyxl
root = pathlib.Path(__file__).resolve().parent.parent
md_path = root / 'docs/MEASUR-Frontend-Register.md'
xlsx_path = root / 'docs/MEASUR-Frontend-Register.xlsx'

B, V, P, U = 'Built', 'Verified', 'Partial', 'Built, untestable here'
ICON = {B: '🟩 Built', V: '🟦 Verified', P: '🟨 Partial', U: '⬛ Built, untestable here'}

# (first, last): (frontend file, backend service or existing endpoint)
FILES = [
    ((101, 103), 'g2-prepare-a.js', 'PRO-G2-CAN-101, 102, 103; GET /v1/g2/me/sessions/:sid/instructions'),
    ((104, 104), 'g2-prepare-a.js', 'PRO-G2-CAN-104; /v1/g2/me/sessions/:sid/consent'),
    ((105, 105), 'g2-prepare-a.js', 'PRO-G2-CAN-105; /v1/g2/me/sessions/:sid/arrangements'),
    ((106, 107), 'g2-prepare-a.js', 'PRO-G2-CAN-106; /v1/g2/me/sessions/:sid/identity/*; existing /v1/sessions/:id/identity/photo'),
    ((108, 108), 'g2-prepare-a.js', 'PRO-G2-CAN-108; /v1/g2/me/sessions/:sid/threads'),
    ((109, 109), 'g2-prepare-a.js', 'PRO-G2-CAN-109; /v1/g2/me/sessions/:sid/room-scan'),
    ((110, 114), 'g2-prepare-b.js', 'existing /v1/b8/me/sessions/:sid/equipment and /help/*'),
    ((115, 115), 'g2-prepare-b.js', 'PRO-G2-CAN-115; /v1/g2/me/sessions/:sid/network'),
    ((116, 117), 'g2-prepare-b.js', 'PRO-G2-CAN-116; /v1/g2/me/sessions/:sid/preflight'),
    ((118, 119), 'g2-prepare-c.js', 'existing /v1/b8/me/sessions/:sid/secondary/pairing and /preview'),
    ((120, 120), 'g2-prepare-c.js', 'PRO-G2-CAN-120; /v1/g2/me/sessions/:sid/phone-health; POST /v1/live/companion/battery'),
    ((121, 121), 'g2-prepare-c.js', 'existing /v1/b8/me/sessions/:sid/seb'),
    ((122, 123), 'g2-prepare-c.js', 'PRO-G2-CAN-122; /v1/g2/me/sessions/:sid/waiting'),
    ((124, 124), 'g2-prepare-c.js', 'existing /v1/b8/me/sessions/:sid/ready'),
    ((125, 130), 'g2-exam.js', 'PRO-G2-CAN-125; /v1/g2/me/sessions/:sid/navigator, /time; existing PUT /v1/live/answers'),
    ((131, 131), 'g2-exam-help.js', 'existing /v1/b8/me/sessions/:sid/warnings'),
    ((132, 132), 'g2-exam-help.js', 'PRO-G2-CAN-108; /v1/g2/me/sessions/:sid/threads'),
    ((133, 133), 'g2-exam-help.js', 'PRO-G2-CAN-133; /v1/g2/me/sessions/:sid/problem'),
    ((134, 134), 'g2-exam-help.js', 'PRO-G2-CAN-108; /v1/g2/me/sessions/:sid/threads'),
    ((135, 136), 'g2-exam-help.js', 'existing /v1/b8/me/sessions/:sid/pause and /extension'),
    ((137, 137), 'g2-finish.js', 'PRO-G2-CAN-137; /v1/g2/me/sessions/:sid/tracker'),
    ((138, 139), 'g2-finish.js', 'existing /v1/b8/me/sessions/:sid/reconnect and /resume'),
    ((140, 140), 'g2-exam-help.js', 'existing /v1/b8/me/sessions/:sid/emergency'),
    ((141, 141), 'g2-exam-help.js', 'PRO-G2-CAN-141; /v1/g2/me/sessions/:sid/breaks; staff /v1/g2/desk/breaks'),
    ((142, 143), 'g2-finish.js', 'PRO-G2-CAN-142; /v1/g2/me/sessions/:sid/submit-review, /submit-confirm; existing POST /v1/live/submit'),
    ((144, 145), 'g2-finish.js', 'existing /v1/b8/me/sessions/:sid/submission and /receipt'),
    ((146, 146), 'g2-finish.js', 'PRO-G2-CAN-146; /v1/g2/me/sessions/:sid/receipt-email'),
    ((147, 148), 'g2-finish.js', 'existing /v1/b8/me/sessions/:sid/evidence-status and /completion'),
    ((149, 150), 'g2-concern.js', 'PRO-G2-CAN-149; /v1/g2/me/incidents/:iid/files, /deadline, /extension; existing explanation routes'),
    ((151, 152), 'g2-concern.js', 'existing /v1/b8/me/incidents/:iid/appeal and /appeal-status'),
    ((153, 153), 'g2-concern.js', 'PRO-G2-CAN-153; /v1/g2/me/incidents/:iid/concern'),
    ((154, 154), 'g2-concern.js', 'PRO-G2-CAN-154; /v1/g2/me/access-log'),
    ((155, 156), 'g2-concern.js', 'PRO-G2-CAN-155; /v1/g2/me/privacy-requests'),
    ((157, 157), 'g2-concern.js', 'PRO-G2-CAN-157; /v1/g2/me/data-package'),
    ((161, 161), 'g2-home.js', 'PRO-G2-CAN-161; /v1/g2/me/sessions/:sid/timeline'),
    ((162, 163), 'g2-home.js', 'PRO-G2-CAN-162; /v1/g2/me/home, /sessions/:sid/prep'),
    ((164, 164), 'g2-home.js', 'PRO-G2-CAN-164; /v1/g2/me/notifications'),
    ((165, 165), 'g2-home.js', 'PRO-G2-CAN-103; /v1/g2/me/prefs'),
    ((166, 166), 'g2-home.js', 'PRO-G2-CAN-166; /v1/g2/me/trusted-person; staff /v1/g2/desk/sessions/:sid/trusted-person'),
    ((168, 169), 'g2-guides.js', 'none (practice runs in the browser)'),
    ((171, 174), 'g2-guides.js', 'none (guides run in the browser)'),
    ((175, 175), 'g2-guides.js', 'PRO-G2-CAN-175; /v1/g2/me/faq'),
    ((176, 177), 'g2-home.js, g2-finish.js', 'PRO-G2-CAN-176; /v1/g2/me/sessions/:sid/feedback'),
]

# status, how it was checked, and the honest note. Anything not listed here is Built: the page loads in Chromium with seeded data and no errors.
CHECKED = 'Loaded in Chromium with seeded data, no errors'
S = {
    101: (V, 'Browser: read every section, got receipt R-xxxxxxxx; API test', 'Dwell time is what the page reports. The server cannot see whether the text was read.'),
    102: (V, 'Browser: switched to Kiswahili, Kiswahili text shown; API test', 'Kiswahili is a working translation awaiting review by a College translator. English is the official text. The API says reviewed: false.'),
    103: (U, CHECKED + '; large print applied; speech not heard', 'Read-aloud uses the device\'s own voices. A Kiswahili voice is often missing, in which case the browser reads with an English voice. Not heard on a real device.'),
    104: (B, CHECKED + '; API test records consent through the existing notice service', 'Confirm path tested through the API, not clicked through in the browser.'),
    105: (B, CHECKED + '; API test: wrong opens a support request', None),
    106: (U, CHECKED + ' with a fake camera', 'Live framing and per-frame advice need a real camera and a real face or ID. Thresholds were set by reasoning, not by trials with real candidates.'),
    107: (U, 'API test with synthetic numbers; page used a fake camera', 'Reasons (dark, glare, blur, cropped, off-centre) are judged from real frame measurements. Not tried on real photos of ID cards.'),
    108: (B, CHECKED + '; API test: ask, staff answer, notification', 'Replies arrive by polling every few seconds, not pushed.'),
    109: (U, CHECKED + ' with a fake camera', 'The steps are recorded. Whether the candidate really showed the room can only be judged by a person.'),
    110: (U, CHECKED + ' with a fake camera', 'Brightness and sharpness advice needs a real camera in real light.'),
    111: (U, CHECKED, 'Troubleshooting steps come from the existing help service. Real permission blocks, busy cameras and missing devices were not reproduced.'),
    112: (U, CHECKED + ' with a fake microphone', 'Needs a real microphone and a real voice.'),
    113: (U, CHECKED, 'Verdict comes from the existing microphone-level service. Not tried with a real voice.'),
    114: (U, CHECKED, 'Screen sharing needs a real person to choose a screen. Could not be done headless.'),
    115: (B, CHECKED + '; API test judges good, lossy and low-upload links', 'Measures against this server only. Bandwidth needs are estimates, not measured with real streams.'),
    116: (B, CHECKED + '; API test', 'Skipping is allowed only for checks named skippable (the camera preview).'),
    117: (B, CHECKED, 'Each failed check links to the page that fixes it.'),
    118: (U, CHECKED, 'Needs a real phone to scan the code. Not paired with a real phone.'),
    119: (U, CHECKED, 'Placement diagram comes from the server. Not checked with a real phone in place.'),
    120: (U, 'API test posts battery readings', 'Battery level comes from the phone browser (not Safari or Firefox). Needs a real phone.'),
    121: (U, CHECKED + ' (not required for the seeded exam)', 'Needs real Safe Exam Browser. Not run here.'),
    122: (B, CHECKED + '; API test', 'Position is a rank among sessions of the same exam, not a promise of when staff will admit.'),
    123: (B, CHECKED + '; API test reports a clock two minutes off', None),
    124: (B, CHECKED, None),
    125: (V, 'Browser: typed an answer, dot turned answered; keyboard Alt+Right moved on; API test', None),
    126: (V, 'Browser: flagged a question, dot turned flagged; API test', 'The flagged-only filter is built and loads; its result was not separately checked.'),
    127: (V, 'Browser: typed, "All saved" appeared; API test', None),
    128: (V, 'Browser: went offline, queue message with count shown, came back online, "All saved"', None),
    129: (B, CHECKED, 'Announcements at 30, 15, 10, 5, 2, 1 minutes and 30 seconds are built; waiting for them was not done.'),
    130: (B, CHECKED + '; API test returns base, extra and total minutes', 'Display of "includes extra time" was not seen with a candidate who has extra time.'),
    131: (B, CHECKED, 'Warning banner and acknowledge use the existing warnings service. Not triggered by a real staff warning in the browser.'),
    132: (B, CHECKED + '; API test', None),
    133: (B, 'Browser: opened the sheet, self-help shown; API test files the report', None),
    134: (B, 'Browser: sent a question; API test: staff answer and notification', None),
    135: (B, CHECKED, 'Uses the existing pause request service.'),
    136: (B, CHECKED, 'Uses the existing extension request service.'),
    137: (B, CHECKED + '; API test', None),
    138: (B, CHECKED, 'Automatic reconnect depends on a live session token held in this tab.'),
    139: (B, CHECKED, 'Uses the existing resume service.'),
    140: (B, CHECKED, 'Uses the existing emergency service. Not declared in the browser.'),
    141: (B, 'Browser: requested a break; API test: approve, start, return, clock stops', 'Staff decision happens through the desk routes; the staff page is batch G3.'),
    142: (V, 'Browser: review listed unanswered and flagged questions; API test', None),
    143: (V, 'Browser: typed FINISH, confirmed, reached the receipt; API test refuses the wrong word', 'The word is checked and recorded by the page flow. The live submit route itself does not require it.'),
    144: (B, 'Browser: passed through on the way to the receipt', None),
    145: (V, 'Browser: receipt code and QR shown', 'Print and Save as file were not exercised.'),
    146: (U, 'API test with no mail server configured: reports failure, never claims sent', 'Not run against a real mail provider.'),
    147: (B, CHECKED, None),
    148: (B, CHECKED + '; pulse question answered', None),
    149: (B, CHECKED + '; API test: attach, remove, wrong type refused', 'Files are kept in the database and are not virus-scanned. Typing and sending in the browser was not exercised for the seeded case, which is not awaiting an explanation.'),
    150: (B, CHECKED + '; API test: request, officer grants, due date moves', None),
    151: (B, CHECKED, 'Uses the existing appeal service. Seeded case has no finding to appeal.'),
    152: (B, CHECKED, None),
    153: (B, CHECKED + '; API test: plain moments; a released sealed item is decrypted, hash-checked and logged; unreleased or another candidate\'s is refused', 'The viewer shows pictures, video, audio or a download link. A real recording was not played in a browser.'),
    154: (B, CHECKED + '; API test', 'Names of staff are not shown, only role, action, purpose and time.'),
    155: (V, 'Browser: sent an access request, it appeared in the list; API test', None),
    156: (B, CHECKED, None),
    157: (V, 'Browser: downloaded a JSON file that contains the candidate\'s data; API test', 'Recordings are listed, not included.'),
    161: (B, CHECKED + '; API test', 'Lists only informational and technical events, never integrity or review events.'),
    162: (B, CHECKED, None),
    163: (B, CHECKED, None),
    164: (B, CHECKED + '; API test creates reply, break, deadline notifications', 'In-app only. Reminders are created when the list is opened, not by a scheduler.'),
    165: (V, 'Browser: saved a contact method and address, "Saved" shown; API test', 'Sending SMS or email for reminders is not done by this feature.'),
    166: (V, 'Browser: saved a trusted person, form re-read from the server; API test: staff read needs a reason and is logged', None),
    168: (V, 'Browser: switched to Kiswahili, started, saw "Swali 1" and Kiswahili text, moved on', 'Kiswahili wording is awaiting translator review.'),
    169: (V, 'Browser: chose double time, practice duration changed to 10 min', None),
    171: (B, CHECKED, 'Written guidance with no prices, because prices were not verified.'),
    172: (U, CHECKED + ' with a fake camera', 'Light, backlight and evenness advice needs a real camera in real light.'),
    173: (B, CHECKED, 'Pictures are drawn diagrams, not photographs.'),
    174: (V, 'Browser: moved to step 2, progress saved', None),
    175: (V, 'Browser: "camera black" found the camera answer; API test', 'Only a few answers are translated to Kiswahili; the rest fall back to English and are marked.'),
    176: (B, CHECKED + '; API test', 'Not anonymous to the institution; the page says so.'),
    177: (V, 'Browser: tapped an answer, "Thank you" shown; API test', None),
}

def file_for(n):
    for (a, b), f, back in FILES:
        if a <= n <= b: return f, back
    raise SystemExit(f'no files for {n}')

# read the G2 rows from the master register
md = md_path.read_text()
rows = []
for line in md.splitlines():
    m = re.match(r'\| \[(.)\] \| (FE-CAN-(\d+)) \| Candidate \| (.*?) \| `(.*?)` \| (.*?) \|(.*)\|$', line)
    if m and 101 <= int(m.group(3)) <= 177:
        rows.append(dict(code=m.group(2), n=int(m.group(3)), title=m.group(4), route=m.group(5), g1=('Built' in m.group(6) and int(m.group(3)) in (158, 159, 160, 167, 170))))
assert len(rows) == 77, len(rows)

out = []
for r in rows:
    if r['g1']:
        out.append({**r, 'status': 'Built (G1)', 'checked': 'Delivered in G1', 'note': 'Delivered in G1. Depth items stay in this batch.', 'files': 'see G1', 'backend': 'existing'}); continue
    status, checked, note = S[r['n']]
    f, back = file_for(r['n'])
    out.append({**r, 'status': status, 'checked': checked, 'note': note or '', 'files': f, 'backend': back})

new = [o for o in out if o['status'] != 'Built (G1)']
counts = collections.Counter(o['status'] for o in new)
(root / 'docs/G2-REGISTER.json').write_text(json.dumps({'batch': 'G2', 'title': 'Candidate exam-time depth and self-service', 'rows': out, 'counts': dict(counts)}, indent=2, ensure_ascii=False))

# markdown register for this batch
lines = ['# Batch G2 register', '', 'Candidate exam-time depth and self-service: FE-CAN-101 to FE-CAN-177. 72 rows built in this batch; 5 were already built in G1.', '',
         '| Status | Rows |', '|---|---|'] + [f'| {ICON[k]} | {counts.get(k, 0)} |' for k in (V, B, P, U)] + ['', 'Status meanings follow `MEASUR-Frontend-Register.md`. **Verified** means a browser script (`scripts/g2-browser-flows.py`, `g2-browser-flows-2.py`) used the feature and checked the result. **Built** means the page loads in Chromium with seeded data and no errors, and the back end has an API test. **Built, untestable here** needs a real camera, microphone, screen, phone, mail server or device voice.', '',
         '| Done | Code | Feature | Route | Status | Checked | Files | Back end | Note |', '|---|---|---|---|---|---|---|---|---|']
for o in out:
    st = ICON.get(o['status'], '🟩 Built (G1)')
    lines.append(f"| [x] | {o['code']} | {o['title']} | `{o['route']}` | {st} | {o['checked']} | {o['files']} | {o['backend']} | {o['note']} |")
(root / 'docs/G2-REGISTER.md').write_text('\n'.join(lines) + '\n')

# master register: markdown rows
def fix(line):
    m = re.match(r'\| \[(.)\] \| (FE-CAN-(\d+)) \| Candidate \| (.*?) \| `(.*?)` \| (.*?) \|(.*)\|$', line)
    if not (m and 101 <= int(m.group(3)) <= 177): return line
    o = next(x for x in out if x['n'] == int(m.group(3)))
    if o['status'] == 'Built (G1)': return line
    st = ICON[o['status']]; note = (o['note'] or o['checked']).replace('|', '/')
    return f"| [x] | {o['code']} | Candidate | {o['title']} | `{o['route']}` | {st} | {note} |"
md_path.write_text('\n'.join(fix(l) for l in md.splitlines()) + '\n')

# master register: xlsx
wb = openpyxl.load_workbook(xlsx_path); ws = wb['Register']
for row in ws.iter_rows(min_row=2):
    code = row[2].value
    o = next((x for x in new if x['code'] == code), None)
    if o:
        row[0].value = '☑'; row[8].value = o['status']; row[9].value = o['checked']; row[10].value = o['note'] or None; row[11].value = o['files']; row[7].value = o['backend']
wb.save(xlsx_path)
print('G2 rows:', dict(counts), 'total', len(new))
