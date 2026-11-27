import 'dotenv/config';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { LAB_NAME } from '@shared/index';
import { createApp } from './app';
import { loadConfig } from './config';

const config = loadConfig();
for (const warning of config.configWarnings) config.logger.warn(warning);

const lab = createApp(config);
const server = http.createServer(lab.app);

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(
      `Port ${config.port} is already in use. Is ${LAB_NAME} already running? ` +
        `To use another port, set PORT, for example PORT=${config.port + 1}.`,
    );
  } else {
    console.error(`${LAB_NAME} could not start: ${error.message}`);
  }
  process.exit(1);
});

server.listen(config.port, config.host, () => {
  const { port } = server.address() as AddressInfo;
  console.log(`${LAB_NAME} running at http://${config.host}:${port}`);
});

let stopping = false;
function shutdown(): void {
  if (stopping) process.exit(1);
  stopping = true;
  void lab.close();
  server.close(() => process.exit(0));
  server.closeIdleConnections();
  setTimeout(() => {
    server.closeAllConnections();
    process.exit(0);
  }, 1000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
