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
```

Next, complete the database setup below before creating a superuser or starting the server.

#### Database users

The app and the fact-check worker connect as `verichat_app`, which can only read and write rows: no `CREATE`, `ALTER`, `DROP` or `TRUNCATE`. The table owner, `verichat`, runs migrations and tests, so give its URL for those commands only:

```bash
DATABASE_URL=postgres://verichat:verichat@127.0.0.1:5432/verichat python manage.py migrate
# PowerShell: $env:DATABASE_URL="postgres://verichat:verichat@127.0.0.1:5432/verichat"; python manage.py migrate; Remove-Item Env:DATABASE_URL
```

Create `verichat_app` once, from the repo root, with a password of your choice, then put the same password in `DATABASE_URL` in `backend/.env`:

```bash
docker compose exec -T db psql -U verichat -d verichat -v app_password='<password>' < backend/db/create_app_user.sql
# PowerShell: Get-Content backend/db/create_app_user.sql | docker compose exec -T db psql -U verichat -d verichat -v app_password='<password>'
```

`backend/db/check_app_user.sql` lists the app user's permissions and has it try to change the schema, which should fail.

After creating `verichat_app` and updating `backend/.env`, run these commands from `backend/`:

```bash
python manage.py createsuperuser
python manage.py runserver
```

Run the tests as the owner with `python manage.py test`. Expired login tokens can be purged with `python manage.py cleartokens`.

### Frontend setup

```bash
cd frontend
npm install
npm run dev                     # http://localhost:5173
```

### Production

Set the variables in `backend/.env.production.example` on the host, keeping `DJANGO_DEBUG=False`, then run `python manage.py check --deploy`.

With `DEBUG` off, visitors get the pages in `backend/core/templates/` and never a traceback. Errors are logged with their tracebacks to stdout, so collect it from wherever the app runs.
