// Mirrors the BFF's aggregated contract shape (SmartHome.Contracts control-api).

export type Capability = 'power' | 'dim' | 'colorBrightness' | 'color' | 'colorTemp';

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface DeviceState {
  on?: boolean | null;
  brightness?: number | null;
  colorBrightness?: number | null;
  color?: Rgb | null;
  colorTemp?: number | null;
}

/** "#rrggbb" from an Rgb, or undefined. */
export function rgbToHex(c?: Rgb | null): string | undefined {
  if (!c) return undefined;
  const h = (n: number) => n.toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

export interface Device {
  id: string; // "{backend}:{localId}"
  name: string;
  category?: string | null;
  room?: string | null;
  type?: string | null;
  capabilities: Capability[];
  reachable?: boolean | null;
  state?: DeviceState | null;
  backend: string;
  backendName: string;
}

export interface RoomGroup {
  room: string;
  devices: Device[];
}

/** Top-level domain of a device; absent ⇒ "light". */
export function deviceCategory(d: Device): string {
  return d.category?.trim() || 'light';
}

const CATEGORY_LABELS: Record<string, string> = {
  light: 'Beleuchtung',
  climate: 'Klima',
  switch: 'Schalter',
  remote: 'Fernbedienungen',
  sensor: 'Sensoren',
  other: 'Sonstiges',
};

export function categoryLabel(cat: string): string {
  return CATEGORY_LABELS[cat] ?? cat;
}

/** Groups devices by room (null/empty ⇒ "Ohne Raum"), rooms and devices sorted alphabetically. */
export function groupByRoom(devices: Device[]): RoomGroup[] {
  const map = new Map<string, Device[]>();
  for (const d of devices) {
    const room = d.room?.trim() || 'Ohne Raum';
    if (!map.has(room)) map.set(room, []);
    map.get(room)!.push(d);
  }
  return [...map.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], 'de'))
    .map(([room, ds]) => ({ room, devices: ds.sort((a, b) => a.name.localeCompare(b.name, 'de')) }));
}

export interface BackendStatus {
  id: string;
  name: string;
  vendor?: string | null;
  reachable: boolean;
  deviceCount: number;
  error?: string | null;
}

/** A scene as the BFF exposes it: a name + per-device desired state (device ids namespaced). */
export interface SceneItem {
  deviceId: string;
  desiredState: DeviceState;
}
export interface Scene {
  name: string;
  items: SceneItem[];
}

/** Per-lamp result of applying a scene. */
export interface SceneApplyItem {
  deviceId: string;
  name: string;
  ok: boolean;
  error?: string | null;
}
export interface SceneApplyResult {
  name: string;
  items: SceneApplyItem[];
}

export function has(device: Device, cap: Capability): boolean {
  return device.capabilities?.includes(cap) ?? false;
}

/** A device with no capabilities is read-only (remote / switch input). */
export function isControllable(device: Device): boolean {
  return (device.capabilities?.length ?? 0) > 0;
}
