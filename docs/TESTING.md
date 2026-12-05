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
`DeviceAutoSyncTest`, `OriginMainMergeTest`, `SettingsAutoSyncFormTest`. Device access and the spawn of `devices:run` are replaced by fakes
through container seams (`tests/Support`), so no bridge, registry query or process starts. Last recorded run during the
ui-foundation task: 181 tests, 798 assertions, passed.

## JavaScript tests
| Command | What it runs |
|---|---|
| `npm run test:unit` | Vitest + Vue Test Utils + jsdom, `tests/js/*.spec.js`: time helpers, `useDeviceAction` (resume, 409 with and without id, timeouts, 404/419/500/422), connection probe, window-focus refresh throttle, shared components (Button, Switch, Dialog focus trap and return, Toast, Tooltip, RelativeTime), payroll link and problem logic, MessageArea, DeviceMenu, DeviceCard, SDK banner |
| `npm run test:e2e` | Playwright (Edge) against the real app on a scratch SQLite database: structure, dialogs, actions with mocked endpoints, payroll states, keyboard flows, toasts at 720 x 560, forced colours, 200 percent zoom (emulated), axe in light and dark |

The JS tests need Node 22 (22.13 or later), 24 or 26: Vitest 5 does not support 23 or 25, and the e2e fixtures need `node:sqlite` without a flag. The e2e run needs `public/build`, PHP 8.4 first on PATH and Microsoft Edge. What it does and
does not touch: [DEVELOPMENT.md](DEVELOPMENT.md#end-to-end-tests). Last recorded run: `npm run build` passes, unit 113
passed, e2e 42 passed, axe 0 violations on the scanned states.

## What is not automated
- **Detached device action processes** were proven once on a scratch `php -S` started like Electron, not in a real
  Electron run or in the packaged app.
- **Device access** (`ZkemClient`, `bridge/zkbridge.exe`, the SDK): check manually with **Test**, **Pull logs** and
  **Pull users** on a real terminal.
- **Electron features** (password storage, IPC, timers, installer): run `npm start` and use the Settings and Payroll
  Sync pages. A plain browser cannot exercise `window.hierSync`.
- **The real Hier Payroll server**: use **Test connection** and a **Push range** over a small date range, then
  check **Sync logs**.

## Manual Electron checklist (not verified yet)
Run after `npm run build`, with `npm start`. None of this has been run in real Electron, in the packaged installer, with
real terminals, with a screen reader or in a real Windows High Contrast theme; the browser tests only emulate them.
1. Devices opens with the sidebar (logo, six nav items, version), the thin stats strip and "Auto sync: every N min" with a working
   "Change in Settings" link (full page load).
2. Resize to 720 x 560 and to 859 px wide: the rail shows all six icons with tooltips on hover and on Tab, the stats stay
   on one row, no horizontal scroll. Repeat at Windows zoom 200 percent.
3. Add, edit and remove a device with a real terminal. **Test** fills the serial. Device link goes Checking, then
   Connected or Unreachable. **Recheck** works.
4. **Pull logs** and a menu action (**Pull users**): busy states, paused controls, result box, toast. Focus returns to
   **More actions** after a menu action.
5. On Settings turn push off, then clear the URL or username: the page shows one note and every card says Push off or
   Not configured. Turn push on again.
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

Also not verified: `npm run dev:ui`, `npm run stage`, `npm run dist`, the SDK banner against a really unregistered SDK
(unit tests only), the minimum-size drag, live theme switching and an offline run.

## Writing tests
- Use `RefreshDatabase`, `Http::fake([...])`, and `config(['sync.password' => 's3cret'])` as in `LogPushTest`.
- Create data with the small helpers (`device()`, `log()`), and use `now()`-relative dates for anything that
  involves "today".
- No real credentials, network calls, or devices in tests.
