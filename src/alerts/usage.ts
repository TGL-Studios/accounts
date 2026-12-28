import { DAY, today } from '../settings';
import { postAlert } from './post';

/** What the free plan allows the whole Cloudflare account in a day. */
const MOST_A_DAY = { requests: 100_000, rowsRead: 5_000_000, rowsWritten: 100_000 } as const;

const STEPS = [80, 50] as const;
const WEEK = 7;
const BUSY_DAYS = 3;

type Answer = {
  data: {
    viewer: {
      accounts: {
        workersInvocationsAdaptive: { sum: { requests: number } }[];
        d1AnalyticsAdaptiveGroups: { sum: { rowsRead: number; rowsWritten: number } }[];
      }[];
    };
  } | null;
};

const QUERY = `query ($account: string!, $from: Time!, $day: Date!) {
  viewer {
    accounts(filter: { accountTag: $account }) {
      workersInvocationsAdaptive(limit: 1, filter: { datetime_geq: $from }) { sum { requests } }
      d1AnalyticsAdaptiveGroups(limit: 1, filter: { date_geq: $day }) { sum { rowsRead rowsWritten } }
    }
  }
}`;

export async function checkUsage(env: Env): Promise<void> {
  if (env.USAGE_KEY === '') return;
  const { requests, rowsRead, rowsWritten } = await askCloudflare(env);
  const reached = [
    { name: 'requests', percent: percentOf(requests, MOST_A_DAY.requests) },
    { name: 'rows read', percent: percentOf(rowsRead, MOST_A_DAY.rowsRead) },
    { name: 'rows written', percent: percentOf(rowsWritten, MOST_A_DAY.rowsWritten) },
  ].flatMap(({ name, percent }) => {
    const step = STEPS.find((least) => percent >= least);
    return step === undefined ? [] : [{ name, percent, step }];
  });
  if (reached.length === 0) return;

  const { day } = today();
  const remember = env.DB.prepare(
    'INSERT INTO counters (key, count, expires) VALUES (?, 1, ?) ON CONFLICT DO NOTHING',
  );
  const answers = await env.DB.batch(
    reached.map(({ name, step }) => remember.bind(`usage:${day}:${name}:${step}`, (day + WEEK + 1) * DAY)),
  );
  const news = reached.filter((_, index) => answers[index]?.meta.changes === 1);
  if (news.length === 0) return;

  const busyDays = await countBusyDays(env.DB, day);
  const used = news.map(({ name, percent }) => `${percent}% of today's ${name}`).join(', ');
  const often = busyDays >= BUSY_DAYS ? ` It was over 50% on ${busyDays} of the last ${WEEK} days.` : '';
  await postAlert(env, `Used ${used}.${often}`);
}

const percentOf = (used: number, most: number): number => Math.floor((used / most) * 100);

async function askCloudflare(env: Env): Promise<{ requests: number; rowsRead: number; rowsWritten: number }> {
  const day = new Date(today().day * DAY * 1000).toISOString();
  const answer = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.USAGE_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      query: QUERY,
      variables: { account: env.CLOUDFLARE_ACCOUNT, from: day, day: day.slice(0, 10) },
    }),
    signal: AbortSignal.timeout(8000),
  });
  const { data } = await answer.json<Answer>();
  const account = data?.viewer.accounts[0];
  if (account === undefined) throw new Error('Cloudflare did not say how much we used.');
  // Without any use today, the lists are empty.
  return {
    requests: account.workersInvocationsAdaptive[0]?.sum.requests ?? 0,
    rowsRead: account.d1AnalyticsAdaptiveGroups[0]?.sum.rowsRead ?? 0,
    rowsWritten: account.d1AnalyticsAdaptiveGroups[0]?.sum.rowsWritten ?? 0,
  };
}

async function countBusyDays(db: D1Database, day: number): Promise<number> {
  const found = await db
    .prepare(
      `SELECT COUNT(DISTINCT substr(key, 1, length('usage:00000'))) AS days FROM counters
       WHERE key > ? AND key < 'usage;'`,
    )
    .bind(`usage:${day - WEEK + 1}`)
    .first<{ days: number }>();
  return found?.days ?? 0;
}
