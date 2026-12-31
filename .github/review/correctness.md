# Focus: does it work?

- Logic errors, wrong conditions, unhandled empty or missing values
- Races: double clicks, two tabs, a job that runs twice, a worker that stops halfway
- Failures a person would see: a lost edit, a stuck "processing" state, no way to retry
- Database changes that break the version still running while the new one deploys
- New behaviour with no test, and tests that would still pass if the new behaviour were removed. Run
  `pnpm test:fail-first <base>` or read its result in the "Unit and integration tests" job, then:
  - For each test it lists for the reviewer, name the line of new code that the test would catch if it
    broke. If you can't, or aren't sure, break that line in a scratch copy and run the test.
  - For each "Passes before" comment, check that the reason is true. "It's a refactor" isn't, when the
    pull request also changes what that code does.
  - Judge integration and end-to-end tests the same way, because the check doesn't run them.

  A test that proves nothing is blocking.
