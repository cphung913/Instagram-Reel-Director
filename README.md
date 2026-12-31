<p align="center">
  <img src="docs/images/banner.webp" alt="Reel Director. From a reel idea to a finished vertical video, one take at a time. Three phone screens show picking an idea, the finished reel and feedback on a take." width="100%">
</p>

<p align="center">
  <a href="https://github.com/cphung913/instagram-reel-director/actions/workflows/ci.yml"><img src="https://github.com/cphung913/instagram-reel-director/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="https://github.com/cphung913/instagram-reel-director/actions/workflows/codeql.yml"><img src="https://github.com/cphung913/instagram-reel-director/actions/workflows/codeql.yml/badge.svg?branch=main" alt="CodeQL status"></a>
  <img src="https://img.shields.io/badge/Next.js_16-000?logo=nextdotjs" alt="Next.js 16">
  <img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/Postgres-4169E1?logo=postgresql&logoColor=white" alt="Postgres">
  <img src="https://img.shields.io/badge/ffmpeg-007808?logo=ffmpeg&logoColor=white" alt="ffmpeg">
  <img src="https://img.shields.io/badge/built_with-Claude_Code-D97757" alt="Built with Claude Code">
</p>

Reel Director is a web app for people who film themselves talking to camera. It suggests reel ideas,
writes a script in parts, checks each clip you film, and cuts the clips into one vertical video.

I direct the project and AI agents write the code. I decide what gets built and what a change has to
pass before it merges. Claude agents work in parallel on separate pull requests, and each one is
reviewed by another agent that didn't write it.

