import { statfs } from 'node:fs/promises';
import type { Env } from '../env';
import { HOUR } from '../settings';
import { backUp, type Backups } from './back-up';
import { cleanUp } from './clean-up';
import { finishDeletions } from './finish-deletions';

const FIRST_AFTER = 60_000;
const LEAST_SPACE = 2 * 1024 ** 3;

type Report = (trouble: string) => void;
type Jobs = Readonly<Record<string, () => unknown>>;

/** One after the other. A job that fails is reported, and doesn't stop the others. */
export async function runJobs(jobs: Jobs, report: Report): Promise<void> {
  for (const [name, job] of Object.entries(jobs)) {
    try {
      // oxlint-disable-next-line no-await-in-loop
      await job();
    } catch (error) {
      console.error(
        JSON.stringify({ kind: 'job', job: name, name: error instanceof Error ? error.name : 'unknown' }),
      );
      report(`job ${name}`);
    }
  }
}

async function checkSpace(folder: string, report: Report): Promise<void> {
  const { bavail, bsize } = await statfs(folder);
  if (bavail * bsize < LEAST_SPACE) report('less than 2 GB of disk space left');
}

/** Every hour, and the first time a minute after the start. */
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
