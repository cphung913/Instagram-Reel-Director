# What happens to a pull request

| Check                      | What it does                                                                                                                                                                                                                                 | Blocks a merge                                            |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| CI passed                  | Formatting, lint, types, migrations matching the schema, workflow lint, unit and integration tests with coverage limits, Playwright on desktop Chrome and iPhone Safari's engine, the production image started and checked, dependency audit | Yes                                                       |
| Agent review (correctness) | Claude reads the change for bugs, races and missing tests                                                                                                                                                                                    | Yes, when it finds a blocking problem or gives no verdict |
| Agent review (security)    | Claude reads it for leaks, missing ownership checks and unsafe input                                                                                                                                                                         | Same                                                      |
| CodeQL                     | GitHub's own code scanning                                                                                                                                                                                                                   | Reports in the Security tab                               |

The reviewers comment on lines and keep one summary comment each, updated on every push. What they
look for is in [.github/review](../.github/review), so changing the review means editing those files.

Two more agents run only when asked:

- Mention `@claude` in an issue or pull request to ask a question or request a change.
- Add the `autofix` label to a pull request to let Claude fix failing CI. It stops after two
  attempts in a row.

Dependabot opens weekly update pull requests. The agent reviews skip those, and pull requests from
forks, because GitHub gives neither access to secrets.

After a merge, Railway deploys `main` and the live site is checked. See [deploy.md](deploy.md).

## Set up once

1. **Claude credential.** Run `claude setup-token` on your computer and save the result as a
   repository secret named `CLAUDE_CODE_OAUTH_TOKEN` (Settings, Secrets and variables, Actions).
   This uses your Claude subscription. An `ANTHROPIC_API_KEY` secret works too and is billed by use.
   Until one is set, the agent reviews pass with a warning **without reviewing anything**.
2. **Claude GitHub App.** [Install it](https://github.com/apps/claude) on this repository.
   `@claude` and `autofix` need it; the reviews do not.
3. **Branch rules.** In Settings, Rules, Rulesets, choose "Import a ruleset" and pick
   [.github/ruleset-main.json](../.github/ruleset-main.json). `main` then changes only through a pull
   request whose required checks pass.
4. **Label.** Create a label named `autofix`.
