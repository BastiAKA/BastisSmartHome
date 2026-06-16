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

    // ---- Backend settings (admin passthrough; runtime-tunable config per backend) ------------

    /// <summary>Lists one backend's runtime settings (GET api/settings); passes status+body through.</summary>
    public async Task<(HttpStatusCode Status, string Body)> GetSettingsAsync(string backendId, CancellationToken ct)
    {
        var backend = Resolve(backendId);
        if (backend is null)
            return (HttpStatusCode.NotFound, $"No backend '{backendId}' is configured.");
        try
        {
            using var client = ClientFor(backend);
            using var resp = await client.GetAsync("api/settings", ct);
            return (resp.StatusCode, await resp.Content.ReadAsStringAsync(ct));
        }
        catch (Exception ex)
        {
            _log.LogWarning(ex, "Listing settings for backend {Backend} failed.", backendId);
            return (HttpStatusCode.ServiceUnavailable, ex.Message);
        }
    }

    /// <summary>Upserts one setting on a backend (PUT api/settings/{key}); passes status+body through.</summary>
    public async Task<(HttpStatusCode Status, string Body)> SetSettingAsync(
        string backendId, string key, SetSettingRequest body, CancellationToken ct)
    {
        var backend = Resolve(backendId);
        if (backend is null)
            return (HttpStatusCode.NotFound, $"No backend '{backendId}' is configured.");
        try
        {
            using var client = ClientFor(backend);
            using var resp = await client.PutAsJsonAsync($"api/settings/{Uri.EscapeDataString(key)}", body, Json, ct);
            return (resp.StatusCode, await resp.Content.ReadAsStringAsync(ct));
        }
        catch (Exception ex)
        {
            _log.LogWarning(ex, "Setting '{Key}' on backend {Backend} failed.", key, backendId);
            return (HttpStatusCode.ServiceUnavailable, ex.Message);
        }
    }

    // ---- Scenes (federated by name across backends) ------------------------------------------

    /// <summary>Reads scenes from one backend; [] if it's unreachable or has no scenes endpoint.</summary>
    private async Task<List<BackendScene>> GetScenesFromAsync(BackendOptions b, CancellationToken ct)
    {
        try
        {
            using var client = ClientFor(b);
            return await client.GetFromJsonAsync<List<BackendScene>>("api/scenes", Json, ct) ?? new();
        }
        catch (Exception ex)
        {
            _log.LogWarning(ex, "Backend {Backend} unreachable while listing scenes.", b.Id);
            return new();
        }
    }

    /// <summary>
    /// All scenes across all backends, correlated into one logical scene per NAME. Each item's lamp id
    /// is namespaced back to "{backend}:{localId}" so the frontend speaks the same ids as everywhere.
    /// </summary>
    public async Task<IReadOnlyList<SceneView>> GetScenesAsync(CancellationToken ct)
    {
        var perBackend = await Task.WhenAll(_backends.Select(async b => (b, scenes: await GetScenesFromAsync(b, ct))));

        var byName = new Dictionary<string, List<SceneItemView>>(StringComparer.OrdinalIgnoreCase);
        foreach (var (b, scenes) in perBackend)
            foreach (var s in scenes)
            {
                if (!byName.TryGetValue(s.Name, out var items)) byName[s.Name] = items = new();
                items.AddRange(s.Items.Select(i => new SceneItemView($"{b.Id}:{i.LampId}", i.DesiredState)));
            }

        return byName.Select(kv => new SceneView(kv.Key, kv.Value))
            .OrderBy(s => s.Name, StringComparer.CurrentCulture)
            .ToList();
    }

    /// <summary>
    /// Saves a scene: splits its items by owning backend and writes each backend a scene of the same
    /// name (PUT if that backend already has one, else POST). A backend that previously owned a slice
    /// but no longer has any items gets that scene deleted, so renames/removals don't leave orphans.
    /// </summary>
    public async Task<(HttpStatusCode Status, string Body)> SaveSceneAsync(SceneView scene, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(scene.Name))
            return (HttpStatusCode.BadRequest, "Scene name is required.");

        // Group the requested items by backend (skip malformed/non-int ids — scenes are lamp-only today).
        var slices = new Dictionary<string, List<BackendSceneItemRequest>>(StringComparer.OrdinalIgnoreCase);
        foreach (var it in scene.Items)
        {
            if (!TrySplitId(it.DeviceId, out var backendId, out var localId) || !int.TryParse(localId, out var lampId))
                continue;
            if (!slices.TryGetValue(backendId, out var list)) slices[backendId] = list = new();
            list.Add(new BackendSceneItemRequest(lampId, it.DesiredState));
        }

        foreach (var b in _backends)
        {
            var existing = (await GetScenesFromAsync(b, ct)).FirstOrDefault(s => string.Equals(s.Name, scene.Name, StringComparison.OrdinalIgnoreCase));
            slices.TryGetValue(b.Id, out var items);

            try
            {
                using var client = ClientFor(b);
                if (items is { Count: > 0 })
                {
                    var body = new BackendSceneRequest(scene.Name, items.ToArray());
                    using var resp = existing is null
                        ? await client.PostAsJsonAsync("api/scenes", body, Json, ct)
                        : await client.PutAsJsonAsync($"api/scenes/{existing.Id}", body, Json, ct);
                    if (!resp.IsSuccessStatusCode)
                        return (resp.StatusCode, await resp.Content.ReadAsStringAsync(ct));
                }
                else if (existing is not null)
                {
                    await client.DeleteAsync($"api/scenes/{existing.Id}", ct);
                }
            }
            catch (Exception ex)
            {
                _log.LogWarning(ex, "Saving scene '{Name}' to backend {Backend} failed.", scene.Name, b.Id);
                return (HttpStatusCode.ServiceUnavailable, $"{b.Name}: {ex.Message}");
            }
        }

        return (HttpStatusCode.OK, "{\"ok\":true}");
    }

    /// <summary>Deletes every backend's slice of the named scene.</summary>
    public async Task<(HttpStatusCode Status, string Body)> DeleteSceneAsync(string name, CancellationToken ct)
    {
        foreach (var b in _backends)
        {
            var existing = (await GetScenesFromAsync(b, ct)).FirstOrDefault(s => string.Equals(s.Name, name, StringComparison.OrdinalIgnoreCase));
            if (existing is null) continue;
            try { using var client = ClientFor(b); await client.DeleteAsync($"api/scenes/{existing.Id}", ct); }
            catch (Exception ex) { _log.LogWarning(ex, "Deleting scene '{Name}' on {Backend} failed.", name, b.Id); }
        }
        return (HttpStatusCode.NoContent, "");
    }

    /// <summary>Applies the named scene on every backend that owns a slice; aggregates per-lamp results.</summary>
    public async Task<SceneApplyResult> ApplySceneAsync(string name, CancellationToken ct)
    {
        var items = new List<SceneApplyItem>();
        foreach (var b in _backends)
        {
            var existing = (await GetScenesFromAsync(b, ct)).FirstOrDefault(s => string.Equals(s.Name, name, StringComparison.OrdinalIgnoreCase));
            if (existing is null) continue;
            try
            {
                using var client = ClientFor(b);
                using var resp = await client.PostAsync($"api/scenes/{existing.Id}/apply", null, ct);
                var result = await resp.Content.ReadFromJsonAsync<BackendApplyResult>(Json, ct);
                foreach (var r in result?.Items ?? Array.Empty<BackendApplyItem>())
                    items.Add(new SceneApplyItem($"{b.Id}:{r.LampId}", r.LampName, r.Ok, r.Error));
            }
            catch (Exception ex)
            {
                _log.LogWarning(ex, "Applying scene '{Name}' on {Backend} failed.", name, b.Id);
                items.Add(new SceneApplyItem(b.Id, b.Name, false, ex.Message));
            }
        }
        return new SceneApplyResult(name, items);
    }
}
