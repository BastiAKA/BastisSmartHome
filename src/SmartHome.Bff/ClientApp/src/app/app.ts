import { Component, computed, inject, signal } from '@angular/core';
import { ControlService } from './control.service';
import { BackendStatus, Device, Rgb, has, isControllable } from './models';

interface RoomGroup {
  room: string;
  devices: Device[];
}

@Component({
  selector: 'app-root',
  imports: [],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  private readonly control = inject(ControlService);

  readonly devices = signal<Device[]>([]);
  readonly backends = signal<BackendStatus[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  /** Optimistic on/off per device id (backends are fire-and-forget; they don't report live state). */
  readonly powerState = signal<Record<string, boolean>>({});

  readonly rooms = computed<RoomGroup[]>(() => {
    const map = new Map<string, Device[]>();
    for (const d of this.devices()) {
      const room = d.room?.trim() || 'Ohne Raum';
      if (!map.has(room)) map.set(room, []);
      map.get(room)!.push(d);
    }
    return [...map.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], 'de'))
      .map(([room, devices]) => ({
        room,
        devices: devices.sort((a, b) => a.name.localeCompare(b.name, 'de')),
      }));
  });

  constructor() {
    this.refresh();
  }

  refresh(): void {
    this.loading.set(true);
    this.error.set(null);
    this.control.backends().subscribe({
      next: (b) => this.backends.set(b),
      error: () => {},
    });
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

  // ---- capability helpers (used by the template) ----
  has = has;
  isControllable = isControllable;

  isOn(d: Device): boolean | undefined {
    const o = this.powerState()[d.id];
    return o !== undefined ? o : (d.state?.on ?? undefined);
  }

  // ---- control handlers ----
  power(d: Device, on: boolean): void {
    this.powerState.update((s) => ({ ...s, [d.id]: on }));
    this.control.power(d.id, on).subscribe({ error: () => this.flagError(d) });
  }

  brightness(d: Device, percent: number): void {
    this.control.brightness(d.id, percent).subscribe({ error: () => this.flagError(d) });
  }

  colorTemp(d: Device, mireds: number): void {
    this.control.colorTemp(d.id, mireds).subscribe({ error: () => this.flagError(d) });
  }

  color(d: Device, hex: string): void {
    this.control.color(d.id, this.hexToRgb(hex)).subscribe({ error: () => this.flagError(d) });
  }

  private flagError(d: Device): void {
    this.error.set(`Befehl an „${d.name}" fehlgeschlagen.`);
  }

  private hexToRgb(hex: string): Rgb {
    const n = parseInt(hex.replace('#', ''), 16);
    return { r: (n >> 16) & 0xff, g: (n >> 8) & 0xff, b: n & 0xff };
  }

  // Reads values from an <input> event (avoids pulling in FormsModule).
  num(e: Event): number {
    return Number((e.target as HTMLInputElement).value);
  }
  str(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }
}
