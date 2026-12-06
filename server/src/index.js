import 'dotenv/config';
import { createDatabase } from './db.js';
import { seedIfEmpty } from './seed.js';
import { createApp } from './app.js';

const PORT = Number(process.env.PORT || 4000);
const db = createDatabase();
seedIfEmpty(db);

const app = createApp(db);
app.listen(PORT, () => {
  console.log(`HireFlow API listening on http://localhost:${PORT}`);
});
