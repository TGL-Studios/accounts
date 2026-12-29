import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { hasCode } from '../src/alerts/errors';
import { databasePath } from '../src/config';
import { Database } from '../src/database';
import { Mistake } from './mistake';
import { makePlan, USAGE, type Options, type Plan } from './plan';

const WRONG_ARGUMENTS = [
  'ERR_PARSE_ARGS_INVALID_OPTION_VALUE',
  'ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL',
  'ERR_PARSE_ARGS_UNKNOWN_OPTION',
];

function readCommand(): { words: string[]; options: Options } {
  try {
    const { values: options, positionals: words } = parseArgs({
      allowPositionals: true,
      options: {
        days: { type: 'string' },
        reason: { type: 'string' },
        'block-old': { type: 'boolean' },
      },
    });
    return { words, options };
  } catch (error) {
    throw hasCode(error, WRONG_ARGUMENTS) ? new Mistake(USAGE) : error;
  }
}

async function carryOut({ says, run }: Plan): Promise<void> {
  console.log(says);
  if (run === undefined) return;
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await terminal.question('Type yes to do this: ');
  terminal.close();
  if (answer.trim().toLowerCase() !== 'yes') {
    console.log('Nothing was changed.');
    return;
  }
  run();
  console.log('Done.');
}

try {
  const { words, options } = readCommand();
  const db = new Database(databasePath());
  try {
    await carryOut(makePlan(db, words, options));
  } finally {
    db.close();
  }
} catch (error) {
  console.error(error instanceof Mistake ? error.message : error);
  process.exitCode = 1;
}
