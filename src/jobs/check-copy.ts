import { DatabaseSync } from 'node:sqlite';

const [, , path] = process.argv;
if (path === undefined) throw new Error('Which copy?');

const copy = new DatabaseSync(path);
copy.exec('PRAGMA journal_mode = DELETE');
const { quick_check: answer } = { ...copy.prepare('PRAGMA quick_check').get() };
copy.close();
if (answer !== 'ok') process.exitCode = 1;
