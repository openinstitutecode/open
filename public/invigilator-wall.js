// Invigilator-side viewer for PRO-LIVE-004/005/006: renders the camera wall from /v1/exams/:id/camera-wall and joins feeds on request.
// NOT RUN in a browser by the author. `api` is { get, post } bound to the staff JWT.

export async function renderWall(api, examId, container, { columns = 3 } = {}) {
  const wall = await api.get(`/v1/exams/${encodeURIComponent(examId)}/camera-wall?columns=${columns}`);
  container.setAttribute('role', 'grid'); container.setAttribute('aria-label', 'Live camera wall'); container.style.display = 'grid'; container.style.gridTemplateColumns = `repeat(${wall.columns}, 1fr)`; container.textContent = '';
  for (const t of wall.tiles) {
    const tile = document.createElement('div'); tile.setAttribute('role', 'gridcell'); tile.tabIndex = 0;
    tile.setAttribute('aria-label', `${t.studentRef}, ${t.state}, feed ${t.feed}, risk ${t.riskScore}`);
    const label = document.createElement('div'); label.textContent = `${t.studentRef} (${t.state}, feed ${t.feed})`; tile.append(label);
    const btn = document.createElement('button'); btn.textContent = 'Watch'; btn.disabled = t.feed === 'not_started';
    btn.onclick = async () => { const purpose = prompt('Why are you watching this feed? (recorded)'); if (purpose) tile.append(await watch(api, t.sessionId, 'primary_cam', purpose)); };
    tile.append(btn); container.append(tile);
  }
  return wall;
}

export async function watch(api, sessionId, kind, purpose) {
  const join = await api.post(`/v1/sessions/${sessionId}/media/${kind}/join`, { purpose });
  const video = document.createElement(kind === 'mic' ? 'audio' : 'video'); video.autoplay = true; video.playsInline = true; video.controls = kind === 'mic';
  if (join.provider === 'external') {
    const L = globalThis.LivekitClient; const room = new L.Room(); await room.connect(join.external.url, join.external.token);
    room.on(L.RoomEvent.TrackSubscribed, (track) => track.attach(video)); video.dataset.stop = 'external'; video.stop = () => room.disconnect(); return video;
  }
  const pc = new RTCPeerConnection({ iceServers: join.iceServers || [] }); const stream = new MediaStream(); video.srcObject = stream;
  pc.ontrack = (e) => stream.addTrack(e.track); pc.addTransceiver(kind === 'mic' ? 'audio' : 'video', { direction: 'recvonly' });
  let credential = join.credential; const send = (kindName, payload) => api.post(`/v1/media/rooms/${join.roomId}/signals`, { viewerId: join.viewerId, credential, kind: kindName, payload });
  pc.onicecandidate = (e) => e.candidate && send('ice', e.candidate.toJSON()).catch(() => {});
  const offer = await pc.createOffer(); await pc.setLocalDescription(offer); await send('offer', { sdp: offer.sdp });
  const poll = setInterval(async () => {
    try { const { signals } = await api.get(`/v1/media/rooms/${join.roomId}/signals?viewerId=${join.viewerId}&cred=${encodeURIComponent(credential)}`);
      for (const s of signals) { if (s.kind === 'answer') await pc.setRemoteDescription({ type: 'answer', sdp: s.payload.sdp }); else if (s.kind === 'ice') await pc.addIceCandidate(s.payload).catch(() => {}); } } catch { /* retry */ }
  }, 1200);
  const refresh = setInterval(async () => { try { credential = (await api.post(`/v1/media/rooms/${join.roomId}/refresh`, { viewerId: join.viewerId })).credential; } catch { /* access ended */ } }, 90000);
  video.stop = async () => { clearInterval(poll); clearInterval(refresh); pc.close(); await api.post(`/v1/media/rooms/${join.roomId}/leave`, { viewerId: join.viewerId }).catch(() => {}); };
  return video;
}
