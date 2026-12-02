import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-CORE-008', key: 'degradation', name: 'Graceful Degradation', status: 'built' },
  () => ({
    /**
     * Decides what may be reported as ACTIVE. A feature is active only if the policy enables it AND positive
     * capability evidence exists. Unsupported required features block entry unless an approved alternative route
     * exists; unsupported optional features are recorded as limitations — never as active.
     */
    decide(settings, capabilities, { sebOk = null, minUplinkKbps = 0 } = {}) {
      const checks = [
        ['webcam', settings.webcam.mode, capabilities.features.webcam],
        ['secondary_camera', settings.secondaryCamera.mode, capabilities.features.secondary_camera],
        ['microphone', settings.microphone.mode, capabilities.features.microphone],
        ['screen', settings.screen.mode, capabilities.features.screen],
        ['lockdown', settings.lockdown.mode === 'seb' ? 'required' : 'off', { supported: sebOk === true, reason: sebOk === true ? 'SEB verified server-side' : 'SEB not verified' }],
      ];
      const active = [], limitations = [], blocking = [], alternative = [];
      for (const [name, mode, cap] of checks) {
        if (mode === 'off') continue;
        if (cap?.supported) { active.push(name); continue; }
        // secondary camera has a second route: a companion device paired via QR (PRO-2CAM-005)
        if (name === 'secondary_camera') {
          if (mode === 'required') alternative.push({ feature: name, route: 'companion_pairing', reason: cap?.reason });
          else limitations.push({ feature: name, reason: cap?.reason, impact: 'optional feature not active' });
          continue;
        }
        if (mode === 'required') {
          if (settings.session.alternativeRoute) alternative.push({ feature: name, route: 'supervised_alternative', reason: cap?.reason });
          else blocking.push({ feature: name, reason: cap?.reason });
        } else limitations.push({ feature: name, reason: cap?.reason, impact: 'optional feature not active' });
      }
      const bwShort = capabilities.uplinkKbps !== null && capabilities.uplinkKbps < minUplinkKbps;
      if (bwShort) {
        if (settings.lowBandwidth.allowed) limitations.push({ feature: 'bandwidth', reason: `uplink ${capabilities.uplinkKbps} kbps below ${minUplinkKbps} kbps`, impact: 'low-bandwidth mode will be offered' });
        else blocking.push({ feature: 'bandwidth', reason: `uplink ${capabilities.uplinkKbps} kbps below ${minUplinkKbps} kbps` });
      }
      return { canEnter: blocking.length === 0, active, limitations, blocking, alternative, lowBandwidthSuggested: bwShort && settings.lowBandwidth.allowed };
    },
  }),
);
