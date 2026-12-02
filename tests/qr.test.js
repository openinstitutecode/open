import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { qrMatrix } from '../public/qr.js';

const have = (() => { try { execFileSync('python3', ['-c', 'import cv2, numpy']); return true; } catch { return false; } })();
test('QR encoder output is decoded back to the exact text by an independent decoder (OpenCV) for versions 1–10 (PRO-2CAM-005)', { skip: !have && 'python3 with OpenCV not available' }, () => {
  const texts = ['hi', 'http://localhost:8080/pair#' + 'A'.repeat(24), 'x'.repeat(100), 'https://exam.measur.example/pair#' + 'abcDEF012-_'.repeat(14), 'y'.repeat(200)];
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'qrt-')), 'c.json'); fs.writeFileSync(f, JSON.stringify(texts.map((t) => ({ text: t, m: qrMatrix(t).map((r) => r.map((c) => (c ? '1' : '0')).join('')) }))));
  const py = `import json,sys,cv2,numpy as np
ok=[]
for c in json.load(open(sys.argv[1])):
    m=c['m'];n=len(m);q=4
    good=False
    for s in (4,6,8,10):
        img=np.full(((n+2*q)*s,)*2,255,np.uint8)
        for y,row in enumerate(m):
            for x,ch in enumerate(row):
                if ch=='1': img[(y+q)*s:(y+q+1)*s,(x+q)*s:(x+q+1)*s]=0
        if cv2.QRCodeDetectorAruco().detectAndDecode(img)[0]==c['text']: good=True;break
    ok.append(good)
print(json.dumps(ok))`;
  assert.deepEqual(JSON.parse(execFileSync('python3', ['-c', py, f]).toString()), texts.map(() => true));
});
