---
name: conversations-memory-wan
description: >-
  Persistent conversation memory and context windowing for OpenClaw-style agents
  over HTTP (Express): stores and retrieves normalized messages, injects
  ContextPayload into agent flows. Supports WhatsApp and Telegram adapters and
  pluggable backends (file, Redis, PostgreSQL). Use when editing this repository,
  memory/context APIs, channel adapters, storage strategies, or deployment/env
  for the memory service.
---

# Conversations_Memory_WAN

**Author:** Mohamed Amin ELMOUHAJIR

## What this is

A **stateless memory service** that persists every turn, builds a deterministic
conversation window (no LLM for storage/retrieval), and stays **channel-agnostic**
via adapters. Storage is pluggable (file / Redis / PostgreSQL).

For full architecture, data models, API shapes, and security, read
[docs/project.md](../../../docs/project.md).

## Where to work in code

| Area | Path |
|------|------|
| Bootstrap, middleware, port | `src/index.ts` |
| Append / fetch / windowing | `src/core/MemoryService.ts` |
| HTTP routes | `src/api/routes.ts` |
| Channel normalization | `src/adapters/` |
| Backend selection | `src/storage/createStorage.ts` |

Prefer extending existing patterns (adapter registry, `IStorage`) over parallel
implementations.

## Environment (high signal)

- `STORAGE_BACKEND` — `file` \| `redis` \| `postgres`
- `DEFAULT_AGENT_ID` — default agent id (e.g. `default`)
- `PORT` — listen port (default `3100`)
- `API_KEY` — if set, require matching `x-api-key` header
- `WHATSAPP_APP_SECRET` — Meta webhook verification when using WhatsApp routes

Backend-specific:

- `REDIS_URL` — when `STORAGE_BACKEND=redis`
- `DATABASE_URL` — when `STORAGE_BACKEND=postgres`
- `FILE_STORAGE_DIR` — when `STORAGE_BACKEND=file` (see `createStorage` / docs)

Use a `.env` file locally (`dotenv` is loaded in `src/index.ts`). Full tables and
deployment notes: [docs/project.md](../../../docs/project.md).

## Agent checklist

1. Confirm storage backend and required env vars for that backend.
2. Trace a request: adapter → `MemoryService` → storage → response payload.
3. For API or webhook behavior, check `src/api/routes.ts` and adapter tests under
   `tests/`.
