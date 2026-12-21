# syntax=docker/dockerfile:1.7
#
# Document service: owner-scoped upload, encrypted storage and retrieval.
#
# Build context is `backend/` so the image can copy the shared package:
#   docker build -f backend/document-service/Dockerfile backend

# ---------------------------------------------------------------------------
# Build stage: dependencies are installed once into a throwaway virtualenv.
# BuildKit's pip cache mount keeps rebuilds fast without growing the image.
# ---------------------------------------------------------------------------
FROM python:3.12-slim@sha256:191083cdf6c7bda8c76158983163ead5d5cf7b77cf3033e805bb0f5296f51b4b AS builder

ENV PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_NO_INPUT=1 \
    PYTHONDONTWRITEBYTECODE=1

WORKDIR /build

RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

COPY requirements.txt ./
# boto3/botocore are only needed here (S3 storage), so the other four
# services skip the ~30 MB of AWS SDK packages.
RUN --mount=type=cache,target=/root/.cache/pip,sharing=locked \
    pip install --no-compile -r requirements.txt boto3==1.35.90 \
    Pillow==13.0.0 PyMuPDF==1.25.1 \
    && rm -rf /opt/venv/lib/python3.12/site-packages/pip \
              /opt/venv/lib/python3.12/site-packages/pip-* \
              /opt/venv/lib/python3.12/site-packages/setuptools \
              /opt/venv/lib/python3.12/site-packages/setuptools-* \
              /opt/venv/lib/python3.12/site-packages/wheel \
              /opt/venv/lib/python3.12/site-packages/wheel-* \
              /opt/venv/bin/pip /opt/venv/bin/pip3 /opt/venv/bin/pip3.12 \
    && find /opt/venv -type d -name '__pycache__' -prune -exec rm -rf {} + \
    && find /opt/venv -type d -name 'tests' -prune -exec rm -rf {} + \
    && find /opt/venv -name '*.pyc' -delete

# ---------------------------------------------------------------------------
# Runtime stage: slim image, non-root user, only this service's code.
# ---------------------------------------------------------------------------
FROM python:3.12-slim@sha256:191083cdf6c7bda8c76158983163ead5d5cf7b77cf3033e805bb0f5296f51b4b AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH" \
    PYTHONPATH=/srv/service:/srv \
    UVICORN_WORKERS=1 \
    FORWARDED_ALLOW_IPS=127.0.0.1 \
    DOCUMENT_LOCAL_DIR=/srv/storage

WORKDIR /srv/service

RUN groupadd --system app \
    && useradd --system --gid app --home-dir /srv/service --shell /usr/sbin/nologin app \
    && mkdir -p /srv/storage /srv/avatars \
    && chown app:app /srv/storage /srv/avatars

# Apply OS security patches so base-image CVEs (OpenSSL, libzstd1, and all other OS packages) are remediated
RUN DEBIAN_FRONTEND=noninteractive apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y \
    && rm -rf /var/lib/apt/lists/*

# The runtime never installs packages (the venv is prebuilt), so drop the base
# image's bundled pip/setuptools/wheel to remove their CVEs from the image.
RUN rm -rf /usr/local/lib/python3.12/site-packages/pip* \
              /usr/local/lib/python3.12/site-packages/setuptools* \
              /usr/local/lib/python3.12/site-packages/wheel* \
              /usr/local/lib/python3.12/site-packages/_distutils_hack \
              /usr/local/bin/pip* /usr/local/bin/easy_install* \
    && find /usr/local/lib/python3.12 -type d -name '__pycache__' -prune -exec rm -rf {} +

COPY --from=builder --chown=app:app /opt/venv /opt/venv
COPY --chown=app:app shared /srv/shared
# The schema and its seed rows travel with the image: the first task that
# reaches Aurora applies them (there is no init-script step there).
COPY --chown=app:app mysql.sql /srv/schema.sql
# RDS/Aurora CA bundle for verified TLS (DATABASE_SSL_CA=/etc/ssl/rds/global-bundle.pem)
ADD --chmod=644 https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /etc/ssl/rds/global-bundle.pem
# --chmod also lands on the /etc/ssl/rds directory ADD creates implicitly, which
# then has no execute bit: the non-root user cannot traverse into it and PyMySQL
# dies with PermissionError while loading the CA.
RUN chmod 0755 /etc/ssl/rds && chmod 0644 /etc/ssl/rds/global-bundle.pem
COPY --chown=app:app document-service/app ./app

USER app

EXPOSE 8000

CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers ${UVICORN_WORKERS} --proxy-headers --forwarded-allow-ips=${FORWARDED_ALLOW_IPS}"]
