# Instagram Reel Director

Takes a creator from a reel idea to a finished vertical video: suggested ideas, a script in parts,
feedback on each clip, and an edited reel to post.

This is an early version, being built one pull request at a time.

## Run it

You need Node 24 (or 22), pnpm, ffmpeg and Docker (or your own Postgres).

```sh
pnpm install
cp .env.example .env
docker compose up -d
pnpm db:migrate
pnpm dev
```

Run `pnpm worker` in a second terminal. It checks and converts the clips you
upload, and has Gemini watch them. Restart it after changing `.env`.

Nothing in the app is faked. Signing in needs a Meta app, which [docs/instagram.md](docs/instagram.md)
sets up, and ideas and scripts need `GEMINI_API_KEY` in `.env`. While a setting is missing the app
still runs, and says which one where it is needed. The first sign-in is turned away with
the account ID to put in `ALLOWED_INSTAGRAM_IDS`.

To get a free key, sign in at [Google AI Studio](https://aistudio.google.com/api-keys), choose
"Create API key" and leave billing off. On the free tier Google may use what the app sends to improve
its products, and people there may read it
([terms](https://ai.google.dev/gemini-api/terms)). Your limits are shown
[here](https://aistudio.google.com/rate-limit).

Integration tests use a second database: `docker compose exec postgres createdb -U reel reel_test`.
Browser tests make their own, `reel_e2e`, so the app can stay open while they run.

`pnpm check` runs the fast checks, `pnpm test:fail-first` tries new unit tests on the old code, and
`pnpm test:e2e` runs the browser tests.

## Find out more

- [How the app is put together](docs/architecture.md)
- [How code is written here](docs/conventions.md)
- [Decisions and why](docs/decisions.md)
- [What happens to a pull request](docs/ci.md)
- [Deploying to Railway](docs/deploy.md), which is on hold for now
