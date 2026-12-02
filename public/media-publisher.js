// Candidate-side WebRTC publisher for PRO-CAM-003 / PRO-SCR-002 / PRO-AUD-009 / PRO-2CAM-004. Signalling goes through the proctoring API mailbox.
// NOT RUN in a real browser or across NAT by the author.

export class MediaPublisher {
  constructor(client, kind, stream, { pollMs = 1500 } = {}) { this.client = client; this.kind = kind; this.stream = stream; this.pollMs = pollMs; this.peers = new Map(); this.timer = null; }
  async start() {
    const open = await this.client.post(`/v1/live/media/${this.kind}/open`, {}); this.open = open;
    if (open.provider === 'external') return this.startExternal(open.external);
    this.iceServers = open.iceServers || []; this.timer = setInterval(() => this.poll().catch(() => {}), this.pollMs); return open;
  }
  async poll() {
    const { signals } = await this.client.get(`/v1/live/media/${this.kind}/signals`);
    for (const s of signals) {
      let pc = this.peers.get(s.viewerId);
      if (s.kind === 'offer') {
        pc?.close(); pc = new RTCPeerConnection({ iceServers: this.iceServers }); this.peers.set(s.viewerId, pc);
        this.stream.getTracks().forEach((t) => pc.addTrack(t, this.stream));
        pc.onicecandidate = (e) => e.candidate && this.client.post(`/v1/live/media/${this.kind}/signals`, { viewerId: s.viewerId, kind: 'ice', payload: e.candidate.toJSON() }).catch(() => {});
        await pc.setRemoteDescription({ type: 'offer', sdp: s.payload.sdp }); const answer = await pc.createAnswer(); await pc.setLocalDescription(answer);
        await this.client.post(`/v1/live/media/${this.kind}/signals`, { viewerId: s.viewerId, kind: 'answer', payload: { sdp: answer.sdp } });
      } else if (s.kind === 'ice' && pc) await pc.addIceCandidate(s.payload).catch(() => {});
    }
  }
  // External provider: connect with the LiveKit-style client SDK if the page loaded it (window.LivekitClient); the token comes from the server.
  async startExternal({ url, token }) {
    const L = globalThis.LivekitClient; if (!L) throw new Error('external video SDK not loaded');
    this.room = new L.Room(); await this.room.connect(url, token);
    for (const t of this.stream.getTracks()) await this.room.localParticipant.publishTrack(t); return this.open;
  }
  stop() { clearInterval(this.timer); this.peers.forEach((p) => p.close()); this.peers.clear(); this.room?.disconnect(); this.stream.getTracks().forEach((t) => t.stop()); }
}
