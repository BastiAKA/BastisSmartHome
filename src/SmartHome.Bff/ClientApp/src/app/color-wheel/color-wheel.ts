import { Component, computed, input, output, signal } from '@angular/core';
import { hexToRgb, hsvToRgb, rgbToHex, rgbToHsv } from '../models';

/**
 * HSV colour wheel: hue around the rim, saturation from the centre (white) outward to the edge (full).
 * Value/brightness is NOT set here — that's the separate brightness slider — so the rim is always full
 * value and the centre is pure RGB white (all colour LEDs, zero saturation; NOT the dedicated white
 * LEDs, which are the colour-temperature slider). The whiter, desaturated tints toward the centre are
 * therefore a secondary function, exactly as the hardware intends.
 *
 * The marker follows the pointer live while dragging; the colour is only EMITTED on release (like a
 * native colour input's "change"), so dragging never floods the backend with commands.
 */
@Component({
  selector: 'app-color-wheel',
  imports: [],
  templateUrl: './color-wheel.html',
  styleUrl: './color-wheel.css',
})
export class ColorWheel {
  readonly value = input<string | undefined>(); // current colour, "#rrggbb"
  readonly size = input<number>(168); // diameter in px
  readonly colorChange = output<string>(); // emitted "#rrggbb" on release

  /** Live hex while dragging; null when idle (then the marker reflects `value`). */
  private readonly dragHex = signal<string | null>(null);
  private dragging = false;

  /** The hex the marker currently represents. */
  readonly current = computed(() => this.dragHex() ?? this.value() ?? '#ffffff');

  /** Marker position (px from the wheel's top-left), from the current colour's hue + saturation. */
  readonly marker = computed(() => {
    const { h, s } = rgbToHsv(hexToRgb(this.current()));
    const R = this.size() / 2;
    const rad = (h * Math.PI) / 180;
    return { x: R + s * R * Math.sin(rad), y: R - s * R * Math.cos(rad) };
  });

  onDown(e: PointerEvent): void {
    this.dragging = true;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    this.pick(e);
  }
  onMove(e: PointerEvent): void {
    if (this.dragging) this.pick(e);
  }
  onUp(): void {
    if (!this.dragging) return;
    this.dragging = false;
    const hex = this.dragHex();
    this.dragHex.set(null);
    if (hex) this.colorChange.emit(hex);
  }

  /** Map a pointer position to a colour: angle → hue (0° at top, clockwise), radius → saturation. */
  private pick(e: PointerEvent): void {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const R = rect.width / 2;
    const dx = e.clientX - rect.left - R;
    const dy = e.clientY - rect.top - R;
    const sat = Math.min(1, Math.hypot(dx, dy) / R);
    const hue = (Math.atan2(dx, -dy) * 180) / Math.PI;
    this.dragHex.set(rgbToHex(hsvToRgb(hue, sat, 1))!);
  }
}
