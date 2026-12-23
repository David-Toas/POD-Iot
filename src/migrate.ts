import { Db, migrate } from './common/db';

async function main() {
  const db = new Db();
  await migrate(db);
  await db.onModuleDestroy();
  console.log('Migrations applied');
}
void main();
