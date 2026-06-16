import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { ControlService } from './control.service';
import { LiveStatusService } from './live-status.service';
import { BackendStatus, Device, DeviceState, categoryLabel, channelMatches, deviceCategory, hexToRgb } from './models';

/** A command shown optimistically and held until the lamp confirms it (or the timeout elapses). */
interface Pending {
  /** The channels the user just set, with their commanded values (the "expected" advert state). */
  expected: DeviceState;
  /** Epoch ms when this pending state must be abandoned regardless of confirmation. */
  until: number;
}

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
  /**
   * In-flight commands per device id. While a device is pending, its just-set controls show the
   * commanded value (not whatever the lamp last advertised) and the card gets a "waiting" border;
   * a live push only wins for a channel once it confirms (tolerance match) or the 30s hold elapses.
   */
  readonly pending = signal<Record<string, Pending>>({});
  private readonly pendTimers: Record<string, ReturnType<typeof setTimeout>> = {};
  private static readonly PENDING_MS = 30_000;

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

  /**
   * Merges a live SignalR push into the matching device. While the device has pending channels, those
   * channels keep their optimistic (commanded) value — a push for them is ignored until it confirms
   * (tolerance match), at which point the channel clears; the rest of the push is merged as usual.
   */
  applyLiveState(deviceId: string, state: DeviceState): void {
    const pend = this.pending()[deviceId];

    if (!pend) {
      this.devices.update((list) =>
        list.map((d) => (d.id === deviceId ? { ...d, state: { ...d.state, ...state } } : d)),
      );
      return;
    }

    // Confirm the expected channels the push now matches; the rest stay pending (optimistic).
    const stillExpected: DeviceState = {};
    for (const key of Object.keys(pend.expected) as (keyof DeviceState)[]) {
      const expected = pend.expected[key];
      if (!channelMatches(key, expected, state[key])) (stillExpected as Record<string, unknown>)[key] = expected;
    }

    this.devices.update((list) =>
      list.map((d) => {
        if (d.id !== deviceId) return d;
        const merged: Record<string, unknown> = { ...d.state };
        for (const key of Object.keys(state) as (keyof DeviceState)[]) {
          if (!(key in stillExpected)) merged[key] = state[key];
        }
        return { ...d, state: merged as DeviceState };
      }),
    );

    if (Object.keys(stillExpected).length === 0) this.clearPending(deviceId);
    else this.pending.update((p) => ({ ...p, [deviceId]: { ...pend, expected: stillExpected } }));
  }

  toggleEdit(): void {
    this.editMode.update((v) => !v);
  }

  isOn(d: Device): boolean | undefined {
    return d.state?.on ?? undefined;
  }

  /** True while a command for this device is awaiting confirmation — drives the "waiting" card border. */
  isPending(d: Device): boolean {
    return d.id in this.pending();
  }

  power(d: Device, on: boolean): void {
    this.expect(d, { on });
    this.control.power(d.id, on).subscribe({ error: () => this.onCmdError(d) });
  }

  brightness(d: Device, percent: number): void {
    this.expect(d, { brightness: percent });
    this.control.brightness(d.id, percent).subscribe({ error: () => this.onCmdError(d) });
  }

  colorBrightness(d: Device, percent: number): void {
    this.expect(d, { colorBrightness: percent });
    this.control.colorBrightness(d.id, percent).subscribe({ error: () => this.onCmdError(d) });
  }

  colorTemp(d: Device, mireds: number): void {
    this.expect(d, { colorTemp: mireds });
    this.control.colorTemp(d.id, mireds).subscribe({ error: () => this.onCmdError(d) });
  }

  color(d: Device, hex: string): void {
    const rgb = hexToRgb(hex);
    this.expect(d, { color: rgb });
    this.control.color(d.id, rgb).subscribe({ error: () => this.onCmdError(d) });
  }

  /**
   * Shows the commanded value immediately and holds it pending until the lamp confirms (or 30s elapse),
   * so a mid-change SignalR push can't snap the control back. New channels merge into an existing
   * pending set and re-arm the hold (a colour-then-dim burst keeps both pending).
   */
  private expect(d: Device, patch: Partial<DeviceState>): void {
    this.devices.update((list) =>
      list.map((x) => (x.id === d.id ? { ...x, state: { ...x.state, ...patch } } : x)),
    );
    this.pending.update((p) => ({
      ...p,
      [d.id]: { expected: { ...(p[d.id]?.expected ?? {}), ...patch }, until: Date.now() + DevicesStore.PENDING_MS },
    }));
    clearTimeout(this.pendTimers[d.id]);
    this.pendTimers[d.id] = setTimeout(() => this.clearPending(d.id), DevicesStore.PENDING_MS);
  }

  private clearPending(id: string): void {
    clearTimeout(this.pendTimers[id]);
    delete this.pendTimers[id];
    this.pending.update((p) => {
      if (!(id in p)) return p;
      const { [id]: _drop, ...rest } = p;
      return rest;
    });
  }

  private onCmdError(d: Device): void {
    this.clearPending(d.id);
    this.flagError(d);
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
}
