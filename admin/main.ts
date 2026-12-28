import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { getPlatformProxy } from 'wrangler';
import { makePlan, Mistake, USAGE, type Options, type Plan } from './plan';

const PLACES = { local: 'this computer', test: 'the test copy', production: 'the real accounts' } as const;

function readCommand(): { words: string[]; options: Options; place: keyof typeof PLACES } {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: {
        test: { type: 'boolean' },
        local: { type: 'boolean' },
        days: { type: 'string' },
        reason: { type: 'string' },
        'block-old': { type: 'boolean' },
      },
    });
    const { test, local, ...options } = values;
    if (test === true && local === true) throw new Mistake(USAGE);
    return {
      words: positionals,
      options,
      place: local === true ? 'local' : test === true ? 'test' : 'production',
    };
  } catch (error) {
    throw error instanceof Mistake ? error : new Mistake(USAGE);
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
  await run();
  console.log('Done.');
}

try {
  const { words, options, place } = readCommand();
  if (words.length === 0) throw new Mistake(USAGE);
  const { env, dispose } = await getPlatformProxy<Pick<Env, 'DB'>>(
    place === 'local' ? { remoteBindings: false } : { environment: place },
  );
  try {
    console.log(`On ${PLACES[place]}:`);
    await carryOut(await makePlan(env.DB, words, options));
  } finally {
    await dispose();
  }
} catch (error) {
  console.error(error instanceof Mistake ? error.message : error);
  process.exitCode = 1;
}
