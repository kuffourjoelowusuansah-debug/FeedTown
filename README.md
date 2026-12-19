# FeedTown

A short-video app where your work stays yours. No AI training on your videos, no selling your data, and you can leave with everything.

Read the promises in [charter.html](charter.html).

## Run it

Open `index.html` in a browser. No server, build step or installs.

## What works in this prototype

- Vertical swipe feed of videos (scroll, swipe, or arrow keys)
- **Following** feed: only people you follow, newest first
- **For you** feed: recommendations based only on what you do in FeedTown, with a "Why this?" explanation on every video
- Turn recommendations off entirely under **You → Your controls**
- Tap to pause, double-tap to like, comments, follow and unfollow
- Post your own videos (up to 3 minutes, 200 MB)
- Download everything: your videos plus a JSON file of your captions, comments, likes and follows
- Delete a video, or delete all your data
- `robots.txt` and `noai` tags that tell AI crawlers to stay out

## Limits

This is a single-device prototype. Videos you post are stored only in your browser (IndexedDB), and there are no real accounts, so nobody else can see them. The demo creators and clips in `demo/` are placeholders.

A real launch needs a server for accounts and video hosting, a moderation and reporting system, and Terms of Service and a Privacy Policy written by a lawyer to match the charter.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The app's page structure |
| `styles.css` | All styling |
| `app.js` | Feed, likes, comments, uploads, profile and export |
| `charter.html` | FeedTown's founding promises |
| `robots.txt` | Blocks known AI training crawlers |
| `demo/` | Six generated demo clips |
