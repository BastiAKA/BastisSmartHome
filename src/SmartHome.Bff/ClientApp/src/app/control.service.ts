import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { BackendSetting, BackendStatus, Device, Rgb, Scene, SceneApplyResult } from './models';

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

  // ---- Scenes (federated by the BFF; correlated by name) ----
  scenes(): Observable<Scene[]> {
    return this.http.get<Scene[]>(`${this.base}/scenes`);
  }

  saveScene(scene: Scene): Observable<unknown> {
    return this.http.post(`${this.base}/scenes`, scene);
  }

  deleteScene(name: string): Observable<unknown> {
    return this.http.delete(`${this.base}/scenes/${encodeURIComponent(name)}`);
  }

  applyScene(name: string): Observable<SceneApplyResult> {
    return this.http.post<SceneApplyResult>(`${this.base}/scenes/${encodeURIComponent(name)}/apply`, null);
  }

  // ---- Backend settings (admin passthrough; runtime-tunable config per backend) ----
  settings(backendId: string): Observable<BackendSetting[]> {
    return this.http.get<BackendSetting[]>(`${this.base}/backends/${encodeURIComponent(backendId)}/settings`);
  }

  setSetting(backendId: string, key: string, value: string, description?: string | null): Observable<BackendSetting> {
    return this.http.put<BackendSetting>(
      `${this.base}/backends/${encodeURIComponent(backendId)}/settings/${encodeURIComponent(key)}`,
      { value, description: description ?? null },
    );
  }
}
