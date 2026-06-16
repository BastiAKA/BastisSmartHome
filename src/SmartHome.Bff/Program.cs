using SmartHome.Bff.Control;
using SmartHome.Bff.Live;

var builder = WebApplication.CreateBuilder(args);

// Backend registry (the control APIs this BFF aggregates) + the fan-out gateway.
builder.Services.Configure<BackendRegistryOptions>(builder.Configuration);
builder.Services.AddHttpClient();
builder.Services.AddSingleton<ControlGateway>();

// Live status: the BFF's own SignalR hub (/hubs/lights) plus the relay that subscribes to each
// backend's hub and re-broadcasts state changes here under the namespaced device id.
builder.Services.AddSignalR();
builder.Services.AddHostedService<BackendHubRelay>();

builder.Services.AddEndpointsApiExplorer();
builder.Services.AddOpenApi();

// In dev the Angular dev server (ng serve, :4200) calls the BFF cross-origin. In prod the BFF
// serves the built Angular app from the same origin, so CORS is a no-op there.
const string DevCors = "DevCors";
builder.Services.AddCors(o => o.AddPolicy(DevCors, p => p
    .WithOrigins("http://localhost:4200", "https://localhost:4200")
    .AllowAnyHeader().AllowAnyMethod()));

var app = builder.Build();

app.MapOpenApi();
if (app.Environment.IsDevelopment())
    app.UseCors(DevCors);

// ---- API: the contract, aggregated across backends -------------------------------------------
var api = app.MapGroup("/api");

api.MapGet("/info", () => new BackendInfo("SmartHome BFF", "bff", "0.1.0", "0.1"));

api.MapGet("/backends", (ControlGateway gw, CancellationToken ct) => gw.GetStatusAsync(ct));

api.MapGet("/devices", (ControlGateway gw, CancellationToken ct) => gw.GetAllDevicesAsync(ct));

// Metadata edit (name/room/type/separate-white-color) — admin passthrough to the owning backend.
api.MapPut("/devices/{id}", async (string id, MetadataRequest body, ControlGateway gw, CancellationToken ct)
    => Pass(await gw.ForwardAsync(id, HttpMethod.Put, "", body, ct)));

IResult Pass((System.Net.HttpStatusCode Status, string Body) r) =>
    Results.Content(r.Body, "application/json", statusCode: (int)r.Status);

api.MapPost("/devices/{id}/on", async (string id, ControlGateway gw, CancellationToken ct)
    => Pass(await gw.ForwardAsync(id, HttpMethod.Post, "on", null, ct)));

api.MapPost("/devices/{id}/off", async (string id, ControlGateway gw, CancellationToken ct)
    => Pass(await gw.ForwardAsync(id, HttpMethod.Post, "off", null, ct)));

api.MapPut("/devices/{id}/brightness", async (string id, BrightnessRequest body, ControlGateway gw, CancellationToken ct)
    => Pass(await gw.ForwardAsync(id, HttpMethod.Put, "brightness", body, ct)));

api.MapPut("/devices/{id}/colorBrightness", async (string id, BrightnessRequest body, ControlGateway gw, CancellationToken ct)
    => Pass(await gw.ForwardAsync(id, HttpMethod.Put, "colorBrightness", body, ct)));

api.MapPut("/devices/{id}/color", async (string id, ColorRequest body, ControlGateway gw, CancellationToken ct)
    => Pass(await gw.ForwardAsync(id, HttpMethod.Put, "color", body, ct)));

api.MapPut("/devices/{id}/colorTemp", async (string id, ColorTempRequest body, ControlGateway gw, CancellationToken ct)
    => Pass(await gw.ForwardAsync(id, HttpMethod.Put, "colorTemp", body, ct)));

// ---- Backend settings (admin passthrough; runtime-tunable config per backend) ----------------
api.MapGet("/backends/{backendId}/settings", async (string backendId, ControlGateway gw, CancellationToken ct)
    => Pass(await gw.GetSettingsAsync(backendId, ct)));

api.MapPut("/backends/{backendId}/settings/{key}", async (string backendId, string key, SetSettingRequest body, ControlGateway gw, CancellationToken ct)
    => Pass(await gw.SetSettingAsync(backendId, key, body, ct)));

// ---- Scenes (federated; correlated by name across backends) ----------------------------------
api.MapGet("/scenes", (ControlGateway gw, CancellationToken ct) => gw.GetScenesAsync(ct));

api.MapPost("/scenes", async (SceneView body, ControlGateway gw, CancellationToken ct)
    => Pass(await gw.SaveSceneAsync(body, ct)));

api.MapDelete("/scenes/{name}", async (string name, ControlGateway gw, CancellationToken ct)
    => Pass(await gw.DeleteSceneAsync(name, ct)));

api.MapPost("/scenes/{name}/apply", (string name, ControlGateway gw, CancellationToken ct)
    => gw.ApplySceneAsync(name, ct));

// ---- Static Angular app (prod) ---------------------------------------------------------------
// Angular builds into wwwroot (configured in angular.json). In dev you use `ng serve` on :4200
// instead; these still work but serve the last build. Client-side routes fall back to index.html.
app.UseDefaultFiles();
app.UseStaticFiles();

// Live status push endpoint. The frontend subscribes to "StateChanged"; the BackendHubRelay feeds it.
app.MapHub<LightHub>("/hubs/lights");

app.MapFallbackToFile("index.html");

app.Run();
