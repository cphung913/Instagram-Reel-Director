# Deploying to Railway

**On hold.** The app runs locally until its owner says it is done. Nothing below has been set up yet.

`main` deploys itself. After a merge:

1. CI runs again on `main`. Railway waits for it and skips the deploy if anything fails.
2. Railway builds the `Dockerfile` and applies database migrations. A failed migration stops here.
3. The new version takes over only once `/api/health` answers, which needs valid settings and a
   working database. Until then the old one keeps running.
4. "Verify deploy" checks the live site: it runs this commit, and sign-in leads to Meta's page.

To undo a release, choose "Rollback" on an earlier deployment in Railway, or revert the pull request.
Migrations are not undone, which is why each must also work with the version before it.

## Set up once

1. Install the [Railway CLI](https://docs.railway.com/cli), version 5.42.1 or newer, then create the project from this folder:

   ```sh
   pnpm install
   railway login
   railway init --name reel-director
   railway config apply
   ```

   This reads [.railway/railway.ts](../.railway/railway.ts) and sets up the website, a `worker` that
   converts clips, a database and a private bucket for the files. Railway may ask you to give its GitHub
   app access to this repository. The first deploy fails its health check until step 3 is done.

2. In Railway, open the `web` service, then Settings, Networking, and choose "Generate Domain".
3. Under Variables, fill in:

   | Variable                                                 | Value                                                                                                                                     |
   | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
   | `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`                 | Two different results of `openssl rand -hex 32`                                                                                           |
   | `META_APP_ID`, `META_APP_SECRET`, `META_LOGIN_CONFIG_ID` | From the Meta app, see [instagram.md](instagram.md)                                                                                       |
   | `GEMINI_API_KEY`                                         | From [Google AI Studio](https://aistudio.google.com/api-keys), in a project with billing on, so Google doesn't train on what people write |
   | `ALLOWED_INSTAGRAM_IDS`                                  | Leave out for now                                                                                                                         |

   Railway keeps changes to variables waiting. Press "Deploy" and wait until the deployment is
   active.

4. In the Meta app's Unified login configuration, save this redirect URL, with your own domain:
   `https://YOUR-DOMAIN/api/auth/instagram/callback`
5. In GitHub, under Settings, Secrets and variables, Actions, Variables, set `APP_URL` to
   `https://YOUR-DOMAIN`. This turns on "Verify deploy".
6. Open the site and continue with Instagram. It turns you away and shows your account ID. Put that
   in `ALLOWED_INSTAGRAM_IDS`, press "Deploy", and sign in again once it is active.

Changing `TOKEN_ENCRYPTION_KEY` later makes saved Instagram access unreadable, so everyone has to
sign in again.

After a change to `.railway/railway.ts` is merged, run `railway config apply` again.

When a release needs a new variable, add it in Railway before merging. Without it the new version fails
its health check and the old one keeps running.
