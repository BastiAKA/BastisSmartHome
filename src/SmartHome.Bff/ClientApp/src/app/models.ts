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
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

/** Rgb (0-255) from a "#rrggbb" string. */
export function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.replace('#', ''), 16);
  return { r: (n >> 16) & 0xff, g: (n >> 8) & 0xff, b: n & 0xff };
}

/** HSV (h 0-360, s/v 0-1) → Rgb (0-255). */
export function hsvToRgb(h: number, s: number, v: number): Rgb {
  h = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
}

/** Rgb (0-255) → HSV (h 0-360, s/v 0-1). */
export function rgbToHsv(c: Rgb): { h: number; s: number; v: number } {
  const r = c.r / 255, g = c.g / 255, b = c.b / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  if (h < 0) h += 360;
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

/**
 * The colour to SHOW for a lamp's current state. In white mode the lamp reports rgb 0,0,0 — but it's
 * emitting white light, not "no colour", so show white instead of black (the saturation-0 centre of the
 * colour wheel). A real (non-black) colour is shown as-is.
 */
export function swatchColor(d: Device): string {
  const c = d.state?.color;
  if (c && (c.r || c.g || c.b)) return rgbToHex(c)!;
  return '#ffffff';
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

/** A backend's runtime-tunable config entry (app_settings: one string value per key). */
export interface BackendSetting {
  key: string;
  value: string;
  description?: string | null;
  updatedUtc: string;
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

/**
 * Tolerant match of a live ("actual") channel value against a commanded ("expected") one. Lamps clamp
 * and round (brightness 50→48, colour rounding, white reported as rgb 0,0,0), so a pending command is
 * confirmed by a CLOSE advert, not an exact one. Returns false when the channel is absent this frame.
 */
export function channelMatches(key: keyof DeviceState, expected: unknown, actual: unknown): boolean {
  if (actual === null || actual === undefined) return false;
  switch (key) {
    case 'on':
      return actual === expected;
    case 'brightness':
    case 'colorBrightness':
      return Math.abs((actual as number) - (expected as number)) <= 6;
    case 'colorTemp':
      return Math.abs((actual as number) - (expected as number)) <= 25;
    case 'color':
      return colorClose(expected as Rgb, actual as Rgb);
    default:
      return false;
  }
}

/** Two colours are "the same" if both are effectively white (sat ~0) or their hues are within ~25°. */
export function colorClose(a: Rgb, b: Rgb): boolean {
  const x = rgbToHsv(a), y = rgbToHsv(b);
  const aWhite = x.s < 0.12, bWhite = y.s < 0.12;
  if (aWhite || bWhite) return aWhite === bWhite;
  let dh = Math.abs(x.h - y.h);
  if (dh > 180) dh = 360 - dh;
  return dh <= 25;
}

export function has(device: Device, cap: Capability): boolean {
  return device.capabilities?.includes(cap) ?? false;
}

/** A device with no capabilities is read-only (remote / switch input). */
export function isControllable(device: Device): boolean {
  return (device.capabilities?.length ?? 0) > 0;
}
