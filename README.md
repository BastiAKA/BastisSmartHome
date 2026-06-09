# SmartHome.Frontend

Web frontend for the SmartHome project. An **ASP.NET Core BFF** (Backend-for-Frontend) aggregates
one or more control backends (e.g. the AwoX BLE API) behind the vendor-neutral
[SmartHome Control API contract](../Contracts/openapi/control-api.yaml) and serves an **Angular**
app that renders device widgets from each device's capabilities.

```
src/SmartHome.Bff/            ASP.NET Core BFF (aggregation + API-key handling + serves Angular)
  Control/                    contract DTOs, backend registry, fan-out gateway
  ClientApp/                  Angular workspace (the UI)
  wwwroot/                    Angular build output (git-ignored)
```

## Why a BFF

The browser never sees the per-backend API keys — the BFF holds them server-side (in its
`appsettings`/`appsettings.Development.json`) and attaches them when forwarding commands. It also
**merges devices across backends, grouped by room** (the user thinks in rooms, not in APIs).

## Configure backends

In `src/SmartHome.Bff/appsettings.json` (real keys → git-ignored `appsettings.Development.json`):

```jsonc
"Backends": [
  { "Id": "awox", "Name": "AwoX BLE", "Vendor": "awox-ble",
    "BaseUrl": "http://192.168.1.53:5080", "ApiKey": "" }
]
```
`Id` is the device-id prefix (the BFF exposes ids as `awox:22`). `ApiKey` empty = backend is open.

## Run — development

Two terminals:

```bash
# 1) BFF on http://localhost:5179
cd src/SmartHome.Bff
dotnet run

# 2) Angular dev server on http://localhost:4200 (proxies /api → :5179)
cd src/SmartHome.Bff/ClientApp
ng serve
```
Open <http://localhost:4200>.

## Run — production (single origin)

```bash
cd src/SmartHome.Bff/ClientApp && ng build      # outputs to ../wwwroot
cd .. && dotnet run                              # BFF serves the API + the built app on :5179
```

## Requirements

- .NET 10 SDK
- Node LTS + Angular CLI (`npm i -g @angular/cli`)
