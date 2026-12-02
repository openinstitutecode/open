import path from 'node:path';
import { createPgDb, runMigrations } from '../src/kernel/db.js';
if (!process.env.DATABASE_URL) { console.error('DATABASE_URL is required'); process.exit(1); }
const db = await createPgDb(process.env.DATABASE_URL);
console.log('applied:', await runMigrations(db, path.resolve('migrations')));
await db.close();
