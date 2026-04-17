# Conversations_Memory_WAN

Persistent conversation memory and context windowing for OpenClaw-style agents: multi-channel adapters (WhatsApp, Telegram), pluggable storage (file, Redis, PostgreSQL), Express HTTP API—no LLM for storage or retrieval.

**Author:** Mohamed Amin ELMOUHAJIR

**Repository:** [https://github.com/medelmouhajir/Conversations_Memory_WAN.git](https://github.com/medelmouhajir/Conversations_Memory_WAN.git)

## Requirements

- Node.js **>= 20**
- Git

## One-line install (clone, dependencies, build)

```bash
git clone https://github.com/medelmouhajir/Conversations_Memory_WAN.git && cd Conversations_Memory_WAN && npm ci && npm run build
```

Works on macOS, Linux, and **PowerShell 7+** on Windows (`&&` is supported).

**Windows PowerShell 5.x** (use `;` instead of `&&`):

```powershell
git clone https://github.com/medelmouhajir/Conversations_Memory_WAN.git; cd Conversations_Memory_WAN; npm ci; npm run build
```

## Configure and run

1. Copy or create a `.env` file. Set at least `STORAGE_BACKEND` (`file`, `redis`, or `postgres`) and any variables required for that backend.
2. Start the service:

```bash
npm start
```

Default port is **3100** unless `PORT` is set. If `API_KEY` is set, clients must send matching `x-api-key`.

Full environment tables, API design, and deployment: [docs/project.md](docs/project.md).

## Development

```bash
npm run dev    # ts-node-dev with respawn
npm test       # vitest
npm run build  # TypeScript compile to dist/
```
