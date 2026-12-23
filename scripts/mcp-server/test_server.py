import asyncio

import httpx
import pytest
from mcp.server.mcpserver.exceptions import ToolError

import server


@pytest.fixture
def catalog(monkeypatch):
    projects = [
        {"slug": "rail-mount", "name": "Rail Mount", "version": "1.0.0", "unlisted": False, "extra": "drop"},
        {"slug": "grid-rail", "name": "Grid Rail", "version": "2.0.0", "unlisted": False},
        {"slug": "round-box", "name": "Round Box", "version": "1.0.0", "unlisted": False},
    ]

    def handle(request):
        assert request.method == "GET"
        assert str(request.url) == server.CATALOG_URL
        assert "authorization" not in request.headers
        assert "cookie" not in request.headers
        return httpx.Response(200, json=projects)

    with httpx.Client(transport=httpx.MockTransport(handle)) as client:
        monkeypatch.setattr(server.httpx, "stream", client.stream)
        yield projects


def test_mcp_tool_filters_and_projects_public_results(catalog):
    tools = asyncio.run(server.mcp.list_tools())
    assert [tool.name for tool in tools] == ["search_public_catalog"]
    assert tools[0].annotations.read_only_hint
    result = asyncio.run(server.mcp.call_tool("search_public_catalog", {"query": " RAIL ", "limit": 1}))
    assert result.structured_content == {
        "total_matches": 2,
        "projects": [{"slug": "rail-mount", "name": "Rail Mount", "version": "1.0.0"}],
    }


def test_mcp_rejects_unlisted_records_on_upstream_contract_drift(catalog):
    catalog[0]["unlisted"] = True
    with pytest.raises(ToolError, match="unexpected format"):
        server.search_public_catalog()


def test_mcp_rejects_oversize_response(catalog, monkeypatch):
    monkeypatch.setattr(server, "MAX_CATALOG_BYTES", 10)
    with pytest.raises(ToolError, match="response limit"):
        server.search_public_catalog()


def test_mcp_rejects_out_of_range_limit(catalog):
    with pytest.raises(ToolError):
        asyncio.run(server.mcp.call_tool("search_public_catalog", {"limit": 51}))
