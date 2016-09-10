'use strict';

/** Process entrypoint. */

const { createApp } = require('./app');
const { loadConfig } = require('./config');

function main() {
  const settings = loadConfig();
  const app = createApp({ config: settings });
  const server = app.listen(settings.port, () => {
    process.stdout.write(
      `${JSON.stringify({
        message: 'listening',
        service: 'summit-fulfilment-jobs',
        port: settings.port,
        env: settings.env,
      })}\n`,
    );
  });

  const shutdown = (signal) => {
    process.stdout.write(`${JSON.stringify({ message: 'shutting down', signal })}\n`);
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  return server;
}

if (require.main === module) main();

module.exports = { main };
