import { defineService } from '../../kernel/define.js';
import { clone, leafPaths, pj, setPath } from '../../kernel/util.js';

export const LEVELS = ['institution', 'department', 'course', 'exam', 'candidate'];

export default defineService(
  { code: 'PRO-CORE-003', key: 'policyInheritance', name: 'Policy Inheritance', status: 'built' },
  (ctx) => ({
    /**
     * Merge base → profile → institution → department → course → exam → candidate.
     * A level may lock dotted paths; deeper levels cannot change a locked path unless that level lists it in
     * approvedExceptions. Rejected overrides are reported, never silently applied.
     */
    merge(base, profileSettings, levels) {
      const settings = clone(base);
      const sources = {};
      const locked = new Map(); // path -> level that locked it
      const rejected = [];
      const apply = (levelName, partial, approved = []) => {
        for (const [path, value] of leafPaths(partial)) {
          if (value !== null && typeof value === "object" && !Array.isArray(value) && !Object.keys(value).length) continue; // an empty object overrides nothing (it must not wipe the inherited block)
          const lockedBy = [...locked.entries()].find(([lp]) => path === lp || path.startsWith(lp + '.') || lp.startsWith(path + '.'));
          if (lockedBy && !approved.some((a) => path === a || path.startsWith(a + '.'))) {
            rejected.push({ level: levelName, path, lockedBy: lockedBy[1] });
            continue;
          }
          setPath(settings, path, clone(value));
          sources[path] = levelName;
        }
      };
      apply('profile', profileSettings || {});
      for (const lvl of LEVELS) {
        const entry = levels.find((l) => l.level === lvl);
        if (!entry) continue;
        apply(lvl, entry.settings || {}, entry.approvedExceptions || []);
        for (const p of entry.lockedKeys || []) locked.set(p, lvl);
      }
      return { settings, sources, rejected };
    },

    /** Load the stored policy rows applicable to an exam (+ optional candidate) and merge them. */
    async resolve({ institutionId, examId, studentRef }) {
      const exam = (await ctx.db.query('SELECT * FROM portal_exams WHERE exam_id = $1', [examId])).rows[0];
      if (!exam) throw new Error('exam not found');
      const wanted = [
        ['institution', institutionId], ['department', exam.department_ref], ['course', exam.course_ref],
        ['exam', examId], ['candidate', studentRef ? `${examId}:${studentRef}` : null],
      ].filter(([, ref]) => ref);
      const levels = [];
      const refs = [];
      for (const [level, ref] of wanted) {
        const p = (await ctx.db.query('SELECT * FROM proctoring_policies WHERE institution_id = $1 AND scope_level = $2 AND scope_ref = $3', [institutionId, level, ref])).rows[0];
        if (!p) continue;
        levels.push({
          level, settings: pj(p.settings), lockedKeys: pj(p.locked_keys), approvedExceptions: pj(p.approved_exceptions),
        });
        refs.push({ policyId: p.id, version: Number(p.current_version), level });
      }
      const merged = this.merge(ctx.svc.profiles.base(), ctx.svc.profiles.forProfile(exam.profile), levels);
      return { ...merged, policyRefs: refs, profile: exam.profile, exam };
    },
  }),
);
