# Wavelength: Spotify listening stats

A local, no-build web app. Log in with Spotify and see your top artists and tracks, how your taste is drifting, your genres and eras, how your library has grown, when you save music, and what you've played recently.

## Run

    ./serve.sh            # serves http://127.0.0.1:8888/

Open http://127.0.0.1:8888/ (or http://127.0.0.1:8888/?demo for fake data).

## One-time Spotify setup

1. Go to https://developer.spotify.com/dashboard and create an app. Tick **Web API**.
2. Redirect URI: `http://127.0.0.1:8888/` (Spotify doesn't accept `localhost`).
3. Copy the app's Client ID into the login screen.

Development-mode apps need the owner to have Spotify Premium. Other people must be
added under **User Management** (up to 5).

## How it works

- Authorization Code + PKCE, entirely in the browser. No client secret, no backend.
  Tokens live in this browser's localStorage. Log out clears them.
- Data: `/me`, `/me/top/{artists,tracks}` (3 ranges × 50), `/me/player/recently-played` (last 50),
  `/me/tracks` (liked songs, up to 5,000 most recent).
- Spotify has removed some fields (popularity, followers, sometimes genres) for
  development-mode apps. Sections that depend on them hide or explain themselves when the data is missing.

## Trivia with friends

1. Host the folder on any static HTTPS host (GitHub Pages, Netlify, Cloudflare Pages).
2. In the Spotify dashboard, add the hosted URL as a second Redirect URI, e.g. `https://you.github.io/wavelength/`.
3. Put your Client ID in `config.js` so friends only see a "Log in" button.
4. Add each friend's Spotify email under **User Management** (max 5).
5. Send friends `<your url>#/share`. They log in, see what's included, and send back a `WL1.` share code.
6. Open **Trivia**, paste the codes (or press **Add myself**), and start. You run the game on one screen and tap who got each question right.

Song previews use Spotify's official embed player (30-second preview, or the full song if
the listener is logged in to Spotify in that browser). No audio is downloaded or re-hosted.

Try it without anyone else: `?demo#/trivia`, then **add 3 demo players** (demo songs don't play).

Files: `app.js` (auth, fetching, analysis, layout, routing), `charts.js` (SVG charts and tooltips),
`share.js` (share-code profile and encoding), `trivia.js` (question generators and game),
`demo.js` (fake data generator), `config.js` (built-in Client ID for hosting).
