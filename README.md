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

Run `pnpm worker` in a second terminal. It checks and converts the clips you upload.

Nothing in the app is faked. Signing in needs a Meta app, which [docs/instagram.md](docs/instagram.md)
sets up, and ideas and scripts need `ANTHROPIC_API_KEY` in `.env` and cost money. While a setting is
missing the app still runs, and says which one where it is needed.
Integration tests use a second database: `docker compose exec postgres createdb -U reel reel_test`.

`pnpm check` runs the fast checks and `pnpm test:e2e` the browser tests.
[docs/ci.md](docs/ci.md) explains what happens to a pull request, and
[docs/deploy.md](docs/deploy.md) how it gets to Railway.