[How it's built with agents](#how-its-built-with-agents) ·
[Engineering](#engineering) · [Run it](#run-it) · [Decisions and why](docs/decisions.md)

> **Status:** an early version that runs locally. It isn't deployed yet, and it hasn't been proven
> with a live Instagram account, real AI answers or footage from a phone.

## From idea to video

<table>
  <tr>
    <th width="25%">1. Pick an idea</th>
    <th width="25%">2. Shape the script</th>
    <th width="25%">3. Film each part</th>
    <th width="25%">4. Get the reel</th>
  </tr>
  <tr>
    <td><img src="docs/images/ideas.webp" alt="A suggested idea with buttons to film, save or reject it"></td>
    <td><img src="docs/images/script.webp" alt="A script part with what to say, what to film, framing and length"></td>
    <td><img src="docs/images/film.webp" alt="A take marked Try again, with the advice to film with the phone upright"></td>
    <td><img src="docs/images/finish.webp" alt="The finished reel, ready to play"></td>
  </tr>
  <tr>
    <td>Accepting or rejecting an idea, and saying why, shapes the next ones.</td>
    <td>Edit, reorder or rewrite any part. Later scripts learn from the edits.</td>
    <td>Every take is checked for sound, length, resolution and rotation.</td>
    <td>Silence is trimmed, volume evened out, and the takes joined into one MP4.</td>
  </tr>
</table>

<sub>Real screens with demo content. The ideas, the script and the drawn clips are made up.</sub>

## How it's built with agents

```mermaid
flowchart LR
  me([I set the goal]) --> build[An agent builds it<br>on its own branch]
  build --> pr[Pull request]
  pr --> ci{CI}
  pr --> review{A fresh agent<br>reviews it}
  ci -- fails --> build
  review -- blocking problem --> build
  ci -- passes --> merge([Merge])
  review -- approves this commit --> merge
```

**No change merges on its author's word.** A reviewer agent starts without the author's context and
reads the change for [correctness](.github/review/correctness.md) and
[security](.github/review/security.md). Its approval names one exact commit, so any new push needs
another look. [A small script](.github/scripts/agent-approval.mjs) turns that into a status which the
rules on `main` require, next to CI.

**The reviews find real bugs.** Reviewers found blocking problems in 10 of the first 13 merged pull
requests. Some of what they caught before it reached `main`:

| Found in review                                                 | What changed                                                                                                                 |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| A failed sign-in wrote the encrypted Instagram token to the log | [#2](https://github.com/cphung913/instagram-reel-director/pull/2): errors are logged without the values being saved          |
| A slow rewrite or an old tab silently replaced newer text       | [#5](https://github.com/cphung913/instagram-reel-director/pull/5): each part has a version, and outdated changes are refused |
| The planned host cuts off uploads after five minutes            | [#6](https://github.com/cphung913/instagram-reel-director/pull/6): clips go up in 4 MB pieces                                |
| After a rebuild, "Save or share" still sent the old video       | [#7](https://github.com/cphung913/instagram-reel-director/pull/7): a new video gets a new player and share button            |

**Rules are checks before they are instructions.** Agents can overlook a line of text, so project
rules live in [lint](eslint.config.mjs) where possible, with messages that say what to do instead.
[Tests](tests/unit/project-rules.test.ts) prove those rules fire. For example, no test can be skipped,
and server code can't import from pages. What a check can't hold is in [CLAUDE.md](CLAUDE.md), which
agents read before they start.

**Decisions are written down.** [docs/decisions.md](docs/decisions.md) says what was chosen, why, and
what would reopen it. It marks which calls were mine and lists the known gaps.

## Engineering

```mermaid
flowchart LR
  browser[Browser] --> web[Next.js website]
  web --> db[(Postgres)]
  web --> files[(Clips and videos)]
  web --> instagram[Instagram]
  web --> claude[Claude]
  db -- jobs --> worker[Worker with ffmpeg]
  worker --> db
  worker --> files
```

- **Uploads that survive a bad connection.** The browser sends clips in pieces and retries only the
  piece that was lost. Finishing an upload twice does no harm.
  ([clip-upload.tsx](src/components/clip-upload.tsx), [clips.ts](src/server/clips.ts))
- **Video processing off the request path.** A separate worker takes jobs from a queue in Postgres, so
  you can close the page while it works. It turns every take into upright 1080 by 1920, converts HDR
  to standard color, and finds silence relative to the speaker's own volume.
  ([convert.ts](src/media/convert.ts), [build.ts](src/media/build.ts))
- **Uploaded files are treated as hostile.** ffmpeg only opens a short list of video formats, so a
  playlist posing as a video can't make it read other files. It gets no secrets, and the worker gets
  only the database and the storage settings. ([run.ts](src/media/run.ts), [env.ts](src/env.ts))
- **Safe with two tabs open.** Changes to a reel lock it, stale edits are refused with the typing kept,
  and paid AI calls run one at a time for each user.
  ([scripts.ts](src/server/scripts.ts), [one-at-a-time.ts](src/server/one-at-a-time.ts))
- **AI output is checked like any other input.** Answers must match a schema, and people's text is
  marked as material so words inside it aren't taken as instructions. The app says so when a call
  fails, and never fills in with made-up content. ([claude.ts](src/server/writer/claude.ts))

### What CI runs on every pull request

| Check                | What it covers                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------- |
| Static               | Formatting, lint, types, workflow files, and that migrations match the schema and never change later |
| Unit and integration | 130+ tests, with a real Postgres and real ffmpeg, and coverage limits                                |
| End to end           | 30+ Playwright tests, each on desktop Chrome and iPhone Safari's engine, with accessibility checks   |
| Production image     | The Docker image is built, migrated, started and checked, website and worker                         |
| Security             | Dependency audit and CodeQL, with GitHub Actions pinned to exact commits                             |

## Run it

You need Node 24 (or 22), pnpm, ffmpeg and Docker (or your own Postgres).

```sh
pnpm install
cp .env.example .env
docker compose up -d
pnpm db:migrate
pnpm dev
```

Run `pnpm worker` in a second terminal. It checks and converts the clips you upload.

The example settings use a stand-in for Instagram, so "Continue with Instagram" signs straight in.
Claude has no stand-in: ideas and scripts need `ANTHROPIC_API_KEY` in `.env` and cost money. Without
it, the app says what is missing instead of making something up. While you use the stand-in sign-in
with a key, start the website with `pnpm dev -H localhost`, so nobody else on your network can sign
in and spend money on it.
Integration tests use a second database: `docker compose exec postgres createdb -U reel reel_test`.

`pnpm check` runs the fast checks and `pnpm test:e2e` the browser tests.

## Find out more

- [How the app is put together](docs/architecture.md)
- [How code is written here](docs/conventions.md)
- [Decisions and why](docs/decisions.md)
- [What happens to a pull request](docs/ci.md)
- [Deploying to Railway](docs/deploy.md), which is on hold for now
