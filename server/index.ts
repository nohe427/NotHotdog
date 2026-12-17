import 'dotenv/config';
import { createApp } from './classifyRoute.js';

const port = Number(process.env.PORT) || 3001;
const app = createApp();

app.listen(port, () => {
  console.log(`SeeFood server listening on http://127.0.0.1:${port}`);
});
