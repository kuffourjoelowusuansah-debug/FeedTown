# FeedTown

A short-video app where your work stays yours. No AI training on your videos, no selling your data, and you can leave with everything.

Read the promises in [charter.html](charter.html).

## Run it

Open `index.html` in a browser. No server, build step or installs.

## What works in this prototype

**Layout**
- Phones: full-screen videos, action buttons down the right, Following / For You tabs at the top, and a bottom bar (Home, Explore, +, Inbox, Profile)
- Tablets: icon-only sidebar
- Desktop: sidebar with search, navigation and the accounts you follow; the video centred with its buttons beside it; comments open in a side panel; up/down buttons
- Every page has its own link (`#/explore`, `#/u/ada.tide`, `#/v/d2` and so on), so the browser's back button works

**Features**
- **For You** feed: recommendations based only on what you do in FeedTown, with a "Why this?" explanation on every video
- **Following** feed: only people you follow, newest first
- Tap to pause, double-tap to like, progress bar you can click to skip, sound on/off
- Like, comment, save (bookmark), share (copies a link), follow from the video
- **Explore**: search creators and videos, follow from creator cards, hover a video to preview it on desktop
- **Profiles** for you and every creator, with Videos, Liked and Saved tabs on yours
- **Inbox** with activity and unread badges
- **Upload** by choosing a file or dragging it in (up to 3 minutes, 200 MB)
- **Settings**: display name, turn recommendations off, download everything, delete all your data
- `robots.txt` and `noai` tags that tell AI crawlers to stay out

**Keyboard (desktop):** up/down arrows or J/K to move between videos, Space to pause, M for sound, L to like, Esc to close panels.

## Limits

This is a single-device prototype. Videos you post are stored only in your browser (IndexedDB), and there are no real accounts, so nobody else can see them. The demo creators and clips in `demo/` are placeholders.

A real launch needs a server for accounts and video hosting, a moderation and reporting system, and Terms of Service and a Privacy Policy written by a lawyer to match the charter.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The app's page structure |
| `styles.css` | All styling |
| `app.js` | Feeds, pages, likes, comments, saves, uploads, profiles, inbox and export |
| `charter.html` | FeedTown's founding promises |
| `robots.txt` | Blocks known AI training crawlers |
| `demo/` | Six generated demo clips |
