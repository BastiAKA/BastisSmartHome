import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { ControlService } from './control.service';
import { LiveStatusService } from './live-status.service';
import { BackendStatus, Device, DeviceState, Rgb, categoryLabel, deviceCategory } from './models';

/** App-wide device state + control/edit actions. Shared by the shell and every domain view. */
@Injectable({ providedIn: 'root' })
export class DevicesStore {
  private readonly control = inject(ControlService);
  private readonly live = inject(LiveStatusService);

  /** Live SignalR connection state, for the header "live" indicator. */
  readonly liveConnected = this.live.connected;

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

  /** Auto-refresh interval in seconds; 0 = off. Persisted in localStorage. */
  readonly autoRefreshSec = signal<number>(Number(localStorage.getItem('autoRefreshSec') ?? '0'));
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor() {
    this.refresh();
    // Live status: push updates straight into the device list (no polling needed).
    this.live.start((deviceId, state) => this.applyLiveState(deviceId, state));
    effect(() => {
      const sec = this.autoRefreshSec();
      localStorage.setItem('autoRefreshSec', String(sec));
      if (this.timer) clearInterval(this.timer);
      this.timer = sec > 0 ? setInterval(() => this.refresh(), sec * 1000) : undefined;
    });
  }

  setAutoRefresh(sec: number): void {
    this.autoRefreshSec.set(sec);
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

  /** Merges a live SignalR push into the matching device and drops its optimistic power override. */
  applyLiveState(deviceId: string, state: DeviceState): void {
    let matched = false;
    this.devices.update((list) =>
      list.map((d) => {
        if (d.id !== deviceId) return d;
        matched = true;
        return { ...d, state: { ...d.state, ...state } };
      }),
    );
    if (!matched) return;
    // Real state arrived — let it win over any optimistic on/off we set locally.
    this.powerState.update((s) => {
      if (!(deviceId in s)) return s;
      const { [deviceId]: _drop, ...rest } = s;
      return rest;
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
    // The error renders as a floating toast (no layout shift); clear it after a few seconds so it
    // doesn't linger. A newer error simply replaces the text; the stale timer is harmless.
    setTimeout(() => this.error.set(null), 4000);
  }

  private hexToRgb(hex: string): Rgb {
    const n = parseInt(hex.replace('#', ''), 16);
    return { r: (n >> 16) & 0xff, g: (n >> 8) & 0xff, b: n & 0xff };
  }
}
