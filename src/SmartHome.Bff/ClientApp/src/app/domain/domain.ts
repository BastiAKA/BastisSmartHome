import { Component, computed, inject, signal } from '@angular/core';
import { DevicesStore } from '../devices-store';
import { DeviceControls } from '../device-controls/device-controls';
import { Device, RoomGroup, categoryLabel, deviceCategory, groupByRoom, has, isControllable } from '../models';

/** The Devices view: the full device list grouped into room tabs, with a category filter on top
 *  (so more categories than light/switch/remote stay manageable). Editing metadata lives here too. */
@Component({
  selector: 'app-domain',
  imports: [DeviceControls],
  templateUrl: './domain.html',
})
export class Domain {
  readonly store = inject(DevicesStore);

  /** Category filter: null = all categories. */
  readonly categoryFilter = signal<string | null>(null);
  readonly selectedRoom = signal<string | null>(null);

  readonly categories = this.store.categories;

  readonly devicesInScope = computed<Device[]>(() => {
    const cat = this.categoryFilter();
    const all = this.store.devices();
    return cat === null ? all : all.filter((d) => deviceCategory(d) === cat);
  });

  readonly rooms = computed<RoomGroup[]>(() => groupByRoom(this.devicesInScope()));
  readonly roomNames = computed(() => this.rooms().map((r) => r.room));

  readonly visibleRooms = computed<RoomGroup[]>(() => {
    const sel = this.selectedRoom();
    if (sel === null) return this.rooms();
    const match = this.rooms().filter((r) => r.room === sel);
    return match.length ? match : this.rooms();
  });

  selectCategory(cat: string | null): void {
    this.categoryFilter.set(cat);
    this.selectedRoom.set(null);
  }
  selectRoom(room: string | null): void {
    this.selectedRoom.set(room);
  }

  categoryLabel = categoryLabel;
  has = has;
  isControllable = isControllable;
}
