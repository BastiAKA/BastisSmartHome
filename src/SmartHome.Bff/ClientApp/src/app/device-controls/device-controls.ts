import { Component, inject, input } from '@angular/core';
import { ColorWheel } from '../color-wheel/color-wheel';
import { DevicesStore } from '../devices-store';
import { Device, has, isControllable, swatchColor } from '../models';

/**
 * The live control widgets for one device (power / brightness / colour-temp / colour-brightness /
 * colour), rendered from its capabilities. Reused by the Devices, Rooms and Scenes views — the single
 * place that knows how a device is driven. Actions go through the shared DevicesStore.
 */
@Component({
  selector: 'app-device-controls',
  imports: [ColorWheel],
  templateUrl: './device-controls.html',
})
export class DeviceControls {
  readonly store = inject(DevicesStore);
  readonly device = input.required<Device>();

  has = has;
  isControllable = isControllable;
  swatchColor = swatchColor;

  num(e: Event): number {
    return Number((e.target as HTMLInputElement).value);
  }
  str(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }
}
