import logging
import os
import sys
from dataclasses import dataclass, field
from pathlib import Path

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Module-level defaults (single source of truth for server address constants)
# ---------------------------------------------------------------------------
DEFAULT_API_PORT = 5000
_DEFAULT_CORS_ORIGINS = "http://localhost:5173,http://localhost:3000,http://localhost:3001"


def _env_flag(name: str, default: bool) -> bool:
    """Boolean env flag: 1/true/yes/on or 0/false/no/off; anything else is the default."""
    value = os.getenv(name, "").strip().lower()
    if value in ("1", "true", "yes", "on"):
        return True
    if value in ("0", "false", "no", "off"):
        return False
    return default

@dataclass
class AppConfig:
    """Application configuration with environment variable support."""

    # Paths
    BASE_DIR: Path = field(default_factory=lambda: Path(__file__).parent)

    SCAD_DIR: Path = field(init=False)
    PROJECTS_DIR: Path = field(init=False)
    PRIVATE_PROJECTS_DIR: Path = field(init=False)
    USER_PROJECTS_DIR: Path = field(init=False)
    CARTRIDGES_DIRS: list[Path] = field(init=False)
    LIBS_DIR: Path = field(init=False)
    MATERIALS_DIR: Path = field(init=False)
    REDIS_URL: str = field(default_factory=lambda: os.getenv("REDIS_URL", "redis://localhost:6379"))
    OPENSCADPATH: str = field(init=False)
    MULTI_PROJECT: bool = field(init=False)
    STATIC_DIR: Path = field(init=False)
    FONTS_DIR: Path = field(init=False)
    BROWSER_FONTS_DIR: Path = field(init=False)
    VERIFY_SCRIPT: Path = field(init=False)
    DATA_DIR: Path = field(init=False)
    ANALYTICS_DB_PATH: Path = field(init=False)

    # Server
    DEBUG: bool = field(default_factory=lambda: os.getenv("FLASK_DEBUG", "false").lower() == "true")
    PORT: int = field(default_factory=lambda: int(os.getenv("PORT", DEFAULT_API_PORT)))
    HOST: str = field(default_factory=lambda: os.getenv("HOST", "0.0.0.0"))
    CORS_ORIGINS: list = field(init=False)

    # OpenSCAD
    OPENSCAD_PATH: str = field(default_factory=lambda: os.getenv(
        "OPENSCAD_PATH",
        __import__("shutil").which("openscad") or ("/Applications/OpenSCAD.app/Contents/MacOS/OpenSCAD" if sys.platform == "darwin" else "openscad")
    ))

    STL_PREFIX: str = "preview_"
    CADQUERY_ALLOWED_EXPORT_FORMATS: set = field(default_factory=lambda: {'stl', 'step', 'glb', 'gltf', 'obj', 'vrml', 'amf', '3mf'})
    OPENSCAD_ALLOWED_EXPORT_FORMATS: set = field(default_factory=lambda: {'stl', '3mf', 'off'})
    IMPLICIT_ALLOWED_EXPORT_FORMATS: set = field(default_factory=lambda: {'stl', 'glb', 'gltf', '3mf', 'off', 'obj'})
    # Graph documents transpile to CadQuery scripts, so they share its formats.
    GRAPH_ALLOWED_EXPORT_FORMATS: set = field(default_factory=lambda: {'stl', 'step', 'glb', 'gltf', 'obj', 'vrml', 'amf', '3mf'})

    # ── Render artifact storage ────────────────────────────────────────
    # Where finished render artifacts live. `fs` is today's directory
    # (Config.STATIC_DIR) and is the default: nothing changes unless an
    # operator opts in. `s3` is any S3-compatible endpoint (MinIO in this
    # platform's clusters), which is what lets the API and the render worker
    # stop sharing a filesystem. See docs/operations/render-artifact-storage.md.
    #
    # Credentials are deliberately absent from this dataclass. botocore reads
    # AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_SESSION_TOKEN from the
    # environment itself, so no secret is ever held on a config object that
    # gets logged at startup.
    RENDER_ARTIFACT_STORE: str = field(
        default_factory=lambda: os.getenv("RENDER_ARTIFACT_STORE", "fs").strip().lower()
    )
    RENDER_ARTIFACT_S3_ENDPOINT: str = field(
        default_factory=lambda: os.getenv("RENDER_ARTIFACT_S3_ENDPOINT", "").strip()
    )
    RENDER_ARTIFACT_S3_BUCKET: str = field(
        default_factory=lambda: os.getenv("RENDER_ARTIFACT_S3_BUCKET", "").strip()
    )
    RENDER_ARTIFACT_S3_REGION: str = field(
        default_factory=lambda: os.getenv("RENDER_ARTIFACT_S3_REGION", "us-east-1").strip()
    )
    RENDER_ARTIFACT_S3_PREFIX: str = field(
        default_factory=lambda: os.getenv("RENDER_ARTIFACT_S3_PREFIX", "").strip()
    )

    # ── Generator output (GOC-1 variables.json) ────────────────────────
    # See services/engine/generator_output.py and docs/reference/generator-output.md.
    # RENDER_GENERATOR_OUTPUT: write a `<artifact>.variables.json` sidecar per
    # rendered part and add the GOC-1 fields to the render envelope.
    RENDER_GENERATOR_OUTPUT: bool = field(default_factory=lambda: _env_flag("RENDER_GENERATOR_OUTPUT", True))
    # RENDER_INJECT_FULL_PARAMS: inject the manifest default of every in-scope
    # parameter the caller did not send. Off: such a parameter is recorded as
    # `source_default` (value null) and the kernel uses its own source literal.
    # Off by default because some cartridges' source and manifest defaults
    # differ, so turning it on changes their geometry.
    RENDER_INJECT_FULL_PARAMS: bool = field(default_factory=lambda: _env_flag("RENDER_INJECT_FULL_PARAMS", False))
    # RENDER_MATERIAL_INJECTION: legacy `target_material` → mat_*/thermo_*
    # injection (today's behaviour). Off: nothing is injected and
    # `target_material` is stripped from the engine payload.
    RENDER_MATERIAL_INJECTION: bool = field(default_factory=lambda: _env_flag("RENDER_MATERIAL_INJECTION", True))
    # The solid commons commit baked into the image, recorded as
    # `generator.commons.sha`. Optional; a git checkout answers for itself.
    COMMONS_SHA: str = field(default_factory=lambda: os.getenv("COMMONS_SHA", "").strip())

    # Janua Auth
    MANIFEST_STRICTNESS: str = field(default_factory=lambda: os.getenv("MANIFEST_STRICTNESS", ""))
    JANUA_ISSUER: str = field(default_factory=lambda: os.getenv("JANUA_ISSUER", "https://auth.madfam.io"))
    JANUA_JWKS_URL: str = field(init=False)
    JANUA_AUDIENCE: str = field(default_factory=lambda: os.getenv("JANUA_AUDIENCE", "yantra4d-api"))
    AUTH_ENABLED: bool = field(default_factory=lambda: os.getenv("AUTH_ENABLED", "true").lower() == "true")
    # Tier an auth-disabled HARNESS asks to be gated as. Opt-in, empty by
    # default, and only ever honoured while AUTH_ENABLED is false — see
    # services/core/tier_service.harness_tier_override() and docs/AUTH.md.
    # Exists because a test harness that must exercise real CadQuery renders
    # cannot do so as the anonymous guest, and the alternative (FLASK_DEBUG)
    # drags in the reloader and the interactive debugger.
    HARNESS_TIER: str = field(default_factory=lambda: os.getenv("HARNESS_TIER", "").strip().lower())
    # Lets the models pipeline ask a LOCAL API for the `preview` tessellation profile
    # (ruling M3, 2026-11-22). Off by default and, like HARNESS_TIER, only honoured
    # while AUTH_ENABLED is false — see services/engine/tessellation.preview_allowed().
    # Set only by .github/workflows/prerender-commons.yml.
    ALLOW_PREVIEW_TESSELLATION: bool = field(
        default_factory=lambda: os.getenv("ALLOW_PREVIEW_TESSELLATION", "").strip().lower() in ("1", "true", "yes", "on")
    )
    JWT_ALGORITHMS: list = field(default_factory=lambda: [a.strip().upper() for a in os.getenv("JWT_ALGORITHMS", "RS256").split(",") if a.strip()])

    # JWKS cache windows (stale-while-revalidate) — see docs/AUTH.md "JWKS Caching".
    # LIFESPAN is how long a fetched key set is served without revalidating.
    # STALE_MAX_AGE is how long past that a last-known-good set may still be
    # served while the IdP is unreachable, before token validation fails closed.
    # REFRESH_BACKOFF is how long a failed refresh waits before the next attempt,
    # so a flapping Janua is not re-dialled once per request.
    JWKS_CACHE_LIFESPAN: int = field(default_factory=lambda: int(os.getenv("JWKS_CACHE_LIFESPAN", "3600")))
    JWKS_STALE_MAX_AGE: int = field(default_factory=lambda: int(os.getenv("JWKS_STALE_MAX_AGE", "86400")))
    JWKS_REFRESH_BACKOFF: int = field(default_factory=lambda: int(os.getenv("JWKS_REFRESH_BACKOFF", "30")))

    # Tiers
    TIERS_FILE: Path = field(init=False)

    # GitHub Import
    GITHUB_IMPORT_ENABLED: bool = field(default_factory=lambda: os.getenv("GITHUB_IMPORT_ENABLED", "true").lower() == "true")

    # AI
    AI_PROVIDER: str = field(default_factory=lambda: os.getenv("AI_PROVIDER", "anthropic"))
    AI_API_KEY: str = field(default_factory=lambda: os.getenv("AI_API_KEY", ""))
    AI_MODEL: str = field(default_factory=lambda: os.getenv("AI_MODEL", ""))
    AI_MAX_TOKENS: int = field(default_factory=lambda: int(os.getenv("AI_MAX_TOKENS", "2048")))
    AI_BASE_URL: str = field(default_factory=lambda: os.getenv("AI_BASE_URL", ""))
    # Selva inference gateway (OpenAI-compatible /v1). Every LLM call routes
    # through this; direct Anthropic/OpenAI calls are disallowed by convention.
    SELVA_BASE_URL: str = field(default_factory=lambda: os.getenv("SELVA_BASE_URL", ""))

    # Janua API
    JANUA_API_URL: str = field(init=False)
    JANUA_API_KEY: str = field(default_factory=lambda: os.getenv("JANUA_API_KEY", ""))

    # ForgeSight Data Intelligence Platform (forgesight.quest)
    FORGESIGHT_API_URL: str = field(default_factory=lambda: os.getenv("FORGESIGHT_API_URL", "https://api.forgesight.quest"))
    FORGESIGHT_EMAIL: str = field(default_factory=lambda: os.getenv("FORGESIGHT_EMAIL", ""))
    FORGESIGHT_PASSWORD: str = field(default_factory=lambda: os.getenv("FORGESIGHT_PASSWORD", ""))
    FORGESIGHT_ENABLED: bool = field(default_factory=lambda: os.getenv("FORGESIGHT_ENABLED", "false").lower() == "true")

    # Database (PostgreSQL in production, SQLite fallback for dev)
    DATABASE_URL: str = field(default_factory=lambda: os.getenv("DATABASE_URL", ""))

    # White-labeling Runtime Configuration
    PLATFORM_NAME: str = field(default_factory=lambda: os.getenv("PLATFORM_NAME", "Yantra4D"))
    PLATFORM_LOGO: str = field(default_factory=lambda: os.getenv("PLATFORM_LOGO", "/logo.png"))
    YANTRA4D_LICENSE_KEY: str = field(default_factory=lambda: os.getenv("YANTRA4D_LICENSE_KEY", ""))

    def __post_init__(self):
        self.MANIFEST_STRICTNESS = self._normalize_manifest_strictness(self.MANIFEST_STRICTNESS)
        self.JWT_ALGORITHMS = self._normalize_jwt_algorithms(self.JWT_ALGORITHMS)

        # Initialize paths and computed fields
        parent = self.BASE_DIR.parent.parent

        default_scad = parent / "projects" / "gridfinity"
        self.SCAD_DIR = Path(os.getenv("SCAD_DIR", default_scad))

        default_projects = parent / "projects"
        self.PROJECTS_DIR = Path(os.getenv("PROJECTS_DIR", default_projects))

        # Second cartridge root for the client-private cartridges. Since RFC
        # 0038 P2 the public commons is ONE submodule mounted at `projects/`
        # (madfam-org/solid-hyperobjects), so the private client cartridges --
        # which are separate private repos and must never live inside the
        # public commons -- mount at their own root instead. Absent on a public
        # clone; every read path treats that as "no private cartridges", never
        # as an error.
        default_private_projects = parent / "private-projects"
        self.PRIVATE_PROJECTS_DIR = Path(
            os.getenv("PRIVATE_PROJECTS_DIR", default_private_projects)
        )

        # Third root: user-authored cartridges -- forks, GitHub imports,
        # onboarded and AI-synthesised cartridges. The commons and the private
        # root are curated content shipped with the release and are treated as
        # read-only; every new cartridge is written here instead
        # (`utils.project_resolver.project_write_root`). In a container this is
        # a persistent volume (see docs/operations/user-projects-storage.md);
        # locally it defaults to a gitignored `user-projects/` in the repo.
        default_user_projects = parent / "user-projects"
        self.USER_PROJECTS_DIR = Path(
            os.getenv("USER_PROJECTS_DIR", default_user_projects)
        )

        # Dynamic search paths for cartridges. Order is significant and is the
        # resolution order used by `utils.project_resolver`: the public commons
        # wins a slug collision, then the private root, then any extra roots,
        # and the user root comes LAST so a user-authored cartridge can never
        # shadow a curated one.
        cartridge_paths = [self.PROJECTS_DIR, self.PRIVATE_PROJECTS_DIR]
        # Support node_modules cartridges if present
        root_node_modules = parent / "node_modules" / "@yantra4d"
        if root_node_modules.is_dir():
            cartridge_paths.append(root_node_modules)
        
        env_paths = os.getenv("CARTRIDGES_DIRS")
        if env_paths:
            for p in env_paths.split(os.pathsep):
                path = Path(p)
                if path.is_dir():
                    cartridge_paths.append(path)
        
        if self.USER_PROJECTS_DIR not in cartridge_paths:
            cartridge_paths.append(self.USER_PROJECTS_DIR)

        self.CARTRIDGES_DIRS = cartridge_paths

        default_libs = parent / "libs"
        # `parent` is the repository root in a checkout but `/` in the image, where
        # this file is /app/backend/config.py. The Dockerfile sets LIBS_DIR and
        # FONTS_DIR for that reason.
        self.LIBS_DIR = Path(os.getenv("LIBS_DIR", default_libs))
        dotscad_src = default_libs / "dotSCAD" / "src"
        self.OPENSCADPATH = os.getenv(
            "OPENSCADPATH",
            os.pathsep.join([str(self.LIBS_DIR), str(dotscad_src), str(self.PROJECTS_DIR)])
        )

        # Material hyperobjects (materials/<slug>/material.json), served by
        # /api/materials. The default is right in a checkout only: in the image
        # this file is /app/backend/config.py, two levels up is `/`, and the
        # Dockerfile sets MATERIALS_DIR, as it does PROJECTS_DIR.
        default_materials = parent / "materials"
        self.MATERIALS_DIR = Path(os.getenv("MATERIALS_DIR", default_materials))

        self.MULTI_PROJECT = os.getenv("PROJECTS_DIR") is not None or default_projects.is_dir()

        self.STATIC_DIR = self.BASE_DIR / "static"

        default_fonts = parent / "libs" / "yantra4d" / "fonts"
        self.FONTS_DIR = Path(os.getenv("FONTS_DIR", default_fonts))
        # Liberation Sans, which the native binary gets from its operating system
        # and a browser render has to be sent. It sits next to this file, so its
        # place is the same in a checkout and in the image.
        self.BROWSER_FONTS_DIR = self.BASE_DIR / "fonts"

        default_verify = self.BASE_DIR / "tests" / "scripts" / "verify_design.py"
        self.VERIFY_SCRIPT = Path(os.getenv("VERIFY_SCRIPT", default_verify))

        self.JANUA_JWKS_URL = os.getenv("JANUA_JWKS_URL", f"{self.JANUA_ISSUER}/.well-known/jwks.json")
        self.TIERS_FILE = Path(os.getenv("TIERS_FILE", self.BASE_DIR / "tiers.json"))
        self.JANUA_API_URL = os.getenv("JANUA_API_URL", f"{self.JANUA_ISSUER}/api/v1")
        self.DATA_DIR = Path(os.getenv("DATA_DIR", str(self.BASE_DIR / "data")))
        self.ANALYTICS_DB_PATH = Path(os.getenv("ANALYTICS_DB_PATH", str(self.DATA_DIR / "analytics.db")))
        self.CORS_ORIGINS = [
            o.strip()
            for o in os.getenv("CORS_ORIGINS", _DEFAULT_CORS_ORIGINS).split(",")
        ]

        # Database URI: prefer DATABASE_URL (PostgreSQL), fall back to SQLite
        if self.DATABASE_URL:
            self.SQLALCHEMY_DATABASE_URI = self.DATABASE_URL
        else:
            self.ANALYTICS_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
            self.SQLALCHEMY_DATABASE_URI = f"sqlite:///{self.ANALYTICS_DB_PATH}"

        if not self.AI_API_KEY:
            logger.warning("AI_API_KEY not set — AI features unavailable")

    def _normalize_manifest_strictness(self, value: str) -> str:
        value = (value or "").strip().lower()
        if value in {"strict", "warn", "off"}:
            return value

        if value:
            logger.warning("Invalid MANIFEST_STRICTNESS=%s, falling back to environment default", value)

        flask_env = os.getenv("FLASK_ENV", "").strip().lower()
        if flask_env in {"production", "prod"}:
            return "strict"

        if self.DEBUG:
            return "warn"

        return "warn"

    def _normalize_jwt_algorithms(self, value: list) -> list:
        algorithms = [a.strip().upper() for a in value if isinstance(a, str)]
        if not algorithms:
            algorithms = ["RS256"]

        # Default to RS256-only for production compatibility with Janua.
        if "RS256" not in algorithms:
            logger.warning("JWT_ALGORITHMS does not include RS256; Janua tokens may fail verification")

        # Normalize duplicates while preserving order
        normalized = []
        for alg in algorithms:
            if alg not in normalized:
                normalized.append(alg)
        return normalized

    # --- Manifest-delegated accessors (backward compat) ---
    # These are kept as instance methods now, but clients calling Config.method() will still work
    # if Config is an instance.

    def get_allowed_files(self):
        from manifest import get_manifest
        return get_manifest().get_allowed_files()

    def get_parts_map(self):
        from manifest import get_manifest
        return get_manifest().get_parts_map()

    def get_mode_map(self):
        from manifest import get_manifest
        return get_manifest().get_mode_map()

    def get_estimate_constants(self):
        from manifest import get_manifest
        return get_manifest().estimate_constants

# Create global instance
Config = AppConfig()
