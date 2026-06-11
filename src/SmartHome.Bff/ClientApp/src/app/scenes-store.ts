import { Injectable, inject, signal } from '@angular/core';
import { ControlService } from './control.service';
import { Scene, SceneApplyResult } from './models';

/** Loads + mutates the federated scene list (the BFF correlates per-backend slices by name). */
@Injectable({ providedIn: 'root' })
export class ScenesStore {
  private readonly control = inject(ControlService);

  readonly scenes = signal<Scene[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  /** Name of the scene currently being applied, for the spinner; null = none. */
  readonly applying = signal<string | null>(null);
  readonly lastApply = signal<SceneApplyResult | null>(null);

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.control.scenes().subscribe({
      next: (s) => {
        this.scenes.set(s);
        this.loading.set(false);
      },
      error: () => {
        this.error.set('Szenen konnten nicht geladen werden.');
        this.loading.set(false);
      },
    });
  }

  save(scene: Scene, done: () => void): void {
    this.control.saveScene(scene).subscribe({
      next: () => {
        this.load();
        done();
      },
      error: () => this.error.set(`Szene „${scene.name}" konnte nicht gespeichert werden.`),
    });
  }

  remove(name: string): void {
    this.control.deleteScene(name).subscribe({
      next: () => this.load(),
      error: () => this.error.set(`Szene „${name}" konnte nicht gelöscht werden.`),
    });
  }

  apply(name: string): void {
    this.applying.set(name);
    this.lastApply.set(null);
    this.control.applyScene(name).subscribe({
      next: (r) => {
        this.applying.set(null);
        this.lastApply.set(r);
      },
      error: () => {
        this.applying.set(null);
        this.error.set(`Szene „${name}" konnte nicht angewandt werden.`);
      },
    });
  }
}
