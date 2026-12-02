import { defineService } from '../../kernel/define.js';

const RULES = [
  [/\bDROP\s+TABLE\b(?!\s+IF\s+EXISTS\s+b7_)/i, 'breaking', 'drops a table the previous release may still read'],
  [/\bDROP\s+COLUMN\b/i, 'breaking', 'drops a column the previous release may still read'],
  [/\bRENAME\s+(COLUMN|TO)\b/i, 'breaking', 'renames something the previous release refers to by name'],
  [/\bALTER\s+COLUMN\s+\w+\s+(SET\s+DATA\s+)?TYPE\b/i, 'breaking', 'changes a column type under the previous release'],
  [/\bALTER\s+TABLE\s+\w+\s+ADD\s+COLUMN\s+\w+\s+[^,;]*NOT\s+NULL(?![^,;]*DEFAULT)/i, 'breaking', 'adds a NOT NULL column without a default: the previous release\'s inserts fail'],
  [/\bALTER\s+COLUMN\s+\w+\s+SET\s+NOT\s+NULL\b/i, 'breaking', 'adds a NOT NULL constraint the previous release may violate'],
  [/\bADD\s+CONSTRAINT\b.*\b(CHECK|UNIQUE)\b/i, 'caution', 'adds a constraint the previous release may violate'],
  [/\bCREATE\s+UNIQUE\s+INDEX\b/i, 'caution', 'a new unique index can reject writes the previous release makes'],
  [/\bDELETE\s+FROM\b|\bUPDATE\s+\w+\s+SET\b/i, 'caution', 'rewrites data: make sure the previous release tolerates the new values'],
  [/\bCREATE\s+INDEX\b(?!\s+CONCURRENTLY)/i, 'note', 'builds an index (locks writes on PostgreSQL; use CREATE INDEX CONCURRENTLY on large tables)'],
];

export default defineService(
  { code: 'PRO-B7-DB-022', key: 'b7MigrationCompatibility', name: 'Migration Compatibility Analysis', status: 'built' },
  () => ({
    /** Can the previous release keep running against this migration (needed for rolling deploys and rollback)? Statement-by-statement findings; any "breaking" finding means the deploy must be a stop-and-migrate, not a rolling one. */
    analyse(sql) {
      const statements = String(sql).replace(/--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean); const findings = [];
      statements.forEach((s, i) => { for (const [re, level, why] of RULES) if (re.test(s)) findings.push({ statement: i + 1, level, why, text: s.replace(/\s+/g, ' ').slice(0, 120) }); });
      const breaking = findings.filter((f) => f.level === 'breaking').length; return { statements: statements.length, rollingDeploySafe: breaking === 0, breaking, cautions: findings.filter((f) => f.level === 'caution').length, findings };
    },
  }),
);
