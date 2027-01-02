# Reel Director

A website that takes one creator from a reel idea to a finished vertical video.

## Commands

- `pnpm check` runs format, lint, types and all tests except the browser ones, with
  coverage. It needs Postgres (see README). Run it before every commit.
- `pnpm test:fail-first` runs your new and edited unit tests on the code from before the change.
- `pnpm test:e2e` builds the app and runs Playwright.
- `pnpm db:generate --name <what-changed>` writes a migration after `src/db/schema.ts` changes.
- `pnpm speech-model` downloads the model for captions. Tests don't need it.
- `pnpm format` fixes formatting.

## Read first

- `docs/architecture.md` before changing how parts of the app work together.
- `docs/conventions.md` before writing code.
- `docs/decisions.md` before undoing something that looks odd. Add an entry when you make a choice
  like that, and update these pages in the pull request that makes them wrong.
- Don't deploy, or run `railway` commands, until the owner says the app is done.

## Layout

- `src/app` pages and routes, kept thin. `src/server` the logic, taking the database as an argument.
- `src/server/instagram` and `src/server/gemini.ts` call the real services, and nothing in the app
  stands in for them. `src/server/writer` holds the prompts for text, and `src/server/critic` the
  ones for watching takes. Tests have stand-ins in `tests/support`: `fake-*.ts`, `gemini.ts`, and
  `outside-world.ts`, which answers network calls in browser tests.
- `src/worker.ts` a second process that takes video jobs from queues in Postgres
  (`src/server/queue.ts`). `src/media` holds everything that runs ffmpeg.
- `src/server/storage` clips in a folder locally and in a bucket when deployed. All files of a user
  sit under `users/<id>`, so deleting is by folder.
- `src/env.ts` every setting, checked at startup.
- `.claude` pstack, Lauren Tan's agent skills, copied by `scripts/update-pstack.sh`. Never edit it by
  hand; the script replaces it. Lint, formatting and CodeQL skip the whole folder, so keep the
  project's own scripts out of it.

## pstack

- Start a skill by typing its name: `/poteto-mode` before a task, or a single one such as
  `/how` or `/why`. When a skill names another, read `.claude/skills/<name>/SKILL.md`.
- They are copied in, not installed as a plugin, so drop the `pstack:` prefix that
  `.claude/docs/harness/claude-code.md` puts on commands and agents.
- The rules below win over anything a skill says, above all on merging.

## Rules

Lint, types and `tests/unit/project-rules.test.ts` hold the rules a check can enforce, and their
messages say what to do instead. When a mistake happens twice, add a check there before a line here.
Turn a rule off only on the line that needs it, with the reason.

- This repository is public. No secrets, personal details or real clips in code, tests or fixtures.
- Work on a branch and open a pull request; `main` only changes through one. Keep each pull request
  to one piece of work.
- No pull request merges before an agent reviewer approves its latest commit. See
  `.github/review/README.md`. Never approve a change you wrote yourself without a fresh reviewer.
- Pull requests run only the tests their changes can affect, and `main` runs them all. While the issue
  "Main is failing its tests" is open, merge only the fix. See `docs/ci.md`.
- Merge a pull request into `main` yourself once its latest commit has both "Agent approval" and
  "CI passed" and includes everything on `main`. Don't ask the owner first.
- Write the test first and watch it fail. Every new or edited unit test must fail on the code from
  before the change and pass after it. `pnpm test:fail-first` checks this, and so does CI. See "Tests
  that fail first" in `docs/conventions.md`. Never skip or loosen a test to get green.
- Anything read or written for a user is looked up by that user's ID, never by its own ID alone.
- Instagram tokens are stored encrypted, and never logged, sent to the browser or put in an error.
  Log errors with `logError`, because database errors carry the values being saved.
- A migration must work with the version still running, because that one serves until the new one is
  up.
- Every change to a reel's parts goes through `changePart`, which locks the reel.
- Uploaded files are only opened with the `upload()` arguments in `src/media/run.ts`.
- The app never pretends. When a key is missing or a call fails, it says what is wrong. It never shows
  made-up content or quietly does something else instead.
- Tests use no network and no real accounts.
- Text on screen is plain and says what happened and what to do next.
