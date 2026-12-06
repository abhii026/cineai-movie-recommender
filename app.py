import json
import logging
import os
import random
import re
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache

import requests
from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request
from groq import Groq

load_dotenv()

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("cineai")

GROQ_API_KEY = os.getenv("GROQ_API_KEY")
OMDB_API_KEY = os.getenv("OMDB_API_KEY")
GROQ_MODEL = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
GROQ_MODEL_CANDIDATES = list(
    dict.fromkeys([GROQ_MODEL, "openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"])
)

client = Groq(api_key=GROQ_API_KEY) if GROQ_API_KEY else None

app = Flask(__name__)

FALLBACK_POOL = [
    {
        "title": "The Grand Budapest Hotel",
        "year": "2014",
        "genre": "Comedy",
        "reason": "Quirky, fast-paced, and visually unforgettable caper.",
    },
    {
        "title": "Parasite",
        "year": "2019",
        "genre": "Thriller",
        "reason": "Razor-sharp social thriller packed with shocking twists.",
    },
    {
        "title": "Interstellar",
        "year": "2014",
        "genre": "Sci-Fi",
        "reason": "Emotionally soaring space odyssey with breathtaking scale.",
    },
    {
        "title": "Knives Out",
        "year": "2019",
        "genre": "Mystery",
        "reason": "Witty whodunit brimming with charm and clever misdirection.",
    },
    {
        "title": "Spider-Man: Into the Spider-Verse",
        "year": "2018",
        "genre": "Animation",
        "reason": "Groundbreaking animation paired with heart and kinetic action.",
    },
    {
        "title": "Mad Max: Fury Road",
        "year": "2015",
        "genre": "Action",
        "reason": "Relentless, high-octane spectacle with practical stunts.",
    },
]

THANKS_PATTERN = re.compile(
    r"^\s*(thanks|thank you|thx|ty|appreciated|cheers)[!.\s]*$",
    re.IGNORECASE,
)


def get_fallback_response(exclude_titles=None):
    exclude_set = {t.lower() for t in (exclude_titles or [])}
    candidates = [m for m in FALLBACK_POOL if m["title"].lower() not in exclude_set]
    if len(candidates) < 3:
        candidates = list(FALLBACK_POOL)
    picks = random.sample(candidates, k=min(3, len(candidates)))
    return {
        "status": "ok",
        "intro": "Here are 3 standout picks from our curated collection:",
        "movies": [dict(m) for m in picks],
    }


@lru_cache(maxsize=256)
def fetch_movie_details(title, year=""):
    """Fetch poster and rich metadata from OMDb with caching."""
    if not OMDB_API_KEY or not title:
        return {}

    url = "https://www.omdbapi.com/"
    attempts = [{"apikey": OMDB_API_KEY, "t": title}]
    if year:
        attempts.insert(0, {"apikey": OMDB_API_KEY, "t": title, "y": year})

    for params in attempts:
        try:
            resp = requests.get(url, params=params, timeout=4)
            resp.raise_for_status()
            data = resp.json()
            if data.get("Response") == "True":
                poster = data.get("Poster")
                rating = data.get("imdbRating")
                runtime = data.get("Runtime")
                rated = data.get("Rated")
                plot = data.get("Plot")
                director = data.get("Director")
                actors = data.get("Actors")
                return {
                    "poster": poster if poster and poster != "N/A" else None,
                    "year": data.get("Year") if data.get("Year") != "N/A" else year,
                    "imdb_rating": rating if rating and rating != "N/A" else None,
                    "runtime": runtime if runtime and runtime != "N/A" else None,
                    "rated": rated if rated and rated != "N/A" else None,
                    "plot": plot if plot and plot != "N/A" else None,
                    "director": director if director and director != "N/A" else None,
                    "actors": actors if actors and actors != "N/A" else None,
                    "imdb_id": data.get("imdbID") or None,
                    "omdb_genre": data.get("Genre") if data.get("Genre") != "N/A" else None,
                }
        except requests.RequestException as exc:
            logger.warning("OMDb lookup failed for %r: %s", title, exc)
            break
        except ValueError as exc:
            logger.warning("OMDb invalid JSON for %r: %s", title, exc)
            break

    return {}


def enrich_movies(movies):
    """Enrich recommended movies with OMDb metadata in parallel."""
    if not movies:
        return []

    def _enrich(movie):
        enriched = {
            "title": str(movie.get("title", "")).strip(),
            "year": str(movie.get("year", "")).strip() or None,
            "genre": str(movie.get("genre", "Movie")).strip() or "Movie",
            "reason": str(movie.get("reason", "")).strip(),
            "poster": None,
            "imdb_rating": None,
            "runtime": None,
            "rated": None,
            "plot": None,
            "director": None,
            "actors": None,
            "imdb_id": None,
        }
        if OMDB_API_KEY and enriched["title"]:
            details = fetch_movie_details(
                enriched["title"], enriched["year"] or ""
            )
            for key, value in details.items():
                if value and key in enriched:
                    enriched[key] = value
        return enriched

    with ThreadPoolExecutor(max_workers=min(len(movies), 4)) as executor:
        return list(executor.map(_enrich, movies))


