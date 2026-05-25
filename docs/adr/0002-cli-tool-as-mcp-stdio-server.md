# CLI Tool doubles as MCP stdio server

The CLI Tool serves dual roles: it is both the MCP stdio server that Claude Code spawns and communicates with, and the Service launcher that starts child processes and streams their output to the Desktop App. We chose this over embedding the MCP server inside the Desktop App because MCP stdio mode requires the server to be a spawnable process — the Desktop App is a GUI and not naturally invoked that way. Keeping MCP in the CLI Tool also means the Desktop App only needs a simple HTTP server, with no MCP protocol complexity.
