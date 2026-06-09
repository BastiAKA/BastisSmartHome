import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { BackendStatus, Device, Rgb } from './models';

/** Talks to the BFF (same-origin in prod; proxied to :5179 in dev). The BFF holds the per-backend
 *  API keys server-side, so the browser never sees them. */
@Injectable({ providedIn: 'root' })
export class ControlService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api';

  devices(): Observable<Device[]> {
    return this.http.get<Device[]>(`${this.base}/devices`);
  }

  backends(): Observable<BackendStatus[]> {
    return this.http.get<BackendStatus[]>(`${this.base}/backends`);
  }

  power(id: string, on: boolean): Observable<unknown> {
    return this.http.post(`${this.base}/devices/${encodeURIComponent(id)}/${on ? 'on' : 'off'}`, null);
  }

  brightness(id: string, percent: number): Observable<unknown> {
    return this.http.put(`${this.base}/devices/${encodeURIComponent(id)}/brightness`, { percent });
  }

  colorBrightness(id: string, percent: number): Observable<unknown> {
    return this.http.put(`${this.base}/devices/${encodeURIComponent(id)}/colorBrightness`, { percent });
  }

  color(id: string, rgb: Rgb): Observable<unknown> {
    return this.http.put(`${this.base}/devices/${encodeURIComponent(id)}/color`, rgb);
  }

  colorTemp(id: string, mireds: number): Observable<unknown> {
    return this.http.put(`${this.base}/devices/${encodeURIComponent(id)}/colorTemp`, { mireds });
  }

  updateMeta(
    id: string,
    body: { name?: string; room?: string; deviceType?: string; separateWhiteColor?: boolean },
  ): Observable<unknown> {
    return this.http.put(`${this.base}/devices/${encodeURIComponent(id)}`, body);
  }
}
