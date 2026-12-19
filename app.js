/* FeedTown prototype
 * Plain JavaScript, no libraries. Runs by opening index.html.
 *
 * Storage (all on this device):
 *  - IndexedDB "feedtown" > "videos": videos you post (the files themselves)
 *  - localStorage "feedtown:v1": profile, follows, likes, comments, settings
 */
(() => {
  "use strict";

  // ---------------------------------------------------------------
  // Demo content
  // ---------------------------------------------------------------
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.now();

  const CREATORS = {
    sunrise: { name: "Sunrise Studio", handle: "sunrise.studio", color: "#c2410c", bio: "Slow colour, every morning" },
    fractal: { name: "Sam Ortiz", handle: "fractal.sam", color: "#1d4ed8", bio: "Maths you can watch" },
    pixel:   { name: "Pixel Garden", handle: "pixelgarden", color: "#15803d", bio: "Tiny worlds that grow themselves" },
    tide:    { name: "Ada Tide", handle: "ada.tide", color: "#0f766e", bio: "Calm things for loud days" },
    rule:    { name: "Rule Club", handle: "rule.club", color: "#9d174d", bio: "Simple rules, strange patterns" },
    night:   { name: "Night Shift", handle: "nightshift", color: "#6d28d9", bio: "Late-night loops" },
  };

  const DEMO_POSTS = [
    { id: "d1", creator: "sunrise", src: "demo/clip1.mp4", caption: "Morning light, slowed right down. Watch the orange bleed into gold.", likes: 1284, created: now - 0.2 * DAY,
      comments: [{ who: "Ada Tide", text: "This is my alarm clock now.", t: now - 0.1 * DAY }] },
    { id: "d2", creator: "fractal", src: "demo/clip2.mp4", caption: "The Mandelbrot set, zooming forever. Every edge hides another copy of the whole thing.", likes: 5402, created: now - 1.5 * DAY,
      comments: [{ who: "Rule Club", text: "Infinite detail from one line of maths.", t: now - 1.2 * DAY }, { who: "Pixel Garden", text: "How deep does it go?", t: now - 1 * DAY }] },
    { id: "d3", creator: "pixel", src: "demo/clip3.mp4", caption: "Pixel garden: Conway's Game of Life with mould. Nobody planted any of this.", likes: 932, created: now - 0.6 * DAY, comments: [] },
    { id: "d4", creator: "tide", src: "demo/clip4.mp4", caption: "Ocean mood. Put the sound on and breathe out.", likes: 2210, created: now - 3 * DAY,
      comments: [{ who: "Sunrise Studio", text: "Needed this today.", t: now - 2.5 * DAY }] },
    { id: "d5", creator: "rule", src: "demo/clip5.mp4", caption: "Rule 110: one row of cells, one tiny rule, and it can compute anything.", likes: 678, created: now - 5 * DAY, comments: [] },
    { id: "d6", creator: "night", src: "demo/clip6.mp4", caption: "Night drive colours. Loop it.", likes: 3120, created: now - 2 * DAY, comments: [] },
  ];

  // ---------------------------------------------------------------
  // Saved state
  // ---------------------------------------------------------------
  const STATE_KEY = "feedtown:v1";
  const defaultState = () => ({
    me: { name: "You", color: "#c2410c" },
    following: ["sunrise", "tide", "night"],
    liked: {},        // postId -> true
    comments: {},     // postId -> [{ who, text, t }]
    recommendations: true,
    feed: "following",
  });

  function loadState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STATE_KEY));
      return saved ? { ...defaultState(), ...saved } : defaultState();
    } catch {
      return defaultState();
    }
  }
  let state = loadState();
  const save = () => localStorage.setItem(STATE_KEY, JSON.stringify(state));

  // ---------------------------------------------------------------
  // IndexedDB for your own videos
  // ---------------------------------------------------------------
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

  let myVideos = [];          // records from IndexedDB
  const blobUrls = new Map(); // id -> object URL

  function urlFor(rec) {
    if (!blobUrls.has(rec.id)) blobUrls.set(rec.id, URL.createObjectURL(rec.blob));
    return blobUrls.get(rec.id);
  }

  // ---------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------
  const $ = sel => document.querySelector(sel);
  const el = (tag, cls, html) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function fmtCount(n) {
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
    if (n >= 1e4) return Math.round(n / 1e3) + "K";
    if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
    return String(n);
  }
  function timeAgo(t) {
    const s = (Date.now() - t) / 1000;
    if (s < 60) return "just now";
    if (s < 3600) return Math.floor(s / 60) + "m";
    if (s < 86400) return Math.floor(s / 3600) + "h";
    return Math.floor(s / 86400) + "d";
  }
  function handleFor(name) {
    const h = name.toLowerCase().replace(/[^a-z0-9.]+/g, "").slice(0, 20);
    return h || "you";
  }

  let toastTimer;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.remove("hidden");
    t.style.animation = "none";
    void t.offsetWidth;
    t.style.animation = "";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add("hidden"), 2200);
  }

  function download(href, filename) {
    const a = el("a");
    a.href = href;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  const ICONS = {
    heart: '<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>',
    comment: '<svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>',
    download: '<svg viewBox="0 0 24 24"><path d="M12 4v12M6 10l6 6 6-6M4 20h16"/></svg>',
    play: '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>',
    shield: '<svg viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/></svg>',
    info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
    users: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.8c1.8.7 3 2.4 3.5 5.2"/></svg>',
    clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    flame: '<svg viewBox="0 0 24 24"><path d="M12 21c-4 0-7-2.7-7-6.5 0-3.4 2.4-5.4 3.6-8.5.7 2 2 3 3 3C11.6 6.7 12.6 4.4 14.5 3c.4 3.4 4.5 5.8 4.5 11.5 0 3.8-3 6.5-7 6.5z"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  };

  // ---------------------------------------------------------------
  // Posts: one list mixing demo posts and your own
  // ---------------------------------------------------------------
  function allPosts() {
    const mine = myVideos.map(v => ({
      id: v.id,
      creator: "me",
      src: urlFor(v),
      caption: v.caption,
      likes: 0,
      created: v.created,
      comments: [],
      mine: true,
      type: v.blob.type,
    }));
    return [...mine, ...DEMO_POSTS];
  }

  function creatorOf(post) {
    if (post.creator === "me") {
      return { name: state.me.name, handle: handleFor(state.me.name), color: state.me.color };
    }
    return CREATORS[post.creator];
  }
  const likeCount = p => p.likes + (state.liked[p.id] ? 1 : 0);
  const commentsFor = p => [...p.comments, ...(state.comments[p.id] || [])];
  const isFollowing = key => state.following.includes(key);

  // Recommendation scoring. Uses only what you do inside FeedTown.
  function recommend(posts) {
    const likedCreators = {};
    for (const p of posts) {
      if (state.liked[p.id] && p.creator !== "me") likedCreators[p.creator] = (likedCreators[p.creator] || 0) + 1;
    }
    return posts
      .filter(p => p.creator !== "me")
      .map(p => {
        const c = creatorOf(p);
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

  function currentFeedPosts() {
    const posts = allPosts();
    if (state.feed === "recommended" && state.recommendations) return recommend(posts);
    return posts
      .filter(p => p.creator === "me" || isFollowing(p.creator))
      .sort((a, b) => b.created - a.created);
  }

  // ---------------------------------------------------------------
  // Feed rendering and playback
  // ---------------------------------------------------------------
  const feedEl = $("#feed");
  let soundOn = false;
  let activeVideo = null;

  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const video = entry.target.querySelector("video");
      if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
        activeVideo = video;
        video.muted = !soundOn;
        if (!entry.target.classList.contains("paused")) video.play().catch(() => {});
      } else {
        video.pause();
      }
    }
  }, { root: feedEl, threshold: [0, 0.6] });

  function renderFeed(scrollToId) {
    observer.disconnect();
    feedEl.querySelectorAll("video").forEach(v => v.pause());
    feedEl.innerHTML = "";
    activeVideo = null;

    // Tabs
    document.querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t.dataset.feed === state.feed));
    $('.tab[data-feed="recommended"]').classList.toggle("hidden", !state.recommendations);

    const posts = currentFeedPosts();
    const empty = $("#feed-empty");
    empty.classList.toggle("hidden", posts.length > 0);
    if (!posts.length) {
      $("#feed-empty-text").textContent =
        "Your Following feed shows only people you follow, newest first. Follow some creators or post your first video.";
    }

    for (const post of posts) feedEl.appendChild(renderPost(post));
    feedEl.querySelectorAll(".post").forEach(p => observer.observe(p));

    if (scrollToId) {
      const target = feedEl.querySelector(`[data-id="${CSS.escape(scrollToId)}"]`);
      if (target) feedEl.scrollTop = target.offsetTop;
    } else {
      feedEl.scrollTop = 0;
    }
  }

  function renderPost(post) {
    const c = creatorOf(post);
    const liked = !!state.liked[post.id];
    const node = el("article", "post");
    node.dataset.id = post.id;

    const video = el("video");
    video.src = post.src;
    video.loop = true;
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";
    node.appendChild(video);

    node.appendChild(el("div", "paused-icon", ICONS.play));

    const followBtn = post.creator !== "me"
      ? `<button class="follow-btn ${isFollowing(post.creator) ? "following" : ""}" data-follow="${post.creator}">${isFollowing(post.creator) ? "Following" : "Follow"}</button>`
      : "";
    const why = post.reasons
      ? `<button class="chip" data-why>${ICONS.info}Why this?</button>`
      : "";

    const meta = el("div", "post-meta", `
      <div class="creator-line"><strong>@${esc(c.handle)}</strong>${followBtn}</div>
      <p class="caption">${esc(post.caption || "")}</p>
      <div class="post-tags">
        <span class="chip" title="This video will never be used to train AI">${ICONS.shield}Not for AI</span>
        ${why}
      </div>`);
    node.appendChild(meta);

    const actions = el("div", "actions", `
      <div class="avatar" style="background:${c.color}">${esc(c.name.charAt(0).toUpperCase())}</div>
      <button class="action like-btn ${liked ? "liked" : ""}" data-like aria-label="Like">${ICONS.heart}<span class="count">${fmtCount(likeCount(post))}</span></button>
      <button class="action" data-comments aria-label="Comments">${ICONS.comment}<span class="count">${fmtCount(commentsFor(post).length)}</span></button>
      ${post.mine ? `<button class="action" data-download aria-label="Download">${ICONS.download}<span>Save</span></button>` : ""}
    `);
    node.appendChild(actions);

    // Tap to pause, double-tap to like
    let lastTap = 0;
    let tapTimer = null;
    node.addEventListener("click", e => {
      if (e.target.closest("button")) return;
      const t = Date.now();
      if (t - lastTap < 280) {
        clearTimeout(tapTimer);
        lastTap = 0;
        const rect = node.getBoundingClientRect();
        heartBurst(node, e.clientX - rect.left, e.clientY - rect.top);
        if (!state.liked[post.id]) toggleLike(post, node);
        return;
      }
      lastTap = t;
      tapTimer = setTimeout(() => {
        if (video.paused) {
          node.classList.remove("paused");
          video.play().catch(() => {});
        } else {
          node.classList.add("paused");
          video.pause();
        }
      }, 280);
    });

    actions.querySelector("[data-like]").addEventListener("click", () => toggleLike(post, node));
    actions.querySelector("[data-comments]").addEventListener("click", () => openComments(post, node));
    const dl = actions.querySelector("[data-download]");
    if (dl) dl.addEventListener("click", () => {
      download(post.src, `feedtown-${post.id}.${extFor(post.type)}`);
      toast("Your video, saved to your device");
    });
    const fb = meta.querySelector("[data-follow]");
    if (fb) fb.addEventListener("click", () => toggleFollow(post.creator));
    const w = meta.querySelector("[data-why]");
    if (w) w.addEventListener("click", () => openWhy(post));

    return node;
  }

  function extFor(type) {
    if (!type) return "mp4";
    if (type.includes("webm")) return "webm";
    if (type.includes("quicktime")) return "mov";
    return "mp4";
  }

  function heartBurst(node, x, y) {
    const b = el("div", "heart-burst", ICONS.heart);
    b.style.left = x + "px";
    b.style.top = y + "px";
    node.appendChild(b);
    b.addEventListener("animationend", () => b.remove());
  }

  function toggleLike(post, node) {
    if (state.liked[post.id]) delete state.liked[post.id];
    else state.liked[post.id] = true;
    save();
    const btn = node.querySelector("[data-like]");
    btn.classList.toggle("liked", !!state.liked[post.id]);
    btn.querySelector(".count").textContent = fmtCount(likeCount(post));
    btn.classList.remove("pop");
    void btn.offsetWidth;
    btn.classList.add("pop");
  }

  let feedDirty = false; // set when follows change, so the feed rebuilds next time you open it

  function toggleFollow(key) {
    feedDirty = true;
    const c = CREATORS[key];
    if (isFollowing(key)) {
      state.following = state.following.filter(k => k !== key);
      toast(`Unfollowed @${c.handle}`);
    } else {
      state.following.push(key);
      toast(`Following @${c.handle}`);
    }
    save();
    // Update buttons everywhere without rebuilding the feed mid-scroll
    document.querySelectorAll(`[data-follow="${key}"]`).forEach(b => {
      b.classList.toggle("following", isFollowing(key));
      b.textContent = isFollowing(key) ? "Following" : "Follow";
    });
    renderProfile();
  }

  // ---------------------------------------------------------------
  // Sound
  // ---------------------------------------------------------------
  const soundBtn = $("#sound-btn");
  soundBtn.addEventListener("click", () => {
    soundOn = !soundOn;
    soundBtn.classList.toggle("on", soundOn);
    soundBtn.setAttribute("aria-label", soundOn ? "Turn sound off" : "Turn sound on");
    if (activeVideo) activeVideo.muted = !soundOn;
  });

  // ---------------------------------------------------------------
  // Feed tabs
  // ---------------------------------------------------------------
  document.querySelectorAll(".tab").forEach(tab => {
    tab.addEventListener("click", () => {
      if (state.feed === tab.dataset.feed) return;
      state.feed = tab.dataset.feed;
      save();
      renderFeed();
    });
  });
  $("#feed-empty-btn").addEventListener("click", () => showView("profile", "creators"));

  // Keyboard: up/down arrows move between videos
  document.addEventListener("keydown", e => {
    if (currentView !== "feed" || e.target.matches("input, textarea")) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      feedEl.scrollBy({ top: (e.key === "ArrowDown" ? 1 : -1) * feedEl.clientHeight, behavior: "smooth" });
    } else if (e.key === " " && activeVideo) {
      e.preventDefault();
      const post = activeVideo.closest(".post");
      if (activeVideo.paused) { post.classList.remove("paused"); activeVideo.play().catch(() => {}); }
      else { post.classList.add("paused"); activeVideo.pause(); }
    }
  });

  // ---------------------------------------------------------------
  // Sheets: comments and "why this?"
  // ---------------------------------------------------------------
  const backdrop = $("#sheet-backdrop");
  let commentsPost = null;
  let commentsNode = null;

  function openSheet(sheet) {
    backdrop.classList.remove("hidden");
    sheet.classList.remove("hidden");
  }
  function closeSheets() {
    backdrop.classList.add("hidden");
    document.querySelectorAll(".sheet").forEach(s => s.classList.add("hidden"));
    commentsPost = null;
    commentsNode = null;
  }
  backdrop.addEventListener("click", closeSheets);
  document.querySelectorAll("[data-close-sheet]").forEach(b => b.addEventListener("click", closeSheets));
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeSheets(); });

  function openComments(post, node) {
    commentsPost = post;
    commentsNode = node;
    renderComments();
    openSheet($("#comments-sheet"));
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
      const color = c.who === state.me.name ? state.me.color : colorForName(c.who);
      list.appendChild(el("li", null, `
        <div class="avatar small" style="background:${color}">${esc(c.who.charAt(0).toUpperCase())}</div>
        <div><span class="c-name">${esc(c.who)}<span class="c-time">${timeAgo(c.t)}</span></span><p>${esc(c.text)}</p></div>`));
    }
    list.scrollTop = list.scrollHeight;
  }

  function colorForName(name) {
    const found = Object.values(CREATORS).find(c => c.name === name);
    return found ? found.color : "#8a8378";
  }

  $("#comment-form").addEventListener("submit", e => {
    e.preventDefault();
    const input = $("#comment-input");
    const text = input.value.trim();
    if (!text || !commentsPost) return;
    (state.comments[commentsPost.id] ||= []).push({ who: state.me.name, text, t: Date.now() });
    save();
    input.value = "";
    renderComments();
    const count = commentsNode && commentsNode.querySelector("[data-comments] .count");
    if (count) count.textContent = fmtCount(commentsFor(commentsPost).length);
  });

  function openWhy(post) {
    const list = $("#why-list");
    list.innerHTML = "";
    for (const r of post.reasons) list.appendChild(el("li", null, `${ICONS[r.icon]}<span>${esc(r.text)}</span>`));
    openSheet($("#why-sheet"));
  }

  // ---------------------------------------------------------------
  // Upload
  // ---------------------------------------------------------------
  const MAX_BYTES = 200 * 1024 * 1024;
  const MAX_SECONDS = 180;
  const fileInput = $("#file-input");
  const preview = $("#preview");
  const postBtn = $("#post-btn");
  let pendingFile = null;

  fileInput.addEventListener("change", () => {
    const file = fileInput.files[0];
    if (!file) return;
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
    $("#drop").classList.add("has-video");
    preview.play().catch(() => {});
  });

  function resetUpload() {
    pendingFile = null;
    fileInput.value = "";
    preview.pause();
    if (preview.src) URL.revokeObjectURL(preview.src);
    preview.removeAttribute("src");
    preview.load();
    preview.classList.add("hidden");
    $("#drop-inner").classList.remove("hidden");
    $("#drop").classList.remove("has-video");
    $("#caption").value = "";
    postBtn.disabled = true;
  }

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
    } catch (err) {
      postBtn.disabled = false;
      toast("Couldn't save. Your device may be out of space.");
      return;
    }
    myVideos.unshift(rec);
    resetUpload();
    state.feed = "following";
    save();
    showView("feed");
    renderFeed(rec.id);
    renderProfile();
    toast("Posted. It's yours, and only yours.");
  });

  // ---------------------------------------------------------------
  // Profile
  // ---------------------------------------------------------------
  const nameInput = $("#me-name");
  nameInput.addEventListener("input", () => {
    state.me.name = nameInput.value.trim() || "You";
    save();
    renderProfileHeader();
  });
  nameInput.addEventListener("blur", () => { nameInput.value = state.me.name; });

  function renderProfileHeader() {
    const av = $("#me-avatar");
    av.textContent = state.me.name.charAt(0).toUpperCase();
    av.style.background = state.me.color;
    $("#me-handle").textContent = "@" + handleFor(state.me.name);
  }

  function renderProfile() {
    if (document.activeElement !== nameInput) nameInput.value = state.me.name;
    renderProfileHeader();

    $("#stat-posts").textContent = myVideos.length;
    $("#stat-following").textContent = state.following.length;
    $("#stat-likes").textContent = myVideos.filter(v => state.liked[v.id]).length;

    // Your videos
    const grid = $("#my-grid");
    grid.innerHTML = "";
    $("#my-empty").classList.toggle("hidden", myVideos.length > 0);
    for (const v of myVideos) {
      const tile = el("div", "tile");
      const vid = el("video");
      vid.src = urlFor(v) + "#t=0.1";
      vid.muted = true;
      vid.preload = "metadata";
      vid.playsInline = true;
      tile.appendChild(vid);
      tile.appendChild(el("span", "tile-likes", `${ICONS.heart}${state.liked[v.id] ? 1 : 0}`));
      const open = el("button", "tile-open");
      open.setAttribute("aria-label", "Open video");
      open.addEventListener("click", () => {
        state.feed = "following";
        save();
        showView("feed");
        renderFeed(v.id);
      });
      tile.appendChild(open);
      const del = el("button", "tile-del", ICONS.trash);
      del.setAttribute("aria-label", "Delete video");
      del.addEventListener("click", () => deleteVideo(v.id));
      tile.appendChild(del);
      grid.appendChild(tile);
    }

    // Creators
    const list = $("#creators");
    list.innerHTML = "";
    for (const [key, c] of Object.entries(CREATORS)) {
      const row = el("div", "creator-row", `
        <div class="avatar small" style="background:${c.color}">${esc(c.name.charAt(0))}</div>
        <div class="who"><strong>${esc(c.name)}</strong><span>@${esc(c.handle)} · ${esc(c.bio)}</span></div>
        <button class="follow-btn ${isFollowing(key) ? "following" : ""}" data-follow="${key}">${isFollowing(key) ? "Following" : "Follow"}</button>`);
      row.querySelector("button").addEventListener("click", () => toggleFollow(key));
      list.appendChild(row);
    }

    $("#rec-toggle").checked = state.recommendations;
  }

  async function deleteVideo(id) {
    if (!confirm("Delete this video? It will be removed from this device for good.")) return;
    await dbDelete(id);
    myVideos = myVideos.filter(v => v.id !== id);
    if (blobUrls.has(id)) {
      URL.revokeObjectURL(blobUrls.get(id));
      blobUrls.delete(id);
    }
    delete state.liked[id];
    delete state.comments[id];
    save();
    renderProfile();
    toast("Deleted");
  }

  $("#rec-toggle").addEventListener("change", e => {
    state.recommendations = e.target.checked;
    if (!state.recommendations) state.feed = "following";
    save();
    toast(state.recommendations ? "Recommendations on" : "Recommendations off. Following only.");
  });

  // Export everything you've made and done
  $("#export-btn").addEventListener("click", () => {
    const files = myVideos.map((v, i) => ({
      record: v,
      filename: `feedtown-video-${String(i + 1).padStart(2, "0")}.${extFor(v.blob.type)}`,
    }));
    const allPostsById = Object.fromEntries(allPosts().map(p => [p.id, p]));
    const data = {
      exportedFrom: "FeedTown prototype",
      exportedAt: new Date().toISOString(),
      profile: { name: state.me.name, handle: "@" + handleFor(state.me.name) },
      following: state.following.map(k => "@" + CREATORS[k].handle),
      videos: files.map(f => ({
        file: f.filename,
        caption: f.record.caption,
        postedAt: new Date(f.record.created).toISOString(),
        comments: state.comments[f.record.id] || [],
      })),
      likedVideos: Object.keys(state.liked).map(id => {
        const p = allPostsById[id];
        return p ? { id, creator: "@" + creatorOf(p).handle, caption: p.caption } : { id };
      }),
      commentsYouWrote: Object.entries(state.comments).flatMap(([id, list]) =>
        list.filter(c => c.who === state.me.name).map(c => ({ videoId: id, text: c.text, at: new Date(c.t).toISOString() }))),
    };
    const json = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const jsonUrl = URL.createObjectURL(json);
    download(jsonUrl, "feedtown-export.json");
    setTimeout(() => URL.revokeObjectURL(jsonUrl), 5000);

    // Stagger video downloads so the browser doesn't drop them
    files.forEach((f, i) => setTimeout(() => download(urlFor(f.record), f.filename), 500 * (i + 1)));
    toast(files.length
      ? `Downloading your data and ${files.length} video${files.length > 1 ? "s" : ""}`
      : "Downloading your data");
  });

  $("#reset-btn").addEventListener("click", async () => {
    if (!confirm("Delete all your FeedTown data from this device? This can't be undone.")) return;
    await dbClear();
    localStorage.removeItem(STATE_KEY);
    location.reload();
  });

  // ---------------------------------------------------------------
  // Views
  // ---------------------------------------------------------------
  let currentView = "feed";
  function showView(name, scrollTo) {
    currentView = name;
    document.querySelectorAll(".view").forEach(v => v.classList.toggle("hidden", v.id !== "view-" + name));
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.view === name));
    closeSheets();

    if (name === "feed") {
      // Resume the video in view
      if (activeVideo && !activeVideo.closest(".post").classList.contains("paused")) activeVideo.play().catch(() => {});
    } else {
      feedEl.querySelectorAll("video").forEach(v => v.pause());
      preview.pause();
    }
    if (name === "upload" && pendingFile) preview.play().catch(() => {});
    if (name === "profile") {
      renderProfile();
      const section = scrollTo === "creators" ? $("#creators") : null;
      const view = $("#view-profile");
      view.scrollTop = section ? section.offsetTop - 80 : 0;
    }
  }

  let lastRecSetting = state.recommendations;
  document.querySelectorAll(".nav-btn").forEach(b => {
    b.addEventListener("click", () => {
      const target = b.dataset.view;
      if (target === "feed") {
        // Rebuild if follows or settings changed while away
        const needsRebuild = currentView !== "feed" && (feedDirty || lastRecSetting !== state.recommendations);
        showView("feed");
        if (needsRebuild) {
          lastRecSetting = state.recommendations;
          feedDirty = false;
          renderFeed();
        }
      } else {
        showView(target);
      }
    });
  });

  // ---------------------------------------------------------------
  // Start
  // ---------------------------------------------------------------
  (async () => {
    try {
      myVideos = (await dbAll()).sort((a, b) => b.created - a.created);
    } catch {
      myVideos = [];
      toast("Saving videos isn't available in this browser mode");
    }
    if (!state.recommendations) state.feed = "following";
    renderFeed();
    renderProfile();
  })();
})();
