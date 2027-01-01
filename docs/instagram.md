# Connecting Instagram

Sign-in uses Meta's
[Instagram API with Unified Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started).
Meta's older Instagram Login is closed to new apps. The pop-up is Meta's own page and offers both
Instagram and Facebook. Your password never reaches this app.

These steps follow Meta's pages as of December 2026. They have not been tried with a real Meta app
yet, so a name on screen may differ.

## In Meta

You need a business or creator Instagram account that belongs to a
[business portfolio](https://business.facebook.com/), and the admin role on the Meta app.

1. At [developers.facebook.com/apps](https://developers.facebook.com/apps), create an app with the
   use case "Manage messaging & content on Instagram", and connect it to your business portfolio.
   Without a portfolio, the tab in the next step doesn't appear.
2. Open Use cases, that use case, Customize, "API setup with Unified login", "Configure your app",
   and choose "Create new configuration".
3. Under "Edit permissions", keep `instagram_basic` and `instagram_manage_messages`, add
   `instagram_manage_insights`, and remove the rest. Meta requires the messages permission. This app
   doesn't read or send messages.
4. Choose "Use this configuration" and save this redirect URL, exactly:
   `https://localhost:3000/api/auth/instagram/callback`, with your own port or domain.
5. Under "Generate access tokens", choose "Add account" and invite your Instagram account as an
   Instagram Tester. Accept on instagram.com, under Settings, Website permissions, Apps and websites,
   Tester invites. You don't need to generate a token or set up webhooks.

While the Meta app is in development mode, only people with a role on it can sign in. Letting others
in needs Meta's App Review.

## In `.env`

| Setting                          | Value                                                                |
| -------------------------------- | -------------------------------------------------------------------- |
| `APP_URL`                        | `https://localhost:3000`, matching the redirect URL                  |
| `META_APP_ID`, `META_APP_SECRET` | From the Meta app, under App settings, Basic. Not the Instagram ones |
| `META_LOGIN_CONFIG_ID`           | The `config_id` in the Login URL that step 4 shows                   |
| `ALLOWED_INSTAGRAM_IDS`          | Empty at first                                                       |
| `GEMINI_API_KEY`                 | A key from [Google AI Studio](https://aistudio.google.com/api-keys)  |

Meta only returns to an HTTPS address, so start the website with `pnpm dev:https` (add `-p 3001` for
another port). The first time, it makes a certificate for your computer and asks for your computer's
password to trust it.

Sign in once. The app turns you away and shows your Instagram account ID. Put that in
`ALLOWED_INSTAGRAM_IDS`, restart, and sign in again.

## When it doesn't work

The page says what to fix when Meta's answer makes that clear. What Meta said, with its error code, is
in the website's log after "Instagram sign-in failed" or "Meta stopped a sign-in". Tokens, the app
secret and sign-in codes are taken out of it.

Some mistakes never reach the app, because Meta shows them on its own page and doesn't send you back.
There, check `META_APP_ID`, `META_LOGIN_CONFIG_ID` and the redirect URL first.

Meta doesn't document the error codes for a failed sign-in. The app recognizes a wrong secret or
redirect URL by what other developers report Meta says, and that is untested with a real Meta app.