def parse_movies_text(text):
    """Fallback parser if model output is numbered pipe-separated lines."""
    pattern = re.compile(r"^\d+\.\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(.+)$", re.MULTILINE)
    movies = []
    for title, genre, reason in pattern.findall(text or ""):
        movies.append({
            "title": title.strip(),
            "year": None,
            "genre": genre.strip(),
            "reason": reason.strip(),
        })
    return movies


LANGUAGE_LABELS = {
    "Indian": "Indian Cinema (Hindi, Tamil, Telugu, Malayalam, Kannada, Marathi, etc.)",
    "Bollywood": "Bollywood (Hindi Cinema)",
    "Hollywood": "Hollywood (English Cinema)",
    "South Indian": "South Indian Cinema (Telugu, Tamil, Malayalam, Kannada)",
    "Korean": "Korean Cinema",
    "Anime": "Japanese Anime Films",
    "World": "International / World Cinema (non-Hollywood)",
}


def normalize_title(title):
    return re.sub(r"[^a-z0-9]", "", str(title or "").lower())


def filter_unseen_movies(movies, exclude_titles):
    exclude_set = {normalize_title(t) for t in (exclude_titles or []) if normalize_title(t)}
    seen_batch = set()
    fresh = []
    for movie in movies or []:
        if not isinstance(movie, dict):
            continue
        title = str(movie.get("title", "")).strip()
        key = normalize_title(title)
        if not key or key in exclude_set or key in seen_batch:
            continue
        seen_batch.add(key)
        fresh.append(movie)
    return fresh


def build_system_prompt(exclude_titles, filters):
    avoid_text = ", ".join(exclude_titles[-80:]) if exclude_titles else "none"
    language = (filters or {}).get("language", "Any")
    era = (filters or {}).get("era", "Any")

    filter_lines = []
    if language and language != "Any":
        lang_desc = LANGUAGE_LABELS.get(language, language)
        filter_lines.append(f"- Strict cinema/industry filter: ONLY recommend films from {lang_desc}.")
    if era and era != "Any":
        filter_lines.append(f"- Release era preference: {era}")
    filter_block = "\n".join(filter_lines) if filter_lines else "- No extra filters applied."

    return f"""You are CineAI, a friendly, knowledgeable film concierge.

Return ONLY valid JSON matching this exact schema:
{{
  "status": "ok" | "chat" | "not_domain",
  "intro": "Short, natural 1-2 sentence reply for the user.",
  "movies": [
    {{
      "title": "Exact Official Movie Title",
      "year": 2019,
      "genre": "Primary Genre",
      "reason": "1 concise sentence explaining why it fits the user's request."
    }}
  ]
}}

Rules:
1. If the user asks for movie recommendations (by genre, mood, plot, actor, director, similar movies, industry/language, era, "surprise me", "refresh", or follow-up), set "status": "ok" and return 5 distinct, high-quality candidate movies in "movies" tailored specifically to the request.
2. If the user sends a greeting, small talk, or asks a general question about cinema (e.g., "hi", "how are you", watch order, trivia, director, plot explanation), set "status": "chat", answer naturally in "intro", and set "movies": [].
3. If the user asks about topics completely unrelated to movies/cinema (politics, coding, math homework, news, general trivia), set "status": "not_domain", write a polite 1-sentence redirect in "intro", and set "movies": [].
4. STRICTLY FORBIDDEN DUPLICATES — NEVER include any of these already-recommended movies: {avoid_text}
5. Apply these active user preferences when recommending:
{filter_block}
6. Keep "reason" punchy (under 18 words) and accurate to the real film."""


def parse_ai_payload(raw_text, exclude_titles):
    try:
        parsed = json.loads(raw_text)
        if isinstance(parsed, dict):
            status = parsed.get("status", "ok")
            intro = str(parsed.get("intro", "")).strip()
            movies = parsed.get("movies") or []
            if not isinstance(movies, list):
                movies = []
            if status not in ("ok", "chat", "not_domain"):
                status = "ok" if movies else "chat"
            return {
                "status": status,
                "intro": intro,
                "movies": movies[:6],
            }
    except (ValueError, TypeError):
        pass

    if "NOT_DOMAIN" in (raw_text or ""):
        return {
            "status": "not_domain",
            "intro": "I'm a cinema specialist — ask me for movie picks, moods, genres, or film trivia!",
            "movies": [],
        }

    parsed_movies = parse_movies_text(raw_text)
    if parsed_movies:
        return {
            "status": "ok",
            "intro": "Here are 3 movie picks tailored for you:",
            "movies": parsed_movies[:4],
        }

    if raw_text and raw_text.strip():
        return {"status": "chat", "intro": raw_text.strip(), "movies": []}

    return get_fallback_response(exclude_titles)


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/health")
def health():
    return jsonify({
        "status": "ok",
        "ai_ready": bool(client),
        "posters_ready": bool(OMDB_API_KEY),
    })


