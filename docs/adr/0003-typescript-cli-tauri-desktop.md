# Tech stack: TypeScript CLI Tool + Tauri Desktop App

The CLI Tool is written in TypeScript/Node.js and the Desktop App uses Tauri (Rust backend + Web frontend). We chose TypeScript for the CLI Tool because the MCP official SDK is TypeScript-first and Claude Code users reliably have Node.js. We chose Tauri over Electron for the Desktop App for its small binary size and native performance, accepting that the two components cannot share code and must communicate exclusively over HTTP.
