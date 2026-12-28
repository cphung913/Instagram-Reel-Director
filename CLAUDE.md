# Reel Director

A website that takes one creator from a reel idea to a finished vertical video.

## Commands

- `pnpm check` runs format, lint, types and unit tests with coverage. Run it before every commit.
- `pnpm test:e2e` builds the app and runs Playwright.
- `pnpm format` fixes formatting.

## Rules

- This repository is public. No secrets, personal details or real clips in code, tests or fixtures.
- Work on a branch and open a pull request; `main` only changes through one. Keep each pull request
  to one piece of work.
- No pull request merges before an agent reviewer approves its latest commit. See
  `.github/review/README.md`. Never approve a change you wrote yourself without a fresh reviewer.
- New behaviour comes with a test that fails without it. Never skip or loosen a test to get green.
- Tests use no network and no real accounts.
- Text on screen is plain and says what happened and what to do next.
- Pin GitHub Actions to a commit, with the version in a comment.
