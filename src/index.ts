import { waitUntil } from 'cloudflare:workers';
import { reportTrouble } from './alerts/troubles';
import { checkUsage } from './alerts/usage';
import { Visit } from './http/visit';
import { cleanUp } from './jobs/clean-up';
import { finishDeletions } from './jobs/finish-deletions';
import { route } from './router';

const NIGHTLY_HOUR = 4;

const HOURLY = [finishDeletions, checkUsage];
const NIGHTLY = [cleanUp];

export default {
  fetch: (request, env): Promise<Response> =>
    route(new Visit(request, env), (trouble) => {
      waitUntil(reportTrouble(env, trouble));
    }),

  async scheduled({ scheduledTime }, env): Promise<void> {
    const isNight = new Date(scheduledTime).getUTCHours() === NIGHTLY_HOUR;
    for (const job of isNight ? [...HOURLY, ...NIGHTLY] : HOURLY) {
      try {
        // oxlint-disable-next-line no-await-in-loop
        await job(env);
      } catch (error) {
        const name = error instanceof Error ? error.name : 'unknown';
        console.error(JSON.stringify({ kind: 'job', job: job.name, name }));
        // oxlint-disable-next-line no-await-in-loop
        await reportTrouble(env, `job ${job.name}`);
      }
    }
  },
} satisfies ExportedHandler<Env>;
