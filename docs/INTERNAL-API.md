# Internal API (Devices page)

The endpoints the Devices page uses on the local Laravel server. They are internal: the only client is the app's own
Vue page, inside the Electron window, on a random loopback port. For the Hier Payroll HTTP contract see
[PUSH-API.md](PUSH-API.md).

Source: `routes/web.php`, `app/Http/Controllers/DeviceController.php`, `DeviceActionController.php`,
`app/Http/Resources/DeviceResource.php`, `app/Http/Requests/*`, `app/Services/DeviceActionStore.php`,
`DeviceSyncLock.php`. Tests: `tests/Feature/DevicesPageTest.php`, `DeviceMutationsTest.php`,
`DeviceActionsApiTest.php`, `DeviceHardeningTest.php`, `PayrollLinkStatusTest.php`, `ValidationMessagesTest.php`.

## Conventions
- Session cookie and CSRF protection like the rest of the app. A request without the CSRF token gets `419`. The page
  sends the token from the `XSRF-TOKEN` cookie in the `X-XSRF-TOKEN` header (Inertia and `resources/js/utils/api.js`
  do this) and `Accept: application/json` on the JSON calls.
- Form mutations are Inertia requests: they answer with a redirect back to the page (`302`, or `303` for `PUT` and
  `DELETE` with the Inertia header). Success and failure text arrives in the `flash` prop and field errors in `errors`.
  A validation failure is a redirect, not a `422`.
