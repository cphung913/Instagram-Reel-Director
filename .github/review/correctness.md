# Focus: does it work?

- Logic errors, wrong conditions, unhandled empty or missing values
- Races: double clicks, two tabs, a job that runs twice, a worker that stops halfway
- Failures a person would see: a lost edit, a stuck "processing" state, no way to retry
- Database changes that break the version still running while the new one deploys
- Tests that would still pass if the new behaviour were removed, and new behaviour with no test
