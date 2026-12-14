import { type App, PluginSettingTab, Setting } from "obsidian";
import { DEFAULT_DEVICE_SETTINGS, type DeviceSettings } from "./core/model/settings";
import { validateDataFolder } from "./core/storage/adapter";
import type StudiedUPlugin from "./main";
import { tr } from "./core/i18n";

/** Per-device plugin settings (data.json in .obsidian/plugins/studied-u, never synced). See core/model/settings.ts. */
export type StudiedUSettings = DeviceSettings;
export const DEFAULT_SETTINGS: StudiedUSettings = DEFAULT_DEVICE_SETTINGS;

export class StudiedUSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: StudiedUPlugin,
  ) {
    super(app, plugin);
  }

  override display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName(tr("Open on startup"))
      .setDesc(tr("Open Studied.u in a tab when Obsidian starts."))
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.openOnStartup).onChange(async (value) => {
          this.plugin.settings.openOnStartup = value;
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName(tr("Icon folder"))
      .setDesc(tr("Vault folder with the Fluent Emoji 3D PNGs (e.g. fire_3d.png). Reopen the view after changing it."))
      .addText((text) =>
        text
          .setPlaceholder(DEFAULT_SETTINGS.iconFolder)
          .setValue(this.plugin.settings.iconFolder)
          .onChange(async (value) => {
            this.plugin.settings.iconFolder = value.trim() || DEFAULT_SETTINGS.iconFolder;
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName(tr("Main device"))
      .setDesc(tr("Only the main device writes Studied.u IDs into your notes and the stats/topic files. Turn this on on one device only (usually the laptop)."))
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.isMainDevice).onChange(async (value) => {
          this.plugin.settings.isMainDevice = value;
          await this.plugin.saveSettings();
        }),
      );

    const folderSetting = new Setting(containerEl)
      .setName(tr("Data folder"))
      .setDesc(tr("Synced vault folder for Studied.u data. Must not start with \".\" or \"_\" (Remotely Save skips those)."));
    folderSetting.addText((text) =>
      text
        .setPlaceholder(DEFAULT_SETTINGS.dataFolder)
        .setValue(this.plugin.settings.dataFolder)
        .onChange(async (value) => {
          const v = validateDataFolder(value || DEFAULT_SETTINGS.dataFolder);
          folderSetting.setDesc(v.ok ? tr("Synced vault folder for Studied.u data. Must not start with \".\" or \"_\".") : v.error);
          if (!v.ok) return;
          this.plugin.settings.dataFolder = v.path;
          await this.plugin.saveSettings();
        }),
    );

    new Setting(containerEl)
      .setName(tr("Developer mode"))
      .setDesc(tr("Adds the \"Dev: …\" spike commands. Reload the plugin after changing it."))
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.devMode).onChange(async (value) => {
          this.plugin.settings.devMode = value;
          await this.plugin.saveSettings();
        }),
      );

    if (this.plugin.settings.devMode)
      new Setting(containerEl)
        .setName("Debug: pretend today is")
        .setDesc("YYYY-MM-DD. The log, the Daily planner, streak and mastery act as if it were that day (same time of day). Events logged meanwhile keep that date. Empty = real date.")
        .addText((text) =>
          text
            .setPlaceholder("2026-10-26")
            .setValue(this.plugin.settings.debugToday)
            .onChange(async (value) => {
              const v = value.trim();
              if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
              this.plugin.settings.debugToday = v;
              await this.plugin.saveSettings();
            }),
        );

    if (this.plugin.settings.devMode)
      new Setting(containerEl)
        .setName("Debug: AI proxy URL")
        .setDesc("http://127.0.0.1:<port> of scripts/ai-proxy.mjs (via adb reverse). AI requests go there, without keys on this device. Ignored outside developer mode. Empty = real API.")
        .addText((text) =>
          text
            .setPlaceholder("http://127.0.0.1:8787")
            .setValue(this.plugin.settings.aiProxyUrl)
            .onChange(async (value) => {
              this.plugin.settings.aiProxyUrl = value.trim();
              await this.plugin.saveSettings();
            }),
        );
  }
}