@app.route("/api/movie")
def movie_lookup():
    title = request.args.get("title", "").strip()
    year = request.args.get("year", "").strip()
    if not title:
        return jsonify({"error": "Missing 'title' query parameter"}), 400
    details = fetch_movie_details(title, year)
    if not details:
        return jsonify({"error": "Movie details not found"}), 404
    return jsonify({"title": title, **details})


def call_groq_chat(messages, exclude_titles):
    last_error = None
    for model_name in GROQ_MODEL_CANDIDATES:
        try:
            response = client.chat.completions.create(
                model=model_name,
                messages=messages,
                max_tokens=1500,
                temperature=0.85,
                response_format={"type": "json_object"},
            )
            raw_reply = (response.choices[0].message.content or "").strip()
            return parse_ai_payload(raw_reply, exclude_titles), None
        except Exception as exc:
            last_error = exc
            logger.warning("Groq model %s failed: %s", model_name, exc)
    return None, last_error


@app.route("/chat", methods=["POST"])
def chat():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON request body"}), 400

    user_message = str(data.get("message", "")).strip()
    if not user_message:
        return jsonify({"error": "Message cannot be empty"}), 400
    if len(user_message) > 600:
        return jsonify({"error": "Message is too long (max 600 characters)"}), 400

    exclude_titles = [
        str(t).strip()
        for t in (data.get("exclude") or [])
        if isinstance(t, str) and t.strip()
    ]
    filters = data.get("filters") if isinstance(data.get("filters"), dict) else {}

    if THANKS_PATTERN.match(user_message):
        return jsonify({
            "status": "chat",
            "reply": "You're welcome! Grab some popcorn and enjoy the movie.",
            "movies": [],
        })

    raw_history = data.get("history") if isinstance(data.get("history"), list) else []
    messages = [{"role": "system", "content": build_system_prompt(exclude_titles, filters)}]
    for item in raw_history[-8:]:
        if (
            isinstance(item, dict)
            and item.get("role") in ("user", "assistant")
            and isinstance(item.get("content"), str)
            and item["content"].strip()
        ):
            messages.append({
                "role": item["role"],
                "content": item["content"].strip()[:500],
            })
    messages.append({"role": "user", "content": user_message})

    used_fallback = False
    if client is None:
        logger.warning("GROQ_API_KEY missing; using fallback recommendations.")
        ai_result = get_fallback_response(exclude_titles)
        used_fallback = True
    else:
        ai_result, last_error = call_groq_chat(messages, exclude_titles)
        if ai_result is None:
            logger.error("All Groq models failed. Last error: %s", last_error)
            return jsonify({
                "error": "AI service could not process your request right now. Please try again."
            }), 502

    status = ai_result["status"]
    if status == "not_domain":
        return jsonify({
            "status": "not_domain",
            "reply": ai_result["intro"]
            or "I'm focused on movies and cinema — ask me for a recommendation, mood, or film trivia!",
            "movies": [],
        })

    if status == "chat" or not ai_result["movies"]:
        return jsonify({
            "status": "chat",
            "reply": ai_result["intro"] or "Tell me what kind of movie mood you're in!",
            "movies": [],
        })

    fresh_movies = filter_unseen_movies(ai_result["movies"], exclude_titles)

    # If the model repeated already-shown movies, ask once more for strictly fresh titles
    if len(fresh_movies) < 3 and client is not None:
        combined_exclude = exclude_titles + [m.get("title", "") for m in fresh_movies if m.get("title")]
        retry_messages = list(messages) + [
            {
                "role": "user",
                "content": (
                    "Give me 5 completely fresh movie recommendations that do NOT include any of: "
                    + ", ".join(combined_exclude[-80:])
                ),
            }
        ]
        retry_result, _ = call_groq_chat(retry_messages, combined_exclude)
        if retry_result and retry_result.get("movies"):
            fresh_movies.extend(filter_unseen_movies(retry_result["movies"], combined_exclude))

    final_movies = (fresh_movies or ai_result["movies"])[:3]
    movies = enrich_movies(final_movies)
    reply_text = ai_result["intro"] or "Here are 3 movies picked for you:"
    if used_fallback and not client:
        reply_text = "AI key not configured — showing curated picks instead:"

    return jsonify({
        "status": "ok",
        "reply": reply_text,
        "movies": movies,
        "fallback": used_fallback,
    })


if __name__ == "__main__":
    debug_mode = os.getenv("FLASK_DEBUG", "false").lower() == "true"
    port = int(os.getenv("PORT", "5000"))
    app.run(host="0.0.0.0", port=port, debug=debug_mode)
