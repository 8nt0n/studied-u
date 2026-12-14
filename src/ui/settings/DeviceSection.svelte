<!-- Settings › Device & data: main device, data folder, developer mode (per device, data.json). -->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { untrack } from "svelte";
  import { getServices } from "../services";
  import ActionButton from "../shared/ActionButton.svelte";
  import type { SettingsVM } from "../vm/settings";
  import Row from "./Row.svelte";
  import TextInput from "./TextInput.svelte";
  import Toggle from "./Toggle.svelte";

  let { vm, onvm }: { vm: SettingsVM; onvm: (vm: SettingsVM) => void } = $props();
  const { settings } = getServices();

  let folder = $state(untrack(() => vm.device.dataFolder));
  let folderError = $state<string | null>(null);

  async function set(patch: Parameters<typeof settings.setDevice>[0]) {
    const r = await settings.setDevice(patch);
    if (patch.dataFolder !== undefined) folderError = r.error;
    onvm(r.vm);
  }
</script>

<Row label={tr("Main device")} desc={tr("Only the main device writes Studied.u IDs into your notes, accepts proposals and runs extraction. Turn this on on one device only (usually the laptop).")}>
  <Toggle on={vm.device.isMainDevice} label={tr("Main device")} onchange={(on) => set({ isMainDevice: on })} />
</Row>
<Row label={tr("Data folder")} desc={folderError ?? tr("Synced vault folder for Studied.u data. Must not start with \".\" or \"_\" (Remotely Save skips those).")}>
  <TextInput bind:value={folder} label={tr("Data folder")} width={260} onsubmit={() => set({ dataFolder: folder })} />
  <ActionButton disabled={folder === vm.device.dataFolder} onclick={() => set({ dataFolder: folder })}>{tr("Save")}</ActionButton>
</Row>
<Row label={tr("Developer mode")} desc={tr("Adds the “Dev: …” commands. Reload the plugin after changing it.")}>
  <Toggle on={vm.device.devMode} label={tr("Developer mode")} onchange={(on) => set({ devMode: on })} />
</Row>
<Row label={tr("This device")} desc={tr("Device ID {deviceId} (names this device's log folder).", { deviceId: vm.device.deviceId })} />
