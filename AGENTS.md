# message-assistant

CLI tool (`ma`) that listens to WhatsApp messages, generates AI response suggestions via Google Gemini, and sends responses.

## Install & setup

- Package manager: **pnpm** (ignore stale `package-lock.json` — migration artifact)
- `pnpm-workspace.yaml` has `allowBuilds` for `better-sqlite3`, `esbuild`, `puppeteer` — may need user confirmation on first install
- `pnpm install` (not `--frozen-lockfile`)
- `pnpm link` registers the `ma` binary globally
- Env vars `PUPPETEER_EXECUTABLE_PATH` / `CHROME_PATH` can point to a Chrome/Chromium binary; otherwise Chrome is auto-discovered across standard macOS/Linux/Windows install locations (no hardcoded path)
- A `.env` file (git-ignored) is loaded via `dotenv` and fills config gaps when the wizard has not been run — see `.env.example` for supported vars (`GEMINI_API_KEY`, `GEMINI_MODEL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`). Env values do NOT override `~/.config/message-assistant/config.json`; they only fill missing fields
- Config is stored at `~/.config/message-assistant/config.json` (created by `ma config` wizard)
- SQLite DB at `~/.config/message-assistant/messages.db` (auto-created, WAL mode, inline schema via `better-sqlite3`)
- WhatsApp session persists at `~/.config/message-assistant/session/` via LocalAuth

## Commands

| Script              | Action                            |
| ------------------- | --------------------------------- |
| `pnpm dev`          | Run with `tsx src/index.ts` (dev) |
| `pnpm build`        | Bundle with `tsup` to `dist/`     |
| `pnpm typecheck`    | `tsc --noEmit`                    |
| `pnpm start`        | Run compiled `dist/index.js`      |
| `pnpm lint`         | Run ESLint on the project         |
| `pnpm lint:fix`     | Run ESLint and auto-fix issues    |
| `pnpm format`       | Format all files with Prettier    |
| `pnpm format:check` | Check formatting without writing  |

CLI subcommands: `ma listen`, `ma suggest <message-id>`, `ma history [conversation-id]`, `ma config`.

## Architecture

```
src/index.ts          — entrypoint, dispatches to CLI or config wizard
src/cli/index.ts      — commander-based CLI, wires all commands
src/cli/lifecycle.ts  — registerRuntimeResources + shutdownGracefully (SIGINT/SIGTERM/SIGHUP → disconnect/storage.close)
src/pipeline/index.ts — Pipeline class: handleIncomingMessage → generateSuggestion → accept/edit/reject
src/core/interfaces/  — IAIProvider, IMessagePlatform, IStorage
src/core/types.ts     — shared types (AppConfig, IncomingMessage, StoredMessage, etc.)
src/providers/        — google-gemini (only implemented). ProviderName is `'gemini'`; adding a new provider = extend the union + AppConfig + wizard menu + factory branch in cli/index.ts
src/platforms/        — whatsapp (only implemented; uses whatsapp-web.js)
src/storage/sqlite/   — SQLite via better-sqlite3 (raw SQL, no drizzle-kit/migrations)
src/config/           — load/save config at ~/.config/message-assistant/config.json + inquirer wizard
src/contacts/         — optional Google People API integration for /send
src/pipeline/prompt.ts — system + user prompt builders (Spanish system prompt)
```

## Listen REPL commands

Within `ma listen`: `/suggest N [--context "..."]`, `/list`, `/send <query>`, `/help`, `/quit`.

## State

- No tests configured.
- Verification: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`.
- Linting: ESLint (flat config in `eslint.config.js`) with `typescript-eslint`. `no-explicit-any` and `no-empty` are warnings, not errors.
- Formatting: Prettier (`.prettierrc`, 100 char width, single quotes, trailing commas).
- Pre-commit hook (husky + lint-staged) runs `eslint --fix` + `prettier --write` on staged files automatically.
- System prompt is in Spanish — agent should preserve locale.
