"""Local tool access to the same anonymous catalog served to the Studio."""

from typing import Annotated, Literal

import httpx
from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations
from pydantic import BaseModel, Field, TypeAdapter, ValidationError

CATALOG_URL = "https://api.yantra4d.com/api/projects"
MAX_CATALOG_BYTES = 2 * 1024 * 1024


class ProjectSummary(BaseModel):
    slug: str = Field(min_length=1, max_length=96, pattern=r"^[a-z0-9][a-z0-9_-]*$")
    name: str = Field(min_length=1, max_length=200)
    version: str = Field(min_length=1, max_length=64)


class CatalogEntry(ProjectSummary, strict=True):
    unlisted: Literal[False]


class CatalogSearch(BaseModel):
    total_matches: int
    projects: list[ProjectSummary]


catalog_entries = TypeAdapter(list[CatalogEntry])
mcp = MCPServer(
    "Yantra4D Public Catalog",
    instructions="Search publicly listed Yantra4D projects by name or slug.",
)


def read_catalog() -> list[CatalogEntry]:
    body = bytearray()
    try:
        with httpx.stream(
            "GET", CATALOG_URL, headers={"Accept": "application/json"},
            timeout=8.0, follow_redirects=False,
        ) as response:
            response.raise_for_status()
            for chunk in response.iter_bytes(chunk_size=64 * 1024):
                if len(body) + len(chunk) > MAX_CATALOG_BYTES:
                    raise ToolError("The public Yantra4D catalog exceeded its response limit.")
                body.extend(chunk)
        return catalog_entries.validate_json(body)
    except httpx.HTTPError:
        raise ToolError("The public Yantra4D catalog is unavailable.") from None
    except ValidationError:
        raise ToolError("The public Yantra4D catalog returned an unexpected format.") from None


@mcp.tool(annotations=ToolAnnotations(readOnlyHint=True, destructiveHint=False, openWorldHint=True))
def search_public_catalog(
    query: Annotated[str, Field(max_length=100)] = "",
    limit: Annotated[int, Field(ge=1, le=50)] = 20,
) -> CatalogSearch:
    """Search public project names and slugs, or list the first results with an empty query."""
    term = query.strip().casefold()
    matches = [
        project for project in read_catalog()
        if term in project.slug.casefold() or term in project.name.casefold()
    ]
    return CatalogSearch(
        total_matches=len(matches),
        projects=[
            ProjectSummary(slug=project.slug, name=project.name, version=project.version)
            for project in matches[:limit]
        ],
    )


if __name__ == "__main__":
    mcp.run(transport="stdio")
