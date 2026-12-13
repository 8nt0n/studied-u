# src/core

Plain TypeScript domain logic (plan §10): FSRS wrapper, planner, runner state machine, tasks,
stats, calendar scores, trophies. **No imports from `obsidian`, `svelte` or Node** here, so
everything can be unit-tested with vitest (`tests/core/...`). Obsidian-specific code lives in
`src/obsidian/`, UI in `src/ui/`.
