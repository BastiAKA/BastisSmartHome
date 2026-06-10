import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { DevicesStore } from '../devices-store';
import { Device, RoomGroup, deviceCategory, groupByRoom, has, isControllable, rgbToHex } from '../models';

/** One domain view (e.g. Beleuchtung): the category's devices, grouped into room tabs. The
 *  `category` input is bound from the route param /d/:category via withComponentInputBinding(). */
@Component({
  selector: 'app-domain',
  imports: [],
  templateUrl: './domain.html',
})
export class Domain {
  readonly store = inject(DevicesStore);
  readonly category = input<string>('light');
  readonly selectedRoom = signal<string | null>(null);

  constructor() {
    // Switching domain resets the room tab back to "Alle".
    effect(() => {
      this.category();
      this.selectedRoom.set(null);
    });
  }

  readonly devicesInCategory = computed<Device[]>(() =>
    this.store.devices().filter((d) => deviceCategory(d) === this.category()),
  );

  readonly rooms = computed<RoomGroup[]>(() => groupByRoom(this.devicesInCategory()));
  readonly roomNames = computed(() => this.rooms().map((r) => r.room));

  readonly visibleRooms = computed<RoomGroup[]>(() => {
    const sel = this.selectedRoom();
    if (sel === null) return this.rooms();
    const match = this.rooms().filter((r) => r.room === sel);
    return match.length ? match : this.rooms();
  });

  selectRoom(room: string | null): void {
    this.selectedRoom.set(room);
  }

  // capability helpers for the template
  has = has;
  isControllable = isControllable;
  rgbToHex = rgbToHex;

  num(e: Event): number {
    return Number((e.target as HTMLInputElement).value);
  }
  str(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }
}
