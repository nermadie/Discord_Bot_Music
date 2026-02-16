# Discord Music Bot (YouTube + Spotify Links)
![alt text](image.png)

A Discord music bot built with Node.js and `discord.js`.

- Plays audio in voice channels
- Supports YouTube links, YouTube playlists, and search keywords
- Accepts Spotify track/playlist/album links, then finds playable audio from YouTube

## 1) Requirements

- Node.js 18+ (recommended: latest LTS)
- npm
- A Discord server where you can add bots

> `ffmpeg-static` is included as a dependency, so you do not need to install FFmpeg manually.

## 2) Install dependencies

```bash
npm install
```

## 3) Create `.env`

Create a file named `.env` in the project root:

```env
DISCORD_TOKEN=your_discord_bot_token
SPOTIFY_CLIENT_ID=your_spotify_client_id
SPOTIFY_CLIENT_SECRET=your_spotify_client_secret
YOUTUBE_COOKIE=optional_cookie_content
```

### Environment variables

- `DISCORD_TOKEN` (required): Discord bot token
- `SPOTIFY_CLIENT_ID` (optional but required for Spotify links)
- `SPOTIFY_CLIENT_SECRET` (optional but required for Spotify links)
- `YOUTUBE_COOKIE` (optional): YouTube cookie string for restricted/rate-limited content

If Spotify variables are missing, Spotify features are disabled but YouTube commands still work.

---

## 4) Discord token setup (step-by-step)

1. Go to the Discord Developer Portal: https://discord.com/developers/applications
2. Click **New Application** and create an app.
3. Open **Bot** in the left menu, then click **Add Bot**.
4. Under **Token**, click **Reset Token** or **Copy** and save it.
5. Put that value in `.env` as `DISCORD_TOKEN=...`
6. In **Bot** settings, enable these **Privileged Gateway Intents**:
   - **Message Content Intent**
   - (Recommended) **Server Members Intent** is optional for this project
7. Invite bot to your server:
   - Open **OAuth2 > URL Generator**
   - Scopes: `bot`
   - Bot permissions (minimum recommended):
     - View Channels
     - Send Messages
     - Read Message History
     - Connect
     - Speak
   - Open generated URL and add bot to your server.

---

## 5) Spotify API setup (step-by-step)

> Important note: For this project, treat Spotify integration as requiring a **Spotify Premium** account to avoid API/playback limitations.

1. Go to Spotify Developer Dashboard: https://developer.spotify.com/dashboard
2. Log in with your Spotify account (use your Premium account as noted above).
3. Click **Create app**.
4. Fill app name/description, accept terms, and create.
5. Open your app and copy:
   - **Client ID**
   - **Client Secret**
6. Add them to `.env`:
   - `SPOTIFY_CLIENT_ID=...`
   - `SPOTIFY_CLIENT_SECRET=...`
7. Restart the bot after updating `.env`.

If setup is correct, the bot logs that Spotify is enabled when it starts.

---

## 6) Optional: YouTube cookie setup

Use this only if some YouTube tracks are blocked, age-restricted, or rate-limited.

1. Export your YouTube browser cookies in Netscape format.
2. Put the full cookie text into `.env` as `YOUTUBE_COOKIE=...`
3. Restart the bot.

The bot writes this value to `cookies.txt` at runtime and uses it with `yt-dlp` when valid.

---

## 7) Run the bot

```bash
npm start
```

If startup succeeds, you should see a log message indicating the bot is ready.

## 8) Commands

Prefix: `!`

- `!play <query_or_url>` or `!p <query_or_url>`
  - YouTube URL
  - YouTube playlist URL
  - Spotify track/album/playlist URL (requires Spotify credentials)
  - Text search keyword
- `!queue` or `!q` — Show queue
- `!jump <index>` — Move a queued song to next position
- `!skip` or `!s` — Skip current song
- `!stop` — Stop playback and clear queue
- `!np` — Show now playing
- `!help` — Show help

## 9) Typical usage flow

1. Join a voice channel.
2. In a text channel, run:
   - `!play never gonna give you up`
3. Add more songs/links with additional `!play` commands.
4. Manage queue using `!queue`, `!jump`, `!skip`, `!stop`.

## 10) Troubleshooting

- **Bot does not respond**
  - Check `DISCORD_TOKEN`
  - Ensure bot is online and has permissions in channel
  - Ensure **Message Content Intent** is enabled

- **Spotify links fail**
  - Verify `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`
  - Restart bot after changing `.env`
  - Verify your Spotify account/app access and Premium status

- **Cannot play some YouTube songs**
  - Add `YOUTUBE_COOKIE`
  - Try another source link or search keyword

---

## 11) Project script

- `npm start` → `node discord-music-bot.js`

## 12) Notes

- This project focuses on queue-based music playback in Discord voice channels.
- Spotify links are used for metadata/track resolution in this bot flow; audio is resolved through YouTube.
