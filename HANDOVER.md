# Handover checklist — before the first real examination

Software status is in `REGISTER.md` (✅ built and tested, ⬛ built but not tested for a stated reason, 🟨 open). The items below are the things only your institution can do or verify.

## Must do (blocking)
- [ ] Install PostgreSQL + the `pg` package, run the migrations, run the full test suite against it (`npm test`), rehearse `scripts/backup.sh` and a restore (QA-010, SEC-022, INTG-011).
- [ ] Wire your portal to the contract in `docs/INTEGRATION.md`; run `npm run portal:reference` first to see the expected behaviour, then test with the real portal (INTG-001..005).
- [ ] Set real HTTPS, secrets, keys (`docs/DEPLOYMENT.md`); decide on env/file/Vault key custody (SEC-021).
- [ ] Complete the privacy impact assessment and have your DPO approve it (`docs/PRIVACY.md`) (SEC-015..017, 019).
- [ ] Dry run with real devices: one Windows laptop, one Mac, one Android and one iPhone as second camera, a weak-network candidate, a candidate using a screen reader (ACC-004, 2CAM-005..016, CAM-001).
- [ ] If you use SEB: verify the `.seb` configuration in your SEB version (`docs/SEB-GUIDE.md`) (SEB-*).
- [ ] Have a Swahili-speaking examiner review candidate-facing Swahili text (ACC-014, SEB-018, 2CAM-008).
- [ ] Commission an external penetration test (QA-009).

## Should do
- [ ] Choose and test an e-mail/SMS/pager provider; match `PROCTOR_SMS_TEMPLATE`/`PROCTOR_OPS_PAGER_TEMPLATE` to its API (INTG-007, ADM-014).
- [ ] Provide TURN servers (`PROCTOR_ICE_SERVERS`) for candidates on restrictive networks.
- [ ] Decide whether face/audio detectors (client side) will be used; they are advisory and were not run on real video (CAM-006/007, AUD-005, AI-007).
- [ ] Train invigilators: viewing needs a recorded reason; review priority is not a finding.

## Known limits (read before relying on the system)
See `LIMITATIONS.md`.
