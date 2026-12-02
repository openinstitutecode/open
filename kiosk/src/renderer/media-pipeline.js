// PR021 (renderer half) and PR023 WebRTC Encrypted Media Pipeline. Runs in the hidden media window, never in the exam page.
//  * enumerates devices, refuses virtual ones, locks onto one camera and one microphone and watches them for swaps;
//  * captures screen (desktop capture) and publishes camera, microphone and screen as separate WebRTC streams (DTLS-SRTP, encrypted
//    in transit) using the server's signalling mailbox, with every signalling call signed by the MAIN process;
//  * adapts bitrate to the connection and keeps audio alive longest.
(() => {
  const M = window.kioskMedia;
  const VIRT_V = /obs[ -]?(?:virtual|camera)|manycam|xsplit|snap ?camera|camtwist|splitcam|webcammax|chromacam|alter ?cam|e2esoft|vcam|virtual ?(?:cam|video|webcam)|ndi (?:video|webcam)|droidcam|iriun|epoccam|camo\b|mmhmm|streamlabs|fake ?(?:cam|webcam)|v4l2loopback/i;
  const VIRT_A = /vb-?audio|voicemeeter|virtual ?(?:cable|audio|mic)|cable (?:input|output)|blackhole|soundflower|loopback|stereo ?mix|what u hear|krisp|voicemod/i;
  const TIERS = [
    { name: 'high', video: { b: 700000, s: 1, f: 20 }, screen: { b: 500000, s: 1, f: 5 }, audio: 40000 },
    { name: 'medium', video: { b: 350000, s: 1.5, f: 15 }, screen: { b: 250000, s: 1.5, f: 3 }, audio: 32000 },
    { name: 'low', video: { b: 150000, s: 2, f: 8 }, screen: { b: 100000, s: 2, f: 1 }, audio: 24000 },
    { name: 'minimal', video: { b: 60000, s: 4, f: 4 }, screen: { b: 40000, s: 4, f: 1 }, audio: 16000 },
    { name: 'audio_only', video: null, screen: null, audio: 16000 },
  ];
  const KINDS = { camera: 'primary_cam', screen: 'screen', mic: 'mic' };
  const state = { cfg: null, locked: { video: null, audio: null }, streams: {}, publishers: {}, tier: 0, bad: 0, good: 0, prev: {}, timers: [], cmdPaused: false };

  const report = (kind, payload) => M.report(kind, payload);
  async function devices() { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput' || d.kind === 'audioinput').map((d) => ({ kind: d.kind, deviceId: d.deviceId, label: d.label, groupId: d.groupId })); }

  /** Chooses real devices. Returns { ok, video, audio, rejected, problems } (same shape as core/media-lock.js). */
  async function chooseDevices(cfg) {
    // Labels are hidden until permission has been given once, so ask for a short-lived stream first.
    try { const t = await navigator.mediaDevices.getUserMedia({ video: cfg.requireWebcam, audio: cfg.requireMic }); t.getTracks().forEach((x) => x.stop()); } catch (e) { return { ok: false, problems: [`Access to the camera or microphone was refused (${e.name})`], rejected: [] }; }
    const list = await devices();
    const rejected = []; const pick = (kind, re) => {
      const real = list.filter((d) => d.kind === kind && !(cfg.blockVirtual && re.test(d.label)));
      list.filter((d) => d.kind === kind && re.test(d.label) && cfg.blockVirtual).forEach((d) => rejected.push({ kind, label: d.label }));
      return real.find((d) => d.deviceId !== 'default' && d.deviceId !== 'communications') || real[0] || null;
    };
    const video = cfg.requireWebcam ? pick('videoinput', VIRT_V) : null; const audio = cfg.requireMic ? pick('audioinput', VIRT_A) : null;
    const problems = [];
    if (cfg.requireWebcam && !video) problems.push(rejected.some((r) => r.kind === 'videoinput') ? 'Only a virtual camera was found; connect a real webcam' : 'No webcam was found');
    if (cfg.requireMic && !audio) problems.push(rejected.some((r) => r.kind === 'audioinput') ? 'Only a virtual microphone was found; connect a real microphone' : 'No microphone was found');
    return { ok: problems.length === 0, video, audio, rejected, problems, devices: list };
  }

  async function capture(cfg) {
    const out = {};
    if (state.locked.video || state.locked.audio) {
      const s = await navigator.mediaDevices.getUserMedia({
        video: state.locked.video ? { deviceId: { exact: state.locked.video.deviceId }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15, max: 30 } } : false,
        audio: state.locked.audio ? { deviceId: { exact: state.locked.audio.deviceId }, echoCancellation: true, noiseSuppression: false, autoGainControl: false } : false,
      });
      if (s.getVideoTracks().length) out.camera = new MediaStream(s.getVideoTracks());
      if (s.getAudioTracks().length) out.mic = new MediaStream(s.getAudioTracks());
    }
    if (cfg.screenStream) { try { out.screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 5, max: 10 } }, audio: false }); } catch (e) { report('screen_failed', { name: e.name }); } }
    return out;
  }

  // ── signalling publisher: same mailbox protocol as the exam client, but every call goes through main (which signs it)
  class Publisher {
    constructor(kind, stream) { this.kind = kind; this.stream = stream; this.peers = new Map(); this.timer = null; this.ice = []; }
    async start() {
      const open = await M.api('POST', `/v1/live/media/${this.kind}/open`, {});
      this.ice = open.iceServers || [];
      this.timer = setInterval(() => this.poll().catch(() => {}), 1500);
      return open;
    }
    async poll() {
      const r = await M.api('GET', `/v1/live/media/${this.kind}/signals`);
      for (const s of r.signals || []) {
        let pc = this.peers.get(s.viewerId);
        if (s.kind === 'offer') {
          pc?.close();
          pc = new RTCPeerConnection({ iceServers: this.ice, bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require' });
          this.peers.set(s.viewerId, pc);
          this.stream.getTracks().forEach((t) => pc.addTrack(t, this.stream));
          pc.onicecandidate = (e) => e.candidate && M.api('POST', `/v1/live/media/${this.kind}/signals`, { viewerId: s.viewerId, kind: 'ice', payload: e.candidate.toJSON() }).catch(() => {});
          pc.onconnectionstatechange = () => report('stream_state', { kind: this.kind, state: pc.connectionState });
          await pc.setRemoteDescription({ type: 'offer', sdp: s.payload.sdp });
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await M.api('POST', `/v1/live/media/${this.kind}/signals`, { viewerId: s.viewerId, kind: 'answer', payload: { sdp: answer.sdp } });
          this.apply();
        } else if (s.kind === 'ice' && pc) await pc.addIceCandidate(s.payload).catch(() => {});
      }
    }
    senders() { return [...this.peers.values()].flatMap((pc) => pc.getSenders().filter((x) => x.track)); }
    async apply() {
      const tier = TIERS[state.tier];
      for (const snd of this.senders()) {
        const p = snd.getParameters(); if (!p.encodings?.length) p.encodings = [{}];
        const isAudio = snd.track.kind === 'audio';
        const want = isAudio ? { active: true, maxBitrate: tier.audio } : (this.kind === 'screen' ? tier.screen : tier.video) ? { active: !state.cmdPaused, maxBitrate: (this.kind === 'screen' ? tier.screen : tier.video).b, scaleResolutionDownBy: (this.kind === 'screen' ? tier.screen : tier.video).s, maxFramerate: (this.kind === 'screen' ? tier.screen : tier.video).f } : { active: false };
        Object.assign(p.encodings[0], want);
        try { await snd.setParameters(p); } catch { /* the browser refused this combination; the next sample tries again */ }
      }
    }
    async stats() {
      let bytes = 0, sent = 0, lost = 0, rtt = null, avail = null;
      for (const pc of this.peers.values()) {
        for (const r of (await pc.getStats()).values()) {
          if (r.type === 'outbound-rtp' && !r.isRemote) { bytes += r.bytesSent || 0; sent += r.packetsSent || 0; }
          if (r.type === 'remote-inbound-rtp') { lost += r.packetsLost || 0; if (typeof r.roundTripTime === 'number') rtt = r.roundTripTime * 1000; }
          if (r.type === 'candidate-pair' && r.nominated && typeof r.availableOutgoingBitrate === 'number') avail = r.availableOutgoingBitrate / 1000;
        }
      }
      return { bytes, sent, lost, rtt, avail, ts: performance.now() };
    }
    stop() { clearInterval(this.timer); this.peers.forEach((p) => p.close()); this.peers.clear(); this.stream.getTracks().forEach((t) => t.stop()); }
  }

  // ── adaptive bitrate: judges the combined stats of all publishers every 5 s (mirror of core/abr.js)
  async function abrTick() {
    let bytes = 0, sent = 0, lost = 0, rtt = null, avail = null;
    for (const p of Object.values(state.publishers)) { const s = await p.stats(); bytes += s.bytes; sent += s.sent; lost += s.lost; if (s.rtt !== null) rtt = Math.max(rtt ?? 0, s.rtt); if (s.avail !== null) avail = (avail ?? 0) + s.avail; }
    const cur = { bytes, sent, lost, rtt, avail, ts: performance.now() }; const prev = state.prev.all; state.prev.all = cur;
    if (!prev) return;
    const lossPct = cur.sent - prev.sent > 0 ? Math.max(0, ((cur.lost - prev.lost) / (cur.sent - prev.sent + Math.max(0, cur.lost - prev.lost))) * 100) : 0;
    const t = TIERS[state.tier]; const target = (t.video?.b || 0) + (t.screen?.b || 0) + t.audio;
    const bad = lossPct > 5 || (rtt !== null && rtt > 600) || (avail !== null && target && avail * 1000 < target * 0.85);
    const good = lossPct < 1.5 && (rtt === null || rtt < 300) && (avail === null || !target || avail * 1000 > target * 1.6);
    if (bad) { state.bad++; state.good = 0; } else if (good) { state.good++; state.bad = 0; }
    let moved = false;
    if (state.bad >= 2 && state.tier < TIERS.length - 1) { state.tier = Math.min(TIERS.length - 1, state.tier + (lossPct > 15 ? 2 : 1)); moved = true; } else if (state.good >= 6 && state.tier > 0) { state.tier--; moved = true; }
    if (moved) { state.bad = state.good = 0; for (const p of Object.values(state.publishers)) await p.apply(); report('quality', { tier: TIERS[state.tier].name, lossPct: Math.round(lossPct * 10) / 10, rttMs: rtt === null ? null : Math.round(rtt) }); }
  }

  // ── lock verification: device list and live track state, every 3 s
  async function verifyLock() {
    const list = await devices(); const issues = [];
    for (const [kind, key, stream] of [['videoinput', 'video', state.streams.camera], ['audioinput', 'audio', state.streams.mic]]) {
      const lock = state.locked[key]; if (!lock) continue;
      if (!list.some((d) => d.kind === kind && d.deviceId === lock.deviceId)) issues.push({ kind: `${key}_removed`, detail: `${lock.label} is no longer connected` });
      const tr = stream?.getTracks()[0];
      if (tr && tr.readyState !== 'live') issues.push({ kind: `${key}_ended`, detail: `${lock.label} stopped` });
      if (tr && (key === 'video' ? VIRT_V : VIRT_A).test(tr.label)) issues.push({ kind: `${key}_virtual`, detail: `${tr.label} is virtual` });
      if (tr && tr.getSettings().deviceId && tr.getSettings().deviceId !== lock.deviceId) issues.push({ kind: `${key}_swapped`, detail: 'stream comes from a different device' });
    }
    report(issues.length ? 'lock_issues' : 'lock_ok', { issues });
    return issues;
  }

  async function begin() {
    state.cfg = await M.config();
    const pick = await chooseDevices(state.cfg);
    report('devices', { ok: pick.ok, video: pick.video && { label: pick.video.label, deviceId: pick.video.deviceId, groupId: pick.video.groupId }, audio: pick.audio && { label: pick.audio.label, deviceId: pick.audio.deviceId, groupId: pick.audio.groupId }, rejected: pick.rejected, problems: pick.problems, count: pick.devices?.length });
    if (!pick.ok) return;
    state.locked = { video: pick.video, audio: pick.audio };
  }

  async function publish() {
    state.streams = await capture(state.cfg);
    for (const [name, stream] of Object.entries(state.streams)) {
      const p = new Publisher(KINDS[name], stream);
      try { await p.start(); state.publishers[name] = p; report('stream_state', { kind: KINDS[name], state: 'open' }); } catch (e) { report('stream_state', { kind: KINDS[name], state: 'failed', message: e.message }); }
    }
    state.timers.push(setInterval(() => abrTick().catch(() => {}), 5000), setInterval(() => verifyLock().catch(() => {}), 3000));
    navigator.mediaDevices.addEventListener('devicechange', () => verifyLock().catch(() => {}));
    for (const s of Object.values(state.streams)) for (const t of s.getTracks()) t.addEventListener('ended', () => verifyLock().catch(() => {}));
  }

  M.onCommand(async (c) => {
    if (c.cmd === 'choose') await begin();
    else if (c.cmd === 'publish') await publish();
    else if (c.cmd === 'pause_video') { state.cmdPaused = !!c.on; for (const p of Object.values(state.publishers)) await p.apply(); }
    else if (c.cmd === 'clamp') { const i = TIERS.findIndex((t) => t.name === c.tier); if (i > state.tier) { state.tier = i; for (const p of Object.values(state.publishers)) await p.apply(); } }
    else if (c.cmd === 'stop') { state.timers.forEach(clearInterval); Object.values(state.publishers).forEach((p) => p.stop()); state.publishers = {}; }
  });
  report('ready', {});
})();
