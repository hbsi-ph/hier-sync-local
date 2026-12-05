# Internal API (Devices, Users and the other pages)

The endpoints the app's Vue pages use on the local Laravel server (Devices first, then Settings, Payroll Sync, Sync logs and [Users](#users)). They are internal: the only client is the app's own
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
(`errorBag`). The server **always nests** the errors under the bag name, with or without the `X-Inertia-Error-Bag` header:
`props.errors = { payroll: { url: "Enter the website address." } }` (the server only unwraps the default bag). Only the
Inertia client flattens them, and only for `useForm` visits that name the bag (as the Settings page does), so
`form.errors.url` is a plain string in the component.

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
| `pushRange(from, to)` | `{ok, message}` | Pushes a date range (`YYYY-MM-DD`, validated in `main.js`). | No (Payroll Sync page) |

The password rule: the password goes page, then `window.hierSync.setPassword`, then Electron `safeStorage`, then the
`HIER_PUSH_PASSWORD` environment variable of the `artisan` child. It is a plain Vue `ref`, not part of the form data, so it
is never in a request to Laravel, the page data, Inertia history or storage. It is not trimmed (spaces count) and the
input allows 512 characters. `testConnection()` uses the settings already saved, not the form.

Save order on **Save settings**: if a password was typed, `setPassword` runs first. If it fails, an error toast shows
and nothing is posted. If it succeeds and the `POST /payroll-sync` then fails validation, the toast "Password saved. Other
settings were not saved yet." shows.

## Payroll Sync and Sync logs
Source: `SyncSettingsController::index`, `SyncLogController`, `SyncLogFilterRequest`, `routes/web.php`,
`resources/js/Pages/PayrollSync/Index.vue`, `resources/js/Pages/SyncLogs/Index.vue`, `electron/main.js`. Tests:
`tests/Feature/PayrollSyncPageTest.php`, `SyncLogsPageTest.php`, `LogPushTest.php`; `tests/js/{syncLogsUtils,pushRange,payrollSyncPage,syncLogsPage}.spec.js`;
`tests/e2e/{payroll-sync,sync-logs}.spec.js`.

### Page: `GET /payroll-sync` (route `sync.index`, Inertia component `PayrollSync/Index`)
Props are lazy (partial reload works). `flash`, `appVersion` and `errors` are shared. No secret is sent.

| Prop | Type | Notes |
|---|---|---|
| `interval` | int 1 to 60 | `LogPusher::intervalMinutes()`. |
| `push` | `{enabled, configured}` | Same rule as the Devices `payroll` prop: `configured` = valid normalized URL and a non-blank username. |
| `last` | `{at, ok, message, nextAttemptAt}` | `at`: ISO 8601 with `+08:00` or `null`. `ok`: `true` for `'1'`, `false` for `'0'`, `null` when never run. `message`: string or `null`. `nextAttemptAt`: ISO string only when the last push failed (`push_last_ok === '0'`) and the retry time is in the future, else `null`. |
| `unsent` | int | `LogPusher::unsentCount()`: attendance rows with no `sent_at` and no `push_error`. |
| `waitingForSerial` | int | `LogPusher::waitingForSerialCount()`: unsent rows whose device has no serial number yet. |

The page asks for `last`, `unsent`, `waitingForSerial`, `push` and `interval` again after a range push and when the window
regains focus (not while a push is running).

