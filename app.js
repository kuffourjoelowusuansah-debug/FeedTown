/* FeedTown prototype
 * Plain JavaScript, no libraries. Runs by opening index.html.
 *
 * Pages are addressed by the part of the link after "#", so the
 * browser's back button works:
 *   #/foryou  #/following  #/explore  #/upload  #/inbox
 *   #/profile  #/settings  #/u/<handle>  #/v/<video id>
 *
 * Storage (all on this device):
 *  - IndexedDB "feedtown" > "videos": videos you post (the files themselves)
 *  - localStorage "feedtown:v1": profile, follows, likes, saves, comments, settings
 */
(() => {
  "use strict";

  // =================================================================
  // Demo content
  // =================================================================
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.now();

  const CREATORS = {
    sunrise: { name: "Sunrise Studio", handle: "sunrise.studio", color: "#c2410c", bio: "Slow colour, every morning.", followers: 48200, following: 112 },
    fractal: { name: "Sam Ortiz", handle: "fractal.sam", color: "#1d4ed8", bio: "Maths you can watch.", followers: 126000, following: 89 },
    pixel:   { name: "Pixel Garden", handle: "pixelgarden", color: "#15803d", bio: "Tiny worlds that grow themselves.", followers: 9800, following: 240 },
    tide:    { name: "Ada Tide", handle: "ada.tide", color: "#0f766e", bio: "Calm things for loud days.", followers: 31500, following: 301 },
    rule:    { name: "Rule Club", handle: "rule.club", color: "#9d174d", bio: "Simple rules, strange patterns.", followers: 4100, following: 57 },
    night:   { name: "Night Shift", handle: "nightshift", color: "#6d28d9", bio: "Late-night loops.", followers: 67300, following: 18 },
  };

  const DEMO_POSTS = [
    { id: "d1", creator: "sunrise", src: "demo/clip1.mp4", caption: "Morning light, slowed right down. Watch the orange bleed into gold. #slowtv #colour", likes: 1284, saves: 210, created: now - 0.2 * DAY,
      comments: [{ who: "tide", text: "This is my alarm clock now.", t: now - 0.1 * DAY }] },
    { id: "d2", creator: "fractal", src: "demo/clip2.mp4", caption: "The Mandelbrot set, zooming forever. Every edge hides another copy of the whole thing. #maths", likes: 5402, saves: 1980, created: now - 1.5 * DAY,
      comments: [{ who: "rule", text: "Infinite detail from one line of maths.", t: now - 1.2 * DAY }, { who: "pixel", text: "How deep does it go?", t: now - 1 * DAY }] },
    { id: "d3", creator: "pixel", src: "demo/clip3.mp4", caption: "Conway's Game of Life with mould. Nobody planted any of this. #pixelart", likes: 932, saves: 75, created: now - 0.6 * DAY, comments: [] },
    { id: "d4", creator: "tide", src: "demo/clip4.mp4", caption: "Ocean mood. Put the sound on and breathe out. #calm", likes: 2210, saves: 640, created: now - 3 * DAY,
      comments: [{ who: "sunrise", text: "Needed this today.", t: now - 2.5 * DAY }] },
    { id: "d5", creator: "rule", src: "demo/clip5.mp4", caption: "Rule 110: one row of cells, one tiny rule, and it can compute anything. #maths #code", likes: 678, saves: 120, created: now - 5 * DAY, comments: [] },
    { id: "d6", creator: "night", src: "demo/clip6.mp4", caption: "Night drive colours. Loop it. #loop", likes: 3120, saves: 450, created: now - 2 * DAY, comments: [] },
  ];

  // Demo activity for the Inbox
  const SEED_NOTES = [
    { id: "n1", kind: "welcome", t: now - 2 * DAY },
    { id: "n2", kind: "follow", creator: "tide", t: now - 0.3 * DAY },
    { id: "n3", kind: "newpost", creator: "fractal", post: "d2", t: now - 1.5 * DAY },
    { id: "n4", kind: "newpost", creator: "sunrise", post: "d1", t: now - 0.2 * DAY },
  ];
  const MY_FOLLOWERS = 1; // Ada Tide, from the demo activity

  // =================================================================
  // Saved state
  // =================================================================
  const STATE_KEY = "feedtown:v1";
  const defaultState = () => ({
    me: { name: "You", color: "#c2410c" },
    following: ["sunrise", "tide", "night"],
    liked: {},        // postId -> true
    saved: {},        // postId -> true
    comments: {},     // postId -> [{ who: "me", text, t }]
    notes: [],        // your own activity, e.g. "your video is live"
    inboxSeen: 0,
    recommendations: true,
  });

  function loadState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STATE_KEY));
      if (!saved) return defaultState();
      const s = { ...defaultState(), ...saved };
      // Comments saved by the first prototype stored the display name; mark them as yours
      for (const list of Object.values(s.comments)) for (const c of list) if (!CREATORS[c.who]) c.who = "me";
      return s;
    } catch {
      return defaultState();
    }
  }
  let state = loadState();
  const save = () => localStorage.setItem(STATE_KEY, JSON.stringify(state));

  // =================================================================
  // IndexedDB for your own videos
  // =================================================================
  const DB_NAME = "feedtown";
  const STORE = "videos";
  let dbPromise = null;

  function db() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return dbPromise;
  }
  async function dbRun(mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req && req.result);
      tx.onerror = () => reject(tx.error);
    });
  }
  const dbAll = () => dbRun("readonly", s => s.getAll());
  const dbPut = rec => dbRun("readwrite", s => s.put(rec));
  const dbDelete = id => dbRun("readwrite", s => s.delete(id));
  const dbClear = () => dbRun("readwrite", s => s.clear());

  let myVideos = [];
  const blobUrls = new Map();
  function urlFor(rec) {
    if (!blobUrls.has(rec.id)) blobUrls.set(rec.id, URL.createObjectURL(rec.blob));
    return blobUrls.get(rec.id);
  }

  // =================================================================
  // Icons
  // =================================================================
  const P = {
    home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.8c1.8.7 3 2.4 3.5 5.2"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    plusSquare: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M12 8v8M8 12h8"/>',
    inbox: '<path d="M4 13l2.5-8h11L20 13v6H4z"/><path d="M4 13h5l1 2h4l1-2h5"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.5 4.5-6.5 8-6.5s7 2 8 6.5"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
    comment: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
    bookmark: '<path d="M6 4h12v17l-6-4.5L6 21z"/>',
    share: '<path d="M14 5l7 7-7 7v-4.2c-5.8 0-8.8 1.8-11 5.2.8-6 4-10.4 11-11.2z"/>',
    download: '<path d="M12 4v12M6 10l6 6 6-6M4 20h16"/>',
    upload: '<path d="M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 8a4 4 0 0 1-.5 10"/><path d="M12 20v-8M9 15l3-3 3 3"/>',
    play: '<path d="M7 4l13 8-13 8z"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    flame: '<path d="M12 21c-4 0-7-2.7-7-6.5 0-3.4 2.4-5.4 3.6-8.5.7 2 2 3 3 3C11.6 6.7 12.6 4.4 14.5 3c.4 3.4 4.5 5.8 4.5 11.5 0 3.8-3 6.5-7 6.5z"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    chevron: '<path d="M9 5l7 7-7 7"/>',
    up: '<path d="M6 15l6-6 6 6"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    volume: '<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"/>',
    mute: '<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    send: '<path d="M4 12l16-8-6 16-2.5-6.5z"/><path d="M11.5 13.5L20 4"/>',
  };
  const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#f97316"/><path d="M7 15 16 8l9 7v10H7z" fill="#1d1b18"/><path d="M14 14.5v7l5.5-3.5z" fill="#f97316"/></svg>';
  const icon = name => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${P[name] || ""}</svg>`;

  // =================================================================
  // Helpers
  // =================================================================
  const $ = sel => document.querySelector(sel);
  const $$ = sel => document.querySelectorAll(sel);
  const el = (tag, cls, html) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  };
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function fmtCount(n) {
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
    if (n >= 1e4) return Math.round(n / 1e3) + "K";
    if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
    return String(n);
  }
  function timeAgo(t) {
    const s = (Date.now() - t) / 1000;
    if (s < 60) return "just now";
    if (s < 3600) return Math.floor(s / 60) + "m ago";
    if (s < 86400) return Math.floor(s / 3600) + "h ago";
    if (s < 7 * 86400) return Math.floor(s / 86400) + "d ago";
    return new Date(t).toLocaleDateString();
  }
  const handleFor = name => name.toLowerCase().replace(/[^a-z0-9._]+/g, "").slice(0, 20) || "you";
  const hasHover = matchMedia("(hover: hover)").matches;

  let toastTimer;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.remove("hidden");
    t.style.animation = "none";
    void t.offsetWidth;
    t.style.animation = "";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add("hidden"), 2400);
  }

  function download(href, filename) {
    const a = el("a");
    a.href = href;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  function extFor(type) {
    if (!type) return "mp4";
    if (type.includes("webm")) return "webm";
    if (type.includes("quicktime")) return "mov";
    return "mp4";
  }

  // =================================================================
  // People and posts
  // =================================================================
  function person(key) {
    if (key === "me") {
      return {
        key: "me",
        name: state.me.name,
        handle: handleFor(state.me.name),
        color: state.me.color,
        bio: "",
        followers: MY_FOLLOWERS,
        following: state.following.length,
      };
    }
    const c = CREATORS[key];
    return { key, ...c, followers: c.followers + (isFollowing(key) ? 1 : 0) };
  }
  function keyForHandle(handle) {
    if (handle === handleFor(state.me.name)) return "me";
    return Object.keys(CREATORS).find(k => CREATORS[k].handle === handle) || null;
  }
  const avatar = (p, size) =>
    `<span class="avatar ${size}" style="background:${p.color}">${esc(p.name.charAt(0))}</span>`;
  const profileHref = key => key === "me" ? "#/profile" : `#/u/${CREATORS[key].handle}`;

  function allPosts() {
    const mine = myVideos.map(v => ({
      id: v.id, creator: "me", src: urlFor(v), caption: v.caption,
      likes: 0, saves: 0, created: v.created, comments: [], mine: true, type: v.blob.type,
    }));
    return [...mine, ...DEMO_POSTS];
  }
  const postById = id => allPosts().find(p => p.id === id);
  const isFollowing = key => state.following.includes(key);
  const likeCount = p => p.likes + (state.liked[p.id] ? 1 : 0);
  const saveCount = p => p.saves + (state.saved[p.id] ? 1 : 0);
  const commentsFor = p => [...p.comments, ...(state.comments[p.id] || [])];

  // Recommendations use only what you do inside FeedTown.
  function recommend(posts) {
    const likedCreators = {};
    for (const p of posts) {
      if (state.liked[p.id] && p.creator !== "me") likedCreators[p.creator] = (likedCreators[p.creator] || 0) + 1;
    }
    return posts
      .filter(p => p.creator !== "me")
      .map(p => {
        const c = person(p.creator);
        const reasons = [];
        let score = 0;
        const likedN = likedCreators[p.creator] || 0;
        if (likedN) {
          score += 3 * likedN;
          reasons.push({ icon: "heart", text: `You liked ${likedN} video${likedN > 1 ? "s" : ""} from @${c.handle}.` });
        }
        if (isFollowing(p.creator)) {
          score += 2;
          reasons.push({ icon: "users", text: `You follow @${c.handle}.` });
        }
        const ageDays = (Date.now() - p.created) / DAY;
        if (ageDays < 1) {
          score += 2;
          reasons.push({ icon: "clock", text: "It was posted in the last day." });
        }
        if (likeCount(p) >= 2000) {
          score += 1.5;
          reasons.push({ icon: "flame", text: "Lots of people in FeedTown liked it." });
        }
        if (!reasons.length) reasons.push({ icon: "info", text: "It's new to you, so we're showing a little variety." });
        score += Math.log10(likeCount(p) + 1) * 0.5 - ageDays * 0.1;
        return { ...p, score, reasons };
      })
      .sort((a, b) => b.score - a.score);
  }
  const followingPosts = () =>
    allPosts().filter(p => p.creator === "me" || isFollowing(p.creator)).sort((a, b) => b.created - a.created);

  // =================================================================
  // Feed
  // =================================================================
  const feedEl = $("#feed");
  const feedHead = $(".feed-head");
  let feedKey = null;
  let feedDirty = true;
  let activePost = null;
  let soundOn = false;
  let feedPosts = [];

  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const video = entry.target.querySelector("video");
      if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
        activePost = entry.target;
        video.muted = !soundOn;
        if (currentView === "feed" && !entry.target.classList.contains("paused")) video.play().catch(() => {});
        updateArrows();
      } else {
        video.pause();
      }
    }
  }, { root: feedEl, threshold: [0, 0.6] });

  function renderFeed(posts, scrollToId) {
    observer.disconnect();
    feedEl.querySelectorAll("video").forEach(v => { v.pause(); v.removeAttribute("src"); v.load(); });
    feedEl.innerHTML = "";
    activePost = null;
    feedPosts = posts;

    $("#feed-empty").classList.toggle("hidden", posts.length > 0);
    const frag = document.createDocumentFragment();
    for (const post of posts) frag.appendChild(renderPost(post));
    feedEl.appendChild(frag);
    feedEl.querySelectorAll(".post").forEach(p => observer.observe(p));

    const target = scrollToId && feedEl.querySelector(`[data-id="${CSS.escape(scrollToId)}"]`);
    feedEl.scrollTop = target ? target.offsetTop : 0;
    updateArrows();
  }

  function renderPost(post) {
    const c = person(post.creator);
    const node = el("article", "post");
    node.dataset.id = post.id;
    const following = post.creator === "me" || isFollowing(post.creator);

    node.innerHTML = `
      <div class="stage">
        <video loop playsinline muted preload="metadata"></video>
        <button class="mute-btn" data-act="mute" aria-label="${soundOn ? "Mute" : "Unmute"}">${icon(soundOn ? "volume" : "mute")}</button>
        <div class="paused-icon">${icon("play")}</div>
        <div class="post-info">
          <a class="who" href="${profileHref(post.creator)}">@${esc(c.handle)} <span class="when">· ${timeAgo(post.created)}</span></a>
          <p class="caption">${esc(post.caption || "")}</p>
          <div class="sound">${icon("music")}<span>Original sound · ${esc(c.name)}</span></div>
          <div class="post-tags">
            <span class="chip" title="This video will never be used to train AI">${icon("shield")}Not for AI</span>
            ${post.reasons ? `<button class="chip" data-act="why">${icon("info")}Why this?</button>` : ""}
          </div>
        </div>
        <div class="progress" data-act="seek"><div class="bar"></div></div>
      </div>
      <div class="rail">
        <div class="rail-avatar">
          <a href="${profileHref(post.creator)}" aria-label="@${esc(c.handle)}'s profile">${avatar(c, "md")}</a>
          ${following ? "" : `<button class="follow-plus" data-act="follow" data-follow-key="${post.creator}" aria-label="Follow @${esc(c.handle)}">${icon("plus")}</button>`}
        </div>
        <button class="act ${state.liked[post.id] ? "on-like" : ""}" data-act="like" aria-label="Like">
          <span class="circle">${icon("heart")}</span><span class="n">${fmtCount(likeCount(post))}</span>
        </button>
        <button class="act" data-act="comments" aria-label="Comments">
          <span class="circle">${icon("comment")}</span><span class="n">${fmtCount(commentsFor(post).length)}</span>
        </button>
        <button class="act ${state.saved[post.id] ? "on-save" : ""}" data-act="save" aria-label="Save">
          <span class="circle">${icon("bookmark")}</span><span class="n">${fmtCount(saveCount(post))}</span>
        </button>
        <button class="act" data-act="share" aria-label="Share">
          <span class="circle">${icon("share")}</span><span class="n">Share</span>
        </button>
        ${post.mine ? `<button class="act" data-act="download" aria-label="Download"><span class="circle">${icon("download")}</span><span class="n">Save file</span></button>` : ""}
      </div>`;

    const video = node.querySelector("video");
    video.src = post.src;
    // Fill the frame for portrait videos; show landscape videos whole
    video.addEventListener("loadedmetadata", () => {
      video.classList.toggle("fill", video.videoWidth / video.videoHeight < 0.75);
    }, { once: true });
    node._post = post;
    return node;
  }

  // One click handler for every post in the feed
  feedEl.addEventListener("click", e => {
    const node = e.target.closest(".post");
    if (!node) return;
    const post = node._post;
    const actEl = e.target.closest("[data-act]");
    const act = actEl && actEl.dataset.act;

    switch (act) {
      case "like": return toggleLike(post, node);
      case "comments": return openComments(post, node);
      case "save": return toggleSave(post, node);
      case "share": return share(post);
      case "download":
        download(post.src, `feedtown-${post.id}.${extFor(post.type)}`);
        return toast("Your video, saved to your device");
      case "follow":
        toggleFollow(post.creator);
        actEl.classList.add("done");
        actEl.innerHTML = icon("check");
        return;
      case "why": return openWhy(post);
      case "mute": return setSound(!soundOn);
      case "seek": {
        const video = node.querySelector("video");
        const r = actEl.getBoundingClientRect();
        if (video.duration) video.currentTime = ((e.clientX - r.left) / r.width) * video.duration;
        return;
      }
    }
    if (e.target.closest("a, button") || !e.target.closest(".stage")) return;

    // Tap to pause, double-tap to like
    const t = Date.now();
    if (t - (node._lastTap || 0) < 280) {
      clearTimeout(node._tapTimer);
      node._lastTap = 0;
      const r = node.querySelector(".stage").getBoundingClientRect();
      heartBurst(node.querySelector(".stage"), e.clientX - r.left, e.clientY - r.top);
      if (!state.liked[post.id]) toggleLike(post, node);
      return;
    }
    node._lastTap = t;
    node._tapTimer = setTimeout(() => togglePause(node), 280);
  });

  function togglePause(node) {
    const video = node.querySelector("video");
    if (video.paused) {
      node.classList.remove("paused");
      video.play().catch(() => {});
    } else {
      node.classList.add("paused");
      video.pause();
    }
  }

  function heartBurst(stage, x, y) {
    const b = el("div", "heart-burst", icon("heart"));
    b.style.left = x + "px";
    b.style.top = y + "px";
    stage.appendChild(b);
    b.addEventListener("animationend", () => b.remove());
  }

  function bump(btn) {
    btn.classList.remove("pop");
    void btn.offsetWidth;
    btn.classList.add("pop");
  }

  function toggleLike(post, node) {
    if (state.liked[post.id]) delete state.liked[post.id];
    else state.liked[post.id] = true;
    save();
    if (node) {
      const btn = node.querySelector('[data-act="like"]');
      btn.classList.toggle("on-like", !!state.liked[post.id]);
      btn.querySelector(".n").textContent = fmtCount(likeCount(post));
      bump(btn);
    }
  }

  function toggleSave(post, node) {
    if (state.saved[post.id]) {
      delete state.saved[post.id];
      toast("Removed from Saved");
    } else {
      state.saved[post.id] = true;
      toast("Saved. Find it in Profile → Saved");
    }
    save();
    const btn = node.querySelector('[data-act="save"]');
    btn.classList.toggle("on-save", !!state.saved[post.id]);
    btn.querySelector(".n").textContent = fmtCount(saveCount(post));
    bump(btn);
  }

  function share(post) {
    const link = location.href.split("#")[0] + "#/v/" + post.id;
    const done = () => toast("Link copied");
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(link).then(done, () => fallbackCopy(link));
    } else {
      fallbackCopy(link);
    }
  }
  function fallbackCopy(text) {
    const ta = el("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    ta.remove();
    toast(ok ? "Link copied" : "Couldn't copy the link");
  }

  function setSound(on) {
    soundOn = on;
    feedEl.querySelectorAll(".mute-btn").forEach(b => {
      b.innerHTML = icon(on ? "volume" : "mute");
      b.setAttribute("aria-label", on ? "Mute" : "Unmute");
    });
    if (activePost) activePost.querySelector("video").muted = !on;
  }

  function toggleFollow(key) {
    if (key === "me") return;
    const c = CREATORS[key];
    if (isFollowing(key)) {
      state.following = state.following.filter(k => k !== key);
      toast(`Unfollowed @${c.handle}`);
    } else {
      state.following.push(key);
      toast(`Following @${c.handle}`);
    }
    save();
    feedDirty = true;
    $$(`button[data-follow-btn="${key}"]`).forEach(b => paintFollowBtn(b, key));
    renderSideFollowing();
    if (currentView === "profile") {
      const stat = $("#profile-stats [data-stat=followers]");
      if (stat && profileKey === key) stat.textContent = fmtCount(person(key).followers);
    }
  }
  function followBtnHTML(key, size = "") {
    return `<button class="btn ${size}" data-follow-btn="${key}"></button>`;
  }
  function paintFollowBtn(b, key) {
    const f = isFollowing(key);
    b.classList.toggle("following", f);
    b.textContent = f ? "Following" : "Follow";
  }
  // Follow buttons outside the feed (profiles, Explore)
  document.addEventListener("click", e => {
    const b = e.target.closest("button[data-follow-btn]");
    if (b) toggleFollow(b.dataset.followBtn);
  });

  // Progress bar for the playing video
  function tick() {
    if (activePost && currentView === "feed") {
      const v = activePost.querySelector("video");
      if (v.duration) activePost.querySelector(".bar").style.transform = `scaleX(${v.currentTime / v.duration})`;
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  // Up/down buttons and keys
  function step(dir) {
    feedEl.scrollBy({ top: dir * feedEl.clientHeight, behavior: "smooth" });
  }
  function updateArrows() {
    const posts = [...feedEl.children];
    const i = posts.indexOf(activePost);
    $("#feed-up").disabled = i <= 0;
    $("#feed-down").disabled = i < 0 || i >= posts.length - 1;
  }
  $("#feed-up").addEventListener("click", () => step(-1));
  $("#feed-down").addEventListener("click", () => step(1));

  document.addEventListener("keydown", e => {
    if (e.key === "Escape") return closeSheets();
    if (currentView !== "feed" || e.target.matches("input, textarea") || sheetOpen()) return;
    if (e.key === "ArrowDown" || e.key === "j") { e.preventDefault(); step(1); }
    else if (e.key === "ArrowUp" || e.key === "k") { e.preventDefault(); step(-1); }
    else if (e.key === " " && activePost) { e.preventDefault(); togglePause(activePost); }
    else if (e.key === "m") setSound(!soundOn);
    else if (e.key === "l" && activePost) toggleLike(activePost._post, activePost);
  });

  $("#watch-back").addEventListener("click", () => {
    if (history.length > 1) history.back();
    else go("foryou");
  });

  // =================================================================
  // Sheets: comments and "why this?"
  // =================================================================
  const backdrop = $("#sheet-backdrop");
  let commentsPost = null;
  let commentsNode = null;
  const sheetOpen = () => !backdrop.classList.contains("hidden");

  function openSheet(sheet) {
    backdrop.classList.remove("hidden");
    sheet.classList.remove("hidden");
  }
  function closeSheets() {
    if (document.activeElement && document.activeElement.closest(".sheet")) document.activeElement.blur();
    backdrop.classList.add("hidden");
    $$(".sheet").forEach(s => s.classList.add("hidden"));
    commentsPost = null;
    commentsNode = null;
  }
  backdrop.addEventListener("click", closeSheets);
  $$("[data-close-sheet]").forEach(b => b.addEventListener("click", closeSheets));

  function openComments(post, node) {
    commentsPost = post;
    commentsNode = node;
    renderComments();
    openSheet($("#comments-sheet"));
    if (hasHover) $("#comment-input").focus();
  }

  function renderComments() {
    const list = $("#comments-list");
    const items = commentsFor(commentsPost);
    $("#comments-title").textContent = `${items.length} comment${items.length === 1 ? "" : "s"}`;
    list.innerHTML = "";
    if (!items.length) {
      list.appendChild(el("li", "empty", "No comments yet. Say something kind."));
      return;
    }
    for (const c of items) {
      const p = person(c.who);
      list.appendChild(el("li", null, `
        <a href="${profileHref(c.who)}">${avatar(p, "sm")}</a>
        <div><span class="c-name">${esc(p.name)}<span class="c-time">${timeAgo(c.t)}</span></span><p>${esc(c.text)}</p></div>`));
    }
    list.scrollTop = list.scrollHeight;
  }
  $("#comments-list").addEventListener("click", e => { if (e.target.closest("a")) closeSheets(); });

  $("#comment-form").addEventListener("submit", e => {
    e.preventDefault();
    const input = $("#comment-input");
    const text = input.value.trim();
    if (!text || !commentsPost) return;
    (state.comments[commentsPost.id] ||= []).push({ who: "me", text, t: Date.now() });
    save();
    input.value = "";
    renderComments();
    const n = commentsNode && commentsNode.querySelector('[data-act="comments"] .n');
    if (n) n.textContent = fmtCount(commentsFor(commentsPost).length);
  });

  function openWhy(post) {
    const list = $("#why-list");
    list.innerHTML = "";
    for (const r of post.reasons) list.appendChild(el("li", null, `${icon(r.icon)}<span>${esc(r.text)}</span>`));
    openSheet($("#why-sheet"));
  }
  $("#why-sheet").addEventListener("click", e => { if (e.target.closest("a")) closeSheets(); });

  // =================================================================
  // Video grids (Explore, profiles)
  // =================================================================
  let gridLists = {};
  let watchContext = null;

  function renderGrid(container, posts, opts = {}) {
    gridLists[container.id] = posts.map(p => p.id);
    container.innerHTML = "";
    for (const p of posts) {
      const tile = el("a", "tile");
      tile.href = "#/v/" + p.id;
      tile.dataset.id = p.id;
      tile.innerHTML = `
        <video muted loop playsinline preload="metadata"></video>
        ${opts.captions ? `<span class="tile-cap">@${esc(person(p.creator).handle)}</span>` : ""}
        <span class="tile-stat">${icon("heart")}${fmtCount(likeCount(p))}</span>
        ${opts.deletable ? `<button class="tile-del" data-delete="${p.id}" aria-label="Delete video">${icon("trash")}</button>` : ""}`;
      tile.querySelector("video").src = p.src + "#t=0.1";
      container.appendChild(tile);
    }
  }

  document.addEventListener("click", e => {
    const del = e.target.closest("[data-delete]");
    if (del) {
      e.preventDefault();
      deleteVideo(del.dataset.delete);
      return;
    }
    const tile = e.target.closest(".tile");
    if (tile) {
      const grid = tile.parentElement;
      watchContext = { ids: gridLists[grid.id] || [] };
    }
  });

  if (hasHover) {
    document.addEventListener("mouseover", e => {
      const tile = e.target.closest(".tile");
      if (tile && !tile.contains(e.relatedTarget)) tile.querySelector("video").play().catch(() => {});
    });
    document.addEventListener("mouseout", e => {
      const tile = e.target.closest(".tile");
      if (tile && !tile.contains(e.relatedTarget)) {
        const v = tile.querySelector("video");
        v.pause();
        v.currentTime = 0.1;
      }
    });
  }

  // =================================================================
  // Explore
  // =================================================================
  function renderExplore(query = "") {
    const q = query.trim().toLowerCase().replace(/^@/, "");
    const input = $("#explore-input");
    if (input.value !== query) input.value = query;

    const creators = Object.keys(CREATORS).filter(k => {
      const c = CREATORS[k];
      return !q || c.name.toLowerCase().includes(q) || c.handle.includes(q) || c.bio.toLowerCase().includes(q);
    });
    const cards = $("#explore-creators");
    cards.innerHTML = "";
    for (const k of creators) {
      const p = person(k);
      const card = el("div", "creator-card", `
        <a href="${profileHref(k)}">${avatar(p, "lg")}</a>
        <strong>${esc(p.name)}</strong>
        <span>@${esc(p.handle)}</span>
        <span>${fmtCount(p.followers)} followers</span>
        ${followBtnHTML(k, "sm")}`);
      cards.appendChild(card);
    }
    cards.querySelectorAll("[data-follow-btn]").forEach(b => paintFollowBtn(b, b.dataset.followBtn));

    const posts = allPosts().filter(p => {
      if (!q) return true;
      const c = person(p.creator);
      return (p.caption || "").toLowerCase().includes(q) || c.handle.includes(q) || c.name.toLowerCase().includes(q);
    }).sort((a, b) => likeCount(b) - likeCount(a));
    renderGrid($("#explore-grid"), posts, { captions: true });
    $("#explore-empty").classList.toggle("hidden", posts.length + creators.length > 0);
  }

  let exploreQuery = ""; // a search typed in the sidebar, applied when Explore opens
  let searchTimer;
  $("#explore-input").addEventListener("input", e => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => renderExplore(e.target.value), 150);
  });
  $("#explore-search").addEventListener("submit", e => e.preventDefault());
  $("#side-search").addEventListener("submit", e => {
    e.preventDefault();
    const q = e.target.querySelector("input").value;
    exploreQuery = q;
    if (currentView === "explore") renderExplore(q);
    else go("explore");
  });
  // =================================================================
  // Upload
  // =================================================================
  const MAX_BYTES = 200 * 1024 * 1024;
  const MAX_SECONDS = 180;
  const fileInput = $("#file-input");
  const preview = $("#preview");
  const postBtn = $("#post-btn");
  const drop = $("#drop");
  let pendingFile = null;

  fileInput.addEventListener("change", () => fileInput.files[0] && takeFile(fileInput.files[0]));
  ["dragenter", "dragover"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("dragging"); }));
  ["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("dragging"); }));
  drop.addEventListener("drop", e => {
    const f = e.dataTransfer.files[0];
    if (f) takeFile(f);
  });
  drop.addEventListener("click", e => { if (pendingFile) e.preventDefault(); });

  function takeFile(file) {
    if (!file.type.startsWith("video/")) return toast("That isn't a video file");
    if (file.size > MAX_BYTES) return toast("That video is over 200 MB");
    const url = URL.createObjectURL(file);
    preview.onloadedmetadata = () => {
      if (preview.duration > MAX_SECONDS + 0.5) {
        toast("Videos can be up to 3 minutes");
        resetUpload();
        return;
      }
      pendingFile = file;
      postBtn.disabled = false;
    };
    preview.onerror = () => {
      toast("This browser can't play that video format");
      resetUpload();
    };
    if (preview.src) URL.revokeObjectURL(preview.src);
    preview.src = url;
    preview.classList.remove("hidden");
    $("#drop-inner").classList.add("hidden");
    drop.classList.add("has-video");
    preview.play().catch(() => {});
  }

  function resetUpload() {
    pendingFile = null;
    fileInput.value = "";
    preview.pause();
    if (preview.src) URL.revokeObjectURL(preview.src);
    preview.removeAttribute("src");
    preview.load();
    preview.classList.add("hidden");
    $("#drop-inner").classList.remove("hidden");
    drop.classList.remove("has-video");
    $("#caption").value = "";
    $("#caption-count").textContent = "0/300";
    postBtn.disabled = true;
  }
  $("#discard-btn").addEventListener("click", resetUpload);
  $("#caption").addEventListener("input", e => { $("#caption-count").textContent = `${e.target.value.length}/300`; });

  postBtn.addEventListener("click", async () => {
    if (!pendingFile) return;
    postBtn.disabled = true;
    const rec = {
      id: "v" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      blob: pendingFile,
      caption: $("#caption").value.trim(),
      created: Date.now(),
    };
    try {
      await dbPut(rec);
    } catch {
      postBtn.disabled = false;
      toast("Couldn't save. Your device may be out of space.");
      return;
    }
    myVideos.unshift(rec);
    state.notes.push({ id: "p" + rec.id, kind: "posted", post: rec.id, t: rec.created });
    save();
    resetUpload();
    feedDirty = true;
    updateBadges();
    go("profile");
    toast("Posted. It's yours, and only yours.");
  });

  // =================================================================
  // Inbox
  // =================================================================
  function allNotes() {
    return [...SEED_NOTES, ...state.notes]
      .filter(n => !n.post || postById(n.post))
      .sort((a, b) => b.t - a.t);
  }
  function updateBadges() {
    const unread = allNotes().filter(n => n.t > state.inboxSeen).length;
    $$("[data-inbox-badge]").forEach(b => {
      b.textContent = unread;
      b.classList.toggle("hidden", unread === 0);
    });
  }
  function renderInbox() {
    const list = $("#notes");
    list.innerHTML = "";
    const seen = state.inboxSeen;
    for (const n of allNotes()) {
      const li = el("li", n.t > seen ? "unread" : "");
      const thumb = n.post ? `<a class="note-thumb" href="#/v/${n.post}"><video muted preload="metadata"></video></a>` : "";
      if (n.kind === "welcome") {
        li.innerHTML = `<span class="note-icon">${icon("shield")}</span>
          <div class="note-text"><p><strong>Welcome to FeedTown.</strong> Your videos are yours. <a href="charter.html" style="color:var(--accent)">Read our promises</a></p><span>${timeAgo(n.t)}</span></div>`;
      } else if (n.kind === "posted") {
        li.innerHTML = `<span class="note-icon">${icon("check")}</span>
          <div class="note-text"><p><strong>Your video is live.</strong> Only you can see it in this prototype.</p><span>${timeAgo(n.t)}</span></div>${thumb}`;
      } else {
        const p = person(n.creator);
        const text = n.kind === "follow" ? "started following you." : "posted a new video.";
        li.innerHTML = `<a href="${profileHref(n.creator)}">${avatar(p, "md")}</a>
          <div class="note-text"><p><a href="${profileHref(n.creator)}"><strong>${esc(p.name)}</strong></a> ${text}</p><span>${timeAgo(n.t)}</span></div>
          ${n.kind === "follow" ? followBtnHTML(n.creator, "sm") : thumb}`;
      }
      const v = li.querySelector("video");
      if (v) v.src = postById(n.post).src + "#t=0.1";
      list.appendChild(li);
    }
    list.querySelectorAll("[data-follow-btn]").forEach(b => paintFollowBtn(b, b.dataset.followBtn));
    state.inboxSeen = Date.now();
    save();
    updateBadges();
  }

  // =================================================================
  // Profiles
  // =================================================================
  let profileKey = "me";
  let profileTab = "videos";

  function renderProfile(key, keepTab = false) {
    if (!keepTab) profileTab = "videos";
    profileKey = key;
    const p = person(key);
    const mine = key === "me";
    const posts = allPosts().filter(x => x.creator === key).sort((a, b) => b.created - a.created);
    const likesTotal = posts.reduce((sum, x) => sum + likeCount(x), 0);

    $("#profile-title").textContent = p.name;
    $("#profile-back").classList.toggle("hidden", mine);
    $("#profile-settings").classList.toggle("hidden", !mine);
    $("#profile-avatar").outerHTML = `<span class="avatar xl" id="profile-avatar" style="background:${p.color}">${esc(p.name.charAt(0))}</span>`;
    $("#profile-name").textContent = p.name;
    $("#profile-handle").textContent = "@" + p.handle;
    $("#profile-bio").textContent = p.bio;

    const buttons = $("#profile-buttons");
    if (mine) {
      buttons.innerHTML = `<a class="btn ghost" href="#/settings">Edit profile</a><a class="btn" href="#/upload">${icon("plus")}Upload</a>`;
    } else {
      buttons.innerHTML = followBtnHTML(key);
      paintFollowBtn(buttons.querySelector("button"), key);
    }

    $("#profile-stats").innerHTML = `
      <div><strong>${fmtCount(p.following)}</strong><span>Following</span></div>
      <div><strong data-stat="followers">${fmtCount(p.followers)}</strong><span>Followers</span></div>
      <div><strong>${fmtCount(likesTotal)}</strong><span>Likes</span></div>`;

    const tabs = mine
      ? [["videos", "grid", "Videos"], ["liked", "heart", "Liked"], ["saved", "bookmark", "Saved"]]
      : [["videos", "grid", "Videos"]];
    $("#profile-tabs").innerHTML = tabs.map(([id, ic, label]) =>
      `<button data-ptab="${id}" class="${profileTab === id ? "active" : ""}">${icon(ic)}${label}</button>`).join("");

    let list = posts;
    let empty = mine ? "You haven't posted anything yet." : "No videos yet.";
    if (profileTab === "liked") {
      list = allPosts().filter(x => state.liked[x.id]);
      empty = "Videos you like will show up here. Only you can see this.";
    } else if (profileTab === "saved") {
      list = allPosts().filter(x => state.saved[x.id]);
      empty = "Tap the bookmark on any video to save it here. Only you can see this.";
    }
    renderGrid($("#profile-grid"), list, { deletable: mine && profileTab === "videos" });
    const emptyEl = $("#profile-empty");
    emptyEl.textContent = empty;
    emptyEl.classList.toggle("hidden", list.length > 0);
  }
  $("#profile-tabs").addEventListener("click", e => {
    const b = e.target.closest("[data-ptab]");
    if (!b) return;
    profileTab = b.dataset.ptab;
    renderProfile(profileKey, true);
  });
  $("#profile-back").addEventListener("click", () => {
    if (history.length > 1) history.back();
    else go("explore");
  });

  async function deleteVideo(id) {
    if (!confirm("Delete this video? It will be removed from this device for good.")) return;
    await dbDelete(id);
    myVideos = myVideos.filter(v => v.id !== id);
    if (blobUrls.has(id)) {
      URL.revokeObjectURL(blobUrls.get(id));
      blobUrls.delete(id);
    }
    delete state.liked[id];
    delete state.saved[id];
    delete state.comments[id];
    state.notes = state.notes.filter(n => n.post !== id);
    save();
    feedDirty = true;
    updateBadges();
    renderProfile("me");
    toast("Deleted");
  }

  // Sidebar list of accounts you follow
  function renderSideFollowing() {
    const box = $("#side-following");
    box.innerHTML = "";
    if (!state.following.length) {
      box.innerHTML = `<p class="side-none">Accounts you follow will appear here.</p>`;
      return;
    }
    for (const k of state.following) {
      const p = person(k);
      box.appendChild(el("a", "side-user", `${avatar(p, "sm")}<div><strong>${esc(p.name)}</strong><span>@${esc(p.handle)}</span></div>`));
      box.lastChild.href = profileHref(k);
    }
  }

  function paintMe() {
    $$("[data-me-avatar]").forEach(a => {
      a.textContent = state.me.name.charAt(0).toUpperCase();
      a.style.background = state.me.color;
    });
  }

  // =================================================================
  // Settings
  // =================================================================
  const nameInput = $("#name-input");
  nameInput.addEventListener("input", () => {
    state.me.name = nameInput.value.trim() || "You";
    save();
    paintMe();
    feedDirty = true;
  });
  nameInput.addEventListener("blur", () => { nameInput.value = state.me.name; });

  $("#rec-toggle").addEventListener("change", e => {
    state.recommendations = e.target.checked;
    save();
    feedDirty = true;
    applyRecSetting();
    toast(state.recommendations ? "Recommendations on" : "Recommendations off. Following only.");
  });
  function applyRecSetting() {
    $$("[data-rec-only]").forEach(a => a.classList.toggle("hidden", !state.recommendations));
    $$('a[href="#/foryou"]:not([data-rec-only])').forEach(a => { a.href = state.recommendations ? "#/foryou" : "#/following"; });
  }

  $("#export-btn").addEventListener("click", () => {
    const files = myVideos.map((v, i) => ({
      record: v,
      filename: `feedtown-video-${String(i + 1).padStart(2, "0")}.${extFor(v.blob.type)}`,
    }));
    const describe = id => {
      const p = postById(id);
      return p ? { id, creator: "@" + person(p.creator).handle, caption: p.caption } : { id };
    };
    const data = {
      exportedFrom: "FeedTown prototype",
      exportedAt: new Date().toISOString(),
      profile: { name: state.me.name, handle: "@" + handleFor(state.me.name) },
      following: state.following.map(k => "@" + CREATORS[k].handle),
      videos: files.map(f => ({
        file: f.filename,
        caption: f.record.caption,
        postedAt: new Date(f.record.created).toISOString(),
        comments: (state.comments[f.record.id] || []).map(c => ({ by: person(c.who).name, text: c.text, at: new Date(c.t).toISOString() })),
      })),
      likedVideos: Object.keys(state.liked).map(describe),
      savedVideos: Object.keys(state.saved).map(describe),
      commentsYouWrote: Object.entries(state.comments).flatMap(([id, list]) =>
        list.filter(c => c.who === "me").map(c => ({ videoId: id, text: c.text, at: new Date(c.t).toISOString() }))),
    };
    const json = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const jsonUrl = URL.createObjectURL(json);
    download(jsonUrl, "feedtown-export.json");
    setTimeout(() => URL.revokeObjectURL(jsonUrl), 5000);
    files.forEach((f, i) => setTimeout(() => download(urlFor(f.record), f.filename), 500 * (i + 1)));
    toast(files.length ? `Downloading your data and ${files.length} video${files.length > 1 ? "s" : ""}` : "Downloading your data");
  });

  $("#reset-btn").addEventListener("click", async () => {
    if (!confirm("Delete all your FeedTown data from this device? This can't be undone.")) return;
    await dbClear();
    localStorage.removeItem(STATE_KEY);
    location.hash = "";
    location.reload();
  });

  // =================================================================
  // Views and routing
  // =================================================================
  let currentView = null;

  function showView(name) {
    if (currentView !== name) closeSheets();
    currentView = name;
    $$(".view").forEach(v => v.classList.toggle("hidden", v.id !== "view-" + name));
    if (name === "feed") {
      if (activePost && !activePost.classList.contains("paused")) activePost.querySelector("video").play().catch(() => {});
    } else {
      feedEl.querySelectorAll("video").forEach(v => v.pause());
      if (name !== "upload") preview.pause();
    }
    if (name === "upload" && pendingFile) preview.play().catch(() => {});
    const page = $("#view-" + name);
    if (name !== "feed") page.scrollTop = 0;
  }

  function setNav(navName, tabName) {
    $$("[data-nav]").forEach(a => a.classList.toggle("active", a.dataset.nav === navName));
    $$("[data-tab-nav]").forEach(a => a.classList.toggle("active", a.dataset.tabNav === tabName));
  }

  function go(path) {
    if (location.hash === "#/" + path) route();
    else location.hash = "#/" + path;
  }
  function redirect(path) {
    history.replaceState(null, "", "#/" + path);
    route();
  }

  function showFeed(kind) {
    showView("feed");
    feedHead.classList.remove("watching");
    $("#watch-back").classList.add("hidden");
    $("#head-spacer").classList.remove("hidden");
    $$(".feed-tabs a").forEach(a => a.classList.toggle("active", a.dataset.tab === kind));
    if (feedKey !== kind || feedDirty) {
      renderFeed(kind === "foryou" ? recommend(allPosts()) : followingPosts());
      feedKey = kind;
      feedDirty = false;
    }
    setNav(kind, "home");
  }

  function showWatch(id) {
    const all = allPosts();
    if (!all.some(p => p.id === id)) {
      toast("That video isn't available");
      return redirect(state.recommendations ? "foryou" : "following");
    }
    let ids = watchContext && watchContext.ids.includes(id) ? watchContext.ids : null;
    const posts = ids
      ? ids.map(i => all.find(p => p.id === i)).filter(Boolean)
      : [all.find(p => p.id === id), ...all.filter(p => p.id !== id)];
    showView("feed");
    feedHead.classList.add("watching");
    $("#watch-back").classList.remove("hidden");
    $("#head-spacer").classList.add("hidden");
    renderFeed(posts, id);
    feedKey = "watch";
  }

  function route() {
    const raw = location.hash.replace(/^#\/?/, "");
    const [name, arg] = raw.split("/");
    const home = state.recommendations ? "foryou" : "following";

    switch (name) {
      case "foryou":
        if (!state.recommendations) return redirect("following");
        return showFeed("foryou");
      case "following":
        return showFeed("following");
      case "v":
        setNav(null, "home");
        return showWatch(decodeURIComponent(arg || ""));
      case "explore":
        showView("explore");
        renderExplore(exploreQuery);
        exploreQuery = "";
        return setNav("explore", "explore");
      case "upload":
        showView("upload");
        return setNav("upload", "upload");
      case "inbox":
        showView("inbox");
        renderInbox();
        return setNav("inbox", "inbox");
      case "profile":
        showView("profile");
        renderProfile("me");
        return setNav("profile", "profile");
      case "u": {
        const key = keyForHandle(decodeURIComponent(arg || ""));
        if (!key) { toast("That account doesn't exist"); return redirect("explore"); }
        if (key === "me") return redirect("profile");
        showView("profile");
        renderProfile(key);
        return setNav(null, "explore");
      }
      case "settings":
        showView("settings");
        nameInput.value = state.me.name;
        $("#rec-toggle").checked = state.recommendations;
        return setNav("profile", "profile");
      default:
        return redirect(home);
    }
  }
  window.addEventListener("hashchange", route);

  // =================================================================
  // Start
  // =================================================================
  $$("[data-icon]").forEach(i => { i.innerHTML = i.dataset.icon === "logo" ? LOGO : icon(i.dataset.icon); });

  (async () => {
    try {
      myVideos = (await dbAll()).sort((a, b) => b.created - a.created);
    } catch {
      myVideos = [];
      toast("Saving videos isn't available in this browser mode");
    }
    paintMe();
    applyRecSetting();
    renderSideFollowing();
    updateBadges();
    route();
  })();
})();
