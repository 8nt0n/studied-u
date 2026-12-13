// Plugin code uses the window's timers (window.setTimeout), as Obsidian asks of plugins. Node has no window:
// a script entry that runs plugin code imports this first.
(globalThis as { window?: unknown }).window ??= globalThis;
