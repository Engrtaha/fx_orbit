// Removes a trade from the shared archive (data/fxorbit.db) for good.
//   npm run db:delete-trade -- T-1023 "bad US100 price"
// Reload any open FxOrbit tab afterwards so it drops the trade from view; even
// if it does not, the archive refuses to take the id back.
import { deleteTrade, DB_FILE } from '../server/db/sqlite.js';

const [id, ...why] = process.argv.slice(2);
if (!id) {
  console.error('usage: npm run db:delete-trade -- <trade id> [reason]');
  process.exit(1);
}
const removed = await deleteTrade(id, why.join(' ') || null);
if (removed == null) {
  console.error(`could not open ${DB_FILE}`);
  process.exit(1);
}
console.log(removed ? `Deleted ${id} from ${DB_FILE}; it can no longer be written back.` : `${id} was not in the archive; it is now blocked from being written back.`);
