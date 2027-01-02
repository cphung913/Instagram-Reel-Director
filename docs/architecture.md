# How the app is put together

Reel Director is one Next.js website, one worker and one Postgres database. Video files sit in a
bucket, or in a local folder during development.

```mermaid
flowchart LR
  browser[Browser] --> web[Website]
  web --> db[(Postgres)]
  web --> files[(Clips and videos)]
  web --> instagram[Instagram]
  web --> gemini[Gemini]
  db -- jobs --> worker[Worker with ffmpeg]
  worker --> db
  worker --> files
  worker --> gemini
```

The website answers people. The worker does slow video work, so a page can be closed while a clip is
converted. They share no memory and never call each other. The website puts a job in a queue inside
Postgres, and the worker takes it from there.

## From idea to video

| Step    | What happens                                                                                       | Code                                                   |
| ------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Sign in | Instagram confirms the account, and the allowed list decides whether it may come in                | `src/app/api/auth/instagram`, `src/server/accounts.ts` |
| Profile | The user answers a survey. Gemini can draft three of the answers from past reels, if there are any | `src/survey.ts`, `src/server/profiles.ts`              |
| Ideas   | Gemini suggests five ideas, and the user accepts or rejects each one                               | `src/server/ideas.ts`                                  |
| Script  | Gemini writes a script in parts, and the user edits, adds, moves or rewrites them                  | `src/server/scripts.ts`                                |
| Film    | The browser uploads takes. The worker converts them and has Gemini watch them                      | `src/server/clips.ts`, `src/media`                     |
| Finish  | The worker joins the chosen takes into one MP4, with captions if wanted                            | `src/server/exports.ts`, `src/media/build.ts`          |

A reel's step, and how far it is, are worked out from its parts, takes and builds each time, in
`listReels`. They are not saved, so they can't disagree with them.

## Where code goes

- `src/app` holds pages, server actions and API routes. They read the form or the address, find out
  who is asking, call `src/server`, and show the result.
- `src/server` holds the logic. The functions that do the work take the database, the storage and
  the other services as arguments.
- `src/media` holds everything that runs ffmpeg. It is given files, not users or reels.
- `src/components` holds the parts of pages. They import only types from server code.
- `src/db/schema.ts` describes the tables, and `drizzle` holds the migrations made from it.

Lint keeps pages, React and Next.js out of the code that the worker shares, and server code out of
what the browser gets.

Instagram, Gemini and storage each sit behind an interface. Instagram and Gemini have one version, the
real one. Their stand-ins are in `tests/support`, where no setting can reach them. Storage has a
bucket and a local folder, and `BUCKET` picks.

`src/server/gemini.ts` makes every call to Gemini and turns each failure into a message that says what
to do. `src/server/writer` holds the prompts for text, and `src/server/critic` the ones for watching
takes.

Gemini writes ideas and scripts while the website's request waits. The user can open other pages
meanwhile, or reload: `isWorking` in `src/server/one-at-a-time.ts` tells each page that work goes on,
and the page says so and refreshes until it is over.

## What happens to a take

1. The browser makes up the clip's ID and sends the file in 4 MB pieces to
   `/api/parts/[id]/clips/[clip]`. It sends a lost piece again. `src/components/uploads.ts` keeps
   the uploads of a tab, so they go on and stay visible when another page is opened.
2. `finishUpload` checks that every piece arrived, adds the clip as `processing` and queues a job.
3. The worker measures the original, makes an upright 1080 by 1920 copy, and saves problems and tips.
4. The clip becomes `ready` or `failed`. The newest take without problems is chosen for the part,
   unless the user has picked one. Deleting the take in use chooses again in the same way.
5. The worker queues a second job, which sends a small copy of the ready take to Gemini and saves the
   critique. These jobs have a queue of their own, so the next take doesn't wait for the AI. The
   critique has its own status, `critique_status`, so a take can be used before the critique is in or when it fails. The
   user can ask for it again.

A finished reel goes the same way: `processing`, then `ready` or `failed`.

For captions, `src/media/hear.ts` starts `transcribe.mjs`, which runs a speech model on the worker's own
computer and returns each word with its time. `correct-words.ts` gives those words the spelling of the
script, and `captions.ts` groups them into phrases and says how they look. ffmpeg draws them while it
cuts the take. A build fails when captions were asked for and can't be made.

When the worker is told to stop, it ends ffmpeg, puts unfinished jobs back in the queue and leaves
their status alone. If it dies, the queue notices after a minute and gives the job to a worker again,
up to two more times. The next worker to start on that machine removes the temporary files. Work that
has been `processing` for an hour counts as stuck, and the page offers a retry.

The website sees whether a worker is running by the name on its database connections
(`workerIsRunning`). While something waits and there is none, the page says how to start it.

## What is saved

| Table           | Holds                                                                          |
| --------------- | ------------------------------------------------------------------------------ |
| `users`         | The Instagram account and its encrypted access token                           |
| `profiles`      | The answers to the survey and the taste summary                                |
| `past_reels`    | Captions and results of the latest 20 reels at each read, without deleted ones |
| `ideas`         | Every idea, whether it was accepted, and why                                   |
| `reels`,`parts` | The script, and the chosen take of each part                                   |
| `script_edits`  | Each part before and after every edit or rewrite, for later scripts            |
| `clips`         | Takes, what the checks and the AI found, and the script they were filmed for   |
| `reel_exports`  | Finished videos and the takes they are made of                                 |

Every row belongs to a user, directly or through its reel. Files sit under
`users/<user>/<reel>/<part>/<clip>`, and finished videos under `users/<user>/<reel>/finished`.
Deleting an account, a reel, a part or a take deletes its rows and its folder. Script edits and ideas
are the exception: they outlive their reel, because later ideas and scripts learn from them. The page
says so before a reel is deleted. Saved ideas can be deleted one by one, and the rest goes with the
account.
