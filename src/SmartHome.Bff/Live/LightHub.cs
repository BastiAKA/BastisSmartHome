using Microsoft.AspNetCore.SignalR;

namespace SmartHome.Bff.Live;

/// <summary>
/// Frontend-facing SignalR hub, mapped at <c>/hubs/lights</c>. The Angular app connects here and
/// receives <c>StateChanged</c> messages — <c>{ deviceId, state }</c> — whenever a backend reports a
/// light's state changed. <paramref name="deviceId"/> is the BFF-namespaced id ("{backend}:{localId}"),
/// the same id the REST <c>/api/devices</c> list uses, and <c>state</c> is the vendor-neutral
/// <see cref="Control.DeviceState"/> shape. Push-only: control still goes through the REST endpoints.
/// State originates in each backend's own hub; <see cref="BackendHubRelay"/> subscribes to those and
/// re-broadcasts here with the id translated into the namespaced form.
/// </summary>
public sealed class LightHub : Hub
{
}
