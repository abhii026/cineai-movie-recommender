/**
 * CineAI — AI Movie Recommender Frontend
 * Handles chat API, OMDb movie cards, details modal, filters, and watchlist.
 */

const STORAGE_KEY = "cineai_watchlist_v1";
const THEME_KEY = "cineai_theme_v1";

// ── DOM References ────────────────────────────────────────
const chatBody = document.getElementById("chatBody");
const userInput = document.getElementById("userInput");
const sendBtn = document.getElementById("sendBtn");

const sidebar = document.getElementById("sidebar");
const sidebarBackdrop = document.getElementById("sidebarBackdrop");
const menuBtn = document.getElementById("menuBtn");
const closeSidebarBtn = document.getElementById("closeSidebarBtn");

const languageSelect = document.getElementById("languageSelect");
const eraSelect = document.getElementById("eraSelect");
const industryBar = document.getElementById("industryBar");
const activeFiltersEl = document.getElementById("activeFilters");

const BOT_AVATAR_SVG = `
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <polygon points="5 3 19 12 5 21 5 3"></polygon>
  </svg>
`;

const themeToggleBtn = document.getElementById("themeToggleBtn");
const themeIcon = document.getElementById("themeIcon");
const themeLabel = document.getElementById("themeLabel");
const surpriseBtn = document.getElementById("surpriseBtn");
const clearChatBtn = document.getElementById("clearChatBtn");
const statusBadge = document.getElementById("statusBadge");
const statusText = document.getElementById("statusText");

const watchlistBtn = document.getElementById("watchlistBtn");
const watchlistCount = document.getElementById("watchlistCount");
const watchlistModal = document.getElementById("watchlistModal");
const watchlistBody = document.getElementById("watchlistBody");
const closeWatchlistModal = document.getElementById("closeWatchlistModal");
const clearWatchlistBtn = document.getElementById("clearWatchlistBtn");

const movieModal = document.getElementById("movieModal");
const movieModalContent = document.getElementById("movieModalContent");
const closeMovieModal = document.getElementById("closeMovieModal");

const toastEl = document.getElementById("toast");

// ── State ─────────────────────────────────────────────────
let chatHistory = [];
let shownMovies = new Set();
let lastPrompt = "";
let isLoading = false;
let toastTimer = null;
const welcomeHTML = document.getElementById("welcomeMsg").outerHTML;

// ── Initialization ────────────────────────────────────────
document.addEventListener("DOMContentLoaded", () => {
  initTheme();
  updateWatchlistCount();
  renderActiveFilters();
  checkHealth();
  bindEvents();
});

function initTheme() {
  let saved = "editorial";
  try {
    saved = localStorage.getItem(THEME_KEY) || "editorial";
  } catch {
    saved = "editorial";
  }
  applyTheme(saved);
}

function applyTheme(theme) {
  const mode = theme === "theater" ? "theater" : "editorial";
  document.documentElement.setAttribute("data-theme", mode);
  if (themeIcon && themeLabel) {
    themeIcon.textContent = mode === "theater" ? "☀️" : "🌙";
    themeLabel.textContent = mode === "theater" ? "Editorial" : "Theater";
  }
}

function bindEvents() {
  userInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  sendBtn.addEventListener("click", () => sendMessage());

  // Delegate clicks on sidebar quick picks, mood chips, and welcome starter chips
  document.addEventListener("click", (e) => {
    const promptBtn = e.target.closest("[data-prompt]");
    if (promptBtn && !isLoading) {
      const prompt = promptBtn.getAttribute("data-prompt");
      closeSidebar();
      sendPrompt(prompt);
    }
  });

  languageSelect.addEventListener("change", () => {
    syncIndustryPills();
    renderActiveFilters();
  });
  eraSelect.addEventListener("change", renderActiveFilters);

  if (industryBar) {
    industryBar.addEventListener("click", (e) => {
      const pill = e.target.closest("[data-industry]");
      if (!pill) return;
      const value = pill.getAttribute("data-industry");
      languageSelect.value = value;
      syncIndustryPills();
      renderActiveFilters();
      showToast(value === "Any" ? "Showing all cinema industries" : `Filter set: ${value}`);
    });
  }

  if (themeToggleBtn) {
    themeToggleBtn.addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme") || "editorial";
      const next = current === "theater" ? "editorial" : "theater";
      applyTheme(next);
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {}
    });
  }

  surpriseBtn.addEventListener("click", () => {
    if (!isLoading) {
      sendPrompt("Surprise me with 3 unforgettable, critically acclaimed movies across different genres");
    }
  });

  clearChatBtn.addEventListener("click", resetChat);

  menuBtn.addEventListener("click", openSidebar);
  closeSidebarBtn.addEventListener("click", closeSidebar);
  sidebarBackdrop.addEventListener("click", closeSidebar);

  watchlistBtn.addEventListener("click", () => {
    closeSidebar();
    openWatchlistModal();
  });
  closeWatchlistModal.addEventListener("click", () => (watchlistModal.hidden = true));
  clearWatchlistBtn.addEventListener("click", clearWatchlist);

  closeMovieModal.addEventListener("click", () => (movieModal.hidden = true));

  movieModal.addEventListener("click", (e) => {
    if (e.target === movieModal) movieModal.hidden = true;
  });
  watchlistModal.addEventListener("click", (e) => {
    if (e.target === watchlistModal) watchlistModal.hidden = true;
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      movieModal.hidden = true;
      watchlistModal.hidden = true;
      closeSidebar();
    }
  });
}

