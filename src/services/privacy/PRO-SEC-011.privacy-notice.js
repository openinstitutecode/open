import { defineService } from '../../kernel/define.js';
import { sha256 } from '../../kernel/util.js';

const T = {
  en: {
    title: 'Examination monitoring notice',
    intro: 'This examination is monitored. Below is exactly what is collected, why, who can see it and how long it is kept.',
    channels: {
      webcam: 'Webcam: {detail}',
      secondaryCamera: 'Second camera: shows only your approved desk/work area.',
      microphone: 'Microphone: audio activity {detail}',
      screen: 'Screen sharing: your examination screen {detail}',
      lockdown: 'Safe Exam Browser lockdown: restricts other applications and records launch verification.',
      telemetry: 'Browser telemetry: focus, full-screen and connection changes, and heartbeat signals.',
    },
    access: 'Who can see it: assigned invigilators and, if a case is opened, authorised examination officers. Access is logged.',
    retention: 'Retention: {retention}. Evidence under a legal hold is kept until the hold is released.',
    rights: 'Your rights: you may request access to, or correction of, your data, and may appeal any outcome. Automated alerts are never treated as proof of misconduct; a person reviews them.',
    basis: 'Lawful basis recorded: {basis}.',
  },
  sw: {
    title: 'Notisi ya ufuatiliaji wa mtihani',
    intro: 'Mtihani huu unafuatiliwa. Hapa chini ni taarifa kamili kuhusu data inayokusanywa, sababu, atakayeiona na muda wa kuihifadhi.',
    channels: {
      webcam: 'Kamera ya wavuti: {detail}',
      secondaryCamera: 'Kamera ya pili: inaonyesha eneo lako la mezani lililoidhinishwa tu.',
      microphone: 'Kipaza sauti: shughuli ya sauti {detail}',
      screen: 'Kushiriki skrini: skrini yako ya mtihani {detail}',
      lockdown: 'Safe Exam Browser: inazuia programu nyingine na kurekodi uthibitisho wa kuanza.',
      telemetry: 'Taarifa za kivinjari: mabadiliko ya umakini, skrini nzima na muunganisho, pamoja na ishara za mapigo.',
    },
    access: 'Nani anaweza kuiona: wasimamizi walioteuliwa na, kesi ikifunguliwa, maafisa wa mitihani walioidhinishwa. Ufikiaji unarekodiwa.',
    retention: 'Uhifadhi: {retention}. Ushahidi ulio chini ya zuio la kisheria hubaki hadi zuio liondolewe.',
    rights: 'Haki zako: unaweza kuomba kupata au kusahihisha data yako na kukata rufaa dhidi ya matokeo yoyote. Tahadhari za kiotomatiki si ushahidi wa udanganyifu; mtu hukagua.',
    basis: 'Msingi wa kisheria uliorekodiwa: {basis}.',
  },
};

export default defineService(
  { code: 'PRO-SEC-011', key: 'privacyNotice', name: 'Privacy Notice', status: 'built' },
  () => ({
    /** Notice is generated from the FROZEN policy so it always describes what will actually be collected. */
    render(settings, locale = 'en') {
      const t = T[locale] || T.en;
      const lines = [t.intro];
      const days = settings.evidence.retentionDays;
      const w = settings.webcam;
      if (w.mode !== 'off') {
        const detail = [w.snapshotIntervalSec > 0 ? `a still image about every ${w.snapshotIntervalSec} s is stored` : 'no stills are stored', w.liveView ? 'an invigilator may watch live' : 'not watched live'].join('; ');
        lines.push(t.channels.webcam.replace('{detail}', detail));
      }
      if (settings.secondaryCamera.mode !== 'off') lines.push(t.channels.secondaryCamera);
      if (settings.microphone.mode !== 'off') lines.push(t.channels.microphone.replace('{detail}', settings.microphone.liveMonitoring ? 'is analysed and may be listened to live' : 'is analysed for levels only'));
      if (settings.screen.mode !== 'off') lines.push(t.channels.screen.replace('{detail}', settings.screen.recording ? 'is recorded' : 'is shared live and not recorded'));
      if (settings.lockdown.mode === 'seb') lines.push(t.channels.lockdown);
      lines.push(t.channels.telemetry, t.access);
      lines.push(t.retention.replace('{retention}', Object.entries(days).filter(([k]) => settings.webcam.mode !== 'off' || !['snapshot', 'recording'].includes(k)).map(([k, v]) => `${k.replace('_', ' ')} ${v} days`).join(', ')));
      lines.push(t.rights, t.basis.replace('{basis}', settings.privacy.lawfulBasis));
      const text = lines.join('\n');
      return { title: t.title, version: settings.privacy.noticeVersion, locale: T[locale] ? locale : 'en', text, hash: sha256(settings.privacy.noticeVersion + '\n' + text) };
    },
    requiredAcknowledgements(settings) {
      const a = ['notice_read'];
      if (settings.webcam.mode !== 'off') a.push('webcam');
      if (settings.secondaryCamera.mode !== 'off') a.push('secondary_camera');
      if (settings.microphone.mode !== 'off') a.push('microphone');
      if (settings.screen.mode !== 'off') a.push('screen');
      return a;
    },
  }),
);
