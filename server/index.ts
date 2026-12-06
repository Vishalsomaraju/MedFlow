import 'dotenv/config';
import { createApp } from './app';

function parsePort(rawPort: string | undefined): number {
  if (!rawPort) return 3001;
  const parsed = Number(rawPort);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new RangeError('PORT must be an integer between 1 and 65535.');
  }
  return parsed;
}

const port = parsePort(process.env.PORT);
const app = createApp();

app.listen(port, () => {
  console.info(`[MedFlow] Server listening on http://localhost:${port}`);
});