// ── Health Check ──────────────────────────────────────────
async function checkHealth() {
  try {
    const res = await fetch("/health");
    if (!res.ok) throw new Error("Health endpoint error");
    const data = await res.json();
    if (!data.ai_ready) {
      statusBadge.classList.add("warn");
      statusText.textContent = "Fallback Mode";
      statusBadge.title = "GROQ_API_KEY not configured — using curated picks";
    } else {
      statusBadge.classList.remove("warn");
      statusText.textContent = "Online";
      statusBadge.title = data.posters_ready
        ? "Groq AI & OMDb Posters Active"
        : "Groq AI Active (OMDb key missing)";
    }
  } catch {
    statusBadge.classList.add("warn");
    statusText.textContent = "Offline";
  }
}

// ── Sidebar Mobile Drawer ─────────────────────────────────
function openSidebar() {
  sidebar.classList.add("open");
  sidebarBackdrop.classList.add("open");
}

function closeSidebar() {
  sidebar.classList.remove("open");
  sidebarBackdrop.classList.remove("open");
}

// ── Filters ───────────────────────────────────────────────
function getActiveFilters() {
  return {
    language: languageSelect.value,
    era: eraSelect.value,
  };
}

function syncIndustryPills() {
  if (!industryBar) return;
  const current = languageSelect.value;
  industryBar.querySelectorAll("[data-industry]").forEach((pill) => {
    pill.classList.toggle("active", pill.getAttribute("data-industry") === current);
  });
}

function renderActiveFilters() {
  const { language, era } = getActiveFilters();
  const pills = [];

  if (language !== "Any") {
    pills.push({ key: "language", label: `Industry: ${language}` });
  }
  if (era !== "Any") {
    pills.push({ key: "era", label: `Era: ${era}` });
  }

  if (pills.length === 0) {
    activeFiltersEl.hidden = true;
    activeFiltersEl.innerHTML = "";
    return;
  }

  activeFiltersEl.hidden = false;
  activeFiltersEl.innerHTML = pills
    .map(
      (p) => `
      <span class="active-filter-pill">
        ${escHtml(p.label)}
        <button type="button" data-clear-filter="${p.key}" aria-label="Remove ${escHtml(p.label)}">✕</button>
      </span>`
    )
    .join("");

  activeFiltersEl.querySelectorAll("[data-clear-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.getAttribute("data-clear-filter");
      if (key === "language") {
        languageSelect.value = "Any";
        syncIndustryPills();
      }
      if (key === "era") eraSelect.value = "Any";
      renderActiveFilters();
    });
  });
}

// ── Chat Actions ──────────────────────────────────────────
function sendPrompt(text) {
  userInput.value = text;
  sendMessage();
}

function resetChat() {
  chatHistory = [];
  shownMovies.clear();
  lastPrompt = "";
  chatBody.innerHTML = welcomeHTML;
  showToast("Started a fresh conversation");
  if (window.matchMedia("(pointer: fine)").matches) {
    userInput.focus();
  }
}

