import { defineService } from '../../kernel/define.js';
import { pj } from '../../kernel/util.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const bool = (k, v) => `\t<key>${k}</key>\n\t<${v ? 'true' : 'false'}/>\n`;
const str = (k, v) => `\t<key>${k}</key>\n\t<string>${esc(v)}</string>\n`;
const int = (k, v) => `\t<key>${k}</key>\n\t<integer>${v}</integer>\n`;

export default defineService(
  {
    code: 'PRO-SEB-002', key: 'sebConfigGenerator', name: 'Exam-Specific Configuration', status: 'blackbox',
    limitations: 'Generates the .seb configuration from the frozen policy and signs/pins it by exam. NOT opened in a real Safe Exam Browser: key names were written from the SEB settings reference and must be verified against the SEB version you deploy (docs/SEB-GUIDE.md).',
  },
  (ctx) => ({
    /** Allowed navigation derives from the exam start URL host plus explicit policy allowlist entries. */
    generate({ examId, settings, startUrl }) {
      const l = pj(settings).lockdown;
      const host = new URL(startUrl).host;
      const allow = [host.replace(/\./g, '\\.'), ...(l.allowedHosts || []).map((h) => h.replace(/\./g, '\\.'))];
      let rules = '';
      for (const expr of allow) {
        rules += `\t\t<dict>\n\t\t\t<key>action</key>\n\t\t\t<integer>1</integer>\n\t\t\t<key>active</key>\n\t\t\t<true/>\n\t\t\t<key>expression</key>\n\t\t\t<string>${esc(expr)}</string>\n\t\t</dict>\n`;
      }
      return '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n'
        + str('originatorName', 'MEASUR Proctoring') + str('startURL', startUrl) + int('sebConfigPurpose', 0)
        + bool('allowQuit', false) + int('browserViewMode', 1) + bool('URLFilterEnable', true)
        + `\t<key>urlFilterRules</key>\n\t<array>\n${rules}\t</array>\n`
        + str('examId', examId)
        + '</dict>\n</plist>\n';
    },
  }),
);
