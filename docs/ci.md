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

| Job                                                     | On a pull request                                                                        | On `main`                 |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------- |
| Format, lint, types, migrations, workflow lint          | Always                                                                                   | Always                    |
| Unit and integration tests                              | The test files that import something that changed, directly or through other files       | All, with coverage limits |
| Playwright on desktop Chrome and iPhone Safari's engine | The journey from sign-in to a finished video, and the tests of the features that changed | All                       |
| The production image, started and checked               | When settings, dependencies, the Dockerfile or how the app starts changed                | Always                    |
| Dependency audit                                        | When dependencies changed                                                                | Always                    |

`.github/scripts/ci-plan.mjs` makes the choice, and each run's summary page shows it. A file that the
script doesn't know runs everything, so a new kind of file is slow rather than untested. App code
outside the script's `areas` list runs every browser test. When a feature gets its own browser tests,
add its files there.

"CI passed" compares the results with that choice. A job that was skipped without being left out on
purpose fails it.

Browser tests spread over more machines as spec files are added, one per four files and six at most.
Tests within a file stay on one machine, so split a long file.

To run everything on a branch, choose "Run workflow" for CI in the Actions tab.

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
