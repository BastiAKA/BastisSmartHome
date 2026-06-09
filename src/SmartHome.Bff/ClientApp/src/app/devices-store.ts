import { Injectable, computed, inject, signal } from '@angular/core';
import { ControlService } from './control.service';
import { BackendStatus, Device, Rgb, categoryLabel, deviceCategory } from './models';

/** App-wide device state + control/edit actions. Shared by the shell and every domain view. */
@Injectable({ providedIn: 'root' })
export class DevicesStore {
  private readonly control = inject(ControlService);

  readonly devices = signal<Device[]>([]);
  readonly backends = signal<BackendStatus[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  /** Edit/config mode (the ⚙ gear): cards show editable metadata instead of controls. */
  readonly editMode = signal(false);
  readonly saving = signal<string | null>(null);
  /** Optimistic on/off per device id (backends are fire-and-forget; no live state). */
  readonly powerState = signal<Record<string, boolean>>({});

  /** Distinct domains present, with labels, for the top-level nav. "light" first. */
  readonly categories = computed(() => {
    const order = ['light', 'climate', 'switch', 'remote', 'sensor', 'other'];
    const rank = (c: string) => (order.indexOf(c) < 0 ? order.length : order.indexOf(c));
    return [...new Set(this.devices().map(deviceCategory))]
      .sort((a, b) => rank(a) - rank(b))
      .map((id) => ({ id, label: categoryLabel(id) }));
  });

  constructor() {
    this.refresh();
  }

  refresh(): void {
    this.loading.set(true);
    this.error.set(null);
    this.control.backends().subscribe({ next: (b) => this.backends.set(b), error: () => {} });
    this.control.devices().subscribe({
      next: (d) => {
        this.devices.set(d);
        this.loading.set(false);
      },
      error: () => {
        this.error.set('Konnte Geräte nicht laden — läuft der BFF / die Backends?');
        this.loading.set(false);
      },
    });
  }

  toggleEdit(): void {
    this.editMode.update((v) => !v);
  }

  isOn(d: Device): boolean | undefined {
    const o = this.powerState()[d.id];
    return o !== undefined ? o : (d.state?.on ?? undefined);
  }

  power(d: Device, on: boolean): void {
    this.powerState.update((s) => ({ ...s, [d.id]: on }));
    this.control.power(d.id, on).subscribe({ error: () => this.flagError(d) });
  }

  brightness(d: Device, percent: number): void {
    this.control.brightness(d.id, percent).subscribe({ error: () => this.flagError(d) });
  }

  colorBrightness(d: Device, percent: number): void {
    this.control.colorBrightness(d.id, percent).subscribe({ error: () => this.flagError(d) });
  }

  colorTemp(d: Device, mireds: number): void {
    this.control.colorTemp(d.id, mireds).subscribe({ error: () => this.flagError(d) });
  }

  color(d: Device, hex: string): void {
    this.control.color(d.id, this.hexToRgb(hex)).subscribe({ error: () => this.flagError(d) });
  }

  /** Persists metadata, then reloads so derived fields (capabilities, category) refresh. */
  saveMeta(d: Device, name: string, room: string, deviceType: string, separateWhiteColor: boolean): void {
    this.saving.set(d.id);
    this.control
      .updateMeta(d.id, { name: name.trim() || d.name, room: room.trim(), deviceType: deviceType.trim(), separateWhiteColor })
      .subscribe({
        next: () => {
          this.saving.set(null);
          this.refresh();
        },
        error: () => {
          this.saving.set(null);
          this.flagError(d);
        },
      });
  }

  private flagError(d: Device): void {
    this.error.set(`Befehl an „${d.name}" fehlgeschlagen.`);
  }

  private hexToRgb(hex: string): Rgb {
    const n = parseInt(hex.replace('#', ''), 16);
    return { r: (n >> 16) & 0xff, g: (n >> 8) & 0xff, b: n & 0xff };
  }
}
