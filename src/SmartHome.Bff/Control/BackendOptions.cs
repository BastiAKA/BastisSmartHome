namespace SmartHome.Bff.Control;

/// <summary>One control backend in the registry (configured under "Backends" in appsettings).</summary>
public sealed class BackendOptions
{
    /// <summary>Short stable slug used as the device-id prefix, e.g. "awox". Required, unique.</summary>
    public string Id { get; set; } = "";

    /// <summary>Human name shown in the UI, e.g. "AwoX BLE".</summary>
    public string Name { get; set; } = "";

    /// <summary>Optional vendor/tech tag, e.g. "awox-ble".</summary>
    public string? Vendor { get; set; }

    /// <summary>Base URL of the backend, e.g. "http://192.168.1.53:5080".</summary>
    public string BaseUrl { get; set; } = "";

    /// <summary>API key for the backend, sent as X-Api-Key. Empty = backend is open.</summary>
    public string? ApiKey { get; set; }
}

/// <summary>Binds the "Backends" config array.</summary>
public sealed class BackendRegistryOptions
{
    public const string SectionName = "Backends";
    public List<BackendOptions> Backends { get; set; } = new();
}
