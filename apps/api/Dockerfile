# Yantra4D API — Production Docker Image
FROM python:3.12-slim

# OpenSCAD snapshot version — update hash after changing version:
#   wget -q <url> -O openscad && sha256sum openscad
#
# CONTRACT SOURCE: hyperobjects-spec `y4d_spec.render_environment`
# (OPENSCAD_VERSION / OPENSCAD_SHA256). These two ARGs must equal it, and the
# enclii ARC runner image (infra/docker/arc-runner/Dockerfile) must equal it
# too — CI only proves anything about production if it renders with the same
# binary production renders with.
#
# 2026-09-05, ruling G31 — bumped 2026.02.01 -> 2026.02.13. 2026.02.01 CANNOT
# RENDER our own pinned BOSL2 v2.0.753 (libs/BOSL2 @ fcfce7c7). Two lines:
#
#     include <BOSL2/std.scad>
#     cube([1,1,1], anchor=[-1,-1,-1]);
#
#     ERROR: Assertion '(is_list($tags_shown) || ($tags_shown == "ALL"))'
#            failed in libs/BOSL2/attachments.scad, line 3809
#     Current top level object is empty.
#
# i.e. every ANCHORED BOSL2 primitive — most of the library — with an empty
# STL rather than a build error. Caught by
# tests/integration/test_submodule_smoke.py::TestBOSL2Smoke on PR #125; the
# same file renders a 1443-byte STL under 2026.02.13. This image renders BOSL2
# cartridges server-side, so the broken snapshot was a production defect, not
# only a CI one.
ARG OPENSCAD_VERSION=2026.02.13
ARG OPENSCAD_SHA256=01e4bdeb00518b20ba00d5acc1d3df9c62813d9f64bb68a1fd0a546c7e46ab28

