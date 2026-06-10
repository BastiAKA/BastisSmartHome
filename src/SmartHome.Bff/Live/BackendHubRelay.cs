using System.Collections.Concurrent;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using Microsoft.AspNetCore.SignalR.Client;
using Microsoft.Extensions.Options;
using SmartHome.Bff.Control;

namespace SmartHome.Bff.Live;

/// <summary>
/// Bridges every backend's live-status hub into the BFF's own <see cref="LightHub"/>. For each
/// configured backend it holds a SignalR client connection to <c>{BaseUrl}/hubs/lights</c>, listens
/// for the backend's <c>StateChanged</c> push (id = lamp MAC, vendor state shape) and re-broadcasts it
/// to the frontend with the id translated to the BFF-namespaced form ("{backend}:{localId}") and the
/// state mapped to the vendor-neutral contract — so the live stream lines up exactly with the REST
/// <c>/api/devices</c> list the UI already keys on.
///
/// The MAC→localId map comes from the backend's own <c>/api/devices</c> (the AwoX list carries a "mac"
/// field). It's refreshed on connect/reconnect and on a cache miss, so newly-added bulbs resolve
/// without a restart. Connections retry indefinitely with backoff — a backend being down at startup or
/// dropping out must never take the BFF down with it.
/// </summary>
public sealed class BackendHubRelay : BackgroundService
{
    private readonly IReadOnlyList<BackendOptions> _backends;
    private readonly IHubContext<LightHub> _hub;
    private readonly IHttpClientFactory _httpFactory;
    private readonly ILogger<BackendHubRelay> _log;

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    /// <summary>backendId → (normalised MAC → localId), refreshed from each backend's device list.</summary>
    private readonly ConcurrentDictionary<string, IReadOnlyDictionary<string, string>> _macMaps = new();

    public BackendHubRelay(
        IOptions<BackendRegistryOptions> options,
        IHubContext<LightHub> hub,
        IHttpClientFactory httpFactory,
        ILogger<BackendHubRelay> log)
    {
        _backends = options.Value.Backends;
        _hub = hub;
        _httpFactory = httpFactory;
        _log = log;
    }

    protected override Task ExecuteAsync(CancellationToken stoppingToken)
        => Task.WhenAll(_backends.Select(b => RunBackendAsync(b, stoppingToken)));

    private async Task RunBackendAsync(BackendOptions b, CancellationToken ct)
    {
        var hubUrl = b.BaseUrl.TrimEnd('/') + "/hubs/lights";

        await using var conn = new HubConnectionBuilder()
            .WithUrl(hubUrl, opts =>
            {
                if (!string.IsNullOrWhiteSpace(b.ApiKey))
                    opts.Headers["X-Api-Key"] = b.ApiKey!;
            })
            .WithAutomaticReconnect()
            .Build();

        conn.On<BackendStatePush>("StateChanged", push => OnStateChangedAsync(b, push));
        conn.Reconnected += async _ => await RefreshMacMapAsync(b, ct);

        while (!ct.IsCancellationRequested)
        {
            try
            {
                await RefreshMacMapAsync(b, ct);
                await conn.StartAsync(ct);
                _log.LogInformation("Live relay connected to backend '{Backend}' hub at {Url}.", b.Id, hubUrl);

                // Block until the connection is permanently closed (auto-reconnect exhausted), then
                // loop to re-establish it from scratch.
                var closed = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
                Func<Exception?, Task> onClosed = _ => { closed.TrySetResult(); return Task.CompletedTask; };
                conn.Closed += onClosed;
                try { await closed.Task.WaitAsync(ct); }
                finally { conn.Closed -= onClosed; }
            }
            catch (OperationCanceledException) { break; }
            catch (Exception ex)
            {
                _log.LogDebug(ex, "Live relay to backend '{Backend}' unavailable; retrying in 5s.", b.Id);
            }

            if (ct.IsCancellationRequested) break;
            try { await Task.Delay(TimeSpan.FromSeconds(5), ct); }
            catch (OperationCanceledException) { break; }
        }
    }

