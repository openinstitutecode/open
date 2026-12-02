// On-device face estimates for PRO-AI-001/002/004/016 using the platform FaceDetector (Shape Detection API) ONLY.
// If the browser has no FaceDetector this module reports "unsupported" and sends nothing: it never guesses.
// NOT RUN on any camera by the author. No accuracy, lighting or demographic evaluation exists for it.

export const MODEL_REF = { name: 'platform-face-detector', version: '1', threshold: 0.6 };
export const supported = () => typeof globalThis.FaceDetector === 'function';

export function createFaceEstimator() {
  if (!supported()) return { supported: false, estimate: async () => ({ unsupported: true }) };
  const det = new globalThis.FaceDetector({ fastMode: true, maxDetectedFaces: 5 });
  return {
    supported: true,
    async estimate(video) {
      const faces = await det.detect(video);
      const present = faces.length > 0; const lm = faces[0]?.landmarks || [];
      return { present, faces: faces.length, confidence: present ? 0.8 : 0.7, pose: lm.length ? poseFromLandmarks(faces[0]) : null, modelRef: MODEL_REF };
    },
  };
}

/** Crude yaw/pitch proxy from eye/nose/mouth positions (degrees, approximate). Orientation only; gaze is never inferred. */
export function poseFromLandmarks(face) {
  const by = (t) => (face.landmarks.filter((l) => l.type === t).map((l) => l.locations[0]));
  const eyes = by('eye'); const nose = by('nose')[0]; const mouth = by('mouth')[0];
  if (eyes.length < 2 || !nose) return null;
  const [a, b] = eyes.sort((p, q) => p.x - q.x); const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; const eyeDist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const yaw = Math.max(-60, Math.min(60, ((nose.x - mid.x) / eyeDist) * 90));
  const ref = mouth ? Math.hypot(mouth.x - mid.x, mouth.y - mid.y) : eyeDist; const pitch = Math.max(-45, Math.min(45, (((nose.y - mid.y) / (ref || 1)) - 0.5) * 90));
  const roll = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI; return { yaw: Math.round(yaw), pitch: Math.round(pitch), roll: Math.round(roll) };
}
