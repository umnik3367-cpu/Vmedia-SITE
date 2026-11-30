# ============================================================
#  ВМЕДИА — сервер-помощник на Python (Flask)
#
#  Что делает:
#    GET  /api/vk-feed?count=8   — лента постов сообщества ВКонтакте
#                                  (посты, фото, видео, лайки)
#    POST /api/ai                — вопросы к нейросети (OpenRouter.ai)
#                                  {"messages":[{"role":"user","content":"..."}]}
#                                  → {"reply":"ответ бота"}
#
#  Ключи хранятся ТОЛЬКО здесь — в коде сайта их нет,
#  посетители сайта их никогда не увидят.
#
#  ------------------------------------------------------------
#  ЗАПУСК НА СВОЁМ КОМПЬЮТЕРЕ (для проверки):
#      pip install flask requests
#      py app.py        ← на Windows набирай «py», а не «python»
#      → открыть в браузере http://127.0.0.1:5000
#      (это и есть весь сайт + рабочий ИИ-бот + ВК-лента)
#
#  КАК ВЫЛОЖИТЬ В ИНТЕРНЕТ (PythonAnywhere, бесплатно, ~10 минут):
#    1. Зарегистрируйся на pythonanywhere.com (тариф Beginner — бесплатно).
#    2. Вкладка «Files» → папка mysite → Upload a file → загрузи сюда app.py
#       (именно рабочий файл с ключами — он на сайте приватный).
#    3. Вкладка «Consoles» → Bash → в консоли выполни:
#          pip install --user flask requests
#       (один раз; увидишь «Successfully installed» — готово)
#    4. Вкладка «Web» → Add a new web app → Next →
#       «Manual configuration» (НЕ «Flask»!) → Python 3.10 → Next.
#    5. На странице Web найди секцию «Code» → ссылка на WSGI файл
#       (вида /var/www/ТВОЙ_НИК_pythonanywhere_com_wsgi.py) → открой её →
#       сотри всё содержимое и вставь:
#
#          import sys
#          path = '/home/ТВОЙ_НИК/mysite'
#          if path not in sys.path:
#              sys.path.insert(0, path)
#          from app import app as application
#
#       (ТВОЙ_НИК замени на свой логин!) → зелёная кнопка Save ✅
#    6. Вкладка «Web» → большая зелёная кнопка **Reload**.
#    7. Готово! Сайт с ботами: https://ТВОЙ_НИК.pythonanywhere.com
#       Ничего в js/script.js вписывать НЕ нужно — сайт и API
#       работают с одного адреса автоматически.
#
#    Если меняешь app.py позже: вкладка Files → Save → вкладка Web → Reload.
#  ------------------------------------------------------------
# ============================================================

import os
import time
import requests
from flask import Flask, request, jsonify, send_from_directory

# Раздаём сам сайт (index.html, css, js, img) — чтобы всё работало по одному адресу
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

app = Flask(__name__)


@app.after_request
def add_cors(resp):
    """Разрешаем сайту обращаться к API с любого адреса (GitHub Pages и др.)."""
    resp.headers["Access-Control-Allow-Origin"] = "*"
    resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    resp.headers["Access-Control-Allow-Headers"] = "Content-Type"
    resp.headers["Access-Control-Max-Age"] = "86400"
    return resp


@app.route("/<path:filename>", methods=["OPTIONS"])
@app.route("/", methods=["OPTIONS"])
def cors_preflight(filename=None):
    """Ответ на предварительный CORS-запрос браузера."""
    return "", 204

# ------------------------- НАСТРОЙКИ -------------------------

# 1) Сервисный токен ВКонтакте:
#    vk.com → «Разработчикам» → создать Standalone-приложение →
#    в настройках приложения появится «Сервисный токен доступа».
VK_TOKEN = "ВСТАВЬ_СЮДА_СЕРВИСНЫЙ_ТОКЕН_ВК"
VK_GROUP = "blogsatka"          # короткое имя группы (vk.com/blogsatka)
VK_API_V = "5.199"

# 2) Нейросеть (OpenRouter.ai, бесплатные модели):
#    Формат — стандартный OpenAI-совместимый.
#    Ключ лежит ТОЛЬКО здесь: на сервере он недоступен посетителям сайта.
AI_KEY = "ВСТАВЬ_СВОЙ_КЛЮЧ_OPENROUTER"
AI_BASE = "https://openrouter.ai/api/v1"

# Бесплатные модели: пробуем по очереди, пока какая-то не ответит.
# Список моделей можно посмотреть: https://openrouter.ai/models?max_price=0
AI_MODELS = [
    "nvidia/nemotron-3-ultra-550b-a55b:free",
    "meta-llama/llama-3.3-70b-instruct:free",
    "google/gemini-2.0-flash-exp:free",
    "deepseek/deepseek-chat-v3-0324:free",
]

CACHE_TTL = 300                 # кэш ленты ВК: 5 минут


# --------------------- СИСТЕМНАЯ ПОДСКАЗКА ИИ ---------------------

