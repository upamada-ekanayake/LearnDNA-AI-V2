# LearnDNA AI backend (FastAPI). Build context: ./backend  (see render.yaml).
# Single worker on purpose: SQLite file storage and in-process rate limiting assume one process.
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# Non-root user. The SQLite file lives in /srv/backend/data (ephemeral on Render's free plan).
RUN useradd --create-home --uid 10001 app
WORKDIR /srv/backend

COPY requirements-prod.txt ./
RUN pip install -r requirements-prod.txt

COPY --chown=app:app app ./app
RUN mkdir -p data && chown app:app data

USER app

# Render sets PORT (default 10000). 10000 is used when PORT is not set, for example with a plain `docker run`.
ENV PORT=10000
EXPOSE 10000

# Uses only the standard library, so the image needs no curl.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["python", "-c", "import os,urllib.request as u; u.urlopen('http://127.0.0.1:%s/api/v1/health' % os.environ.get('PORT','10000'), timeout=4)"]

# Shell form is needed so ${PORT} is expanded. `exec` keeps uvicorn as PID 1 for clean shutdown.
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT} --workers 1"]
