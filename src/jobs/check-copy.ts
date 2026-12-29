import process, { argv } from 'node:process';
import { DatabaseSync } from 'node:sqlite';

/** Runs as a process of its own, because it reads the whole database, and nobody would be served meanwhile. */
const copy = new DatabaseSync(argv[2] ?? '');
copy.exec('PRAGMA journal_mode = DELETE');
const answer = copy.prepare('PRAGMA quick_check').get()?.['quick_check'];
copy.close();
if (answer !== 'ok') process.exitCode = 1;
