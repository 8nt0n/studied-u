<!-- Settings › Device & data: main device, data folder, developer mode (per device, data.json). -->
<script lang="ts">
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

<Row label="Main device" desc="Only the main device writes Studied.u IDs into your notes, accepts proposals and runs extraction. Turn this on on one device only (usually the laptop).">
  <Toggle on={vm.device.isMainDevice} label="Main device" onchange={(on) => set({ isMainDevice: on })} />
</Row>
<Row label="Data folder" desc={folderError ?? 'Synced vault folder for Studied.u data. Must not start with "." or "_" (Remotely Save skips those).'}>
  <TextInput bind:value={folder} label="Data folder" width={260} onsubmit={() => set({ dataFolder: folder })} />
  <ActionButton disabled={folder === vm.device.dataFolder} onclick={() => set({ dataFolder: folder })}>Save</ActionButton>
</Row>
<Row label="Developer mode" desc="Adds the “Studied.u dev: …” commands. Reload the plugin after changing it.">
  <Toggle on={vm.device.devMode} label="Developer mode" onchange={(on) => set({ devMode: on })} />
</Row>
<Row label="This device" desc="Device ID {vm.device.deviceId} (names this device's log folder)." />
