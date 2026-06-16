namespace SmartHome.Bff.Control;

// Vendor-neutral DTOs mirroring SmartHome.Contracts (openapi/control-api.yaml). Kept hand-written
// (not generated) for now so the BFF stays dependency-free; regenerate from the spec later if wanted.

public sealed record Rgb(int R, int G, int B);

public sealed record DeviceState(bool? On, int? Brightness, int? ColorBrightness, Rgb? Color, int? ColorTemp);

/// <summary>A device as exposed by a backend (the contract shape).</summary>
public sealed record Device(
    string Id,
    string Name,
    string? Category,
    string? Room,
    string? Type,
    string[] Capabilities,
    bool? Reachable,
    DeviceState? State);

/// <summary>A device as exposed by the BFF: the contract device plus which backend it came from.</summary>
public sealed record AggregatedDevice(
    string Id,            // namespaced "{backendId}:{localId}"
    string Name,
    string? Category,
    string? Room,
    string? Type,
    string[] Capabilities,
    bool? Reachable,
    DeviceState? State,
    string Backend,       // backend id
    string BackendName);

public sealed record BackendInfo(string Name, string? Vendor, string? Version, string ContractVersion);

/// <summary>BFF view of a configured backend + live reachability/device count.</summary>
public sealed record BackendStatus(string Id, string Name, string? Vendor, bool Reachable, int DeviceCount, string? Error);

// Control request bodies (forwarded verbatim to the target backend).
public sealed record BrightnessRequest(int Percent);
public sealed record ColorRequest(int R, int G, int B);
public sealed record ColorTempRequest(int Mireds);

// Device metadata edit (admin passthrough; not part of the generic control contract). Forwarded to
// the backend's PUT /api/devices/{localId}. Fields the backend doesn't understand are ignored.
public sealed record MetadataRequest(string? Name, string? Room, string? DeviceType, bool? SeparateWhiteColor);

// Backend runtime settings (admin passthrough; the backend's app_settings — one string value per key).
// Forwarded verbatim to the backend's /api/settings; the BFF doesn't interpret the keys.
public sealed record BackendSetting(string Key, string Value, string? Description, DateTime UpdatedUtc);
public sealed record SetSettingRequest(string Value, string? Description);

// ---- Scenes (federated across backends) ------------------------------------------------------
// A scene is owned per-backend (each backend stores its own slice, so a Matter bridge in front of a
// backend can expose it). The BFF correlates the slices into ONE logical scene by NAME and stays
// stateless: it reads/writes each backend's /api/scenes and groups by name.

/// <summary>The BFF view of a scene: namespaced device ids + the generic desired state per device.</summary>
public sealed record SceneView(string Name, List<SceneItemView> Items);
public sealed record SceneItemView(string DeviceId, DeviceState DesiredState);

/// <summary>Per-lamp apply outcome, aggregated across the backends that own a slice of the scene.</summary>
public sealed record SceneApplyResult(string Name, List<SceneApplyItem> Items);
public sealed record SceneApplyItem(string DeviceId, string Name, bool Ok, string? Error);

// Shapes a backend's /api/scenes speaks (matches AwoX ScenesController). localId is an int (lamp id).
public sealed record BackendScene(int Id, string Name, BackendSceneItem[] Items);
public sealed record BackendSceneItem(int LampId, string LampName, DeviceState DesiredState);
public sealed record BackendSceneRequest(string Name, BackendSceneItemRequest[] Items);
public sealed record BackendSceneItemRequest(int LampId, DeviceState DesiredState);
public sealed record BackendApplyResult(int Id, string Name, BackendApplyItem[] Items);
public sealed record BackendApplyItem(int LampId, string LampName, bool Ok, string? Error);
