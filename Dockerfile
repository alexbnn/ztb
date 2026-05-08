# syntax=docker/dockerfile:1.6

# ---------- Stage 1: build the React frontend ----------
FROM node:20-alpine AS frontend
WORKDIR /app/webapp

COPY webapp/package.json ./
RUN npm install --no-audit --no-fund

COPY webapp/ ./
RUN npm run build


# ---------- Stage 2: Python runtime + FastAPI ----------
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

RUN apt-get update \
 && apt-get install -y --no-install-recommends curl \
 && rm -rf /var/lib/apt/lists/*

COPY requirements.txt server-requirements.txt ./
RUN pip install -r requirements.txt -r server-requirements.txt

# Existing automation scripts
COPY *.py site_template.json.j2 ./

# FastAPI app
COPY server/ ./server/

# Built React frontend (served by FastAPI)
COPY --from=frontend /app/webapp/dist ./webapp/dist

# Default mount points
RUN mkdir -p /app/vlans /app/data

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8000/api/health || exit 1

CMD ["uvicorn", "server.main:app", "--host", "0.0.0.0", "--port", "8000"]
