# What happens to a pull request

| Check          | What it does                                                                                                                                                                                                                                 | Blocks a merge              |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| CI passed      | Formatting, lint, types, migrations matching the schema, workflow lint, unit and integration tests with coverage limits, Playwright on desktop Chrome and iPhone Safari's engine, the production image started and checked, dependency audit | Yes                         |
| Agent approval | Waits, in yellow, until a Claude reviewer has approved that exact commit                                                                                                                                                                     | Yes                         |
| CodeQL         | GitHub's own code scanning                                                                                                                                                                                                                   | Reports in the Security tab |

No agent runs on GitHub, and no Claude secret is needed there. Reviews run from the Claude app. How
they work and what they look for is in [.github/review](../.github/review/README.md).

Dependabot opens weekly update pull requests. They need an agent review like any other.

After a merge, Railway deploys `main` and the live site is checked. See [deploy.md](deploy.md).

## Set up once

In Settings, Rules, Rulesets, choose "Import a ruleset" and pick
[.github/ruleset-main.json](../.github/ruleset-main.json). `main` then changes only through a pull
request that passed CI and was approved by an agent reviewer, with every review thread resolved.
