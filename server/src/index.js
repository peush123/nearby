import { loadConfig } from './config.js';
import { createApp } from './app.js';

const cfg = loadConfig();
const app = createApp(cfg);
app.server.listen(cfg.port, () => {
  console.log(`Nearby server running on http://localhost:${cfg.port}  (${cfg.production ? 'production' : 'development'})`);
  console.log(`Website address allowed: ${cfg.corsOrigins.join(', ')}`);
  console.log(`Online payments: ${cfg.onlinePayments ? 'ON' : 'OFF (set RZP_KEY_ID and RZP_KEY_SECRET)'}`);
});
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => app.close().then(() => process.exit(0)));
