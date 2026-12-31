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

The example settings use a stand-in for Instagram, so "Continue with Instagram" signs straight in.
Gemini has no stand-in: ideas and scripts need `GEMINI_API_KEY` in `.env`. Without it, the app says
what is missing instead of making something up. While you use the stand-in sign-in with a key, start
the website with `pnpm dev -H localhost`, so nobody else on your network can sign in and use it up.

To get a free key, sign in at [Google AI Studio](https://aistudio.google.com/api-keys), choose
"Create API key" and leave billing off. On the free tier Google may use what the app sends to improve
its products, and people there may read it
([terms](https://ai.google.dev/gemini-api/terms)). Your limits are shown
[here](https://aistudio.google.com/rate-limit).

To sign in with a real Instagram account, follow [docs/instagram.md](docs/instagram.md).

Integration tests use a second database: `docker compose exec postgres createdb -U reel reel_test`.

`pnpm check` runs the fast checks, `pnpm test:fail-first` tries new unit tests on the old code, and
`pnpm test:e2e` runs the browser tests.

## Find out more

- [How the app is put together](docs/architecture.md)
- [How code is written here](docs/conventions.md)
- [Decisions and why](docs/decisions.md)
- [What happens to a pull request](docs/ci.md)
- [Deploying to Railway](docs/deploy.md), which is on hold for now
