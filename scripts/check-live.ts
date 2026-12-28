import { fileAddresses } from './addresses.ts';

const PRODUCTION = 'https://account.tglstudios.com';

const [origin = ''] = process.argv.slice(2);
if (!origin.startsWith('https://')) throw new Error('Usage: node scripts/check-live.ts https://…');

type Check = { address: string; method?: string; status: number; to?: string };
/** A game on somebody's own computer. Only the local copy may send players there. */
const localGame = new URLSearchParams({
  client_id: 'vibetropolis',
  redirect_uri: 'http://127.0.0.1:3000/account/back/tgl',
  response_type: 'code',
  state: 'x'.repeat(22),
  code_challenge: 'x'.repeat(43),
  code_challenge_method: 'S256',
});

const checks: Check[] = [
  ...fileAddresses().map((address) => ({ address, status: 200 })),
  { address: '/account/health', status: 200 },
  { address: '/account/me', status: 401 },
  { address: `/account/authorize?${localGame.toString()}`, status: 303, to: '/problem?why=game' },
  { address: '/nothing-here', status: 403 },
];
// Only the game's own server may reach these.
if (origin === PRODUCTION)
  checks.push(
    { address: '/account/token', method: 'POST', status: 403 },
    { address: '/account/changes', status: 403 },
  );

async function ask({ address, method = 'GET', status, to }: Check): Promise<string[]> {
  const answer = await fetch(origin + address, { method, redirect: 'manual' });
  const problems = answer.status === status ? [] : [`answered ${answer.status} instead of ${status}`];
  if (status === 200 && !answer.headers.has('strict-transport-security')) problems.push('has no HSTS header');
  const location = answer.headers.get('location');
  if (to !== undefined && location !== to) problems.push(`leads to ${location ?? 'nowhere'}`);
  return problems.map((problem) => `${method} ${address} ${problem}`);
}

const problems = (await Promise.all(checks.map((check) => ask(check)))).flat();
for (const problem of problems) console.error(problem);
if (problems.length > 0) process.exitCode = 1;
else console.log(`${origin}: ${checks.length} addresses are right.`);
