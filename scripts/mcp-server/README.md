# Yantra4D MCP

This local stdio server exposes `search_public_catalog`. Search by project name
or slug and get up to 50 publicly listed projects with their names, slugs and
versions. The server reads the same anonymous catalog as the Studio. It uses
no Janua session, credentials, private project routes, or render operations.

Set up a stdio MCP client with `uv` as its command. Supply absolute paths to
this package so the client can start the server from any directory:

```json
{
  "command": "uv",
  "args": [
    "run", "--locked", "--no-dev", "--project",
    "/path/to/yantra4d/scripts/mcp-server",
    "python", "/path/to/yantra4d/scripts/mcp-server/server.py"
  ]
}
```

From this directory, run `uv run --locked pytest` to check the catalog boundary
and the MCP tool contract without network access.
