using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.Options;

namespace SmartHome.Bff.Control;

/// <summary>
/// Fans requests out to the configured control backends: aggregates their devices into one
/// vendor-neutral list (ids namespaced by backend) and forwards control commands to the owning
/// backend, attaching that backend's API key. The BFF stays generic — it only speaks the contract.
/// </summary>
public sealed class ControlGateway
{
    private readonly IHttpClientFactory _httpFactory;
    private readonly ILogger<ControlGateway> _log;
    private readonly IReadOnlyList<BackendOptions> _backends;

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public ControlGateway(IHttpClientFactory httpFactory, IOptions<BackendRegistryOptions> options, ILogger<ControlGateway> log)
    {
        _httpFactory = httpFactory;
        _log = log;
        _backends = options.Value.Backends;
    }

    public IReadOnlyList<BackendOptions> Backends => _backends;

    private BackendOptions? Resolve(string backendId)
        => _backends.FirstOrDefault(b => string.Equals(b.Id, backendId, StringComparison.OrdinalIgnoreCase));

    /// <summary>Splits a BFF device id "backendId:localId" into its parts.</summary>
    public static bool TrySplitId(string bffDeviceId, out string backendId, out string localId)
    {
        var i = bffDeviceId.IndexOf(':');
        if (i <= 0 || i == bffDeviceId.Length - 1)
        {
            backendId = localId = "";
            return false;
        }
        backendId = bffDeviceId[..i];
        localId = bffDeviceId[(i + 1)..];
        return true;
    }

    private HttpClient ClientFor(BackendOptions b)
    {
        var client = _httpFactory.CreateClient();
        client.BaseAddress = new Uri(b.BaseUrl.TrimEnd('/') + "/");
        if (!string.IsNullOrWhiteSpace(b.ApiKey))
            client.DefaultRequestHeaders.Add("X-Api-Key", b.ApiKey);
        client.Timeout = TimeSpan.FromSeconds(20);
        return client;
    }

    /// <summary>Aggregates devices across all backends. Unreachable backends are skipped (logged).</summary>
    public async Task<IReadOnlyList<AggregatedDevice>> GetAllDevicesAsync(CancellationToken ct)
    {
        var tasks = _backends.Select(b => GetDevicesFromAsync(b, ct));
        var results = await Task.WhenAll(tasks);
        return results.SelectMany(r => r).ToList();
    }

    private async Task<IReadOnlyList<AggregatedDevice>> GetDevicesFromAsync(BackendOptions b, CancellationToken ct)
    {
        try
        {
            using var client = ClientFor(b);
            var devices = await client.GetFromJsonAsync<List<Device>>("api/devices", Json, ct) ?? new();
            return devices.Select(d => new AggregatedDevice(
                Id: $"{b.Id}:{d.Id}",
                Name: d.Name, Category: d.Category, Room: d.Room, Type: d.Type,
                Capabilities: d.Capabilities ?? Array.Empty<string>(),
                Reachable: d.Reachable, State: d.State,
                Backend: b.Id, BackendName: b.Name)).ToList();
        }
        catch (Exception ex)
        {
            _log.LogWarning(ex, "Backend {Backend} ({BaseUrl}) unreachable while listing devices.", b.Id, b.BaseUrl);
            return Array.Empty<AggregatedDevice>();
        }
    }

    /// <summary>Per-backend reachability + device count, for the UI's backend panel.</summary>
    public async Task<IReadOnlyList<BackendStatus>> GetStatusAsync(CancellationToken ct)
    {
        var tasks = _backends.Select(async b =>
        {
            try
            {
                using var client = ClientFor(b);
                var devices = await client.GetFromJsonAsync<List<Device>>("api/devices", Json, ct) ?? new();
                return new BackendStatus(b.Id, b.Name, b.Vendor, true, devices.Count, null);
            }
            catch (Exception ex)
            {
                return new BackendStatus(b.Id, b.Name, b.Vendor, false, 0, ex.Message);
            }
        });
        return await Task.WhenAll(tasks);
    }

    /// <summary>
    /// Forwards a control command to the owning backend. <paramref name="action"/> is the trailing
    /// path, e.g. "on", "off", "brightness". Returns the backend's status code + body (passed through).
    /// </summary>
    public async Task<(HttpStatusCode Status, string Body)> ForwardAsync(
        string bffDeviceId, HttpMethod method, string action, object? body, CancellationToken ct)
    {
        if (!TrySplitId(bffDeviceId, out var backendId, out var localId))
            return (HttpStatusCode.BadRequest, $"Malformed device id '{bffDeviceId}' (expected 'backend:localId').");

        var backend = Resolve(backendId);
        if (backend is null)
            return (HttpStatusCode.NotFound, $"No backend '{backendId}' is configured.");

        try
        {
            using var client = ClientFor(backend);
            // action empty ⇒ the bare device resource (used for metadata PUT); otherwise a sub-action.
            var path = string.IsNullOrEmpty(action)
                ? $"api/devices/{Uri.EscapeDataString(localId)}"
                : $"api/devices/{Uri.EscapeDataString(localId)}/{action}";
            using var req = new HttpRequestMessage(method, path);
            if (body is not null)
                req.Content = JsonContent.Create(body, options: Json);

            using var resp = await client.SendAsync(req, ct);
            var respBody = await resp.Content.ReadAsStringAsync(ct);
            return (resp.StatusCode, respBody);
        }
        catch (Exception ex)
        {
            _log.LogWarning(ex, "Forwarding {Action} to {Backend}/{Local} failed.", action, backendId, localId);
            return (HttpStatusCode.ServiceUnavailable, ex.Message);
        }
    }
}
