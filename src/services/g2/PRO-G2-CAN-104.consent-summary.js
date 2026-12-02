import { defineService } from '../../kernel/define.js';
import { sha256 } from '../../kernel/util.js';
import {
  badRequest,
  conflict,
  candSession,
  policyOf,
  loadSession,
  put,
  one,
  rows,
  nowIso,
  FINISHED,
  oneOfList,
  LANGS,
} from './_g2.js';

export default defineService(
  {
    code: 'PRO-G2-CAN-104',
    key: 'g2CanConsent',
    name: 'Consent With Plain-Language Summary',
    status: 'ui_untested',
    limitations:
      'The consent record is written through the existing notice service and tested through the API. The expandable page was not opened with a screen reader. The Kiswahili summary is a working translation awaiting review.',
  },
  (ctx) => {
    const on = (m) => m && m !== 'off';

    /** One short headline per thing collected, each with a longer explanation for people who want it. */
    function items(pol, lang) {
      const T = ctx.svc.g2CanTranslations;
      const out = [];
      const add = (id, ack, headKey, whyKey, headline) =>
        out.push({
          id,
          acknowledgement: ack,
          headline: headline[lang] || headline.en,
          collected: T.t(headKey, lang),
          why: T.t(whyKey, lang),
          required: true,
        });
      if (on(pol.webcam?.mode))
        add('camera', 'webcam', 'consent.camera', 'consent.camera.why', {
          en: 'Your camera is on during the exam',
          sw: 'Kamera yako itakuwa imewashwa wakati wa mtihani',
        });
      if (on(pol.screen?.mode))
        add('screen', 'screen', 'consent.screen', 'consent.screen.why', {
          en: 'Your screen is shared',
          sw: 'Skrini yako itashirikiwa',
        });
      if (on(pol.microphone?.mode))
        add('audio', 'microphone', 'consent.audio', 'consent.audio.why', {
          en: 'Your microphone listens for other voices',
          sw: 'Maikrofoni yako itasikiliza sauti nyingine',
        });
      if (on(pol.secondaryCamera?.mode))
        add('second_camera', 'secondary_camera', 'consent.second', 'consent.second.why', {
          en: 'A second camera shows your desk',
          sw: 'Kamera ya pili itaonyesha meza yako',
        });
      out.push({
        id: 'technical',
        acknowledgement: null,
        headline:
          lang === 'sw' ? 'Taarifa za kiufundi hukusanywa' : 'Technical information is collected',
        collected: T.t('consent.technical', lang),
        why: T.t('consent.technical.why', lang),
        required: false,
      });
      return out;
    }

    return {
      /** What the candidate will be asked to confirm, in short plain sentences, plus the full legal notice behind them. */
      async summary(p, sessionId, { lang = 'en' } = {}) {
        oneOfList(lang, LANGS, 'lang');
        const s = await candSession(ctx, p, sessionId);
        const full = await loadSession(ctx, sessionId);
        const pol = policyOf(s);
        const notice = ctx.svc.consents.notice(full, lang);
        const T = ctx.svc.g2CanTranslations;
        const ai = !!pol.ai?.enabled;
        const list = items(pol, lang);
        const given = await one(
          ctx,
          'SELECT notice_version, notice_hash, accepted_at, acknowledgements FROM consents WHERE session_id=$1 ORDER BY accepted_at DESC',
          [sessionId],
        );
        return {
          sessionId,
          lang,
          translationReviewed: false,
          headline:
            lang === 'sw'
              ? 'Hiki ndicho kinachorekodiwa, kwa ufupi'
              : 'Here is what is recorded, in short',
          items: list,
          who: T.t('consent.who', lang),
          automated: T.t(ai ? 'consent.automated' : 'consent.no_automated', lang),
          rights: ['rights.1', 'rights.2', 'rights.3', 'rights.4', 'rights.5'].map((k) =>
            T.t(k, lang),
          ),
          fullNotice: {
            title: notice.title,
            version: notice.version,
            text: notice.text,
            hash: notice.hash,
            locale: notice.locale,
          },
          requiredAcknowledgements: notice.requiredAcknowledgements,
          consent: given
            ? {
                at: given.accepted_at,
                noticeVersion: given.notice_version,
                current: given.notice_hash === notice.hash,
              }
            : null,
        };
      },

      /** Records consent through the existing notice service, then keeps the plain summary the candidate saw. */
      async confirm(
        p,
        sessionId,
        { noticeHash, acknowledgements = [], lang = 'en' } = {},
        ip = null,
      ) {
        const s = await candSession(ctx, p, sessionId);
        if (FINISHED.includes(s.state))
          throw conflict('Your session has ended.', 'session_finished');
        oneOfList(lang, LANGS, 'lang');
        if (!Array.isArray(acknowledgements))
          throw badRequest(
            'acknowledgements must be a list',
            { fields: ['acknowledgements'] },
            'field_invalid',
          );
        const full = await loadSession(ctx, sessionId);
        const r = await ctx.svc.consents.record(
          full,
          { noticeHash, acknowledgements, locale: lang },
          ip,
        );
        const shown = items(policyOf(s), 'en').map((x) => ({ id: x.id, headline: x.headline }));
        const versionHash = sha256(JSON.stringify(shown));
        const exists = await one(
          ctx,
          'SELECT id FROM g2_consents WHERE session_id=$1 AND version_hash=$2',
          [sessionId, versionHash],
        );
        if (!exists)
          await put(ctx, 'g2_consents', {
            session_id: sessionId,
            version_hash: versionHash,
            items: shown,
            lang,
            at: nowIso(ctx),
          });
        await ctx.svc.waitingRoom.tryAdmit(sessionId);
        return {
          recorded: r.recorded,
          noticeHash: r.noticeHash,
          summaryVersion: versionHash.slice(0, 12),
          acknowledgements,
        };
      },

      async history(p, sessionId) {
        await candSession(ctx, p, sessionId);
        const list = await rows(
          ctx,
          'SELECT version_hash, items, lang, at FROM g2_consents WHERE session_id=$1 ORDER BY at',
          [sessionId],
        );
        return {
          items: list.map((r) => ({
            version: String(r.version_hash).slice(0, 12),
            lang: r.lang,
            at: r.at,
          })),
        };
      },
    };
  },
);
