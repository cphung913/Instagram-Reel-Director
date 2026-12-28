# What happens to a pull request

| Check        | What it does                                                                                                                                                                                                                                 | Blocks a merge              |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| CI passed    | Formatting, lint, types, migrations matching the schema, workflow lint, unit and integration tests with coverage limits, Playwright on desktop Chrome and iPhone Safari's engine, the production image started and checked, dependency audit | Yes                         |
| Agent review | A Claude reviewer reads the change for bugs, missing tests, leaks and unsafe input, and approves that exact commit                                                                                                                           | Yes                         |
| CodeQL       | GitHub's own code scanning                                                                                                                                                                                                                   | Reports in the Security tab |

Agent reviews run from the Claude app, not in CI. How they work and what they look for is in
[.github/review](../.github/review/README.md).

Two agents can also run on GitHub, when asked. They need the optional setup below:

- Mention `@claude` in an issue or pull request to ask a question or request a change.
- Add the `autofix` label to a pull request to let Claude fix failing CI. It stops after two
  attempts in a row. Add it before CI finishes, or re-run the failed CI afterwards.

Dependabot opens weekly update pull requests. They need an agent review like any other.

After a merge, Railway deploys `main` and the live site is checked. See [deploy.md](deploy.md).

## Set up once

**Branch rules.** In Settings, Rules, Rulesets, choose "Import a ruleset" and pick
[.github/ruleset-main.json](../.github/ruleset-main.json). `main` then changes only through a pull
request that passed CI and the agent review, with every review thread resolved.

Only for `@claude` and `autofix`:

1. Run `claude setup-token` on your computer and save the result as a repository secret named
   `CLAUDE_CODE_OAUTH_TOKEN` (Settings, Secrets and variables, Actions). This uses your Claude
   subscription. An `ANTHROPIC_API_KEY` secret works too and is billed by use.
2. [Install the Claude GitHub App](https://github.com/apps/claude) on this repository.
3. Create a label named `autofix`.
