# Decisions and why

What was decided, why, and what would reopen it. Add an entry when a choice would surprise someone
or was hard to make. When a decision changes, edit its entry and give the new date.

"Owner" marks a choice made by the owner of the project. The others were made while building, and
the owner approved the plan as a whole.

## Working on the project

### Nothing is deployed until the owner says the app is done

December 31, 2026. Owner. The app runs locally until then. [deploy.md](deploy.md) describes the
setup for later, and nothing has run on Railway yet.

### pstack is copied into the repository

December 31, 2026. The owner asked for pstack. Agents mostly work on this project in cloud threads,
which ignore plugins that a repository declares but do load skills from `.claude`. The copy is made
by a script from one exact commit. Reopen this if cloud threads start loading declared plugins.

### Rules are checks first, text second

December 31, 2026. The owner asked for lint rules. Agents write most of the code here, and nothing
fails when one overlooks a line of text. A rule goes into lint, types or a test when it can.

### Unit tests must fail before the change

December 31, 2026. Owner. Agents tend to write the test after the code, and such a test can pass
without proving anything. CI runs new and edited unit tests on the old code and refuses those that
pass. A written reason lets one through, because tests for old behaviour and refactors are good work.
Tests of a new function or file can't be proven this way, so the reviewer looks at them. Changing the
code at random to see which tests notice would prove more, but it runs the tests many times over.
Integration tests are left out to keep the check to a few seconds. Reopen that if weak ones get in.

### Agent reviews run in the Claude app, not on GitHub