### Push range (Electron bridge)
The range form uses only `window.hierSync.pushRange(from, to)` (see [Electron bridge](#electron-bridge-windowhiersync)). It
returns `{ok, message}`. `electron/main.js` accepts dates matching `YYYY-MM-DD` and answers:
- "Not allowed." for an untrusted sender;
- "Pick a start or end date." when both are empty;
- "Invalid date." for a malformed value;
- "A push is already running. Try again in a moment." when a push is in progress.

One date alone means no limit on the other side. The page shows a success toast for `ok`, an info toast for "Push to Hier
Payroll is turned off.", and an error toast for any other `ok: false` or a rejected call. It checks the range itself first
and shows these messages inline (not as toasts): "Pick a start or end date.", "The start date is after the end date." and,
for a half-typed date, "Enter a complete date." Without the bridge the form is hidden and the page says "Open this page in
the Hier Sync Local desktop app to push logs."

### Page: `GET /sync-logs` (route `sync-logs.index`, Inertia component `SyncLogs/Index`)
| Prop | Type | Notes |
|---|---|---|
| `logs` | `{data, current_page, last_page, per_page, total, prev_url, next_url}` | 50 per page (`per_page: 50`), newest first. `data` items: `{id, time, type, type_label, level, device_name, device_serial, records, duration_ms, message}`; `time` is ISO 8601 `+08:00`. `prev_url` and `next_url` are relative paths such as `/sync-logs?page=3&level=error` built from the whitelisted filters only; `page` is left out for page 1; `null` at the ends. |
| `filters` | `{device_id, type, level, from, to}` | The applied, valid filters as strings or `null` (`device_id` normalised, for example `"7"`). A rejected raw value is never echoed (field `null` plus an error). |
| `options` | `{devices, types, levels}` | `devices`: `[{id, name}]` by name; `types`: `[{value, label}]` (push, device_sync, pull_users, test, settings, skipped); `levels`: success, error, warning, info. |
| `retention` | int | 30 (days). |
| `stats` | `{errors24h, pushed24h}` | Error entries in the last 24 hours; records pushed successfully in the last 24 hours. |

### Filter parameters and validation (`SyncLogFilterRequest`, shared by the page and the export)
| Param | Rule |
|---|---|
| `device_id` | integer, 1 or more, must exist in `devices`. |
| `type` | string, one of the known type keys. |
| `level` | string, one of `success`, `error`, `warning`, `info`. |
| `from`, `to` | `YYYY-MM-DD` and a real calendar date (2026-02-30, 0000-00-00, 99999-01-01 and datetimes are rejected). `to` before `from` is an error on `to`; it is checked only when both dates are individually valid; equal dates are valid; one date alone is valid. |

Blank values (`from=%20`) count as absent, arrays fail validation, unknown extra parameters are ignored. Messages:
- Bad date: "Enter a valid date, for example 2026-12-05."
- End before start: "The end date can't be before the start date."
- "Choose a device from the list." / "Choose a type from the list." / "Choose a level from the list." (for every failing rule, also an unknown or deleted device in an old bookmark).

### Invalid filters, `page` and the `filters` error bag
- **Invalid filter** (page or export): HTTP 302, never a 500. The redirect goes to a **relative** `/sync-logs?` plus only the
  valid, non-errored filters, in the order `device_id`, `type`, `level`, `from`, `to`; `page` is dropped; the Referer is
  never used. Errors are in the error bag `filters`. The target holds no invalid key, so it loads normally (one hop, no
  loop). Example: `?device_id=999&type=push&from=garbage&to=2026-12-01` goes to `/sync-logs?type=push&to=2026-12-01`.
  (Laravel sends the `Location` header as an absolute same-origin URL; the path is as above.)
- **`page`** is not part of the validation. A junk value (`abc`, `0`, `-3`, `1.5`, an array) redirects to the filters URL
  without `page` and without an error. A page past the end (also a huge number) redirects to the last page (page 1 when
  there is nothing). The export ignores `page`.
- **Error shape:** the server **always nests** validation errors under the bag name, for example
  `props.errors.filters.from`, with or without the `X-Inertia-Error-Bag` header (the server only unwraps the default bag).
  The Inertia client flattens them only for `useForm` visits that name the bag. The Sync logs page reads
  `props.errors.filters` on load and after each response, and keeps a flat read only as a fallback. It shows the message
  under the field and focuses the first invalid field.

### Export: `GET /sync-logs/export` (route `sync-logs.export`)
Downloads `sync-logs-YYYYMMDD-HHMMSS.csv` (`Content-Type: text/csv`) with the same filters and the same validation as the
page, covering every matching row (no paging). Invalid filters redirect to `/sync-logs` as above, with the message. The page
builds the link from the **applied** filters (`props.filters`, empty keys and `page` omitted), so it changes only after
**Filter**. It is a plain `<a download>`; there is no bridge method (see the manual check in [TESTING.md](TESTING.md)).
- Columns: `Time,Type,Level,Device,Serial,Records,"Duration ms",Message` (`fputcsv` quotes the header cell with a space;
  it parses to the same name). `Time` is `Y-m-d H:i:s` in the app timezone; `Level` is lowercase.
- **Formula neutralisation:** a text cell (Time, Type, Level, Device, Serial, Message) goes through `App\Support\CsvSafe::cell()`
  (shared with the Attendance export, see [Attendance](#attendance)): it gets a `'` prefix when it starts with `=`, `+`, `-`, `@`,
  a tab, a carriage return or a newline, or has only spaces, tabs, line breaks, NUL or a no-break space before one of `=+-@`,
  so a spreadsheet does not run it. Records and Duration stay numeric or
  blank. Quoting follows RFC 4180 (explicit empty escape character, no PHP 8.4 deprecation text); there is no BOM.

### Removed
The route `sync.retry-rejected` (`POST /payroll-sync/retry-rejected`, now 404), `SyncSettingsController::retryRejected`,
`LogPusher::retryRejected()` and `rejectedCount()`, the rejected-records banner and list, and the Blade views
`sync/index.blade.php` and `sync-logs/index.blade.php`. The push code never recorded rejected rows, because Hier Payroll
returns no per-record results ([PUSH-API.md](PUSH-API.md)). A dead `$rejected` variable and its ", N rejected by the server"
message branch remain in `LogPusher::push()` (follow-up, not changed). `POST /payroll-sync` (`sync.save`) stays: Settings
uses it.

## Users
Source: `app/Http/Controllers/UserController.php`, `app/Http/Requests/UserFilterRequest.php`, `UserUpdateRequest.php`,
`resources/js/Pages/Users/Index.vue`, `Components/UserTable.vue`, `Components/EditUserDialog.vue`, `utils/users.js`,
`utils/filters.js`. Tests: `tests/Feature/UsersPageTest.php`, `UserUpdateTest.php`, `UserEnabledTest.php`;
`tests/js/usersPage.spec.js`; `tests/e2e/users.spec.js`, `users-qa.spec.js`.

### Page: `GET /users` (route `users.index`, Inertia component `Users/Index`)
All props are lazy (partial reload works). `flash`, `appVersion` and `errors` are shared.
| Prop | Type | Notes |
|---|---|---|
| `users` | `{data, current_page, last_page, per_page, total, prev_url, next_url}` | 50 per page (`per_page: 50`). `data` items: `{id, enroll_number, name, display_name, shown_name, card_number, enabled, device_id, device_name}`. `name` is as stored on the device; `display_name` and `card_number` are `null` when empty; `shown_name` is the display name, else the name, else `''`; `enabled` is a boolean. Order: device, enroll number (numeric), then id (stable paging). `prev_url` and `next_url` are relative (`/users?page=3&device_id=7&q=jane`), built from the whitelisted filters only, `page` left out for page 1, `null` at the ends. |
| `filters` | `{device_id, q}` | The applied, valid filters as strings or `null` (`device_id` normalised, `q` trimmed). A rejected raw value is never echoed. |
| `options` | `{devices}` | `[{id, name}]` ordered by name. |
| `problem` | string or null | `SdkEnvironment::problem()`. |
| `sdkRegistered` | bool | Passed by this controller (it is not a shared prop). |

### Filter parameters (`UserFilterRequest`)
| Param | Rule |
|---|---|
| `device_id` | nullable integer, 1 or more, must exist in `devices`. Leading zeros are normalised (`007` is device 7). |
| `q` | nullable string, at most 100 characters (counted in characters, after trimming). Blank or whitespace only counts as absent. |
| `page` | Not validated (see below). |

Search matches `name`, `display_name`, `enroll_number` and `card_number` with `LIKE ? ESCAPE '\'`; `\`, `%` and `_` are
escaped, so they match literally. Letter case is ignored for ASCII only (SQLite). Both filters combine with AND. A search of
`0` is applied like any other text. Unknown parameters are ignored.

Messages (bag `filters`): `device_id` for every failing rule, arrays included: "Choose a device from the list."; `q` for
a too long text or an array: "Search text can be up to 100 characters."

Invalid filters behave as on Sync logs: HTTP 302, never a 500, to a relative `/users?` plus only the valid,
non-errored filters (order `device_id`, `q`; `page` dropped; the Referer is never used), errors nested under the bag
name (`props.errors.filters.device_id` and `.q`). One hop, no loop. A junk `page` (`abc`, `0`, `-3`, `1.5`, an array)
redirects to page 1 with the filters and no error; a page past the end (also a huge number) redirects to the last page; an
empty result goes to `/users`. The page reads `props.errors.filters` on load and after each visit, shows the message
under the field and focuses the first invalid field.

### `PUT /users/{user}` (route `users.update`): write a user to the device
Validated by `UserUpdateRequest` (error bag `user`, nested as `props.errors.user.name|card_number|enabled`); only its own
helpers feed the controller, so extra fields are ignored. An Inertia `PUT` is answered with `back()` (303; 302 otherwise).
An unknown or non-numeric id is a 404.
| Field | Rule |
|---|---|
| `name` | nullable string, at most 60 characters: "Enter a name of up to 60 characters." Blank or whitespace means leave the name alone. The device gets the first 24 characters. A name of `0` is a name. |
| `card_number` | nullable, digits only, 1 to 10 (`digits_between`): "Enter 1 to 10 digits, or leave it empty to clear the card." (also for arrays, decimals, signs and non-Latin digits). Blank, null, absent or all zeros (`0`, `0000000000`) clear the card: the device gets `''` and the stored card becomes `null`; the duplicate check is skipped. |
| `enabled` | nullable boolean (`true`, `false`, `1`, `0`, `"1"`, `"0"`). Absent, `null` and blank mean leave the device state alone (`setUser` gets `null`). Anything else (`maybe`, `on`, `2`, arrays) is a field error with Laravel's default boolean message. The Vue form always sends `true` or `false`. |

- **Duplicate card:** checked in the Form Request (`after` hook) before any device call. The card is compared numerically
  (leading zeros stripped) with the other users of the same device (`007` equals `7`, `42` equals `0042`, `7` is not `70`;
  the same card on another device or the user's own card is fine). It is returned only as a field error on `card_number`
  (bag `user`): "Card N is already assigned to another user on this device." (N as typed). No device call, no `SyncLog`, no
  flash.
- **Success:** the write runs inside the request through `ZkemClient`. `flash.ok` is "Updated #7 on Door." or, when the device
  keeps a shorter name, `Updated #7. The device stores "X"; the full name is kept in this app.` `SyncLog` rows (type
  `settings`): "User #7 enabled on the device." or "disabled", and the "Device stores ... kept in this app." note.
- **Device failure** (connect or write): `flash.error` with the exception message, the database unchanged, no `SyncLog`,
  never a 500. A flash error is a successful Inertia visit, so the page checks `flash.error` before it closes the dialog.
- **Partial write:** the device write worked but the local update failed: `flash.error` "Saved to the device, but this app
  could not update its copy. Pull users to refresh." No `SyncLog`.
- **How long a request can take:** the write blocks the single-threaded local server. A host or port that cannot be reached
  fails after at most 3 seconds (the TCP probe in `ZkemClient::connect()`). If the terminal accepts the connection and then
  stalls there is no limit in the app (`shell_exec` without a timeout, no SDK timeout in the bridge, `max_execution_time=0`);
  the SDK is said to block a minute or more. A normal save is a few seconds. Not measured on hardware. The page sets no client
  timeout; it shows "Saving to device…" and, after about 8 seconds, "Still waiting for the device…".

### Users page behaviour
- Saving uses the Inertia `PUT` (`useForm`, `errorBag: 'user'`), not the background actions API.
- During the save the dialog is locked: fields read-only, Esc, **Cancel** and a second submit are ignored.
- The dialog is filled again from the clicked row on every open; **Cancel** drops edits. After a failure the typed values stay.
- Card input is filtered to digits as the user types, pastes or composes text (`maxlength=10`).
- If the saved row leaves the current list, focus moves to the "User list" heading and the status line announces the count.

### Removed
The Blade view `resources/views/users/index.blade.php`. The route names stay.

### Known limitations (Users)
- The write is synchronous: the whole app waits while the terminal answers, and a stalled terminal has no time limit.
- Search ignores case for A to Z only.
- A cleared card is stored as `null`: the bridge (`ReadCard` in `bridge/ZkBridge.cs`) turns a read-back of exactly `0` into an
  empty card, for saves and for pulls. A differently padded zero (for example `0000000000`) would not be mapped and would be
  stored as it is; the real terminal has not been checked for this (manual check M-02 in
  [TESTING.md](TESTING.md#manual-hardware-checklist-users-not-verified-yet)).
- Creating and deleting users, bulk changes and administrator rights are not supported.
- The real write (name, card, enabled, truncation) has not been run on a terminal.

## Attendance
Source: `app/Http/Controllers/AttendanceController.php`, `app/Http/Requests/AttendanceFilterRequest.php`,
`app/Support/CsvSafe.php`, `app/Models/AttendanceLog.php`, `resources/js/Pages/Attendance/Index.vue`,
`Components/AttendanceTable.vue`, `utils/attendance.js`, `utils/filters.js`. Tests: `tests/Feature/AttendancePageTest.php`,
`AttendanceExportTest.php`, `tests/Unit/CsvSafeTest.php`; `tests/js/attendancePage.spec.js`; `tests/e2e/attendance.spec.js`,
`attendance-qa.spec.js`.

### Page: `GET /attendance` (route `attendance.index`, Inertia component `Attendance/Index`)
All props are lazy (partial reload works). `flash`, `appVersion` and `errors` are shared. The page is read-only.
| Prop | Type | Notes |
|---|---|---|
| `logs` | `{data, current_page, last_page, per_page, total, prev_url, next_url}` | 50 per page (`per_page: 50`). Order `punched_at` desc, then `id` desc (stable paging). `data` items: `{id, enroll_number, name, punched_at, date_label, time_label, in_out_mode, in_out_label, in_out_kind, verify_label, device_id, device_name}`. `prev_url` and `next_url` are relative (`/attendance?page=3&device_id=7`), built from the whitelisted filters only, `page` left out for page 1, `null` at the ends. |
| `filters` | `{device_id, enroll, from, to}` | The applied, valid filters as strings or `null`. A rejected raw value is never echoed. |
| `options` | `{devices}` | `[{id, name}]` ordered by name. |
| `exportUrl` | string | `/attendance/export`, plus `?device_id=..&enroll=..&from=..&to=..` for the valid filters only. Never carries `page`. |

Row fields:
- `punched_at` is ISO 8601 with the Manila offset (`2026-12-05T14:03:09+08:00`). `date_label` is `5 Dec 2026` and `time_label`
  is `14:03:09` (24-hour). They are the terminal's clock, shown as stored.
- `name` is the device user's display name, else the name, else `null` (empty and whitespace-only become `null`; the page shows
  "Unknown"). It comes from a 1:1 left join on `device_users` by **device and enroll number**, so it is never matched by
  enroll number alone, and no `DeviceUser` is loaded for the whole table.
- `in_out_label` (`AttendanceLog::IN_OUT_MODES`): 0 "Check in", 1 "Check out", 2 "Break out", 3 "Break in", 4 "Overtime in",
  5 "Overtime out"; any other mode is "Mode N" (for example "Mode 7"). `in_out_kind`: modes 0, 3, 4 are `in`; 1, 2, 5 are
  `out`; anything else is `other`.
- `verify_label` (`VERIFY_MODES`): Password, Fingerprint, Card, Face and combinations; an unknown mode shows its number.
- The page costs 4 queries (count, rows, device eager load, device options), or 5 with a device filter (the `exists` check); a test allows at most 5.

### Filter parameters (`AttendanceFilterRequest`, shared by the page and the export)
| Param | Rule |
|---|---|
| `device_id` | nullable integer, 1 or more, must exist in `devices`. Leading zeros are normalised (`007` is device 7). |
| `enroll` | nullable string, trimmed, at most 24 characters. Exact match (strict `!== null` checks, so `0` and `00` filter). Blank or whitespace only counts as absent. |
| `from`, `to` | nullable `Y-m-d` and a real date (round trip, so `2026-02-30` and `0000-00-00` fail). Empty string counts as absent. Bounds use the start of the `from` day and the end of the `to` day in the app timezone (Asia/Manila), so both days are included. |
| `to` before `from` | Only checked when both dates are valid on their own. Equal dates and a single date are fine. |
| `page` | Not validated (see below). The export ignores it. |

Messages (bag `filters`): `device_id` for every failing rule, arrays included: "Choose a device from the list."; `enroll`
(too long or an array): "Enter up to 24 characters."; `from` and `to` (bad format, impossible date, array): "Enter a valid
date, for example 2026-12-05."; `to` only, for a reversed range: "The end date can't be before the start date." The half-typed
date message "Enter a complete date." is produced in the browser only (shared constant `PARTIAL_DATE` in `utils/filters.js`).

Invalid filters behave as on Sync logs and Users: HTTP 302, never a 500, to a relative `/attendance?` plus only the valid,
non-errored filters (order `device_id`, `enroll`, `from`, `to`; `page` dropped; the Referer is never used), errors nested
under the bag name (`props.errors.filters.device_id|enroll|from|to`). One hop, no loop. For a reversed range the error is
on `to`, `to` is dropped and a valid `from` still applies. A junk `page` (`abc`, `0`, `-3`, `1.5`, an array) redirects to the
page without `page` and no error; a page past the end (also a huge number) redirects to the last page; an empty result
goes to `/attendance` with the filters kept. The page reads `props.errors.filters` on load and after each visit, shows the
message under the field and focuses the first invalid field.

### Export: `GET /attendance/export` (route `attendance.export`)
Same request class and the same filters as the page, covering every matching row (no paging), in page order (`punched_at`
desc, `id` desc), streamed with `lazy()`. Invalid filters redirect to `/attendance` as above (the export never returns a CSV of
unfiltered data).
- **Response:** `Content-Type: text/csv; charset=UTF-8`, `Content-Disposition: attachment; filename=attendance-YYYYMMDD-HHMMSS.csv`
  (Manila time).
- **Body:** one UTF-8 byte-order mark (`EF BB BF`, written once before the header), then the header
  `Device,"Enroll No",Name,"Punched At",Type,Verify` (`fputcsv` quotes the two cells with a space; parsed, the names are
  exactly Device, Enroll No, Name, Punched At, Type, Verify), then one row per log. Punched At is `Y-m-d H:i:s`, unchanged.
  Type uses the same labels as the page ("Check in", ..., "Mode N"). Zero matches: BOM and header only, HTTP 200.
- **Quoting:** `CsvSafe::put()` calls `fputcsv($out, $row, ',', '"', '')` (explicit empty escape character, RFC 4180 quoting; no PHP
  8.4 deprecation text). Commas, quotes and newlines are quoted.
- **Formula neutralisation:** `CsvSafe::cell()` prefixes `'` to the text cells (Device, Enroll No, Name, Type, Verify) when the
  value starts with `=`, `+`, `-`, `@`, a tab, a carriage return or a newline, or when only spaces, tabs, line breaks, NUL or
  a no-break space come before one of `=`, `+`, `-`, `@`. It has a byte-level fallback so invalid UTF-8 cannot bypass the
  rule. Full-width look-alikes (`＝`) are not escaped. The Sync logs export uses the same helper (it adds no BOM).
- The page builds the link from the **applied** filters (`exportUrl`), so it changes only after **Filter**. It is a plain
  `<a href download>`, never an Inertia visit; there is no bridge method and Electron has no `will-download` handler, so
  Chromium's default Save dialog is expected (manual check X-07 in [TESTING.md](TESTING.md#manual-electron-checklist-not-verified-yet), not verified yet).

### Index on `punched_at`
Migration `2026_12_05_000002_add_punched_at_index_to_attendance_logs_table.php` adds `index('punched_at')` to
`attendance_logs` (reversible, no data change). The page and the export sort by `punched_at`; in a QA benchmark with 700,000
rows page 1 went from about 275 ms to under 1 ms. Migrations run at app start, so the first launch after the update builds
the index, which takes about 1 to 2 seconds on a year of data.

### Attendance page behaviour
- Filtering is an Inertia GET visit (`preserveState`, `replace`); the form is rebuilt from `props.filters` after every response.
- The sub line shows the filtered total. Empty states, in priority order: no devices ("No devices yet"), filters applied
  ("No records match these filters"), otherwise "No records yet". Every visit sets a polite status line: "N records, page X of Y.",
  "No records match these filters." or "No records yet."
- The pager is the shared `Pagination` with `prev-label="Newer"` and `next-label="Older"` (defaults Previous and Next, so Sync
  logs and Users are unchanged).
- Type pill: `in` is a green pill with an arrow-in icon, `out` a neutral pill with an arrow-out icon, `other` a neutral pill with
  an info icon. The text is always the server's label.

### Removed
The Blade view `resources/views/attendance/index.blade.php`, and with it the Blade layout `resources/views/layout.blade.php` and
`resources/views/components/icon.blade.php`, which nothing else used. The route names stay. Only `resources/views/app.blade.php`
(the Inertia root view) is left.

### Known limitations (Attendance)
- A very large export blocks the single-threaded local server until it finishes.
- Excel shows the `'` prefix on escaped cells, and may drop leading zeros of enroll numbers.
- Enroll no. is an exact match only; there is no name search.
- The Electron download (Save dialog, opening in Excel) has not been run in real Electron.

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