async function sendMessage() {
  const text = userInput.value.trim();
  if (!text || isLoading) return;

  lastPrompt = text;
  userInput.value = "";
  setLoading(true);

  appendBubble("user", text);
  const typingId = showTyping();

  try {
    const res = await fetch("/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: text,
        history: chatHistory,
        exclude: Array.from(shownMovies),
        filters: getActiveFilters(),
      }),
    });

    const rawText = await res.text();
    let data = {};
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      data = {};
    }
    removeEl(typingId);

    if (!res.ok || data.error) {
      appendBubble("bot", `⚠️ ${data.error || `Server error (${res.status}). Please try again.`}`);
    } else {
      if (data.reply) {
        appendBubble("bot", data.reply);
      }

      if (data.movies && data.movies.length > 0) {
        data.movies.forEach((m) => {
          if (m.title) shownMovies.add(m.title);
        });
        appendMovieCards(data.movies);
      }

      chatHistory.push({ role: "user", content: text });
      chatHistory.push({
        role: "assistant",
        content: data.movies?.length
          ? `${data.reply} (${data.movies.map((m) => m.title).join(", ")})`
          : data.reply,
      });
    }
  } catch (err) {
    removeEl(typingId);
    appendBubble("bot", "⚠️ Cannot reach server. Make sure the Flask app is running.");
    console.error(err);
  } finally {
    setLoading(false);
    scrollBottom();
  }
}

// ── Rendering Chat Messages ───────────────────────────────
function appendBubble(role, text) {
  const isBot = role === "bot";
  const row = document.createElement("div");
  row.className = `message ${isBot ? "bot-message" : "user-message"}`;

  row.innerHTML = `
    <div class="avatar-wrap" aria-hidden="true">${isBot ? BOT_AVATAR_SVG : "YOU"}</div>
    <div class="bubble">${escHtml(text).replace(/\n/g, "<br>")}</div>
  `;

  chatBody.appendChild(row);
  scrollBottom();
}

function appendMovieCards(movies) {
  const section = document.createElement("div");
  section.className = "movies-section";

  const grid = document.createElement("div");
  grid.className = "movies-grid";

  movies.forEach((movie) => {
    const card = buildMovieCard(movie);
    grid.appendChild(card);
  });

  const followups = document.createElement("div");
  followups.className = "followup-bar";
  followups.innerHTML = `
    <button class="followup-btn" type="button">🔄 3 Different Picks</button>
    <button class="followup-btn" type="button">🎲 Surprise Me</button>
  `;

  const [refreshBtn, surpriseFollowBtn] = followups.querySelectorAll("button");
  refreshBtn.addEventListener("click", () => {
    if (!isLoading) {
      const prompt = lastPrompt || "Recommend 3 great movies";
      sendPrompt(`Give me 3 completely different picks for: ${prompt}`);
    }
  });
  surpriseFollowBtn.addEventListener("click", () => {
    if (!isLoading) {
      sendPrompt("Surprise me with 3 hidden gem movies");
    }
  });

  section.appendChild(grid);
  section.appendChild(followups);
  chatBody.appendChild(section);
  scrollBottom();
}

function buildMovieCard(movie) {
  const card = document.createElement("article");
  card.className = "movie-card";
  card.tabIndex = 0;
  card.setAttribute("role", "button");
  card.setAttribute("aria-label", `View details for ${movie.title}`);

  const saved = isInWatchlist(movie.title);
  const safePoster = sanitizeUrl(movie.poster);

  const posterContent = safePoster
    ? `<img src="${safePoster}" alt="${escHtml(movie.title)} poster" loading="lazy">`
    : createPosterPlaceholderHTML(movie.title);

  const ratingHTML = movie.imdb_rating
    ? `<span class="rating-badge" title="IMDb Rating">★ ${escHtml(movie.imdb_rating)}</span>`
    : "";

  const metaText = [movie.year, movie.runtime].filter(Boolean).join(" · ");

  card.innerHTML = `
    <div class="poster-wrap">
      ${posterContent}
      <button
        type="button"
        class="bookmark-btn ${saved ? "saved" : ""}"
        aria-label="${saved ? "Remove from watchlist" : "Save to watchlist"}"
        title="${saved ? "Saved in Watchlist" : "Save to Watchlist"}"
      >
        ${saved ? "✓" : "🔖"}
      </button>
      ${ratingHTML}
      <div class="card-overlay">
        <p class="overlay-reason">${escHtml(movie.reason || movie.plot || "")}</p>
        <span class="overlay-cta">Click for details →</span>
      </div>
    </div>
    <div class="card-info">
      <h3 class="card-title" title="${escHtml(movie.title)}">${escHtml(movie.title)}</h3>
      <div class="card-meta-row">
        <span class="card-genre">${escHtml(movie.genre || "Movie")}</span>
        <span class="card-year">${escHtml(metaText)}</span>
      </div>
    </div>
  `;

  // Graceful fallback if poster image fails to load
  const imgEl = card.querySelector("img");
  if (imgEl) {
    imgEl.addEventListener("error", () => {
      const wrap = card.querySelector(".poster-wrap");
      imgEl.remove();
      wrap.insertAdjacentHTML("afterbegin", createPosterPlaceholderHTML(movie.title));
    });
  }

  // Bookmark button
  const bookmarkBtn = card.querySelector(".bookmark-btn");
  bookmarkBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleWatchlist(movie);
    syncAllBookmarkButtons();
  });

  // Open details modal on click or keyboard Enter/Space
  card.addEventListener("click", () => openMovieModal(movie));
  card.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openMovieModal(movie);
    }
  });

  card.dataset.movieTitle = movie.title;
  return card;
}