December 27, 2026. Owner. Review jobs in CI came first and were removed. GitHub now holds no Claude
secret. A status on the pull request reads the reviewer's comment and blocks the merge until that
exact commit is approved ([#1](https://github.com/cphung913/instagram-reel-director/pull/1)). It
trusts people with write access, so it stops accidents and not a determined person.

### Pull requests run some tests, and main runs all of them

December 31, 2026. The owner asked for CI that stays fast as the project grows, without every test on
every pull request. A full run took three and a half minutes, two of them browser tests, and both
grow with the app. The owner also asked for tags on tests and on pull requests. Changed files pick the
tags and the labels follow, because a label that someone forgets would hide a test. Labels set by
hand only add tests.

GitHub's merge queue would run everything just before each merge, but it isn't
offered for repositories owned by a personal account. So the full run comes right after the merge,
and a failure there opens an issue. Reopen this if `main` breaks often, or if the repository moves
to an organization. See [ci.md](ci.md).

### Approved pull requests merge without asking

December 31, 2026. Owner. Once the agent review and the checks pass on the latest commit, the agent
working on a pull request merges it. A merge doesn't reach users while nothing is deployed. Look at
this again before the first deploy, because `main` then goes live by itself. If `main` has moved, the
agent brings it in and runs the checks again first. GitHub can require that, but the setting is off,
and two changes that passed separately have already broken `main` together.

### Work arrives in several pull requests

December 27, 2026. Owner. Each holds one piece of work and is reviewed by an agent that didn't write
it.

## Product

### Nothing in the app is faked

December 31, 2026. Owner. The app used to come with a demo account and canned ideas, so a test could
look like it worked when it didn't. Now a missing setting or a refused call is named on screen. The
cost is that trying the app needs a Meta app and a Gemini key. Browser tests run the real code and
answer its network calls from `tests/support/outside-world.ts`.

### Only listed Instagram accounts can sign in

December 28, 2026. Meta must approve an app before strangers can use it, and every user costs
money or uses up the free limit for Gemini. `ALLOWED_INSTAGRAM_IDS` is checked on each
request, so someone taken off the list is locked out as soon as the changed setting is live
([#2](https://github.com/cphung913/instagram-reel-director/pull/2)). Reopen this together with
Meta's app review.

### Instagram is the only sign-in

December 27, 2026. The owner asked for Instagram login. One step both creates the account and links
it. Meta doesn't offer this login as a sign-in service, and it hasn't been tried with a real
account. If it fails, the plan is an emailed link, with Instagram connected separately.

### Sign-in uses Meta's Unified Login

December 31, 2026. Meta closed its older Instagram Login to new apps, so the app uses Unified Login
([#16](https://github.com/cphung913/instagram-reel-director/pull/16)). It needs a Meta app owned by a
business portfolio, an HTTPS address even locally, and a permission for messages that the app never
uses. The steps are in [instagram.md](instagram.md).

### Learning means remembering

December 27, 2026. No model is trained. The app saves decisions, reasons and script edits, and sends
the recent ones to Gemini with each request for ideas or scripts. The user can edit the taste
summary, and the app then leaves it alone until the user clears it
([#4](https://github.com/cphung913/instagram-reel-director/pull/4)).

### The survey is enough without past reels

December 31, 2026. The owner's account has no reels, so ideas have to come from the survey alone. It
asks for things that happened and what viewers say, because in a trial with a small local model,
Gemma 4 E4B, the old three questions gave ideas anyone could post. Two answers need some detail: with
"I go to the gym" the model had nothing to write but gaps. Profiles saved before the survey grew are
sent back to it once. Reopen the wording when real creators have filled it in.

### AI watches every take, and its verdict is only advice

December 31, 2026. Owner. Gemini judges the hook, words, delivery, energy, pacing, framing, lighting
and background. The owner agreed to send clips to Google's free plan, where Google may use them to
improve its products and people there may watch them. The filming page says so. Google's terms ask
that no personal information is sent to the free plan, so reopen this before anyone else uses the
app. A paid key has other terms.

The first plan was to test this on ten real clips before building it. The owner had none, so nobody
knows yet how good the feedback is on real talking-to-camera takes. That is why "Worth another take"
never changes which take is in the reel. The measured checks for sideways, very short, silent and
quiet clips still do.

Gemini looks at one picture a second unless asked for more, and that could miss most of a hook. The app
asks for four, and for fewer once a take passes 75 seconds, because every picture counts against the
free plan's limit per minute. Four is a guess until real clips have been tried.

### "Try again" is advice

December 28, 2026. Only a real problem earns it, and the user can use the take anyway. Length and
low resolution are tips.

### Deleting a saved idea forgets it

January 1, 2027. Counting it as rejected would teach Gemini that the user dislikes such ideas, and a
typing mistake or an idea that has been filmed says nothing of the kind. So the row goes, and a
similar idea can be suggested again. The page says so. Rejected ideas can't be deleted, because they
keep similar ones away. A reel made from a deleted idea stays.

### The finish page compares the script with the takes, not with the time of the build

January 1, 2027. A finished video doesn't change when its script does. The page names the parts whose
words or shot differ from what their take was filmed for. That also catches a change made before the
build, and it goes away when the change is undone. Comparing times would do neither.

## Technology

### Railway runs everything

December 27, 2026. Owner. Hosting, Postgres and the bucket sit in one place with one bill. By an
estimate made then, Supabase with separate hosting would have cost more.

### Video is edited on a worker with ffmpeg

December 27, 2026. Editing in the browser could be slow or crash on a phone, and the page would have
to stay open. A paid editing service costs more and gets everyone's clips. The price is one more
process to run.

### Dead air is found by how sound holds, not by silence

January 1, 2027. A tap on the phone or a noisy room used to keep the whole pause before the first
word. Now the limit sits above the room's own noise, and a sound that fades at once doesn't count as
a word. A lost word is worse than a pause left in, so the cut gives up when the room is nearly as
loud as the voice, and a tap that echoes for long still keeps its pause. A shot without words keeps
its sound as filmed, and is only lowered when louder than the voice. The limits in
`src/media/build.ts` come from made-up sounds and a computer's voice. Tune them on real takes.

### Captions are heard on the worker, and the script only spells them

January 1, 2027. The owner doesn't want to pay for a service, and Gemini gives times in whole seconds.
NVIDIA's Parakeet 110M runs without a graphics card, in about a thirtieth of the take's length, and
says when each word starts. A larger version (0.6B) makes fewer mistakes but is five times the download
and takes twice the memory. The script fixes most spelling, so the small one comes first.

- What was said wins over the script. Words that were left out don't show, and added ones do.
- Only names, and sounds that the model wrote down as no word, take the script's spelling when they look
  alike. Comparing all words that way turned "should" into "shouldn't". The `word-list` package tells
  which words are ordinary. So one ordinary word misheard as another stays wrong, and one name said
  instead of a similar one shows as the script's. A name that is
  also an English word, such as "Anthropic", is only corrected when the model writes no word at all.
- Long takes are heard in stretches of up to 30 seconds, because five minutes at once took 3 GB.
- It is a program of its own, because the model blocks its process and has to stop with the worker.
- Parts without words in the script get no captions, even if someone speaks in them.
- It was tried only on a computer's voice. Look, place and timing are constants at the top of
  `src/media/captions.ts`, to tune on real reels. Only English works.

### The job queue lives in Postgres

December 28, 2026. pg-boss needs no extra service. The history doesn't record a comparison with
other queues.

### Clips go up in 4 MB pieces

December 28, 2026. Railway cuts off any request that takes over five minutes. The first version sent
the whole file and would have failed on a slow connection. With pieces, only the lost one is sent
again ([#6](https://github.com/cphung913/instagram-reel-director/pull/6)).

### Every take is converted, and the original is kept

December 28, 2026. Phones record in different formats, rotations and colours. Playback, checks and
the final edit all work on one upright 1080 by 1920 format. The finished reel is therefore
compressed twice, which should cost little quality. Judge that on real footage.

### Unfinished changes from an old page are refused

December 28, 2026. A slow rewrite or a second tab used to replace newer text silently. Each part now
has a version, and an outdated change is refused with the typing kept
([#5](https://github.com/cphung913/instagram-reel-director/pull/5)).

### Leaving a page saves what was typed

January 1, 2027. "Go to filming" used to drop unsaved script edits. Links now save first. Saving on
every pause was the other choice, but each save becomes an example that later scripts learn from, and
half a sentence is a bad one. If a save fails, the first tap stays and the next one leaves, so an
unfinished survey traps nobody. Browsers can't reliably hold back a reload or the back button, so
unsaved typing is also kept in the browser tab, for a script part together with the version it builds
on. Closing the tab drops it. Once a newer edit was found, only pressing Save replaces it, never a
link. The survey has no version, so there the last save wins, also when a link made it.

### A rewrite is found again by its text

January 1, 2027. `script_edits` doesn't say which part an edit belongs to. "Undo rewrite" looks for
the user's newest rewrite that reads exactly like the part now, so it is offered until the part is
edited, and needs no new column. Two parts rewritten into the very same text could be mixed up. Undoing
is saved as the user's own edit, because later scripts should learn that the rewrite wasn't liked.

### The worker gets one app secret

December 31, 2026. The worker opens files that come from outside, so it knows only the database, the
bucket and `GEMINI_API_KEY`, which it needs to have takes watched. ffmpeg is given none of them
([#6](https://github.com/cphung913/instagram-reel-director/pull/6)).

### The critique has a queue of its own

January 1, 2027. It used to run in the job that prepares the take, because an older worker would
mistake a new kind of job for an export and delete the take's files. With a 20-second critique, the
third of three short takes was then ready after 48 seconds. An older worker never looks in the new
queue, so the risk is gone. The worker still does one critique at a time, because Gemini's free plan
limits requests per minute.

### The website finds the worker by its database connections

January 1, 2027. A worker that isn't running used to look like slow work for an hour. Postgres lists
who is connected, and that is right within a second, also after a crash and for a worker in Docker. A
table with a regular sign of life would need a migration and a guess at how late is too late. Reopen
this if a connection pooler such as PgBouncer comes between, because it hides the names.

### A worker without HDR conversion still starts

January 1, 2027. Homebrew's plain ffmpeg can't convert HDR, but everything else works. The worker says
so when it starts, and an HDR take fails with what to install. Without any ffmpeg it doesn't start.

### Gemini writes, on its free tier

December 31, 2026. The owner doesn't want to pay for a model during development. Claude wrote before
and has no free tier. Gemini has one, it can also watch video with sound, and one key covers both. A
model on the owner's 16 GB Mac would share its memory with everything else and write worse.

- `gemini-helium` writes by default. Google shows the free limits only in AI Studio. Others report
  about 20 requests a day for it and 500 for `gemini-3.5-flash-lite`. `GEMINI_MODEL` changes it.
- The app never changes models by itself. A used-up limit is shown, with what to do.
- On the free tier Google may use what is sent to improve its products, and people may read it. The
  [terms](https://ai.google.dev/gemini-api/terms) also ask for a paid project once people in the EEA,
  Switzerland or the UK use the app. Turn on billing before anyone but the owner uses it.

No real answer has been judged yet. Reopen this when the app is about to be deployed.

### Writing stays in the website, and its forms don't use React's action state

January 1, 2027. Gemini takes up to minutes to write. Moving that to the worker would let it survive
a restart of the website and keep its error for later, but it needs a new table and a new kind of
job. So the request still does the work, and two things make the wait bearable:

- `useAnswer` replaces React's `useActionState`. That one keeps a transition open until the answer is
  there, and React finishes transitions that overlap together, so no other page could open.
- Every page says when `busy_since` shows that work goes on, and refreshes until it is over.

A script part that is being rewritten stays locked for someone who leaves and comes back. Otherwise the
answer to the old form could drop what they type into the new one.

Someone who left the page learns that the work has finished, but not why it failed, because only the
form is told. On the same page, other forms still wait, because Next.js sends one action at a time.
Reopen this if failures after leaving turn out to be common.

### Stacked blocks are flex columns, not grids

December 31, 2026. Safari's engine lays out a grid inside a grid many times over. The script page
nests about six, and one more column rule froze it. As flex columns, a layout takes 2 ms instead of
about 100. Only the phone tests in CI, which use that engine, notice.

## Known gaps

These were left open on purpose, or found in review and judged small:

- Nothing has run against real Instagram, the real Gemini, Railway, a real bucket or an iPhone clip.
- Instagram access isn't renewed. The Meta app's configuration decides whether and when it ends.
  Signing in again replaces it.
- Signing out clears one browser. A copied cookie works for up to 30 days, unless the account leaves
  the allowed list.
- Nothing in the app caps what one person spends on Gemini. The limits of the Google project do.
- Reloading or closing the tab ends an upload, and it starts again from nothing. The browser warns
  first.
- An upload given up halfway leaves its pieces in storage until the part, reel or account is deleted.
- On Node 22, leaving a page while a video loads can log an uncaught `ERR_INVALID_STATE`. It comes from
  Node's own `Readable.toWeb`, and Node 24, which CI and the production image use, doesn't do it.
- "Very quiet" and "silence" are guesses, to be tuned on real clips.