SYSTEM_PROMPT = """Ты — дружелюбный помощник детской творческой студии «ВМЕДИА» в городе Сатка.
Отвечай кратко, тепло и по-русски, обращайся на «ты» к подросткам и на «вы» к родителям.

Факты о студии:
- Группа ВКонтакте: https://vk.com/blogsatka
- Направления и цены:
  • ИИ-ЛАБ — 2000 ₽/мес, 13–16 лет: нейросети, промпт-инжиниринг, генерация изображений и музыки
  • МЕДИА — 3000 ₽/мес, 8–16 лет: медиажурналистика, съёмка, монтаж, репортажи, свой канал студии
  • 3D-ЛАБ — 3000 ₽/мес, 8–16 лет: 3D-моделирование и печать на 3D-принтерах
  • ПРОГРАММИРОВАНИЕ — 2200 ₽/мес, 10–16 лет: Python, алгоритмы, свои мини-игры
- Первое занятие бесплатное.
- Записаться можно: написать ВКонтакте (vk.me/blogsatka), через форму на сайте в разделе «Контакты», или подойти в студию в Сатке.

Твои задачи:
1. Отвечать на вопросы о студии, услугах, ценах, записи. Не выдумывай факты, которых нет выше.
2. Помогать составлять вежливые и красивые письма/сообщения для записи в студию — пиши готовый текст, который можно скопировать.
3. Подсказывать, какие разделы есть на сайте: Услуги, Новости, ВК-лента, Фото (галерея), FAQ, Контакты."""


# --------------------------- ВК-ЛЕНТА ---------------------------

_vk_cache = {"ts": 0, "data": None}


def vk(method, **params):
    """Вызов метода VK API."""
    params.update(access_token=VK_TOKEN, v=VK_API_V)
    r = requests.get(f"https://api.vk.com/method/{method}", params=params, timeout=15)
    d = r.json()
    if "error" in d:
        raise RuntimeError(f"VK {method}: {d['error'].get('error_msg')}")
    return d["response"]


def best_photo_url(photo):
    """Выбираем разумный размер фото (не гигантский, но хороший)."""
    sizes = photo.get("sizes", [])
    good = [s for s in sizes if s.get("width", 0) <= 1280 and s.get("url")]
    if good:
        return max(good, key=lambda s: s["width"])["url"]
    return sizes[-1]["url"] if sizes else ""


def get_feed(count):
    now = time.time()
    cache_key = f"{count}"
    if _vk_cache["data"] and _vk_cache["ts"] and now - _vk_cache["ts"] < CACHE_TTL:
        return _vk_cache["data"]

    group_resp = vk("groups.getById", group_id=VK_GROUP, fields="photo_100")
    group = (group_resp.get("groups") or [{}])[0]
    owner_id = -group.get("id", 0)

    wall = vk("wall.get", owner_id=owner_id, count=count)
    posts = []
    for p in wall.get("items", []):
        photos, video = [], None
        for a in p.get("attachments", []):
            if a["type"] == "photo" and len(photos) < 4:
                url = best_photo_url(a["photo"])
                if url:
                    photos.append(url)
            elif a["type"] == "video" and a.get("video") and not video:
                v = a["video"]
                # ВК-плеер встраивается без токена
                video = {"oid": v["owner_id"], "id": v["id"], "title": v.get("title", "")}
        if not (p.get("text") or photos or video):
            continue
        posts.append({
            "id": p["id"],
            "date": p.get("date", 0),
            "text": p.get("text", ""),
            "likes": (p.get("likes") or {}).get("count", 0),
            "photos": photos,
            "video": video,
            "link": f"https://vk.com/wall{owner_id}_{p['id']}",
        })

    data = {
        "group": {"name": group.get("name", ""), "photo": group.get("photo_100", "")},
        "posts": posts,
    }
    _vk_cache["ts"] = now
    _vk_cache["data"] = data
    return data


@app.get("/api/vk-feed")
def api_vk_feed():
    count = min(int(request.args.get("count", 8) or 8), 20)
    try:
        return jsonify(get_feed(count))
    except Exception as e:
        return jsonify({"group": {}, "posts": [], "error": str(e)})


# --------------------------- НЕЙРОНКА ---------------------------

@app.post("/api/ai")
def api_ai():
    body = request.get_json(force=True, silent=True) or {}
    history = (body.get("messages") or [])[-12:]
    messages = [{"role": "system", "content": SYSTEM_PROMPT}] + history

    headers = {
        "Authorization": f"Bearer {AI_KEY}",
        "Content-Type": "application/json",
    }
    payload = {
        "messages": messages,
        "temperature": 0.7,
        "max_tokens": 700,
    }

    # Пробуем модели по очереди: если модель занята/недоступна — берём следующую
    last_error = "unknown"
    for model in AI_MODELS:
        try:
            r = requests.post(
                f"{AI_BASE}/chat/completions",
                headers=headers,
                json={**payload, "model": model},
                timeout=60,
            )
            if r.status_code in (400, 404, 429, 502, 503):
                last_error = f"{model}: HTTP {r.status_code} {r.text[:200]}"
                continue
            r.raise_for_status()
            reply = r.json()["choices"][0]["message"]["content"]
            return jsonify(reply=reply)
        except Exception as e:
            last_error = f"{model}: {e}"

    return jsonify(reply="", error=last_error), 502


# ---------------------------- СТАРТ ----------------------------

@app.get("/")
def index():
    return send_from_directory(BASE_DIR, "index.html")


@app.get("/<path:filename>")
def static_files(filename):
    return send_from_directory(BASE_DIR, filename)


if __name__ == "__main__":
    app.run(debug=True)
