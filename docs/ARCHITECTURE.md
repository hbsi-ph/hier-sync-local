# Architecture

```
┌──────────────── Electron shell (electron/main.js) ─────────────────┐
│  window ──► http://127.0.0.1:<random port>  ◄── php -S (Laravel)   │
│  preload.js: window.hierSync (password, test, push range)          │
│  timers (every 60 s):  artisan devices:auto-sync                   │
│                        artisan logs:push --scheduled               │
│  safeStorage: push-credentials.bin  ──► HIER_PUSH_PASSWORD (env)   │
└────────────────────────────────────────────────────────────────────┘
        Laravel ──► detached artisan devices:run  (manual device actions, see below)
        Laravel ──► SQLite (WAL)         Laravel ──► bridge/zkbridge.exe ──► zkemkeeper.dll ──► ZKTeco device
        Laravel (artisan) ──► HTTPS ──► Hier Payroll /api/sync-local/v1/*
```

## Electron shell
- Finds PHP (`php\php.exe`, `%PHP_BINARY%`, then Laragon), runs `desktop/php.ini` (enables opcache, `com_dotnet`,
  `pdo_sqlite`, `curl`, …), migrates the database, and serves `public/` on a free loopback port.
- **Data folder:** `storage/desktop` in development; Electron `userData` when packaged. It holds `database.sqlite`,
  `app.key`, `push-credentials.bin` and Laravel's `storage/`.
- **Background jobs** run as separate `artisan` processes so a slow device never blocks the UI server:
  - `devices:auto-sync` decides which devices are due (setting `auto_sync_minutes`, min 5).
  - `logs:push --scheduled` pushes when the interval (`push_interval`, 1–60 min) has passed.
  - Both use cache locks so runs never overlap.
