// PR021 Hardware-Bound Media Lock (decision logic; the renderer supplies device lists and live track settings).
// The kiosk picks one webcam and one microphone, remembers their fingerprint, refuses virtual devices (OBS Virtual Camera, ManyCam,
// VB-Cable...) and notices if the stream is swapped for another device mid-exam.
import { sha256Hex } from './util.js';

const VIRTUAL_VIDEO = /obs[ -]?(?:virtual|camera)|manycam|xsplit|snap ?camera|camtwist|splitcam|webcammax|chromacam|alter ?cam|e2esoft|vcam|virtual ?(?:cam|video|webcam)|ndi (?:video|webcam)|droidcam|iriun|epoccam|camo|mmhmm|streamlabs|logi ?capture|fake ?(?:cam|webcam)|v4l2loopback|dummy video|unity video|screen ?capture|obs-camera|nvidia broadcast|vtuber|facerig|animaze/i;
const VIRTUAL_AUDIO = /vb-?audio|voicemeeter|virtual ?(?:cable|audio|mic)|cable (?:input|output)|blackhole|soundflower|loopback|stereo ?mix|what u hear|obs|ndi audio|krisp|nvidia broadcast|eqmac|voicemod|clownfish|audio ?hijack|ishowu|zoomaudiodevice|teams audio|jack audio|pulseaudio monitor|monitor of/i;

export const isVirtualVideo = (label) => VIRTUAL_VIDEO.test(String(label || ''));
export const isVirtualAudio = (label) => VIRTUAL_AUDIO.test(String(label || ''));

export function classifyMediaDevice(d) {
  const label = d.label || '';
  if (d.kind === 'videoinput') return { virtual: isVirtualVideo(label), kind: 'video' };
  if (d.kind === 'audioinput') return { virtual: isVirtualAudio(label), kind: 'audio' };
  return { virtual: false, kind: 'other' };
}

/** Browsers hide labels until permission is granted; an empty label is treated as "unknown", never as clean. */
export const hasLabels = (devices) => devices.filter((d) => d.kind === 'videoinput' || d.kind === 'audioinput').every((d) => d.label);

export const fingerprint = (d) => sha256Hex([d.kind, d.label, d.groupId || ''].join('|')).slice(0, 24);

/** Plausibility of live settings: virtual cameras often report round, fixed, or impossible values. */
export function trackAnomalies(settings = {}) {
  const out = [];
  if (settings.frameRate && (settings.frameRate > 120 || settings.frameRate < 4)) out.push(`implausible frame rate ${settings.frameRate}`);
  if (settings.width && settings.height && (settings.width > 7680 || settings.height > 4320)) out.push('implausible resolution');
  if (settings.deviceId === 'default' && settings.groupId === '') out.push('no hardware group id');
  return out;
}

export class MediaLock {
  constructor({ policy, bus, logger }) {
    this.policy = policy;
    this.bus = bus;
    this.logger = logger;
    this.locked = { video: null, audio: null };
    this.reported = new Set();
  }

  /** Chooses the devices to lock. Returns { ok, video, audio, rejected[], problems[] }. `preferred` is a label or deviceId from the candidate. */
  choose(devices, { preferredVideo = null, preferredAudio = null } = {}) {
    const problems = [];
    const rejected = [];
    const pick = (kind, pref) => {
      const list = devices.filter((d) => d.kind === kind);
      const real = [];
      for (const d of list) {
        const c = classifyMediaDevice(d);
        if (c.virtual && this.policy.media.blockVirtual) { rejected.push({ kind, label: d.label, reason: 'virtual' }); this.#report(d); } else real.push(d);
      }
      if (!real.length) return null;
      return real.find((d) => d.deviceId === pref || d.label === pref) || real.find((d) => d.deviceId !== 'default' && d.deviceId !== 'communications') || real[0];
    };
    if (!hasLabels(devices)) problems.push('Device names are hidden until camera and microphone permission is granted');
    const video = this.policy.media.requireWebcam ? pick('videoinput', preferredVideo) : null;
    const audio = this.policy.media.requireMic ? pick('audioinput', preferredAudio) : null;
    if (this.policy.media.requireWebcam && !video) problems.push(rejected.some((r) => r.kind === 'videoinput') ? 'Only a virtual camera was found; connect a real webcam' : 'No webcam was found');
    if (this.policy.media.requireMic && !audio) problems.push(rejected.some((r) => r.kind === 'audioinput') ? 'Only a virtual microphone was found; connect a real microphone' : 'No microphone was found');
    if (video) this.locked.video = { deviceId: video.deviceId, label: video.label, groupId: video.groupId || '', fp: fingerprint(video) };
    if (audio) this.locked.audio = { deviceId: audio.deviceId, label: audio.label, groupId: audio.groupId || '', fp: fingerprint(audio) };
    return { ok: problems.length === 0 && !!(video || !this.policy.media.requireWebcam), video: this.locked.video, audio: this.locked.audio, rejected, problems };
  }

  #report(d) {
    const k = `${d.kind}:${d.label}`;
    if (this.reported.has(k)) return;
    this.reported.add(k);
    this.logger.append('kiosk_virtual_camera', { kind: d.kind, label: d.label });
  }

  /** Compares the current device list and live track against the lock. Returns an array of problems (empty = still locked). */
  verify({ devices = [], videoTrack = null, audioTrack = null } = {}) {
    const issues = [];
    for (const [kind, key, track] of [['videoinput', 'video', videoTrack], ['audioinput', 'audio', audioTrack]]) {
      const lock = this.locked[key];
      if (!lock) continue;
      const present = devices.find((d) => d.kind === kind && (d.deviceId === lock.deviceId || fingerprint(d) === lock.fp));
      if (devices.length && !present) issues.push({ kind: `${key}_removed`, detail: `${lock.label} is no longer connected` });
      if (track) {
        if (track.readyState && track.readyState !== 'live') issues.push({ kind: `${key}_ended`, detail: `${lock.label} stopped` });
        const s = track.settings || {};
        if (s.deviceId && s.deviceId !== lock.deviceId) issues.push({ kind: `${key}_swapped`, detail: `Stream now comes from another device (${track.label || s.deviceId})` });
        if (track.label && (key === 'video' ? isVirtualVideo(track.label) : isVirtualAudio(track.label))) issues.push({ kind: `${key}_virtual`, detail: `${track.label} is a virtual device` });
        for (const a of trackAnomalies(s)) issues.push({ kind: `${key}_anomaly`, detail: a });
      }
    }
    for (const i of issues) {
      const type = i.kind.endsWith('_virtual') ? 'kiosk_virtual_camera' : 'kiosk_media_changed';
      this.logger.append(type, i, { throttleKey: `media:${i.kind}` });
    }
    if (issues.length) this.bus.emit('media.violation', { issues });
    return issues;
  }

  /** Constraints that pin getUserMedia to the locked device. */
  constraints() {
    return {
      video: this.locked.video ? { deviceId: { exact: this.locked.video.deviceId }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15, max: 30 } } : false,
      audio: this.locked.audio ? { deviceId: { exact: this.locked.audio.deviceId }, echoCancellation: true, noiseSuppression: false, autoGainControl: false } : false,
    };
  }
}
