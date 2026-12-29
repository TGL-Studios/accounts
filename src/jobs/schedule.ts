import { statfs } from 'node:fs/promises';
import { logError } from '../alerts/errors';
import type { Env } from '../env';
import { HOUR } from '../settings';
import { backUp, type Backups } from './back-up';
import { cleanUp } from './clean-up';
import { finishDeletions } from './finish-deletions';

const FIRST_AFTER = 60_000;
const LEAST_SPACE = 2 * 1024 ** 3;

type Report = (trouble: string) => void;
type Jobs = Readonly<Record<string, () => unknown>>;

export async function runJobs(jobs: Jobs, report: Report): Promise<void> {
  for (const [name, job] of Object.entries(jobs)) {
    try {
      // oxlint-disable-next-line no-await-in-loop
      await job();
    } catch (error) {
      logError({ kind: 'job', job: name }, error);
      report(`job ${name}`);
    }
  }
}

async function checkSpace(folder: string, report: Report): Promise<void> {
  const { bavail, bsize } = await statfs(folder);
  if (bavail * bsize < LEAST_SPACE) report('less than 2 GB of disk space left');
}

export function scheduleJobs(env: Env, backups: Backups, report: Report): void {
  const jobs = {
    deletions: (): Promise<number> => finishDeletions(env),
    'clean-up': (): Promise<void> => cleanUp(env),
    space: (): Promise<void> => checkSpace(backups.data, report),
    backup: (): Promise<void> => backUp(env.db, backups),
  };
  const run = (): void => {
    void runJobs(jobs, report);
  };
  setTimeout(run, FIRST_AFTER).unref();
  setInterval(run, HOUR * 1000).unref();
}