- Window minimum size 720 x 560. The environment it passes to PHP includes `APP_TIMEZONE`, `APP_VERSION`,
  `SESSION_LIFETIME` and `INERTIA_SSR_ENABLED=false` (see [DEVELOPMENT.md](DEVELOPMENT.md#environment-variables)).
- **IPC** (`preload.js` → `main.js`): `hasPassword`, `setPassword`, `clearPassword`, `testConnection`, `pushNow`,
  `pushRange`. Each handler verifies the sender is the app's own page. The password never returns to the page.

## Laravel app
| Area | Files |
|---|---|
| Pages | Devices, Users, Attendance, Settings, Payroll Sync and Sync logs, all Vue + Inertia (`resources/js/Pages/<Name>/Index.vue`). No Blade page remains: `resources/views` holds only `app.blade.php`, the Inertia root view. Routes in `routes/web.php` |
| Form requests | `UserFilterRequest` and `UserUpdateRequest` (Users page filters and the user edit), `AttendanceFilterRequest` (Attendance page and export), `SyncLogFilterRequest` (Sync logs), the Devices and Settings requests in `app/Http/Requests` |
| Controllers | `DeviceController`, `DeviceActionController`, `UserController`, `AttendanceController`, `SyncSettingsController`, `SyncLogController` |
| Services | `ZkemClient` (device bridge), `LogSyncer` (pull logs), `LogPusher` (push to payroll), `DeviceActionRunner` (runs one device action), `DeviceActionStore` (action state), `DeviceSyncLock` (per-device lock), `DeviceActionLauncher` and `DetachedProcessSpawner` (start `devices:run`), `SdkEnvironment` (SDK registration check) |
| Commands | `devices:auto-sync`, `devices:run` (internal, one device action), `logs:push` (`--force --test --batch --scheduled --from --to --json`) |
| Support | `App\Support\CsvSafe` (formula-safe CSV cells and rows, used by the Attendance and Sync logs exports) |
| Models | `Device`, `DeviceUser`, `AttendanceLog`, `Setting`, `SyncLog` |

## Frontend (Vue, Inertia, Vite)
- The **Devices**, **Users**, **Attendance**, **Settings**, **Payroll Sync** and **Sync logs** pages are Vue 3 (`<script setup>`, plain JavaScript) pages rendered through Inertia 3.
  Laravel returns `Inertia::render('Devices/Index', props)` and `Inertia::render('Settings/Index', props)` (likewise `Users/Index`, `Attendance/Index`, `PayrollSync/Index` and `SyncLogs/Index`); props are listed in [INTERNAL-API.md](INTERNAL-API.md). `resources/views/app.blade.php`
  is the root view and `HandleInertiaRequests` shares `flash`, `appVersion` and `errors`.
- Tailwind 4 and Vite 8 build one entry (`resources/js/app.js`) into `public/build`. The page is client-rendered
  (`INERTIA_SSR_ENABLED=false`). Fonts come from `public/fonts`; nothing loads from the internet.
- The app shell (`resources/js/layouts/AppShell.vue`) is the sidebar with six links, the skip link, toasts and the tooltip.
  Every page is Vue and the sidebar links are Inertia links, so there is no full page load between pages.
- The Settings page keeps the payroll password out of Laravel: it goes only to Electron through `window.hierSync` (see
  [INTERNAL-API.md](INTERNAL-API.md#settings)), and its two forms use separate Inertia error bags.
- The Users page (`resources/js/Pages/Users/Index.vue`, with `Components/UserTable.vue` and `EditUserDialog.vue`) saves a user
  with an Inertia `PUT` that runs the device write inside the request, not through the background actions below. The
  request can wait on the terminal while the single-threaded server is busy (see [INTERNAL-API.md](INTERNAL-API.md#users)).
- The Attendance page (`Pages/Attendance/Index.vue`, `Components/AttendanceTable.vue`) is read-only. Its **Export CSV** is a plain
  download link to `/attendance/export` (streamed with `lazy()`, UTF-8 BOM, formula-safe through `CsvSafe`); see
  [INTERNAL-API.md](INTERNAL-API.md#attendance).
- Mutations use the Inertia router (flash and errors come back as props). The device action calls use `fetch`
  (`resources/js/utils/api.js`) because they are background JSON calls.
- Details of the interface and how it is tested: [USER-GUIDE.md](USER-GUIDE.md), [DEVELOPMENT.md](DEVELOPMENT.md),
  [TESTING.md](TESTING.md).

## Device actions (Pull logs, Pull users, Test, Set device time)
A device call can take seconds, and the local server handles one request at a time, so an action never runs inside the
web request:

```
page ── POST /devices/{id}/actions ──► controller takes lock device-sync:{id}, writes state, spawns
                                       "artisan devices:run {id} {action} {uuid}" detached (no window)  ──► 202 {id}
page ── GET  /devices/{id}/actions/{uuid} every 1.5 s ◄── cache state {status, message}
child: DeviceActionRunner ► ZkemClient/LogSyncer ► bridge ► device, then records the final status, releases the lock
```
- **One lock per device** (`device-sync:{id}`, cache lock, 30-minute TTL) is shared by manual actions, `devices:auto-sync`
  and device removal. A second action gets `409`; auto sync skips a busy device; removing a busy device is refused.
- The lock owner token passes to the child in `DEVICE_ACTION_LOCK_OWNER`, so only the child (or the stale rule, by token)
  can release it.
- **State lives in the cache** (`device-action:{id}`, pointer `device-action-current:{device}`), so the cache must be
  shared between processes: Electron sets `CACHE_STORE=file`. The first final status wins, and a running entry older than
  30 minutes reads as an error. Full rules and status codes: [INTERNAL-API.md](INTERNAL-API.md#actions-api).
- The child survives the end of the request and was seen to survive the PHP server being killed (checked on a scratch
  `php -S` on this development machine). Behaviour when Electron itself quits, and in the packaged app, is **not verified yet**.
- Auto sync (`devices:auto-sync`, started by the Electron timer) writes the same kind of entry with action `auto-sync`,
  so the Devices page shows a card as busy while a timer run is on it, also after a reload.
- Hardware access still goes only through `ZkemClient` and `bridge/zkbridge.exe`.

## Timezone
The application timezone is **Asia/Manila** (`APP_TIMEZONE`, default in `config/app.php`; `desktop/php.ini` sets
`date.timezone` the same). Dates sent to the page are ISO 8601 with `+08:00`, "today" on the Devices page starts at
00:00 Manila time, and device punches (`punched_at`) stay device local time. The timezone changed from UTC, and values
the app stored in UTC earlier (sync log times, `sent_at`, `push_last_at`, last sync times) are not converted: they
read 8 hours off. This is accepted and there is no migration.

## Device bridge
PHP's COM layer can't pass the SDK's by-reference integer outputs, so `ZkemClient` runs `bridge/zkbridge.exe`
(`info`, `users`, `logs`, `settime`, `setuser`) and reads its JSON. Build it with `bridge/build.bat`. The SDK must be
registered once per PC (`sdk/register-sdk.bat`, as administrator). Devices accept one connection at a time, so a
manual action can fail while auto-sync is talking to the same device. Names come back truncated to about 8
characters from the SDK.

## Data model (SQLite)
| Table | Purpose |
|---|---|
| `devices` | Terminals: name, ip, port, machine number, **serial number**, auto-sync flags, last sync result |
| `device_users` | Users pulled from each device (`enroll_number` is unique **per device**), card number, enabled |
| `attendance_logs` | Punches: device, enroll number, `punched_at` (device local time, indexed), verify/in-out/work-code, `sent_at`, `push_error`. The `punched_at` index (migration `2026_12_05_000002`) is built on the first launch after the update, about 1 to 2 seconds on a year of data |
| `settings` | Key/value configuration (`push_*`, `auto_sync_*`, `installation_id`, …) |
| `sync_logs` | Activity history (type, level, device, message, records, duration, `reason`). Pruned after 30 days. `reason` is nullable and set by `LogPusher` on failed per-device push entries: `not_registered` (HTTP 404 "Unknown device.") or `failed` |

Punches are inserted with `insertOrIgnore` on `(device_id, enroll_number, punched_at)`, so re-pulling a device never
duplicates records.

## Push to Hier Payroll
See [PUSH-API.md](PUSH-API.md). In short: per-device requests to `POST /api/sync-local/v1/logs`; auto runs send
unsent logs plus today's logs; date-range runs resend everything in range; failures back off 2, 4, 8… up to 30 min.

## Performance notes
The PHP built-in server handles one request at a time. Opcache (in `desktop/php.ini`) and SQLite WAL
(`config/database.php`) keep pages fast while background jobs write; the Devices page probes each device with a 1 s
TCP connect timeout (a hostname lookup comes first and can add to it).
