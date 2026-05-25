# Claude Code integration via MCP Server

OmniDev exposes a Model Context Protocol (MCP) server so that Claude Code can call `omnidev_run` and other tools natively. We chose MCP over Claude Code hooks (which intercept Bash commands at the shell level) and CLAUDE.md prompt instructions (which rely on the model following natural language guidance). MCP gives Claude Code a typed, structured interface with explicit tool definitions — hooks are fragile shell interception and CLAUDE.md instructions are unreliable for consistent routing of all commands.