- The action endpoints answer JSON for `202`, `409`, `422`, `500` and the poll `200`, also without an `Accept` header. `404` and `419` are JSON only when the request sends `Accept: application/json` (the page always does, through `utils/api.js`); without it they are HTML pages.
- Dates are ISO 8601 strings in the application timezone, for example `2026-12-05T09:30:00+08:00` (see
  [ARCHITECTURE.md](ARCHITECTURE.md#timezone)), or `null`.
- The payroll password never reaches PHP or the page. No prop below carries it, the payroll username or the payroll URL.

## Page: `GET /devices` (Inertia component `Devices/Index`)
`GET /` redirects here. Every page prop except the shared ones is lazy, so a partial reload works
(`router.reload({ only: ['devices', 'stats'] })`). `flash`, `appVersion` and `errors` are always sent.

| Prop | Type | Notes |
|---|---|---|
| `devices` | array of device objects | Ordered by name. See below. |
| `stats` | `{devices, users, records, today}` | Integers. `today` counts punches since 00:00 in Asia/Manila. |
| `problem` | `string \| null` | Text of the ZKTeco SDK environment problem (for the "SDK not ready" banner), or `null`. |
| `sdkRegistered` | `bool` | `false` shows the **Register SDK** button. |
| `autoSync` | `{enabled: bool, minutes: int}` | Global auto sync setting. `minutes` is never below 5. |
| `payroll` | `{enabled: bool, configured: bool}` | See "Payroll status". |
| `appVersion` | `string` | Shared. `config('app.version')`: `APP_VERSION`, else the `version` in `package.json`. |
| `flash` | `{ok: string \| null, error: string \| null}` | Shared. Shown once as a toast. |
| `errors` | object | Shared validation errors, keyed by field name. |

The `problem`, `sdkRegistered`, `payroll` and `autoSync` props are skipped by a partial reload that asks only for
`devices` and `stats`. The page itself asks for `devices`, `stats`, `payroll` and `autoSync` when the window regains
focus.

### Device object
| Field | Type | Meaning |
|---|---|---|
| `id` | int | |
| `name`, `ip` | string | |
| `port`, `machine_number` | int | |
| `serial_number` | `string \| null` | Filled by **Test** or the first pull. |
| `auto_sync` | bool | This device's auto sync switch. |
| `users_count`, `logs_count` | int | Users and attendance records stored locally for the device. |
| `last_synced_at` | date or null | Last successful sync. |
| `last_sync_attempt_at` | date or null | Last attempt, successful or not. |
| `last_sync_ok` | `bool \| null` | Result of the last attempt. |
| `last_sync_message` | `string \| null` | Failure text (cut at 240 characters by `LogSyncer::syncAndRecord`). |
| `sync_failures` | int | Consecutive failed syncs. Reset to 0 by a successful sync. Manual pulls count too. |
| `last_push` | object or null | See below. |
| `running_action` | `{id: string, action: string} \| null` | The action running on this device now (also `auto-sync`), so a reload can resume polling. |

### `last_push`
`null` when the device has no push entry among the newest 200 push entries that have a device in `sync_logs` (see Known limitations).
Otherwise:

```
{ "status": "sent" | "failed" | "not_registered",
  "ok": bool, "records": int, "message": string, "at": date }
```

- `status` is `sent` when the newest push entry of the device is a success.
- `not_registered` when it is an error whose `reason` is `not_registered`. `LogPusher` writes that reason only when
  Hier Payroll answers HTTP 404 and the JSON `message` contains "unknown device" (case-insensitive).
- Every other failure (other 404 bodies, 401, 403, 422, 429, 5xx, a redirect, `success: false`, a connection error)
  is `failed`. Entries written before the `reason` column existed are `failed`.
- `ok`, `records`, `message` and `at` come from the entry itself.
- A device keeps its last entry until a newer push entry is written. A run with nothing to send writes none, so
  `not_registered` stays until a push succeeds.

### Payroll status
`payroll.enabled` is the setting `push_enabled === '1'`. `payroll.configured` is true when `push_url` passes
`LogPusher::normalizeUrl()` (HTTPS, or HTTP only when `APP_ENV=local`, no credentials in the URL) and `push_username` is
not blank. The page maps them like this, in this order:

1. `enabled` is false: **Push off**
2. `configured` is false: **Not configured**
3. `last_push` is `null`: **No push yet**
4. otherwise by `last_push.status`: **Sent N records**, **Failed**, **Not registered in Hier Payroll**

`configured` cannot know whether the password exists (only Electron keeps it). If it is missing, `logs:push` writes a
`skipped` entry with no device ("Username or password is not set.") and no device push entry, so each card keeps its
previous push status while `configured` stays true.

## Device form: `POST /devices`, `PUT /devices/{device}`
Validated by `DeviceRequest`. The field keys in `errors` are `name`, `ip`, `port`, `machine_number`.

| Field | Rule |
|---|---|
| `name` | required, string, max 100 |
| `ip` | required, string, max 100, `HostnameOrIpv4` |
| `port` | required, integer 1 to 65535 |
| `machine_number` | required, integer, 1 or higher |

`HostnameOrIpv4`: a value made only of digits and dots must be a valid IPv4 address; anything else must be a valid
hostname (labels of letters, digits and hyphens separated by dots). IPv6 is rejected.

Friendly attribute names used in messages: `name` = "device name", `ip` = "IP address or hostname", `port` = "port",
`machine_number` = "machine number". Messages (verified in `ValidationMessagesTest`):
- Missing name: "The device name field is required."
- Hostname-like, mixed, empty or over-long IP: "Enter a valid IPv4 address or hostname, for example 192.168.1.201 or device-01.local."
- Digits-and-dots IP that is not IPv4: "Enter a valid IPv4 address, for example 192.168.1.201."

Success flash: `Device added.` / `Device updated.` Only the four validated fields are stored (mass assignment of other
fields is ignored).

## `DELETE /devices/{device}`
Takes the device lock (`device-sync:{id}`) without waiting. If the device is busy it redirects back with
`flash.error` = "This device is busy (a sync or action is running). Try again when it finishes." and deletes nothing.
Otherwise it deletes the device with its users and attendance logs (cascade), clears its action state and flashes
`Device removed (local data deleted).` Nothing is changed on the terminal.

## Other mutations
- `POST /auto-sync`: `enabled` required boolean (`true`/`false`, `1`/`0` or `"1"`/`"0"`; the Settings page sends a real `true`/`false`; the strings `"true"`, `"false"` and `"on"` are rejected), `minutes` required integer 5 to 1440.
  Attribute names "auto sync" and "sync interval". Flash `Device auto-sync settings saved.` Writes a `settings` sync log entry
  when a value changed. Used by the Settings page; the Devices page does not call it. See [Settings](#settings).
- `POST /devices/{device}/toggle-auto`: flips the device's `auto_sync`. Flash "Auto sync enabled for NAME." / "disabled".
- `POST /sdk/register`: registers the ZKTeco SDK (UAC prompt). Flash `ZKTeco SDK registered.` or the error text.

## Settings
Source: `SyncSettingsController`, `SyncSettingsRequest`, `AutoSyncSettingsRequest`, `resources/js/Pages/Settings/Index.vue`,
`electron/preload.js`, `electron/main.js`. Tests: `tests/Feature/SettingsPageTest.php`, `SettingsAutoSyncFormTest.php`,
`ValidationMessagesTest.php`, `LogPushTest.php`; `tests/js/settingsPage.spec.js`; `tests/e2e/settings.spec.js`.

### Page: `GET /settings` (Inertia component `Settings/Index`)
Both props are lazy (partial reload works). `flash`, `appVersion` and `errors` are shared as on Devices. No secret is
sent: the payroll password is never read by PHP (a test checks that no secret is in the page data).

| Prop | Type | Notes |
|---|---|---|
| `payroll` | `{enabled, url, username, interval, httpAllowed}` | `enabled` bool (`push_enabled === '1'`); `url`, `username` strings (empty when not set); `interval` int 1 to 60 (`LogPusher::intervalMinutes()`, default 2); `httpAllowed` true only when `APP_ENV=local` (the page then uses a plain text input for the URL so `http://` can be typed). |
| `autoSync` | `{enabled, minutes}` | `enabled` bool (default on); `minutes` int, clamped to 5 to 1440 (default 30). |

### `POST /payroll-sync` (route `sync.save`): payroll push settings
Fields: `enabled`, `url`, `username`, `interval`. The password is not a field and is ignored if sent. The only caller is
the Settings page. Validated by `SyncSettingsRequest`:

| Field | Rule |
|---|---|
| `enabled` | Absent or `null` means off. `true`/`false`, `1`/`0`, `"1"`/`"0"` and `"true"`/`"false"` are accepted; anything else (an array, `"abc"`, `"on"`, `2`) is a validation error on `enabled`, never a 500. The Vue form always sends a real `true` or `false`. |
| `url` | Required only when `enabled` is on (whitespace counts as empty). Max 255. When not empty it must pass `LogPusher::normalizeUrl` (HTTPS, or HTTP only when `APP_ENV=local`, a host, no credentials in the URL), also with push off. Empty is stored as `''`. |
| `username` | Required only when `enabled` is on. Max 255. Trimmed; empty is stored as `''`. |
| `interval` | Optional whole number 1 to 60. Absent or blank is saved as 2. |

Attribute names: `enabled` = "push switch", `url` = "website address", `username` = "username", `interval` = "auto push
interval". Messages:
- URL missing with push on: "Enter the website address."
- Username missing with push on: "Enter the username."
- Interval not a whole number from 1 to 60: "Enter a whole number from 1 to 60."
- URL not valid: "Enter a valid https:// website address."

Responses: success is a redirect back with `flash.ok` = `Payroll sync settings saved.` Failure is a redirect back with the
messages in the error bag `payroll`, and nothing is saved (no partial save). On success only: a `settings` sync log
entry summarising the changes (for example "Website URL cleared, username cleared."; none when nothing changed), and the
retry wait is cleared (`push_failures` and `push_next_attempt_at` set to 0).

### `POST /auto-sync`: device auto-sync settings
`enabled` required boolean (see Other mutations), `minutes` required whole number 5 to 1440. Message for a bad `minutes`
(missing, not a whole number, out of range): "Enter a whole number from 5 to 1440." Success flash: `Device auto-sync settings
saved.` Errors go to the error bag `autoSync`.

### Error bags
The two forms use the Inertia error bags `payroll` and `autoSync`, so an error on one card (for example on `enabled`)
never shows on the other. The bag name is set in the Form Request (`$errorBag`) and in the Vue `useForm` post
(`errorBag`). The shape of the `errors` prop depends on the request header `X-Inertia-Error-Bag`:
- With the header (the Inertia client sends it when `errorBag` is set, as the Settings page does), the errors arrive **flat**:
  `errors = { url: "Enter the website address." }`.
- Without the header the errors are **nested** under the bag name: `errors = { payroll: { url: "..." } }`.

An error on a key that has no field on the page (for example `enabled`) is shown as an error toast.

### Electron bridge (`window.hierSync`)
Defined in `electron/preload.js`, handled in `electron/main.js`. It exists only inside the desktop app; in a plain browser
`window.hierSync` is missing and the Settings page shows "Open this page in the Hier Sync Local desktop app to set the
password and test the connection." and hides the password field and the Test and Remove buttons. Every handler first
checks that the sender is the app's own page (`trusted(event)`); an untrusted sender gets `false` (`hasPassword`) or `{ok: false, message: 'Not allowed.'}`.

| Method | Returns | What it does | Used by Settings |
|---|---|---|---|
| `hasPassword()` | `true`/`false` | Whether the encrypted password file exists. Never returns the password. | Yes (pill and "No password" hint) |
| `setPassword(password)` | `{ok, message}` | Saves the password with `safeStorage` (Windows protected storage) in user data. Refuses an empty or over 512 characters value ("Invalid password.") and a PC without secure storage ("Secure storage is not available on this PC, so the password was not saved."). | Yes (Save settings, only when a password was typed) |
| `clearPassword()` | `{ok}` | Deletes the saved password file. | Yes (Remove password) |
| `testConnection()` | `{ok, message}` | Runs `logs:push --test` with the saved settings and saved password. | Yes (Test connection) |
| `pushNow()` | `{ok, message}` | Runs a push. | No (unused) |
| `pushRange(from, to)` | `{ok, message}` | Pushes a date range (`YYYY-MM-DD`, validated in `main.js`). | No (Payroll Sync page, still Blade) |

The password rule: the password goes page, then `window.hierSync.setPassword`, then Electron `safeStorage`, then the
`HIER_PUSH_PASSWORD` environment variable of the `artisan` child. It is a plain Vue `ref`, not part of the form data, so it
is never in a request to Laravel, the page data, Inertia history or storage. It is not trimmed (spaces count) and the
input allows 512 characters. `testConnection()` uses the settings already saved, not the form.

Save order on **Save settings**: if a password was typed, `setPassword` runs first. If it fails, an error toast shows
and nothing is posted. If it succeeds and the `POST /payroll-sync` then fails validation, the toast "Password saved. Other
settings were not saved yet." shows.

## `GET /devices/{device}/status`
Reachability probe: `{"connected": true|false}`. It opens a TCP connection to the device with a 1 second timeout. It
does not talk to the SDK. The local server is single-threaded, so an unreachable device holds the server while it waits.
The 1 second timeout covers the TCP connect; a hostname is resolved first, and a slow DNS lookup can add to it (not
measured). The page probes devices one after another, with no polling timer: on page load, on **Recheck**, after a
**Test** action, and for a device that is added or whose address or port changed.
It is the *Device link* status.

## Actions API
Runs a device action in a separate process so a slow terminal never blocks the server.

### Start: `POST /devices/{device}/actions`
Body: `{"action": "sync-logs" | "sync-users" | "test" | "sync-time"}`.

| Action | What it does | Success message |
|---|---|---|
| `sync-logs` | Pull attendance (`LogSyncer::syncAndRecord`) | `Attendance synced: N new record(s).` |
| `sync-users` | Pull users, keep full display names unless the device name changed | `Users synced: N on device.` |
| `test` | Connect, read serial number and device time, save the serial | `Connected. Serial: X. Device time: Y` |
| `sync-time` | Set the device clock to this PC's time | `Device clock set to this PC's time.` |

`auto-sync` is a valid action value for stored entries (the timer writes them) but is rejected here.

| Status | Body | When |
|---|---|---|
| `202` | `{"id": "<uuid>", "status": "running"}` | Started. |
| `404` | Laravel not-found (HTML unless `Accept: application/json`) | Unknown device. |
| `409` | `{"message": "Another action is already running on this device.", "id": "<uuid>" \| null}` | The device lock is held. `id` is the running action's id, or `null` when the lock is held without an entry (for example during a delete). |
| `419` | | Missing or expired CSRF token. |
| `422` | `{"message": "...", "errors": {"action": ["..."]}}` | Missing, unknown, array or wrong-case action, or `auto-sync`. |
| `500` | `{"message": "Could not start the action: <reason>"}` | The process could not be spawned. The lock is released and no state is left. |

### Poll: `GET /devices/{device}/actions/{id}`
`id` must be a UUID (the route constraint answers `404` otherwise; HTML unless `Accept: application/json`).

| Status | Body |
|---|---|
| `200` | `{"status": "running" \| "ok" \| "error", "message": string \| null}` |
| `404` | Unknown, expired, or belonging to another device. |

Cheap: cache reads only. The page polls every 1.5 seconds. After 3 failed polls in a row it gives up with "Lost contact
with the background action. Reload to check the result."

Messages: a refused clock update is status `error` with `Device refused the time update.`; a failed `sync-logs` carries
`last_sync_message` and the status of `last_sync_ok`; any exception becomes `error` with the exception message.

### How it works
1. The controller takes the per-device lock `device-sync:{id}` (cache lock, TTL 30 minutes) before spawning, so two
   requests cannot both start. `auto-sync`, manual actions and delete all use this one lock. If the lock is held, the
   controller first looks at the current entry once (a stale entry frees its lock) and tries the lock again before
   answering `409`.
2. It writes the state `device-action:{id}` = `{device_id, action, status, message, started_at, finished_at}` and the
   pointer `device-action-current:{device_id}` (feeds `running_action`); the owner token is kept under `device-action-owner:{id}`.
3. It spawns `artisan devices:run {device} {action} {id}` detached (`start /B`, no window), passing the lock owner token
   in the environment variable `DEVICE_ACTION_LOCK_OWNER`. The child restores and releases that lock in `finally`.
4. The child runs `DeviceActionRunner` and records the final status. If the device does not exist (for example a manual CLI run with an unknown id, or after the 30-minute lock expired) it records `error` with `Device no longer exists.`

Rules:
- **First final status wins.** Once an entry is `ok` or `error` it is never overwritten. A late child cannot change a
  final status (its database side effects still apply).
- **Stale rule.** A `running` entry whose `started_at` is strictly more than 30 minutes old (compared at whole seconds)
  reads as `error` with "Action timed out or was interrupted.", saved on the first look. Only the lock owned by that
  entry's own token is released, and only if the timeout was the first final status. A lock held by someone else is kept.
- **Lifetimes.** A running entry lives 2 hours (so the timeout error can still be read); a finished one 1 hour.
- **Lock behaviour.** A late child cannot release a lock now owned by someone else. `devices:auto-sync` takes the same
  lock without waiting, skips a busy device (it does not update `last_sync_attempt_at`), re-checks that the device is due
  after taking the lock, writes an `auto-sync` entry and releases in `finally`. `--force` also respects the lock.
- `devices:run` rejects bad arguments (including `auto-sync`) with exit code 1 and no device I/O.
- The locks and state use the default cache store. The desktop shell sets `CACHE_STORE=file`, which works across
  processes. A store that is not shared between processes would break the hand-off.

## Known limitations
- `last_push` is read from the newest 200 push entries that have a device in `sync_logs` (run-level entries without a device do not count). A device whose last push is older than those has
  `last_push: null` ("No push yet") although it was pushed before.
- `payroll.configured` cannot see the password. A missing password is a skipped run, not a failed device.
- The Payroll link is recorded data, not a live probe; there is no "Test payroll connection" on the Devices page
  (Settings has Test connection).
- `GET /devices/{device}/status` can hold the single-threaded server for up to its 1 s connect timeout per unreachable device (more if a hostname lookup is slow).
- A failed manual **Pull logs** raises `sync_failures` too, so "Auto sync failed N times in a row" also counts manual
  failures (the counter belongs to the device, not to the timer).
- Timestamps written in UTC by earlier versions read 8 hours off (see [CHANGELOG.md](../CHANGELOG.md)).
- Cached action state is lost if the cache folder is cleared; the page then shows the "no longer available" error for a
  poll in progress.
- There is no authentication: anyone who can reach the loopback port can call these endpoints.
- Not verified yet: detached child processes under a real Electron run and the packaged installer (proven with a
  scratch `php -S` started like Electron on this development machine), a real device, and `419` in a real browser
  session (only with mocks).
