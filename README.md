# VeriChat

VeriChat is a community discussion platform with automated fact-checking. Users post to communities, comment and vote, as on Reddit. Each post is also checked asynchronously: factual claims are extracted, compared against published fact-checks and web sources, and a verdict with citations is attached to the post.

Built for ELEC3609 Internet Software Platforms at the University of Sydney, 2026, by a team of five.

![VeriChat feed with fact-check verdicts on each post](docs/media/feed.png)

## Features

- Communities with membership, posts with images, threaded comments and voting
- Hot, new and top feed ordering, and search with live suggestions
- User profiles with cropped profile pictures
- Content reporting and an administrator moderation queue
- Asynchronous fact-checking of posts, with verdicts, confidence and sources

## Architecture

The backend is a Django REST Framework API on PostgreSQL. The frontend is a React single-page application built with Vite and styled with Tailwind CSS.

Fact-checking runs outside the request cycle. Creating a post enqueues a `FactCheck` row. A separate worker (`manage.py process_factchecks`) claims pending jobs and runs a three-stage pipeline:

1. An LLM extracts checkable claims, constrained to a JSON schema.
2. Evidence is gathered from two sources. Published fact-checks come from the Google Fact Check Tools API, and web results come from Tavily, or Wikipedia when no Tavily key is set.
3. The LLM judges each claim against the evidence. Verdicts supported only by web results are capped at 70% confidence, because published fact-checks are treated as the stronger evidence.

![A post with its fact-check verdict and explanation expanded](docs/media/fact-check.png)

Failed jobs are retried with exponential back-off, starting at 60 seconds and capped at one hour, for up to five attempts. Jobs held by a worker for more than ten minutes are reclaimed. Identical text checked within the previous seven days reuses the earlier result. The pipeline itself has no Django dependency and takes the LLM provider as a parameter, so it is tested against a mock provider without network access.

The application connects to PostgreSQL as a restricted role that can read and write rows but cannot alter the schema. Migrations run as the owning role.

**Stack:** Python 3.12, Django 5.2, Django REST Framework, PostgreSQL 17, React 19, TypeScript, Vite, Tailwind CSS 4, Gemini API. Tests use the Django test runner and Vitest with Testing Library.

## Getting started

Requirements: Python 3.12, Node.js and Docker.

```bash
docker compose up -d db
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env    # set DJANGO_SECRET_KEY
```

`FACT_CHECK_PROVIDER=mock` runs the full pipeline without API keys. Before starting the server, create the restricted database role and run the migrations as described in `docs/SETUP.md`. Then:

```bash
python manage.py runserver
python manage.py process_factchecks    # in a second terminal

cd ../frontend
npm install
npm run dev                            # http://localhost:5173
```

Run the tests with `python manage.py test` in `backend/` and `npm test` in `frontend/`.

## My contributions

- Implemented the user profile backend. This covered the model fields and migration, public and private serializers, and the update and profile-picture endpoints. Uploaded images are validated, resized and re-encoded server-side.
- Fixed race conditions in community membership. Join and leave now lock the community row, rely on a database uniqueness constraint and handle `IntegrityError`, with tests that simulate concurrent requests.
- Hardened the moderation workflow. Check constraints enforce valid report reasons and consistent resolution states, and row locking prevents two moderators from resolving the same report concurrently.
- Reviewed and merged PRs #2 to #12. This included resolving merge conflicts and conflicting migrations, and fixing regressions found in review in feed pagination, voting, avatar cropping and authentication start-up.

## Team

Multazim Mesbah, Benjamin Jones, Alan Tran, Charlie Cassell and Artem Kotenev.
