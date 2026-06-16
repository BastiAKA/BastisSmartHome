import { Component, effect, inject, signal } from '@angular/core';
import { ControlService } from '../control.service';
import { DevicesStore } from '../devices-store';
import { BackendSetting } from '../models';

/**
 * The Settings view: per-backend runtime config (the backend's app_settings — one string value per
 * key). Lists each backend's settings with their descriptions, lets you edit any value in place, and
 * add a new key. Admin passthrough — the BFF forwards to the owning backend's /api/settings; the keys
 * are backend-specific (e.g. AwoX's ble.* tuning), so nothing here is interpreted by the BFF.
 */
@Component({
  selector: 'app-settings',
  imports: [],
  templateUrl: './settings.html',
})
export class Settings {
  private readonly control = inject(ControlService);
  readonly store = inject(DevicesStore);

  /** Loaded settings per backend id. */
  readonly byBackend = signal<Record<string, BackendSetting[]>>({});
  readonly loading = signal<Record<string, boolean>>({});
  readonly loadError = signal<Record<string, string>>({});

  /** Pending in-place edits, keyed "backendId|key" → the unsaved value. */
  readonly edits = signal<Record<string, string>>({});
  /** The "backendId|key" currently saving / just saved (for button feedback). */
  readonly savingKey = signal<string | null>(null);
  readonly savedKey = signal<string | null>(null);

  /** New-key form, per backend id. */
  readonly newKey = signal<Record<string, string>>({});
  readonly newValue = signal<Record<string, string>>({});

  /** Backends we've already kicked off a load for (avoid re-fetching as the signal re-fires). */
  private readonly requested = new Set<string>();

  constructor() {
    effect(() => {
      for (const b of this.store.backends()) {
        if (b.reachable && !this.requested.has(b.id)) {
          this.requested.add(b.id);
          this.load(b.id);
        }
      }
    });
  }

  load(id: string): void {
    this.loading.update((s) => ({ ...s, [id]: true }));
    this.loadError.update((s) => {
      const { [id]: _drop, ...rest } = s;
      return rest;
    });
    this.control.settings(id).subscribe({
      next: (rows) => {
        const sorted = [...rows].sort((a, b) => a.key.localeCompare(b.key));
        this.byBackend.update((s) => ({ ...s, [id]: sorted }));
        this.loading.update((s) => ({ ...s, [id]: false }));
      },
      error: () => {
        this.loadError.update((s) => ({ ...s, [id]: 'Einstellungen konnten nicht geladen werden.' }));
        this.loading.update((s) => ({ ...s, [id]: false }));
      },
    });
  }

  reload(id: string): void {
    this.requested.add(id);
    this.load(id);
  }

  // ---- editing ----
  private editKey(backendId: string, key: string): string {
    return `${backendId}|${key}`;
  }

  /** The value to show: the pending edit if any, else the persisted value. */
  valueOf(backendId: string, s: BackendSetting): string {
    const ek = this.editKey(backendId, s.key);
    return ek in this.edits() ? this.edits()[ek] : s.value;
  }

  isDirty(backendId: string, s: BackendSetting): boolean {
    const ek = this.editKey(backendId, s.key);
    return ek in this.edits() && this.edits()[ek] !== s.value;
  }

  onEdit(backendId: string, key: string, value: string): void {
    this.edits.update((e) => ({ ...e, [this.editKey(backendId, key)]: value }));
  }

  /** A value that reads as a boolean gets a true/false dropdown instead of a free text field. */
  isBool(value: string): boolean {
    const v = value.trim().toLowerCase();
    return v === 'true' || v === 'false';
  }

  save(backendId: string, s: BackendSetting): void {
    const ek = this.editKey(backendId, s.key);
    const value = this.edits()[ek];
    if (value === undefined || value === s.value) return;
    this.savingKey.set(ek);
    this.control.setSetting(backendId, s.key, value, s.description).subscribe({
      next: (updated) => {
        this.byBackend.update((map) => ({
          ...map,
          [backendId]: (map[backendId] ?? []).map((x) =>
            x.key === s.key ? { ...x, value, updatedUtc: updated.updatedUtc } : x,
          ),
        }));
        this.edits.update((e) => {
          const { [ek]: _drop, ...rest } = e;
          return rest;
        });
        this.savingKey.set(null);
        this.savedKey.set(ek);
        setTimeout(() => this.savedKey.update((k) => (k === ek ? null : k)), 2000);
      },
      error: () => {
        this.savingKey.set(null);
        this.loadError.update((s2) => ({ ...s2, [backendId]: `„${s.key}" konnte nicht gespeichert werden.` }));
      },
    });
  }

  isSaving(backendId: string, key: string): boolean {
    return this.savingKey() === this.editKey(backendId, key);
  }
  justSaved(backendId: string, key: string): boolean {
    return this.savedKey() === this.editKey(backendId, key);
  }

  // ---- add a new key ----
  setNewKey(backendId: string, v: string): void {
    this.newKey.update((m) => ({ ...m, [backendId]: v }));
  }
  setNewValue(backendId: string, v: string): void {
    this.newValue.update((m) => ({ ...m, [backendId]: v }));
  }

  addSetting(backendId: string): void {
    const key = (this.newKey()[backendId] ?? '').trim();
    if (!key) return;
    const value = this.newValue()[backendId] ?? '';
    this.savingKey.set(this.editKey(backendId, key));
    this.control.setSetting(backendId, key, value, null).subscribe({
      next: () => {
        this.newKey.update((m) => ({ ...m, [backendId]: '' }));
        this.newValue.update((m) => ({ ...m, [backendId]: '' }));
        this.savingKey.set(null);
        this.reload(backendId);
      },
      error: () => {
        this.savingKey.set(null);
        this.loadError.update((s) => ({ ...s, [backendId]: `„${key}" konnte nicht angelegt werden.` }));
      },
    });
  }

  str(e: Event): string {
    return (e.target as HTMLInputElement | HTMLSelectElement).value;
  }
}
