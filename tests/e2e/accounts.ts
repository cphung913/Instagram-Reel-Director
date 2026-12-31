// The website lets in only the accounts on its list, and reads that list once. So every account the
// tests may sign in with is decided before it starts.

const WORKERS = 40;
const PER_WORKER = 60;

/** New for each run, because the database keeps the last run's accounts. Workers inherit it. */
const run = (process.env.E2E_RUN ??= String(Date.now()));

const accountId = (worker: number, count: number) => `${run}${worker * PER_WORKER + count}`;

export const everyAccount = () =>
  Array.from({ length: WORKERS * PER_WORKER }, (_, i) => accountId(0, i)).join(",");

let used = 0;
/** An account nobody has signed in with yet. */
export function newAccount(worker: number): string {
  if (worker >= WORKERS || used >= PER_WORKER) throw new Error("Allow more accounts for the tests");
  return accountId(worker, used++);
}
