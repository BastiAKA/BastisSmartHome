import { Component, computed, inject, signal } from '@angular/core';
import { ColorWheel } from '../color-wheel/color-wheel';
import { DevicesStore } from '../devices-store';
import { DeviceControls } from '../device-controls/device-controls';
import { Device, RoomGroup, groupByRoom, has, isControllable } from '../models';

/**
 * The Rooms view: rooms as expandable cards. Open a room to get room-wide master controls (all on/off
 * + a master brightness and colour that fan out to every controllable lamp in the room) and the list
 * of its devices. Open a device to reveal just that one lamp's controls (card-in-card nesting).
 */
@Component({
  selector: 'app-rooms',
  imports: [DeviceControls, ColorWheel],
  templateUrl: './rooms.html',
})
export class Rooms {
  readonly store = inject(DevicesStore);

  readonly rooms = computed<RoomGroup[]>(() => groupByRoom(this.store.devices()));

  readonly openRoom = signal<string | null>(null);
  readonly openDevice = signal<string | null>(null);

  toggleRoom(room: string): void {
    this.openRoom.update((r) => (r === room ? null : room));
    this.openDevice.set(null);
  }
  toggleDevice(id: string): void {
    this.openDevice.update((d) => (d === id ? null : id));
  }

  // ---- room-wide master controls: fan a single action out to every matching lamp ----
  allPower(devs: Device[], on: boolean): void {
    for (const d of devs) if (isControllable(d) && has(d, 'power')) this.store.power(d, on);
  }
  masterBrightness(devs: Device[], pct: number): void {
    for (const d of devs) if (has(d, 'dim')) this.store.brightness(d, pct);
  }
  masterColor(devs: Device[], hex: string): void {
    for (const d of devs) if (has(d, 'color')) this.store.color(d, hex);
  }

  anyControllable(devs: Device[]): boolean {
    return devs.some(isControllable);
  }
  anyDim(devs: Device[]): boolean {
    return devs.some((d) => has(d, 'dim'));
  }
  anyColor(devs: Device[]): boolean {
    return devs.some((d) => has(d, 'color'));
  }

  isControllable = isControllable;
  num(e: Event): number {
    return Number((e.target as HTMLInputElement).value);
  }
  str(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }
}
