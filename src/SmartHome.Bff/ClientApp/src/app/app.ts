import { Component, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { DevicesStore } from './devices-store';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  readonly store = inject(DevicesStore);

  /** Mobile side-menu open state (ignored on desktop, where the menu is always shown). */
  readonly menuOpen = signal(false);

  /** Top-level navigation entries. (A Dashboard can slot in as the first entry later.) */
  readonly nav = [
    { path: '/devices', label: 'Geräte', icon: '💡' },
    { path: '/rooms', label: 'Räume', icon: '🏠' },
    { path: '/scenes', label: 'Szenen', icon: '🎬' },
    { path: '/settings', label: 'Einstellungen', icon: '⚙️' },
  ];

  toggleMenu(): void {
    this.menuOpen.update((v) => !v);
  }
  closeMenu(): void {
    this.menuOpen.set(false);
  }
}
