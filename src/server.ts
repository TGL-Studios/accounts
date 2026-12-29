import { createServer } from 'node:http';
import { Troubles } from './alerts/troubles';
import { databasePath, readAlertWebhook, readBackups, readConfig, readPort } from './config';
import { Database } from './database';
import { Door } from './http/door';
import { Files } from './http/files';
import { createListener } from './http/listener';
import { scheduleJobs } from './jobs/schedule';
import { migrate } from './migrate';
import { Limits } from './security/limits';
import { createService, SERVER_OPTIONS, stopWith } from './service';

const config = readConfig();
const db = new Database(databasePath());
migrate(db, 'migrations');

const env = { ...config, db, limits: new Limits() };
const { report } = new Troubles({ origin: env.origin, alertWebhook: readAlertWebhook() });
const service = createService(env, new Files('public'), report);
const server = createServer(
  SERVER_OPTIONS,
  createListener({ origin: env.origin, door: new Door(report), answer: service, report }),
);
stopWith(server, () => {
  db.close();
});
server.listen(readPort(), () => {
  console.log(JSON.stringify({ kind: 'started' }));
});
scheduleJobs(env, readBackups(), report);
