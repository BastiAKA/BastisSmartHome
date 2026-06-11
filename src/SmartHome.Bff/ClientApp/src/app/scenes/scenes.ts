import { Component, computed, inject, signal } from '@angular/core';
import { DevicesStore } from '../devices-store';
import { ScenesStore } from '../scenes-store';
import { Device, DeviceState, Rgb, Scene, has, isControllable, rgbToHex } from '../models';

/**
 * The Scenes view. List scenes (apply / edit / delete), or build one: name it, add controllable
 * devices, and pick each device's DESIRED state (these inputs edit a local draft — nothing is sent to
 * the lamps until the scene is applied). Saving posts the draft to the BFF, which splits it per backend.
 */
@Component({
  selector: 'app-scenes',
  imports: [],
  templateUrl: './scenes.html',
})
export class Scenes {
  readonly store = inject(ScenesStore);
  readonly devices = inject(DevicesStore);

  /** The draft being created/edited; null = list mode. */
  readonly draft = signal<Scene | null>(null);
  /** When editing an existing scene, its original name (so a rename can replace the old one). */
  readonly editingOriginalName = signal<string | null>(null);

  /** Controllable devices not yet in the draft, offered in the "add device" picker. */
  readonly addable = computed<Device[]>(() => {
    const inDraft = new Set(this.draft()?.items.map((i) => i.deviceId) ?? []);
    return this.devices.devices().filter((d) => isControllable(d) && !inDraft.has(d.id));
  });

  // ---- list actions ----
  newScene(): void {
    this.editingOriginalName.set(null);
    this.draft.set({ name: '', items: [] });
  }
  edit(scene: Scene): void {
    this.editingOriginalName.set(scene.name);
    this.draft.set(structuredClone(scene));
  }
  cancel(): void {
    this.draft.set(null);
  }
  save(): void {
    const d = this.draft();
    if (!d || !d.name.trim()) return;
    const scene: Scene = { name: d.name.trim(), items: d.items };
    const original = this.editingOriginalName();
    // A rename means the old-named scene must go away (its slices live under the old name).
    if (original && original !== scene.name) this.store.remove(original);
    this.store.save(scene, () => this.draft.set(null));
  }

  // ---- draft editing ----
  setName(name: string): void {
    this.draft.update((d) => (d ? { ...d, name } : d));
  }
  addDevice(device: Device): void {
    const init: DeviceState = {
      on: device.state?.on ?? true,
      brightness: device.state?.brightness ?? null,
      colorBrightness: device.state?.colorBrightness ?? null,
      color: device.state?.color ?? null,
      colorTemp: device.state?.colorTemp ?? null,
    };
    this.draft.update((d) => (d ? { ...d, items: [...d.items, { deviceId: device.id, desiredState: init }] } : d));
  }
  removeItem(deviceId: string): void {
    this.draft.update((d) => (d ? { ...d, items: d.items.filter((i) => i.deviceId !== deviceId) } : d));
  }

  /** Add-device <select> handler: add the picked device and reset the dropdown. */
  addPicked(e: Event): void {
    const sel = e.target as HTMLSelectElement;
    const device = this.deviceOf(sel.value);
    if (device) this.addDevice(device);
    sel.value = '';
  }

  setOn(id: string, on: boolean): void {
    this.patch(id, { on });
  }
  setBrightness(id: string, brightness: number): void {
    this.patch(id, { brightness });
  }
  setColorBrightness(id: string, colorBrightness: number): void {
    this.patch(id, { colorBrightness });
  }
  setColorTemp(id: string, colorTemp: number): void {
    this.patch(id, { colorTemp });
  }
  setColor(id: string, hex: string): void {
    this.patch(id, { color: this.hexToRgb(hex) });
  }

  private patch(deviceId: string, patch: Partial<DeviceState>): void {
    this.draft.update((d) =>
      d
        ? {
            ...d,
            items: d.items.map((i) =>
              i.deviceId === deviceId ? { ...i, desiredState: { ...i.desiredState, ...patch } } : i,
            ),
          }
        : d,
    );
  }

  /** Resolves a device by its namespaced id (to read its name + capabilities in the editor). */
  deviceOf(id: string): Device | undefined {
    return this.devices.devices().find((d) => d.id === id);
  }

  has = has;
  rgbToHex = rgbToHex;
  num(e: Event): number {
    return Number((e.target as HTMLInputElement).value);
  }
  str(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  private hexToRgb(hex: string): Rgb {
    const n = parseInt(hex.replace('#', ''), 16);
    return { r: (n >> 16) & 0xff, g: (n >> 8) & 0xff, b: n & 0xff };
  }
}
