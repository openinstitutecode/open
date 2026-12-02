import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { lockdownOf } from './_lockdown.js';

const INDICATORS = { hypervisor_flag: 2, vm_vendor_mac: 1, vm_gpu: 1, vm_process: 1, vm_bios_vendor: 1, low_resource_profile: 0.5 };

export default defineService(
  { code: 'PRO-SEB-014', key: 'vmPolicy', name: 'Virtual Machine Policy', status: 'blackbox',
    limitations: 'Virtual-machine decision logic is tested with reported traits. VM detection needs SEB or a native agent; a web page cannot reliably see it. Not run with a real client.', },
  (ctx) => ({
    score(indicators) { return [...new Set(indicators)].reduce((a, i) => a + (INDICATORS[i] || 0), 0); },
    async evaluate(session, { indicators }) {
      if (!Array.isArray(indicators) || indicators.length > 20 || indicators.some((i) => !(i in INDICATORS))) throw badRequest(`indicators must be a list drawn from ${Object.keys(INDICATORS).join(', ')}`);
      const l = lockdownOf(session);
      const score = this.score(indicators);
      const verdict = score >= 2 ? 'detected' : score >= 1 ? 'possible' : 'none';
      if (verdict !== 'detected') return { verdict, allowed: true, score };
      if (l.vmException) return { verdict, allowed: true, score, exception: 'approved_accommodation' };
      const mode = l.virtualMachines || 'block';
      if (mode === 'allow') return { verdict, allowed: true, score, policy: mode };
      await ctx.record(session.id, { type: 'vm_detected', source: 'server:vm-policy', payload: { indicators: [...new Set(indicators)], score, policy: mode } });
      return { verdict, allowed: mode === 'flag', score, policy: mode };
    },
  }),
);
