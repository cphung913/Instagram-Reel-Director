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
pnpm speech-model
pnpm dev
```

Run `pnpm worker` in a second terminal, or [in Docker](#video-on-a-mac). It checks and converts the
clips you upload, has Gemini watch them, and builds the reel. Restart it after changing `.env`.

`pnpm speech-model` downloads 100 MB once: [Parakeet TDT-CTC
110M](https://huggingface.co/nvidia/parakeet-tdt_ctc-110m) by NVIDIA
([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), converted by
[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx). It hears the words for captions on your own
computer, in English. The Docker image comes with it.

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

### Video on a Mac

iPhones film in HDR, and converting that takes an ffmpeg with the `zscale` filter. Captions take the
`ass` filter. Homebrew's plain `ffmpeg` has neither. `ffmpeg-full` has both, but Homebrew doesn't put it on the PATH by itself:

```sh
brew install ffmpeg-full
export PATH="$(brew --prefix ffmpeg-full)/bin:$PATH"   # also add this line to ~/.zshrc
ffmpeg -filters | grep -E " (zscale|ass) "              # prints two lines when it works
```

Or run the worker in Docker, whose ffmpeg has both:

```sh
docker build -t reel-director .
docker run --rm --init --name reel-worker -v "$PWD/.data:/app/.data" \
  --env-file <(grep '^GEMINI_' .env) \
  -e DATABASE_URL=postgres://reel:reel@host.docker.internal:5432/reel_dev \
  reel-director node_modules/.bin/tsx src/worker.ts
```

This passes only the Gemini settings from `.env`. The worker opens files from outside, so keep the
app's other secrets away from it. If you store clips in a bucket, pass its settings too. Build the
image again after updating the code.

Either way, stop the worker with Ctrl-C whenever you like. It goes on with unfinished work when it
starts again. The tests for HDR and captions need the filters too.

## Find out more

- [How the app is put together](docs/architecture.md)
- [How code is written here](docs/conventions.md)
- [Decisions and why](docs/decisions.md)
- [What happens to a pull request](docs/ci.md)
- [Deploying to Railway](docs/deploy.md), which is on hold for now