function createPosterPlaceholderHTML(title) {
  return `
    <div class="poster-placeholder">
      <span aria-hidden="true">🎬</span>
      <p>${escHtml(title)}</p>
    </div>
  `;
}

// ── Movie Details Modal ───────────────────────────────────
function openMovieModal(movie) {
  const safePoster = sanitizeUrl(movie.poster);
  const saved = isInWatchlist(movie.title);
  const trailerQuery = encodeURIComponent(`${movie.title} ${movie.year || ""} official trailer`);
  const trailerUrl = `https://www.youtube.com/results?search_query=${trailerQuery}`;
  const imdbUrl = movie.imdb_id ? `https://www.imdb.com/title/${encodeURIComponent(movie.imdb_id)}/` : null;

  const badges = [
    movie.imdb_rating ? `<span class="meta-pill imdb">★ ${escHtml(movie.imdb_rating)} IMDb</span>` : "",
    movie.year ? `<span class="meta-pill">${escHtml(movie.year)}</span>` : "",
    movie.runtime ? `<span class="meta-pill">${escHtml(movie.runtime)}</span>` : "",
    movie.rated ? `<span class="meta-pill">${escHtml(movie.rated)}</span>` : "",
    movie.genre ? `<span class="meta-pill">${escHtml(movie.genre)}</span>` : "",
  ]
    .filter(Boolean)
    .join("");

  movieModalContent.innerHTML = `
    <div class="modal-movie-grid">
      <div class="modal-poster">
        ${
          safePoster
            ? `<img src="${safePoster}" alt="${escHtml(movie.title)} poster">`
            : createPosterPlaceholderHTML(movie.title)
        }
      </div>
      <div>
        <h2 class="modal-title" id="modalTitle">${escHtml(movie.title)}</h2>
        <div class="modal-badges">${badges}</div>
        ${
          movie.reason
            ? `<div class="modal-reason-box"><strong>Why CineAI picked this:</strong> ${escHtml(movie.reason)}</div>`
            : ""
        }
        <p class="modal-plot">${escHtml(movie.plot || "Plot summary unavailable — check IMDb or watch the trailer below.")}</p>
        <div class="modal-credits">
          ${movie.director ? `<p><strong>Director:</strong> ${escHtml(movie.director)}</p>` : ""}
          ${movie.actors ? `<p><strong>Cast:</strong> ${escHtml(movie.actors)}</p>` : ""}
        </div>
        <div class="modal-actions">
          <button type="button" class="btn-primary" id="modalSimilarBtn">✨ Find Similar</button>
          <button type="button" class="btn-secondary" id="modalWatchlistBtn">
            ${saved ? "✓ Saved in Watchlist" : "🔖 Save to Watchlist"}
          </button>
          <a class="btn-secondary" href="${trailerUrl}" target="_blank" rel="noopener noreferrer">▶ Watch Trailer</a>
          ${
            imdbUrl
              ? `<a class="btn-secondary" href="${imdbUrl}" target="_blank" rel="noopener noreferrer">IMDb ↗</a>`
              : ""
          }
        </div>
      </div>
    </div>
  `;

  document.getElementById("modalSimilarBtn").addEventListener("click", () => {
    movieModal.hidden = true;
    sendPrompt(`Recommend 3 movies similar to ${movie.title}`);
  });

  const modalWatchBtn = document.getElementById("modalWatchlistBtn");
  modalWatchBtn.addEventListener("click", () => {
    const nowSaved = toggleWatchlist(movie);
    modalWatchBtn.textContent = nowSaved ? "✓ Saved in Watchlist" : "🔖 Save to Watchlist";
    syncAllBookmarkButtons();
  });

  movieModal.hidden = false;
}

// ── Watchlist (localStorage) ──────────────────────────────
function getWatchlist() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveWatchlist(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch (err) {
    console.error("Failed to save watchlist:", err);
  }
  updateWatchlistCount();
}

function isInWatchlist(title) {
  return getWatchlist().some((m) => m.title.toLowerCase() === String(title).toLowerCase());
}

