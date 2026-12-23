import { Logger } from 'nestjs-pino';
import { createApp } from './app';
import { config } from './config';

async function main() {
  const app = await createApp();
  app.useLogger(app.get(Logger));
  await app.listen(config.PORT);
}
void main();
