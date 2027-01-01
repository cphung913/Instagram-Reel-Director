# What happens to a pull request

| Check          | What it does                                                             | Blocks a merge              |
| -------------- | ------------------------------------------------------------------------ | --------------------------- |
| CI passed      | Everything in the next section that the change can affect                | Yes                         |
| Agent approval | Waits, in yellow, until a Claude reviewer has approved that exact commit | Yes                         |
| CodeQL         | GitHub's own code scanning                                               | Reports in the Security tab |

No agent runs on GitHub, and no Claude secret is needed there. Reviews run from the Claude app. How
they work and what they look for is in [.github/review](../.github/review/README.md).

Dependabot opens weekly update pull requests. They need an agent review like any other.

After a merge, Railway deploys `main` and the live site is checked. See [deploy.md](deploy.md).

## What runs when

A pull request runs what its changes can affect. `main` runs everything after each merge.

| Job                                                     | On a pull request                                                                           | On `main`                 |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------- |
| Formatting                                              | Always                                                                                      | Always                    |
| Lint, types, migrations, workflow lint                  | Unless only text changed                                                                    | Always                    |
| Unit and integration tests                              | The test files that import something that changed, directly or through other files          | All, with coverage limits |
| Playwright on desktop Chrome and iPhone Safari's engine | The journey from sign-in to a finished video, and the tests tagged with what changed        | All                       |
| The production image, started and checked               | When settings, dependencies, the Dockerfile, the speech model or how the app starts changed | Always                    |
| Dependency audit                                        | When dependencies changed                                                                   | Always                    |

`.github/scripts/ci-plan.mjs` makes the choice, and each run's summary page shows it. A file that the
script doesn't know runs everything, so a new kind of file is slow rather than untested.

### Tags

Every browser test has one or more tags that say which part of the app it covers, such as `@film`:

```ts
test("a take plays only for its owner", { tag: "@film" }, async ({ page }) => {
```

The `areas` list in the script says which tags cover which code. Code that isn't on the list runs
every browser test. `@core` marks the whole journey, which runs for any change to app code in `src`.
A new tag needs an area, and `tests/unit/ci-plan.test.ts` fails without one. That test runs for every
change to code.

CI labels each pull request with the tags it runs, such as `tests: film`. Add a label by hand to run
more, or `tests: all` for every browser test. Removing one doesn't skip tests that the changed files
ask for.

Unit and integration tests need no tags, because their imports already say what they cover.

### Reading the result

"CI passed" compares the results with that choice. A job that was skipped without being left out on
purpose fails it.

Browser tests spread over more machines as tests are added, one for every 16 and six at most. Tests
within a file stay on one machine, so split a long file.

## When main fails

A pull request can pass and still break a test it didn't run. The full run on `main` then opens an
issue called "Main is failing its tests". Merge nothing but the fix until it closes, which it does by
itself once `main` passes. Railway doesn't deploy a commit whose checks failed.

Full runs on `main` go one at a time. Merges that arrive meanwhile share the next run, and GitHub
shows the older ones of those as cancelled. When a shared run fails, look at every merge since the
last run that passed.

## Set up once

In Settings, Rules, Rulesets, choose "Import a ruleset" and pick
[.github/ruleset-main.json](../.github/ruleset-main.json). `main` then changes only through a pull
request that passed CI and was approved by an agent reviewer, with every review thread resolved.