# Install OpenSCAD snapshot (2026+) for Gridfinity extended syntax support
# AppImages require FUSE which isn't available in containers, so we extract
# the AppImage at build time and run the binary directly.
RUN apt-get update && \
  apt-get install -y --no-install-recommends \
  wget \
  fonts-liberation \
  fontconfig \
  libgl1 \
  libglu1-mesa \
  libharfbuzz0b \
  libegl1 \
  libwayland-client0 \
  libcomerr2 \
  libgpg-error0 \
  xvfb && \
  wget -q "https://files.openscad.org/snapshots/OpenSCAD-${OPENSCAD_VERSION}-x86_64.AppImage" \
  -O /tmp/openscad.AppImage && \
  echo "${OPENSCAD_SHA256}  /tmp/openscad.AppImage" | sha256sum -c - && \
  chmod +x /tmp/openscad.AppImage && \
  cd /opt && /tmp/openscad.AppImage --appimage-extract && \
  rm /tmp/openscad.AppImage && \
  ln -sf /opt/squashfs-root/AppRun /usr/local/bin/openscad && \
  rm -rf /var/lib/apt/lists/*

# Platform tool for the editor's version control, deliberately OUTSIDE the
# render environment: it does not affect geometry, and check_render_env.py
# compares only the render install above with y4d_spec.render_environment.
# The editor's history on a cartridge's first save, commit/diff/log, GitHub
# import/sync and render-HEAD shell out to it. Both the API and the
# render-worker container run this image; without it those features answer
# 503 and saves proceed untracked.
RUN apt-get update && \
  apt-get install -y --no-install-recommends git && \
  rm -rf /var/lib/apt/lists/*

# Set working directory
WORKDIR /app

# Install Python dependencies
COPY apps/api/requirements.txt ./backend/
COPY apps/worker/ /app/worker/
RUN pip install --no-cache-dir -r backend/requirements.txt

# Optional geom-core mesh oracle (services/engine/mesh_metrics.py, flag
# MESH_ORACLE). Unset by default, so the image is unchanged. geom-core is not on
# PyPI: it ships as GitHub Release wheels, one per CPython version, and pip
# refuses a wheel built for another one — so the URL must name the wheel for
# THIS image's Python (python:3.12 → a cp312 wheel; v0.1.0 has cp38–cp311 only,
# see "Mesh oracle (geom-core)" in docs/guides/production-checklist.md).
# The SHA-256 is required whenever the URL is set, the same pinning the
# OpenSCAD snapshot above gets.
ARG GEOM_CORE_WHEEL_URL=
ARG GEOM_CORE_WHEEL_SHA256=
RUN if [ -n "${GEOM_CORE_WHEEL_URL}" ]; then \
      [ -n "${GEOM_CORE_WHEEL_SHA256}" ] || { echo "GEOM_CORE_WHEEL_SHA256 is required with GEOM_CORE_WHEEL_URL" >&2; exit 1; }; \
      whl="/tmp/$(basename "${GEOM_CORE_WHEEL_URL}")"; \
      wget -q "${GEOM_CORE_WHEEL_URL}" -O "${whl}" && \
      echo "${GEOM_CORE_WHEEL_SHA256}  ${whl}" | sha256sum -c - && \
      pip install --no-cache-dir "${whl}" && \
      python -c "import geom_core_py; print('geom-core', geom_core_py.__version__)" && \
      rm -f "${whl}"; \
    fi

# The shared sandbox core the cq_runner subprocess imports (one source with FC).
COPY packages/commons-sandbox /app/packages/commons-sandbox
RUN pip install --no-cache-dir /app/packages/commons-sandbox

# Copy application code
COPY projects/ ./projects/
# The client-private cartridges mount at their own root since RFC 0038 P2 (the
# public commons submodule must not contain them). This image is private and
# already serves them to authorized identities only, so they belong here — the
# `Init client-private cartridges` step in deploy.yml is what puts them on
# disk. An empty directory is fine: a build without them simply serves none.
COPY private-projects/ ./private-projects/
COPY libs/ ./libs/
# Served by /api/materials and read by the material compensation of a render.
COPY materials/ ./materials/
COPY apps/api/tests/ ./tests/
COPY apps/api/ ./backend/
# Served as /api/openapi.json (routes/core/api_docs.py): the same document the
# openapi-validation CI job validates. .dockerignore re-includes this one file.
COPY docs/reference/openapi.yaml ./docs/reference/openapi.yaml

# Install project-bundled fonts into system fontconfig (belt-and-suspenders:
# the runtime FONTCONFIG_FILE env var also handles this, but having fonts
# system-installed in Docker is more robust).
RUN mkdir -p /usr/local/share/fonts/yantra4d && \
    find /app/projects /app/private-projects -path '*/fonts/*.ttf' -exec cp {} /usr/local/share/fonts/yantra4d/ \; && \
    find /app/projects /app/private-projects -path '*/fonts/*.otf' -exec cp {} /usr/local/share/fonts/yantra4d/ \; && \
    fc-cache -f /usr/local/share/fonts/yantra4d 2>/dev/null || true

# Build identity partitions artifacts after source, library, font or kernel changes.
# Publishers supply a unique id even when rebuilding the same source SHA.
ARG RENDER_BUILD_ID
ENV RENDER_BUILD_ID=${RENDER_BUILD_ID}

# Environment configuration
ENV FLASK_APP=app.py
ENV FLASK_DEBUG=false
ENV LOG_FORMAT=json
ENV OPENSCAD_PATH=/usr/local/bin/openscad
ENV PORT=5000
ENV HOST=0.0.0.0
ENV PROJECTS_DIR=/app/projects
ENV PRIVATE_PROJECTS_DIR=/app/private-projects
ENV MATERIALS_DIR=/app/materials
# User-authored cartridges (forks, imports, onboarding). Mount a persistent
# volume here; without one, writes land in the container layer and are lost
# with it. See docs/operations/user-projects-storage.md.
ENV USER_PROJECTS_DIR=/app/user-projects
ENV LIBS_DIR=/app/libs
ENV FONTS_DIR=/app/libs/yantra4d/fonts
ENV OPENSCADPATH=/app/libs:/app/libs/dotSCAD/src:/app/projects
ENV VERIFY_SCRIPT=/app/tests/scripts/verify_design.py

# Expose port
EXPOSE 5000

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:5000/api/health/ready')" || exit 1

# Run with gunicorn for production
WORKDIR /app/backend

# Create non-root user
# UID 1001 must match K8s deployment runAsUser
RUN mkdir -p /app/backend/data /app/user-projects && \
    useradd -r -u 1001 -s /bin/false yantra4d && chown -R yantra4d:yantra4d /app
USER yantra4d

CMD flask db upgrade && gunicorn -w ${WEB_CONCURRENCY:-4} -b "0.0.0.0:${PORT}" --timeout 300 app:app
