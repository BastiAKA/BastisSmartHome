// Mirrors the BFF's aggregated contract shape (SmartHome.Contracts control-api).

export type Capability = 'power' | 'dim' | 'color' | 'colorTemp';

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface DeviceState {
  on?: boolean | null;
  brightness?: number | null;
  color?: Rgb | null;
  colorTemp?: number | null;
}

export interface Device {
  id: string; // "{backend}:{localId}"
  name: string;
  room?: string | null;
  type?: string | null;
  capabilities: Capability[];
  reachable?: boolean | null;
  state?: DeviceState | null;
  backend: string;
  backendName: string;
}

export interface BackendStatus {
  id: string;
  name: string;
  vendor?: string | null;
  reachable: boolean;
  deviceCount: number;
  error?: string | null;
}

export function has(device: Device, cap: Capability): boolean {
  return device.capabilities?.includes(cap) ?? false;
}

/** A device with no capabilities is read-only (remote / switch input). */
export function isControllable(device: Device): boolean {
  return (device.capabilities?.length ?? 0) > 0;
}
