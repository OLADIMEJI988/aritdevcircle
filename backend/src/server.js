import { assertConfig, config } from './config.js';
import { createApp } from './app.js';
import { closePool } from './db.js';

assertConfig();
const server = createApp().listen(config.port, () => console.log(`Game Centre API listening on :${config.port}`));
const stop = () => server.close(async () => { await closePool(); process.exit(0); });
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
