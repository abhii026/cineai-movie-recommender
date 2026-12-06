# 🎬 CineAI — AI Movie Recommender Chatbot

> An AI-powered movie recommendation chatbot that curates personalized movie picks with OMDb posters, IMDb ratings, rich movie details, mood/era filters, and a persistent watchlist.

---

## 🧠 Tech Stack

| Layer      | Technology |
|------------|------------|
| Backend    | Python, Flask, Gunicorn |
| AI Model   | Groq (`llama-3.3-70b-versatile`) with JSON structured output |
| Movie Data | OMDb API (posters, IMDb ratings, runtime, cast, director, plot) |
| Frontend   | HTML5, CSS3, Vanilla JavaScript |
| Typography | Space Grotesk, Plus Jakarta Sans, JetBrains Mono (Google Fonts) |
| Config     | `python-dotenv` (`.env`) |

---

## 📁 Folder Structure

```text
movie-chatbot/
├── app.py               ← Flask API (/chat, /health, /api/movie) + Groq + OMDb
├── templates/
│   └── index.html       ← Responsive UI, modals, sidebar & Google Fonts
├── static/
│   ├── style.css        ← Midnight Cinema dark theme styling
│   └── script.js        ← Chat logic, filters, details modal, localStorage watchlist
├── .env                 ← API keys (never commit this!)
├── .gitignore           ← Ignores .env, pycache, venv
├── requirements.txt     ← Python dependencies
└── README.md
```

---

## ✨ Key Features

- **Conversational AI Recommendations** — Supports genres, moods, similar-movie queries, actors/directors, follow-ups, and general cinema Q&A.
- **Structured JSON Output & Fallback** — Uses Groq JSON mode with automatic fallback to a curated pool if the API key is missing or unavailable.
- **Parallel OMDb Enrichment + Caching** — Fetches posters, IMDb ratings, runtime, age rating, director, cast, and plot concurrently with `lru_cache`.
- **Interactive Movie Details Modal** — Click any card for full plot, cast/director credits, "Find Similar", YouTube trailer search, and IMDb link.
- **Persistent Watchlist** — Bookmark movies and manage your saved list in `localStorage`.
- **Moods, Cinema & Era Filters** — Filter by Hollywood, Bollywood, Korean Cinema, Japanese Anime, or release decade, plus mobile slide-over drawer support.
- **Session Deduplication** — Tracks shown titles per chat session so you can request fresh picks anytime, with a "New Chat" reset button.

---

## 🛠️ Setup & Run

### 1. Install dependencies
```bash
pip install -r requirements.txt
```

### 2. Configure `.env`
```env
GROQ_API_KEY=your_groq_key_here
OMDB_API_KEY=your_omdb_key_here
FLASK_DEBUG=false
```

### 3. Run the app
```bash
python app.py
```

### 4. Open in browser
```text
http://127.0.0.1:5000
```

---

## 🔌 API Endpoints

- `GET /` — Serves the web app.
- `GET /health` — Reports server, Groq AI, and OMDb readiness.
- `GET /api/movie?title=...&year=...` — Looks up cached OMDb metadata for a movie.
- `POST /chat` — Accepts `{ message, history, exclude, filters }` and returns `{ status, reply, movies }`.
