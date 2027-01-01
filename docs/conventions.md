# How code is written here

Lint, types and `tests/unit/project-rules.test.ts` enforce what they can, and their messages say what
to do. This page covers what they can't check. The rules that matter most are in
[CLAUDE.md](../CLAUDE.md).

## Reading and changing data

- Put the user's ID in the query itself. `getClip` in `src/server/clips.ts` shows how. Don't load a
  row first and compare the owner afterwards. A function that takes only a part's or reel's ID, such
  as `listClips`, may only get IDs from a reel that was looked up for this user.
- Answer the same way for something that doesn't exist and something that belongs to someone else.
- Change a reel's parts inside `changePart`. It locks the reel, so two changes can't mix.
- Make a repeated request harmless. People tap twice, reload, and lose answers on a bad connection.
  `decideIdea` only touches pending ideas, and `finishUpload` stops when the clip is already there.
- Give a script part's text a version, and refuse a change based on an old one. `savePart` does this
  and keeps what was typed. The profile has no version, so there the last save wins.
- Wrap a user's slow work that costs money or uses up a limit in `oneAtATime`, so a second tab
  doesn't spend twice.
- Delete files last inside the transaction. If that fails, the rows stay and the user can try again.
- Expect the worker to find its clip or reel deleted. Its job carries the folder so it can clean up.

## Errors

- Throw `UserError` when the user can do something about it. Its message is shown as it is.
- Throw anything else for a fault of the app. The user sees a general message, and the log gets the
  details.
- Return from server actions through `withUser`. It finds the signed-in user and turns errors into
  messages.
- Never put a token, a query string or text a person wrote into an error message.

## Input from outside

- Read what people type, IDs and numbers with `text`, `idFrom` and `wholeNumber` from
  `src/server/fields.ts`. Compare the value of a pressed button with the ones you expect.
- Check answers from other services with a Zod schema, as `src/server/instagram/live.ts` does.
- Send people's text to Gemini through `data()` in `src/server/gemini.ts`. It marks the text
  as material, so words inside it aren't taken as instructions.
- Open an uploaded file only with `upload()` from `src/media/run.ts`. Without it, a playlist that
  poses as a video could make ffmpeg open other files.

## Pages and forms

- Use `ActionForm` with `SavedText` and `SavedInput`. They keep typed text after a failure, block
  double sends, and stay locked until the page can handle a tap.
- Don't wait for a server action inside a React transition, which `useActionState` does. No other page
  can open until it ends. `useAnswer` waits without one.
- Give a form `keep` when losing its typing would hurt. Links then save it first, and a reload or the
  back button brings it back. Its action returns `goTo` instead of redirecting, so the form knows that
  the typing was saved.
- Say what happened and what to do next. Use plain words, no codes and no blame.
- Use real labels, headings and buttons. The Playwright tests find things by them and check
  accessibility with axe.
- Make every page work at phone size first. Reels are filmed on a phone.

## Style

- Name things in plain words: `takes`, `pieces`, `forgetOlder`.
- Write a comment only for a reason the code can't show, such as a limit set by Railway or a phone.
- Give a number with a meaning a name. Say where it comes from when that isn't plain.
- Keep a helper in the file that uses it until a second file needs it.

## Tests

| Kind        | Where               | What it is for                                                     |
| ----------- | ------------------- | ------------------------------------------------------------------ |
| Unit        | `tests/unit`        | Logic, answers from other services, settings                       |
| Integration | `tests/integration` | The database, the queue and ffmpeg, for real                       |
| End to end  | `tests/e2e`         | What a person does, on desktop and phone sizes, with faked network |
| Smoke       | `tests/smoke`       | The production image in CI, and the live site after a deploy       |

- Test what a user or caller can notice, not how the code does it.
- Make a new user in each test with `createUser` or `signIn`. Tests then don't depend on each other.
- Cover the other user, the double tap and the failure halfway, not only the good path.
- Make test videos with `makeClip`. No real footage goes in this repository.

### Tests that fail first

A test that also passes without the change proves nothing about it. Write the test, run it, and see
it fail for the reason you expect. Then write the code.

`pnpm test:fail-first` checks this for unit tests, and CI runs it on every pull request. It takes the
code from before the change, puts the new `tests` folder on it, and runs each new or edited unit test
there. A new name or layout doesn't count as an edit, and in a `test.each` table only new rows count.

- **It fails on an expectation.** The test is proven.
- **It passes.** CI refuses it. Make the test notice the change, or delete it. Some good tests pass
  before: one for behaviour that had no test, or one edited in a refactor. Say why in a comment
  directly above it, such as `// Passes before: nothing covered an empty profile.` Above a `describe`
  the comment covers the group, and above the first import the whole file. A comment left from an
  earlier change doesn't count, and CI refuses one that isn't needed.
- **It fails only because something new is missing**, such as a function, a constant or a file. An
  empty test of a new file fails like that too, so this isn't proof. CI lets it through and lists it
  for the reviewer. Prove it yourself: break the new behaviour, see the test fail, and put it back.
- **It never runs**, and not because something new is missing. CI refuses it.

When only tests changed, there is no older code to compare with, so all of them go to the reviewer.
The check doesn't notice a changed helper around a test. It leaves out integration and end-to-end
tests, which need a database, ffmpeg or a browser. Write those to fail first too, and see it yourself.

## Common changes

**Add a setting.** Add it to `src/env.ts`, `.env.example`, `.railway/railway.ts` and
[deploy.md](deploy.md). If the worker needs it, add it to `shared` in `src/env.ts`.

**Change a table.** Edit `src/db/schema.ts`, then run `pnpm db:generate --name what-changed`. The
running version must still work after the migration.

**Remove a column.** Drizzle names every column of `schema.ts` in its queries, even ones no code uses.
Dropping a column therefore breaks the running version until that version's schema no longer has it.
It takes two releases:

1. Remove the column from `schema.ts` and generate the migration. Replace the `DROP COLUMN` in it with
   what lets new rows leave the column out, such as `ALTER COLUMN "fit" DROP NOT NULL`.
2. Once that version is live, run `pnpm db:generate --custom --name drop-fit` and write the
   `DROP COLUMN` in the empty file.

**Rename a column.** Two versions run side by side during a release, so it takes several:

1. Add the new column, nullable or with a default. Write both, but keep reading the old one.
2. Once that is live, copy the old column into the new one in a migration, wherever they differ, and
   read the new one. Keep writing both, because the previous version still reads the old one.
3. Once that is live, remove the old column as above.

**Add a kind of worker job.** Add it to `Job` in `src/server/queue.ts` and handle it in
`src/worker.ts`. A job can run twice, so check the saved status before doing the work. When
`isStopping()`, pass a failure on instead of saving it, because the next worker does the job again.
Keep temporary files in `inWorkFolder`, which a later worker can clear. Give the job a queue of its
own, or release the worker's part before the website sends it. A worker from before January 2027 takes
any job in the `media` queue that it doesn't know for an export, finds no export, and deletes the
folder that the job names.

**Make a rule.** Add a check to `eslint.config.mjs` or a test, with a message that says what to do
instead. Write it here only if a check can't hold it.