    private async Task OnStateChangedAsync(BackendOptions b, BackendStatePush? push)
    {
        if (push?.DeviceId is null || push.State is null) return;

        var localId = ResolveLocalId(b, push.DeviceId);
        if (localId is null)
        {
            // Unknown id — maybe a bulb added since the last refresh. Refresh once and retry.
            await RefreshMacMapAsync(b, CancellationToken.None);
            localId = ResolveLocalId(b, push.DeviceId);
        }
        if (localId is null)
        {
            _log.LogDebug("Live relay: backend '{Backend}' pushed unmatched device id '{Id}'.", b.Id, push.DeviceId);
            return;
        }

        var bffId = $"{b.Id}:{localId}";
        var state = new
        {
            on = push.State.IsOn,
            brightness = push.State.BrightnessPercent,
            color = new { r = push.State.Color?.R ?? 0, g = push.State.Color?.G ?? 0, b = push.State.Color?.B ?? 0 },
            colorTemp = push.State.ColorTempMireds,
        };

        try { await _hub.Clients.All.SendAsync("StateChanged", new { deviceId = bffId, state }); }
        catch (Exception ex) { _log.LogDebug(ex, "Live relay: re-broadcast for {Device} failed (ignored).", bffId); }
    }

    /// <summary>Maps a backend push id (a lamp MAC) to its registry localId; null if not yet known.</summary>
    private string? ResolveLocalId(BackendOptions b, string pushDeviceId)
    {
        if (_macMaps.TryGetValue(b.Id, out var map) && map.TryGetValue(NormalizeMac(pushDeviceId), out var localId))
            return localId;
        return null;
    }

    /// <summary>Rebuilds the MAC→localId map from the backend's device list. Best-effort.</summary>
    private async Task RefreshMacMapAsync(BackendOptions b, CancellationToken ct)
    {
        try
        {
            using var client = _httpFactory.CreateClient();
            client.BaseAddress = new Uri(b.BaseUrl.TrimEnd('/') + "/");
            if (!string.IsNullOrWhiteSpace(b.ApiKey))
                client.DefaultRequestHeaders.Add("X-Api-Key", b.ApiKey);
            client.Timeout = TimeSpan.FromSeconds(15);

            var devices = await client.GetFromJsonAsync<List<RegistryDevice>>("api/devices", Json, ct) ?? new();
            var map = devices
                .Where(d => !string.IsNullOrWhiteSpace(d.Mac) && !string.IsNullOrWhiteSpace(d.Id))
                .GroupBy(d => NormalizeMac(d.Mac!))
                .ToDictionary(g => g.Key, g => g.First().Id!, StringComparer.OrdinalIgnoreCase);
            _macMaps[b.Id] = map;
        }
        catch (Exception ex)
        {
            _log.LogDebug(ex, "Live relay: could not refresh device map for backend '{Backend}'.", b.Id);
        }
    }

    private static string NormalizeMac(string mac)
        => mac.Replace(":", "").Replace("-", "").Trim().ToUpperInvariant();

    // ---- Wire shapes -----------------------------------------------------------------------------

    /// <summary>The backend's <c>StateChanged</c> payload: <c>{ deviceId, state }</c>.</summary>
    private sealed record BackendStatePush(string DeviceId, BackendLightState State);

    /// <summary>The backend's light-state shape (AwoX <c>LightState</c>).</summary>
    private sealed record BackendLightState(bool IsOn, int BrightnessPercent, int? ColorTempMireds, BackendRgb? Color);

    private sealed record BackendRgb(byte R, byte G, byte B);

    /// <summary>Just the fields of a backend device we need to map MAC → localId.</summary>
    private sealed record RegistryDevice(string? Id, string? Mac);
}
