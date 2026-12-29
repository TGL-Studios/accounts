import { createServer } from 'node:http';
import { Troubles } from './alerts/troubles';
import { databasePath, readBackups, readConfig } from './config';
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
const { report } = new Troubles(env);
const service = createService(env, new Files('public'), report);
const server = createServer(SERVER_OPTIONS, createListener(env.origin, new Door(report), service));
stopWith(server, () => {
  db.close();
});
server.listen(Number(process.env['PORT'] ?? 8080), () => {
  console.log(JSON.stringify({ kind: 'started' }));
});
scheduleJobs(env, readBackups(), report);
