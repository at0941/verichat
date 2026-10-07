# ELEC3609 Fri-13-16-01 Project

| SID | Unikey | Name | Email |
| :-: | :-: | - | - |
| [redacted] | [redacted] | Multazim Mesbah | [redacted] | 
| [redacted] | [redacted] | Benjamin Jones | [redacted] |
| [redacted] | atra0980 | Alan Tran | [redacted] | 
| [redacted] | [redacted] | Charlie Cassell | [redacted] | 
| [redacted] | [redacted] | Artem Kotenev | [redacted] | 

## VeriChat

A Reddit-style discussion platform with integrated AI fact-checking.

```
backend/    Django 5.2 + Django REST Framework API (PostgreSQL)
frontend/   React 19 + Vite + Tailwind SPA
```

### Backend setup

Requires Python 3.12+ and Docker (for PostgreSQL).

```bash
docker compose up -d db
cd backend
python -m venv .venv
.venv\Scripts\activate          # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env            # then set DJANGO_SECRET_KEY
python manage.py migrate
python manage.py createsuperuser
python manage.py runserver
```

Run the tests with `python manage.py test`. Expired login tokens can be purged with `python manage.py cleartokens`.

### Frontend setup

```bash
cd frontend
npm install
npm run dev                     # http://localhost:5173
```
