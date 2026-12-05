# Hier Sync Local documentation

Hier Sync Local is a Windows desktop app (Laravel + Electron) that reads attendance and users from ZKTeco
terminals and pushes the attendance to Hier Payroll.

| Document | What is in it |
|---|---|
| [USER-GUIDE.md](USER-GUIDE.md) | The Devices, Users, Attendance, Settings, Payroll Sync and Sync logs pages for users: Device link vs Payroll link, statuses, busy states, FAQ, accessibility |
| [DEVELOPMENT.md](DEVELOPMENT.md) | Setup (Node, `npm ci`, `npm run build`), running the app, environment variables, staging, building the installer, versioning and releases |
| [ARCHITECTURE.md](ARCHITECTURE.md) | How the pieces fit: Electron shell, Laravel, device bridge, data model, background jobs |
| [INTERNAL-API.md](INTERNAL-API.md) | The pages' server API: Inertia props, form validation (Devices, Users, Attendance, Settings, Sync logs), the device actions API, known limitations |
| [PUSH-API.md](PUSH-API.md) | The Hier Payroll HTTP contract and how pushes behave (auto, range, retries) |
| [TESTING.md](TESTING.md) | Running PHP, Vitest and Playwright tests and the validation script, what is and is not covered, the manual Electron checklist |
| [../CHANGELOG.md](../CHANGELOG.md) | What changed in each version |
| [../README-DESKTOP.md](../README-DESKTOP.md) | One-time machine setup (SDK registration, PHP build; partly out of date, see [DEVELOPMENT.md](DEVELOPMENT.md#stale-parts-of-readme-desktopmd)) |

For AI-assisted work, project rules live in `.claude/rules/` and are linked from `CLAUDE.md`.

## User guide in one minute

1. **Devices:** add each terminal by IP and port, open its **More actions** menu and choose **Test** (this reads the
   serial number), then press **Pull logs** and choose **Pull users** from the same menu. Each card shows a **Device
   link** (can this PC reach the terminal) and a **Payroll link** (the last recorded push). Details:
   [USER-GUIDE.md](USER-GUIDE.md).
2. **Users:** filter by device and search by name, enroll number or card number, then press **Edit** to change a name,
   card number or the Enabled switch. **Save to device** writes it to the terminal and waits for it. See
   [USER-GUIDE.md](USER-GUIDE.md#users).
3. **Attendance:** filter the punches by device, exact enroll number and dates, then press **Filter**. Use **Newer** and
   **Older** to page. **Export CSV** downloads the applied filters (UTF-8 with a BOM, so Excel shows names correctly). See
   [USER-GUIDE.md](USER-GUIDE.md#attendance).
4. **Settings:** enter the Hier Payroll website URL, username and password, set the push interval, turn push on,
   press **Save settings**, then **Test connection** (it tests the saved settings). See
   [USER-GUIDE.md](USER-GUIDE.md#settings).
5. **Payroll Sync:** shows when the last push ran, how many logs are unsent, and lets you push a date range (both days
   included, already-sent records are sent again). See [USER-GUIDE.md](USER-GUIDE.md#payroll-sync).
6. **Sync logs:** the history of pushes, device syncs, user pulls, tests and setting changes (kept for 30 days), with
   filters and **Export CSV**. See [USER-GUIDE.md](USER-GUIDE.md#sync-logs).
7. A device must be registered in Hier Payroll (by serial number) before its logs are accepted. Otherwise its card says
   **Not registered in Hier Payroll**: register the serial there and the next push goes through.
