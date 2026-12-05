# Testing and validation

## Requirements
PHP **8.4.1 or newer**. The `php` on PATH may be older (7.3 on some machines), so use the Laragon 8.4 binary, for example
`C:\laragon\bin\php\php-8.4.26-Win32-vs17-x64\php.exe`. That folder does not exist on every machine
(some have only 8.4.5): use whichever 8.4 folder you have. `scripts\validate.ps1` looks for PHP in this order: `-Php`, `PHP_BIN`, the
newest `php-8.4+` folder under `C:\laragon\bin\php` (see [DEVELOPMENT.md](DEVELOPMENT.md#which-php-is-used)).

## Run everything (recommended)
```
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\validate.ps1
```
Options: `-SkipTests`, `-Php <path>` (or set `PHP_BIN`). In Claude Code use `/validate`.

| Step | Checks |
|---|---|
| 1. PHP syntax | `php -l` on `app`, `config`, `routes`, `database`, `resources`, `tests` |
| 2. JavaScript syntax | `node --check` on `electron/` and `scripts/` |
| 3. package.json | Valid JSON and a `major.minor.patch` version |
| 4. Secrets scan | Tracked files hold no private keys, `APP_KEY`, `sl_…` credentials or push password; `.env` is not tracked |
| 5. Tests | `php artisan test` |
| 6. Code style | Pint, **advisory only** (the codebase has existing style differences) |

`validate.ps1` does not run the JavaScript tests or `npm run build`; run them separately (see "JavaScript tests").

It ends with `VALIDATION PASSED` or `VALIDATION FAILED` and exits non-zero on failure.

## Run tests only
```
<PHP 8.4 folder>\php.exe artisan test
<PHP 8.4 folder>\php.exe artisan test --filter=LogPushTest
```
(In Claude Code: `/test` or `/test LogPushTest`.)

## What the suite covers
`tests/Feature/LogPushTest.php` (HTTP is faked; in-memory SQLite; fake password):
- push payload shape (`deviceSerial`, camelCase fields), ordering, batching, per-device sending
- one failing device does not block the others; failures back off; offline is a clean failure
- auto push (unsent + today) vs date-range push (resends sent logs, across batches); bad dates rejected
- interval gating for scheduled runs and the interval setting validation
- HTTPS-only URLs, credentials-in-URL refusal, redirects not followed, password absent from command output
- Test connection uses `GET /devices` and changes no state
- Sync logs: per-device push entries, connection tests, settings changes, skipped runs logged once, page filters,
  CSV export, 30-day pruning
- Settings and Payroll Sync pages render; version is shown and sent in the `User-Agent`
`tests/Feature/ExampleTest.php`: the home page redirects to Devices and Devices renders.

## Devices page, backend tests (`tests/Feature`)
`DevicesPageTest` (page props), `DeviceMutationsTest` and `ValidationMessagesTest` (form rules and messages),
`DeviceActionsApiTest` and `DeviceHardeningTest` (actions API, lock, stale rule, first final status),
`AutoSyncCommandTest`, `PayrollLinkStatusTest` (404 "Unknown device", other failures, the `payroll` prop),
`DeviceAutoSyncTest`, `OriginMainMergeTest`. Device access and the spawn of `devices:run` are replaced by fakes
through container seams (`tests/Support`), so no bridge, registry query or process starts. Last recorded run (end of the
ui-settings task): 218 tests, 1158 assertions, passed.

## Settings page, backend tests (`tests/Feature`)
`SettingsPageTest` (page props and defaults, `POST /payroll-sync` rules and messages, `enabled` spellings, required only when
push is on, clearing with push off, URL matrix, interval, change log wording, retry wait reset, error bags, no secret in the
page data), `SettingsAutoSyncFormTest` (`POST /auto-sync` through the real page payload), `SettingsQaProbeTest` (QA probes:
whitespace, odd inputs never a 500, XSS in props), plus the Settings cases in `LogPushTest`, `DeviceMutationsTest` and
`ValidationMessagesTest`. Last recorded run during the ui-settings task (QA report): 218 tests, 1158 assertions, passed.

## Payroll Sync and Sync logs, backend tests (`tests/Feature`)
`PayrollSyncPageTest` (props shape and values: never run, ok, failed with and without a scheduled retry, push off or not
configured, unsent, waiting for serial, no secrets) and `SyncLogsPageTest` (props, every filter, paging keeps filters, stats,
a matrix of invalid filters that never gives a 500, the `filters` error bag, the redirect to a relative `/sync-logs` with only
the valid filters, `page` clamping, export with valid and invalid filters, CSV formula neutralisation, 50 per page), plus
the page assertions in `LogPushTest` rewritten with `assertInertia`. Last recorded run during the ui-payroll-logs task (QA
report): 282 tests, 1853 assertions, passed.

## Users page, backend tests (`tests/Feature`)
`UsersPageTest` plus `UserUpdateTest` (81 tests, 492 assertions): `UsersPageTest` (props shape, `shown_name` and empty values, ordering and stable paging,
device filter, search fields, literal `%` `_` `\`, trimming, the 100-character limit, combined filters, relative encoded
links, `page` clamping, a matrix of invalid filters that never gives a 500, the `filters` error bag, no echo of bad values, no
device calls on GET), `UserUpdateTest` (validation messages and bag `user`, card normalisation and clearing, duplicate
card as a field error with no device call, `enabled` spellings, flash texts, `SyncLog` rows, device failure, the partial-write
message, mass assignment, 404) and `UserEnabledTest` (named bag). The device is a fake `ZkemClient`. The old Blade assertion in
`DeviceHardeningTest` is rewritten with `assertInertia`.

## Attendance page, backend tests (`tests/Feature`, `tests/Unit`)
`AttendancePageTest` (props shape and lazy partial reload, type labels and kinds for modes 0 to 5, 7 and 99 ("Mode N", `other`),
verify labels, names per device (blank names are `null`), order with 120 punches at the same second (50/50/20), `prev_url` and
`next_url`, `exportUrl`, device option order, the query bound (at most 5 queries and only the bounded `device_users` join),
device filter and `007`, enroll exact match, `0` and trimming, inclusive date bounds and the leap day, combined filters, a
21-case matrix of invalid filters on the page and the export that never gives a 500 or a redirect loop, the exact messages, the
redirect rules, the `filters` bag, no echo of bad values, `page` clamping, read-only, the `punched_at` index and its migration),
`AttendanceExportTest` (one BOM, header, headers and filename, zero rows, same order as the page over 120 rows, filters,
a formula matrix on device, enroll number and name, a CSV round trip with commas, quotes, newlines and multibyte text, invalid
filters never produce a CSV, 5,000 rows) and `tests/Unit/CsvSafeTest.php` (the escape set, leading whitespace, invalid UTF-8,
untouched text, full-width `＝`, `put()`, the BOM). `SyncLogsPageTest` gains the leading-whitespace case. The old Blade assertion in
`DeviceHardeningTest` is rewritten with `assertInertia`. Last recorded run (ui-attendance task, re-run while writing these docs):
468 tests, 2994 assertions, passed.

## JavaScript tests
| Command | What it runs |
|---|---|
| `npm run test:unit` | Vitest + Vue Test Utils + jsdom, `tests/js/*.spec.js`: time helpers, `useDeviceAction` (resume, 409 with and without id, timeouts, 404/419/500/422), connection probe, window-focus refresh throttle, shared components (Button, Switch, Dialog focus trap and return, Toast, Tooltip, RelativeTime), payroll link and problem logic, MessageArea, DeviceMenu, DeviceCard, SDK banner |
| `npm run test:e2e` | Playwright (Edge) against the real app on a scratch SQLite database: structure, dialogs, actions with mocked endpoints, payroll states, keyboard flows, toasts at 720 x 560, forced colours, 200 percent zoom (emulated), axe in light and dark |

The JS tests need Node 22 (22.13 or later), 24 or 26: Vitest 5 does not support 23 or 25, and the e2e fixtures need `node:sqlite` without a flag. The e2e run needs `public/build`, PHP 8.4 first on PATH and Microsoft Edge. What it does and
does not touch: [DEVELOPMENT.md](DEVELOPMENT.md#end-to-end-tests). Last recorded run (ui-payroll-logs QA report): `npm run build` passes, Vitest 229 passed
(14 files), Playwright 185 passed (by the reports' arithmetic this includes the 28 Settings QA probes in
`tests/e2e/settings-qa.spec.js`) plus 27 phase 3 QA probes in `tests/e2e/phase3-qa.spec.js`, axe 0 violations on the scanned
states (Devices, Settings, Payroll Sync and Sync logs, light and dark, several widths, forced colours, bridge absent, no
page-level sideways scroll). These are the numbers in the QA
reports. Last recorded run before the Attendance task (ui-users QA reports): `npm run build` passes, PHP 363 tests (2353 assertions), Vitest 260 (15
files), Playwright 240 (includes `users.spec.js` and `users-qa.spec.js`), axe 0 violations on the Users page, its dialog and the
duplicate-card state at 1200, 861, 720 x 560 and 600 x 400, light, dark and forced colours. `scripts\validate.ps1` was not
run in those reports. Counting `it(`/`test(` lines in the specs gives fewer because some cases are generated by loops or data providers, so the
reported totals were not re-derived by running the suites here.
Users coverage: `tests/js/usersPage.spec.js` (31 tests: helpers, `FormField` digits, paste and read-only, page structure,
filters and errors, empty states, status lines, dialog open, seed, lock, "Still waiting for the device…", field errors, flash
error, success, a row that leaves the list, focus) and `tests/e2e/users.spec.js` (28 tests) plus the QA probes in
`tests/e2e/users-qa.spec.js` (22): filters, Reset, paging, bad URL values, dialog open, Esc, Cancel and Tab wrap, digits typed and
pasted, duplicate card and device failure against the real server (the seeded terminals do not exist, so the failure takes a few
seconds), busy and slow states, a mocked success, truncated name, axe at four widths in light, dark and forced colours.
Attendance coverage (ui-attendance reports): `npm run build` passes, PHP 468, Vitest 279 (16 files), Playwright 307 listed
(`attendance.spec.js` 26, `attendance-qa.spec.js` 19; 288 passed in the frontend run before the QA spec was added). PHP 468 and
Vitest 279 were re-checked; Playwright was listed, not re-run for this note. `tests/js/attendancePage.spec.js` (19 tests: utils and page) covers the filter form, the half-typed
date check, errors, empty states, status lines, the type pill, the export link and paging labels. `tests/e2e/attendance.spec.js`
covers structure, filters, Reset, paging with 132 punches, bad values through the URL, non-Latin, formula-like and very long
names, the export download (BOM and header), 1200, 861, 720 x 560 and 600 x 400, light, dark and forced colours, keyboard and
axe. `scripts\validate.ps1` was not run in those reports.
Payroll Sync and Sync logs coverage: `tests/js/{syncLogsUtils,pushRange,payrollSyncPage,syncLogsPage}.spec.js` (range checks,
bridge result kinds, filter form state, nested and flat error reading, export link from applied filters, status line) and
`tests/e2e/{payroll-sync,sync-logs}.spec.js` (header matrix, notes, push range with a mocked bridge, filters, Reset, paging,
invalid dates through the URL, half-typed date, export link and download, 720 x 560 and 600 x 400, forced colours, axe).
Settings coverage: `tests/js/settingsPage.spec.js` (unsaved detection, password-first save order and failure, bridge
missing or rejecting, Remove password focus, concurrency, error bags, password absent from the post data) and
`tests/e2e/settings.spec.js` (props shape, save of both cards, push-off clearing, errors on both cards, bridge present and
absent through `addInitScript`, POST bodies, page data, DOM and `history.state` free of the password, layouts at 720 x 560 and
1200, forced colours, axe).

## What is not automated
- **Detached device action processes** were proven once on a scratch `php -S` started like Electron, not in a real
  Electron run or in the packaged app.
- **Device access** (`ZkemClient`, `bridge/zkbridge.exe`, the SDK): check manually with **Test**, **Pull logs** and
  **Pull users** on a real terminal. Writing a user (name, card, enabled) is covered only with a fake client; see the Users
  hardware checklist below.
- **Electron features** (password storage, IPC, timers, installer): run `npm start` and use the Settings and Payroll
  Sync pages. A plain browser cannot exercise `window.hierSync`.
- **The real Hier Payroll server**: use **Test connection** and a **Push range** over a small date range, then
  check **Sync logs**.

## Manual Electron checklist (not verified yet)
Run after `npm run build`, with `npm start`. None of this has been run in real Electron, in the packaged installer, with
real terminals, with a screen reader or in a real Windows High Contrast theme; the browser tests only emulate them.
1. Devices opens with the sidebar (logo, six nav items, version), the thin stats strip and "Auto sync: every N min" with a working
   "Change in Settings" link.
2. Resize to 720 x 560 and to 859 px wide: the rail shows all six icons with tooltips on hover and on Tab, the stats stay
   on one row, no horizontal scroll. Repeat at Windows zoom 200 percent.
3. Add, edit and remove a device with a real terminal. **Test** fills the serial. Device link goes Checking, then
   Connected or Unreachable. **Recheck** works.
4. **Pull logs** and a menu action (**Pull users**): busy states, paused controls, result box, toast. Focus returns to
   **More actions** after a menu action.
5. On Settings turn push off, then clear the URL and username and save: Devices shows "Payroll push is off" and every card
   says **Push off**. (**Not configured** shows only with push on and an empty or invalid URL or empty username, which the
   Settings page will not save.) Turn push on again.
6. A device not yet registered in Hier Payroll shows "Not registered in Hier Payroll" with the register guidance. After
   registering it and a successful push the status becomes "Sent N records".
7. Unplug a device: Device link turns Unreachable after **Recheck** or a reload. Press **Pull logs**: the card shows a red
   result and the message area shows "Last sync failed" (with **Show details** only when the text is long or there are
   several problems). After repeated failures with auto sync on, "Auto sync failed N times in a row" appears, and it
   disappears when the device's auto sync is switched off.
8. Windows High Contrast on: pills and message boxes keep a visible outline; the sidebar keeps the wordmark and the
   current item.
9. NVDA or Narrator: Tab through one card (More, Recheck, times, Show details, Pull logs, switch). Names read sensibly and
   connection results are announced with the device name.
10. Windows light and dark themes both look right.

**Settings (real Electron, not verified yet):**
- S1. Type a password and **Save settings**: toast, the field clears, the label reads "Password saved". The password is not
  in the database, `laravel.log` or the DevTools Network tab.
- S2. Restart the app: the label still reads "Password saved" (`safeStorage` file persists). **Remove password**: label
  "No password", focus on the password field; restart: still none.
- S3. With `safeStorage` unavailable (or a profile without it), save with a typed password: the Electron message shows and
  nothing is posted.
- S4. **Test connection** with good credentials, a wrong password, a wrong URL and with push off: the messages match
  `LogPusher::test()`, push off shows the neutral message. Edit a field first to see the unsaved warning (and its second
  line when a password is typed).
- S5. Push on with no saved password: the hint "No password is saved, so pushes will be skipped." shows and **Save settings**
  is not blocked.
- S6. The packaged app at 720 x 560 and 1200 wide: field grid, buttons, toasts not covering the Save row, dark mode from
  the Windows setting, Windows High Contrast, and a screen reader (NVDA or Narrator) over both cards: names, the password
  label and hints, and the Test result toast.

**Payroll Sync (real Electron, not verified yet):**
- P1. Open Payroll Sync in the desktop app: the range form shows and there is no "Open this page in the desktop app" sentence.
- P2. Push a one-day range against a real (staging) server: "Sending...", then a success toast with the real message; the
  strip updates without a page flash.
- P3. Press **Push range** twice quickly, and once while a scheduled push runs: only one push, and "A push is already running.
  Try again in a moment." appears as an error toast.
- P4. Turn push off in Settings, return, push a range: the info toast "Push to Hier Payroll is turned off."
- P5. Switch to another app and back after 10 seconds or more: Last push and Unsent refresh; while a range push runs nothing
  refreshes.
- P6. Restart the app: the page shows the real last result and retry sentence.
- P7. A half-typed date in From: "Enter a complete date." and no push (optional in Firefox or WebKit: the app is Electron
  and Chromium only).

**Attendance (real Electron, not verified yet):**
- X-07. **Export CSV** in the desktop app: Chromium's Save dialog appears (the page uses a plain `<a download>`; Electron has no
  `will-download` handler and no bridge method exists, one is built only if this check fails), and the saved file opens in
  Excel with non-Latin names intact (the UTF-8 BOM), the header row, and the filtered rows only. A cell starting with `=` is
  saved with a leading `'`.
- First launch after updating from a version without the `punched_at` index: the migration builds it in about 1 to 2 seconds on a
  year of data; check the app opens normally.

**Sync logs (real Electron, not verified yet):**
- L1. **Export CSV** (no filter): the desktop Save dialog appears (the page uses a plain `<a download>`; no bridge method exists,
  one is built only if this check fails) and the file opens correctly with the header row
  `Time,Type,Level,Device,Serial,Records,"Duration ms",Message`. Filter first, then export: only the filtered rows. A cell
  starting with `=` is saved with a leading `'`.
- L2. Apply a filter, go to page 2 with **Next**, press Back: the form and the Export link follow the URL.
- L3. A bad filter through a bookmark or `window.location` in DevTools: the message under the field and focus on it.
- L4. A half-typed From date plus **Filter**: "Enter a complete date." and no request.
- L5. At 720 x 560 the table scrolls inside its card and the page does not.
- L6. Screen reader (NVDA or Narrator): the polite status line ("N entries, page X of Y." or "No entries match these
  filters.") is announced once per search or page change; focus moves to the "Log entries" heading after paging.
- L7. Windows High Contrast and the dark-mode date picker popup and calendar icon (the OS popup itself was not inspected).

## Manual hardware checklist: Users (not verified yet)
Run with a real terminal, after `npm run build` and `npm start`. Nothing here has been run on hardware.
- M-01. Write a name, a card number and the Enabled switch to a real terminal, then **Pull users**: the read-back matches. On an
  older terminal that keeps 8 characters the row shows "Device stores: NAME" and the full name stays in the app.
- M-02. Clear a card (blank or `0`), then **Pull users**: the row shows a dash and the database holds `null`, not `"0"`. The
  bridge maps a read-back of exactly `0` to empty; if the terminal returns a padded zero, report it, because the app would
  then store that text.
- M-03. Unplug or switch off the terminal and press **Save to device**: the error appears (within about 3 seconds when the host is
  unreachable), the dialog stays open with the typed values, and the local data is unchanged. Also note how long the dialog
  stays locked when the terminal accepts the connection but does not answer (unmeasured).
- M-04. A duplicate card on hardware, where the terminal itself refuses the write: the terminal's message is shown as an error toast.
- Also with a screen reader (NVDA or Narrator): "Saving to device…" and "Still waiting for the device…" are announced,
  and focus returns to the row's **Edit** button.

Also not verified: `npm run dev:ui`, `npm run stage`, `npm run dist`, the SDK banner against a really unregistered SDK
(unit tests only), the minimum-size drag, live theme switching and an offline run.

## Writing tests
- Use `RefreshDatabase`, `Http::fake([...])`, and `config(['sync.password' => 's3cret'])` as in `LogPushTest`.
- Create data with the small helpers (`device()`, `log()`), and use `now()`-relative dates for anything that
  involves "today".
- No real credentials, network calls, or devices in tests.
