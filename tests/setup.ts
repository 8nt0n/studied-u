// Plugin code uses the window's timers (window.setTimeout), as Obsidian asks of plugins. Node has no window.
(globalThis as { window?: unknown }).window ??= globalThis;
