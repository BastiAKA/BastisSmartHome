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
