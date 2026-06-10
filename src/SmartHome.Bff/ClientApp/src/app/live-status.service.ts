import { Injectable, signal } from '@angular/core';
import * as signalR from '@microsoft/signalr';
import { DeviceState } from './models';

/** Payload of the BFF's "StateChanged" push: the namespaced device id + the merged contract state. */
interface LiveStateUpdate {
  deviceId: string;
  state: DeviceState;
}

/**
 * Holds the SignalR connection to the BFF's /hubs/lights and forwards each "StateChanged" push to a
 * caller-supplied handler (the DevicesStore). Same-origin in prod; proxied to the BFF in dev (see
 * proxy.conf.json). Auto-reconnects on drops, and retries the *initial* connect too so the UI recovers
 * once the BFF comes up.
 */
@Injectable({ providedIn: 'root' })
export class LiveStatusService {
  /** True while the hub connection is live — for a UI "live" indicator. */
  readonly connected = signal(false);
  private connection?: signalR.HubConnection;

  start(onState: (deviceId: string, state: DeviceState) => void): void {
    if (this.connection) return;

    const conn = new signalR.HubConnectionBuilder()
      .withUrl('/hubs/lights')
      .withAutomaticReconnect()
      .configureLogging(signalR.LogLevel.Warning)
      .build();
    this.connection = conn;

    conn.on('StateChanged', (payload: LiveStateUpdate) => {
      if (payload?.deviceId) onState(payload.deviceId, payload.state);
    });
    conn.onreconnecting(() => this.connected.set(false));
    conn.onreconnected(() => this.connected.set(true));
    conn.onclose(() => this.connected.set(false));

    this.connectWithRetry(conn);
  }

  private async connectWithRetry(conn: signalR.HubConnection): Promise<void> {
    // withAutomaticReconnect only covers drops after a first success; loop the initial connect so a
    // BFF that isn't up yet (common while debugging) doesn't leave the UI permanently offline.
    while (this.connection === conn) {
      try {
        await conn.start();
        this.connected.set(true);
        return;
      } catch {
        this.connected.set(false);
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  }
}
