# Safe Exam Browser (SEB) guide

**Status: not tested with a real SEB.** The service generates configuration and decides lockdown events; the page also runs its own guard (`public/lockdown-client.js`, tested in Chromium). SEB is the backstop for what a web page cannot do (see limits below).

## When to use SEB
Profile `high_stakes` requires it by default. The candidate must start from the SEB launch link; the service checks the SEB request headers (config key hash / browser exam key) against the configuration issued for that exam.

## Operator steps
1. Set the exam policy `lockdown.mode` to the SEB value (the policy editor lists the accepted values), then your allowed hosts in `lockdown.urlAllowlist` (HTTPS only), minimum SEB version, and allowed operating systems.
2. Candidates open `GET /v1/exams/:examId/seb-launch` (their portal button calls it): it returns a one-time `sebs://` launch link. SEB then downloads its configuration from `/v1/exams/:examId/seb-config?lt=…` (generated from the frozen policy) and posts its start request to `/v1/sessions/:id/seb-check`, where the service verifies the SEB headers and keys against that configuration. **None of this has been run with a real SEB**: open the generated configuration in the SEB version you deploy and confirm each restriction behaves as listed before real use.
3. Test on every OS you support: copy/paste, printing, new windows, address bar, task switching, screen recording.
4. Give candidates the per-OS instructions (`GET /v1/exams/:examId/seb-instructions`). English text is reliable; the Swahili text needs review by a Swahili-speaking examiner.

## What a web page can and cannot do
| Control | In-page guard | Needs SEB / OS |
|---|---|---|
| Copy, cut, paste, context menu | blocked and reported | stronger |
| Print (Ctrl/Cmd+P, window.print) | blocked and reported | stronger |
| Links to other sites, window.open | blocked and reported (fails closed offline) | stronger |
| File choice / drop | judged by name/size/type, cleared if refused | stronger |
| PrintScreen key | detected and reported | cannot block |
| Other applications, virtual machines, screen recorders, display mirroring | **cannot see** | required |