function toggleWatchlist(movie) {
  const list = getWatchlist();
  const idx = list.findIndex((m) => m.title.toLowerCase() === movie.title.toLowerCase());
  if (idx >= 0) {
    list.splice(idx, 1);
    saveWatchlist(list);
    showToast(`Removed "${movie.title}" from Watchlist`);
    return false;
  }
  list.unshift(movie);
  saveWatchlist(list);
  showToast(`Saved "${movie.title}" to Watchlist`);
  return true;
}

function clearWatchlist() {
  saveWatchlist([]);
  syncAllBookmarkButtons();
  renderWatchlistModal();
  showToast("Watchlist cleared");
}

function updateWatchlistCount() {
  watchlistCount.textContent = String(getWatchlist().length);
}

function syncAllBookmarkButtons() {
  document.querySelectorAll(".movie-card").forEach((card) => {
    const title = card.dataset.movieTitle;
    const btn = card.querySelector(".bookmark-btn");
    if (!btn || !title) return;
    const saved = isInWatchlist(title);
    btn.classList.toggle("saved", saved);
    btn.textContent = saved ? "✓" : "🔖";
    btn.setAttribute("aria-label", saved ? "Remove from watchlist" : "Save to watchlist");
    btn.title = saved ? "Saved in Watchlist" : "Save to Watchlist";
  });
}

function openWatchlistModal() {
  renderWatchlistModal();
  watchlistModal.hidden = false;
}

function renderWatchlistModal() {
  const list = getWatchlist();
  if (list.length === 0) {
    watchlistBody.innerHTML = `
      <div class="watchlist-empty">
        <p>Your watchlist is empty.</p>
        <p style="margin-top:6px;font-size:0.8rem;color:var(--text-3)">
          Click 🔖 on any recommended movie card to save it here.
        </p>
      </div>
    `;
    return;
  }

  watchlistBody.innerHTML = "";
  list.forEach((movie) => {
    const item = document.createElement("div");
    item.className = "watchlist-item";
    const safePoster = sanitizeUrl(movie.poster);

    item.innerHTML = `
      ${
        safePoster
          ? `<img class="watchlist-thumb" src="${safePoster}" alt="${escHtml(movie.title)}">`
          : `<div class="watchlist-thumb" style="display:flex;align-items:center;justify-content:center;font-size:1.4rem;">🎬</div>`
      }
      <div class="watchlist-item-info">
        <p class="watchlist-item-title">${escHtml(movie.title)}</p>
        <p class="watchlist-item-meta">
          ${[movie.genre, movie.year, movie.imdb_rating ? `★ ${movie.imdb_rating}` : ""].filter(Boolean).map(escHtml).join(" · ")}
        </p>
        <div class="watchlist-item-actions">
          <button type="button" class="mini-btn inspect">Details</button>
          <button type="button" class="mini-btn similar">Similar</button>
          <button type="button" class="mini-btn remove">Remove</button>
        </div>
      </div>
    `;

    item.querySelector(".inspect").addEventListener("click", () => {
      watchlistModal.hidden = true;
      openMovieModal(movie);
    });
    item.querySelector(".similar").addEventListener("click", () => {
      watchlistModal.hidden = true;
      sendPrompt(`Recommend 3 movies similar to ${movie.title}`);
    });
    item.querySelector(".remove").addEventListener("click", () => {
      toggleWatchlist(movie);
      syncAllBookmarkButtons();
      renderWatchlistModal();
    });

    watchlistBody.appendChild(item);
  });
}

// ── Typing & Helpers ──────────────────────────────────────
function showTyping() {
  const id = "typing-" + Date.now();
  const row = document.createElement("div");
  row.className = "message bot-message";
  row.id = id;
  row.innerHTML = `
    <div class="avatar-wrap" aria-hidden="true">${BOT_AVATAR_SVG}</div>
    <div class="bubble typing-bubble">
      <div class="typing-dots"><span></span><span></span><span></span></div>
      <span class="typing-label">Finding films for you...</span>
    </div>
  `;
  chatBody.appendChild(row);
  scrollBottom();
  return id;
}

function removeEl(id) {
  const el = document.getElementById(id);
  if (el) el.remove();
}

function setLoading(on) {
  isLoading = on;
  sendBtn.disabled = on;
  userInput.disabled = on;
  if (!on && window.matchMedia("(pointer: fine)").matches) {
    userInput.focus();
  }
}

function scrollBottom() {
  chatBody.scrollTop = chatBody.scrollHeight;
}

function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove("show");
  }, 2400);
}

function escHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeUrl(url) {
  if (!url || typeof url !== "string") return "";
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : "";
  } catch {
    return "";
  }
}
