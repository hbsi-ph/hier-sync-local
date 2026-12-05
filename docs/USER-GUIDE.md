# User guide: Devices, Settings, Payroll Sync and Sync logs

For the people who use Hier Sync Local to pull attendance from ZKTeco terminals and send it to Hier Payroll. Technical
details are in [INTERNAL-API.md](INTERNAL-API.md) and [ARCHITECTURE.md](ARCHITECTURE.md).

## The menu on the left
Six links, in this order: **Devices**, **Users**, **Attendance**, **Payroll Sync**, **Sync logs**, **Settings**.

**Devices**, **Settings**, **Payroll Sync** and **Sync logs** have the new design. The other two pages (**Users** and
**Attendance**) keep their old look and open with a full page load, so the screen blinks when you switch to or from
them. They will be redesigned one at a time. On the new pages a narrow window (under 860
pixels wide) turns the menu into a slim strip of icons; hover or Tab to an icon to see its name. The two older pages show
the menu as a row of links across the top instead. The version number is at
the bottom of the menu.

## What the Devices page shows
- **Summary strip:** Devices, Enrolled users, Attendance records and Punches today (punches since midnight, Manila time).
- **Auto sync line:** for example "Auto sync: every 30 min", or "Auto sync is off", with a **Change in Settings** link.
  The auto sync interval is set on **Settings** (minimum 5 minutes), not here.
- **Payroll note:** one line, "Payroll push is off" or "Payroll push is not set up", with a link to **Settings**. It appears
  only when push is off or incomplete.
- **One card per device**, described below.
- If the ZKTeco software the app needs is not ready, a banner "SDK not ready" appears at the top, with a **Register SDK**
  button when it is not registered (Windows asks for permission).

The page updates itself when you come back to the window (at most once every 10 seconds), so a sync started by auto sync
shows up without a manual reload. Times are in Manila time (hover or Tab to a time for the exact date).

## Add, edit and remove a device
- **Add device** (the green button at the top right; with no devices there is one in the middle of the page too; the
  **Register SDK** button in the SDK banner is green as well): fill in the device name, IP address or hostname, port (1 to 65535;
  the form starts with 4370) and machine number (1 or higher; starts at 1), then **Add device**. You can find the IP on the
  terminal under Comm. then Ethernet.
- **Edit device** is in the card's **More actions** menu (the three dots at the top right of the card).
- **Remove device** is in the same menu. It deletes the attendance logs and users stored in this app for that device.
  Nothing changes on the terminal. This cannot be undone. Focus starts on **Cancel**.
- Field messages come from the app, for example "Enter a valid IPv4 address or hostname, for example 192.168.1.201 or
  device-01.local." An IP made of digits and dots must be a real IPv4 address; IPv6 is not accepted.

## A device card
From top to bottom:
1. **Name**, address (`IP:port`), machine number and serial number (once known), and the **More actions** menu.
2. **Device link** and **Payroll link** (see the next section).
3. A quiet line: number of users, number of records and "Last sync 5 min ago" (or "Never synced").
4. A red **message box**, only when something is wrong.
5. While an action runs, a blue progress box; afterwards the result box (green or red).
6. **Pull logs**, the one main button on the card.
7. The **Auto sync** switch for this device. "Last run ..." under it is the last time logs were pulled from this device,
   by auto sync or by **Pull logs**, successful or not (it also shows when the device's auto sync is off).

The **More actions** menu holds **Pull users**, **Test**, **Set device time**, then **Edit device** and **Remove device**.
Pull users, Test and Set device time used to be buttons on the card; the old page that ran them is gone.
- **Test** connects to the terminal, reads its serial number and time and saves the serial. Run it once for a new device.
- **Set device time** sets the terminal's clock to this PC's time.

## Device link and Payroll link
The card has two separate statuses.

| | Device link | Payroll link |
|---|---|---|
| Question | Can this PC reach the terminal? | What happened the last time this app sent this device's logs to Hier Payroll? |
| How it is found | A live check when the page loads, when you press **Recheck**, after **Test**, and after you change the address | Read from what was recorded at the last push. It is not a live test and does not call Hier Payroll |

**Device link**
- **Checking...** the app is trying to reach the terminal (a quick connection test, not a login).
- **Connected** the terminal answered. This only means it is reachable.
- **Unreachable** no answer: check power, cable, IP address and port. Then press **Recheck**.

**Payroll link**
- **Sent N records** (with the time): the last push for this device succeeded.
- **Failed** (with the time): the last push failed. The red message box shows the reason from Hier Payroll or the network.
- **Not registered in Hier Payroll** (with the time): Hier Payroll does not know this device's serial number.
- **Push off:** payroll push is turned off in Settings. The card shows this even if an older push had failed.
- **Not configured:** push is on but the website URL (valid, HTTPS) or the username is missing in Settings.
- **No push yet:** nothing is on record for this device. See "Why does it say No push yet?" below.

Each status is written in words and an icon, not only a colour.

## Frequently asked questions

### Not registered in Hier Payroll: what do I do?
Hier Payroll answered "Unknown device" for this serial. Register the serial number shown on the card in Hier Payroll. The
next push (auto push, or a push range from **Payroll Sync**) then goes through and the status changes to **Sent N
records**. If the card shows no serial number, run **Test** from the **More actions** menu first to read it. The card keeps saying
"Not registered" until a push succeeds.

Other devices are still sent in the same run. But while this device stays unregistered every automatic push counts as
failed, so automatic pushes for all devices slow down (waits of 2, 4, 8, 16, then 30 minutes between tries) and Sync
logs shows "Waiting before retry after a failed push." Register the serial, or remove the device, to get back to your
normal interval. Pressing **Save settings** on **Settings** (the payroll part, not the auto sync **Save**) clears the wait.

### Why does it say "No push yet" when I pushed before?
Either the device really has never been pushed, or its last push is older than the 200 most recent payroll sends in the
Sync logs history (other devices and later runs have pushed it out of view). The data is fine; the card just cannot see
that far back. Open **Sync logs** to see the older history; it keeps 30 days. The same limit applied to the old Devices
page.

### The payroll password is missing. What does the card show?
When the app has no saved payroll password, the push run is **skipped** and **Sync logs** shows a skipped entry ("Username
or password is not set."). No device is marked as failed, so every card keeps its previous Payroll link status (or "No
push yet"). The Payroll link cannot tell that the password is missing. Enter the password on **Settings**.

### "Auto sync failed N times in a row"
This line is part of the red message box (headed "Repeated failures"). It shows when the device has failed at least once
since its last good sync, the device's own **Auto sync** switch is on, and auto sync is on in Settings. The count also
includes **failed manual Pull logs**, not only timer runs. A successful sync resets it. While a device keeps failing, auto
sync retries after 5, 10 and 20 minutes, then every 30 minutes until it works. While it keeps failing this replaces your
interval, so the retry can come sooner or later than usual. Turning the device's switch
off hides the sentence.

### What is the red message box?
It merges everything wrong with the device: last sync failed, payroll push failed or not registered, repeated auto sync
failures. A short summary comes first. **Show details** reveals the full text and **Hide details** folds it back. The
button appears only when there is more to read (several problems, or the summary is cut off).

### What happens while an action runs?
The card shows a busy box ("Pulling logs...", "Testing..." and so on) and the card's other actions pause: **Pull logs**,
the menu items and the **Auto sync** switch. Paused controls are dimmed but still focusable; they explain why. **Remove
device** says "Available when the action finishes". The action runs in the background, so the rest of the app keeps
working, and you can reload the page or come back later: a running action is picked up again. Auto sync runs make the card
busy too ("Auto sync running..."). If an action never finishes, after 30 minutes it is reported as "Action timed out or was
interrupted."

When it finishes, the result stays on the card (green or red) until you start another action or leave the page, and a
toast (a short pop-up message at the bottom right) repeats it.

### Why can't I remove a device?
While a pull, test, time change or auto sync runs on a device, **Remove device** in its menu is paused ("Available when
the action finishes") and the dialog does not open. If an action starts after you opened the Remove dialog (for example
auto sync), the removal is refused: the dialog closes and a toast says "This device is busy (a sync or action is
running). Try again when it finishes." Nothing is deleted. Wait for the action to finish and try again.

### Another action says it is already running
Only one action runs per device at a time. If you start one while another runs (for example auto sync), the card switches
to the busy state of the running action. The terminal accepts one connection at a time.

### Toasts and "N more errors"
Messages such as "Device added." appear as toasts at the bottom right. Success and info toasts close after 5 seconds; the
timer pauses while the pointer is over a toast or focus is inside it. Error toasts stay until you close them. At most three
toasts show. When more errors pile up the oldest ones fold into a row "N more errors" with **Show** and **Dismiss all**.
A repeat of the same error does not stack. A long toast is cut after two lines; for device actions the full text is also on the card.
"Session refreshed, please retry." means the page's session had expired; try your action again.

### Where is the auto sync setting?
On **Settings**, in the Device auto-sync card (see [Settings](#settings)). The Devices page only shows a read-only summary and the per-device switches.

### Why do the other pages look different?
Only Users and Attendance still have the old design (see "The menu on the left").

## Settings
Open **Settings** from the menu. It has two cards. Each card has its own save button (**Save settings** and **Save auto-sync
settings**) and they do not depend on each other: saving one card does not save, change or lose what you typed in the other.

### Payroll push card
- **Push to Hier Payroll** (switch): when on, the app sends today's logs and any older unsent logs to Hier Payroll on the
  interval below, while the app is running.
- **Website URL:** your Hier Payroll address, starting with `https://`. Required when push is on.
- **Auto push interval (minutes):** how often to push, from 1 to 60. If you leave it empty it is saved as 2.
- **Username:** the Hier Payroll username for the connection. Required when push is on.
- **Password:** the Hier Payroll password. It is stored encrypted on this PC only (Windows protected storage). It is never
  saved in the app's database or logs, and it is never sent to the part of the app that serves the pages. Leave the field
  empty to keep the password already saved; a "Password saved" or "No password" label shows which one you have.
- **Save settings** saves the switch, URL, interval, username and, if you typed one, the password.
- **Test connection** checks the connection to Hier Payroll. It tests the settings that are **saved**, not what is
  currently typed. If you changed something and did not save, the page says "You have unsaved changes. Testing the saved
  settings." If you typed a password it adds "The password you typed is not used until you save." Save first, then test.
  The warning goes away if you change the fields back, or after you save. The result appears as a message at the bottom
  right; a failed result stays until you close it and a success disappears after a few seconds. With push off the message is "Push to Hier Payroll is turned off."
- **Remove password** (shown only when a password is saved) deletes the saved password. Pushes then stop until you set a
  new one.

### Device auto-sync card
- **Device auto-sync** (switch): pulls new logs from the devices in the background while the app is open.
- **Every (min. 5 minutes):** how often, from 5 to 1440 minutes.
- **Save auto-sync settings** saves this card only. The message is "Device auto-sync settings saved." The per-device
  switches on the Devices page are separate.

### Settings FAQ

#### Which fields are required?
With push **on**, the website URL and the username are required (the page shows "Required when push is on" under them).
The password is never required. With push **off** you can empty the URL and the username and save. If the URL box is
not empty it must still be a valid `https://` address, even with push off; empty it to remove a wrong one.

#### I cleared the URL and username with push off. What does Devices show?
Each device card's **Payroll link** says **Push off**, and the page shows the line "Payroll push is off". **Not configured**
shows only when push is on and the URL or username is empty (or the URL is not a valid address). The Settings page does not
let you save push on without a URL and username, so you would only see it with settings saved earlier.

#### The page says "Open this page in the Hier Sync Local desktop app"
The password, **Test connection** and **Remove password** only work inside the desktop app, because the app keeps the
password. If you opened the address in a normal web browser, those parts are hidden. Open Settings in the Hier Sync Local
window.

#### Push is on but no password is saved
A hint appears: "No password is saved, so pushes will be skipped." You can still save. Until you type a password and
press **Save settings**, each push run is skipped and **Sync logs** shows "Username or password is not set."

#### My password did not save
The page shows the reason from the app, for example "Secure storage is not available on this PC, so the password was not
saved." Nothing else is saved in that case. If the password saves but the other settings have a mistake, you get
"Password saved. Other settings were not saved yet." Fix the highlighted field and save again.

#### Where is the password stored? Can I see it?
It is encrypted on this PC with Windows protected storage, in the app's data folder. You cannot read it back, and the app
never shows it. To change it, type a new one and save. To delete it, press **Remove password**.

#### What if I change the URL or username?
Saving settings clears any waiting time left by earlier failed pushes, so the next push runs without waiting.

## Payroll Sync
Open **Payroll Sync** from the menu. It shows what has been sent to Hier Payroll and lets you send a range of dates by hand.

- **Top line:** with push on and set up, "Sends today's attendance logs (and any unsent older ones) to Hier Payroll
  automatically every N minutes." If push is on but not set up it says "Automatic push is not set up." If push is off it
  says "Automatic push is off." with an **Open Settings** link.
- **Last push:** when the last push ran (for example "5 min ago"; hover or Tab to the time for the exact time), or "Never".
- **Unsent records:** how many attendance records are still waiting to be sent.
- **Last result:** **OK**, **Failed** or **Not run yet**, in words and an icon, not only colour. Below, a note shows the
  message from the last push. After a failure it adds "Next retry in about N minutes. No record is lost; they stay queued
  in order."
- **Notes:** a yellow note when push is not set up (with **Open Settings**), and one when records are waiting for a
  serial number (with **Open Devices**).
- **Push by date range** (desktop app only): choose **From** and **To**, then **Push range**.
  - It sends every log punched between the two dates, **both days included**, and it **sends again** records that were
    already sent.
  - Leave one date empty for no limit on that side (only From: everything from that day on; only To: everything up to
    that day). You cannot leave both empty.
  - While it works the button says "Sending..." and cannot be pressed again. When it finishes a message appears at the
    bottom right and the numbers above refresh by themselves.
  - Mistakes are shown under the dates: "Pick a start or end date.", "The start date is after the end date." and, if a
    date is only half typed, "Enter a complete date." Nothing is sent until they are fixed.
  - If push is off the message is "Push to Hier Payroll is turned off." If an automatic push is running at that moment you
    see "A push is already running. Try again in a moment."
- **"Open this page in the Hier Sync Local desktop app to push logs."** replaces the range form when the page is opened in a
  normal web browser. Open it in the Hier Sync Local window.
- The page refreshes when you come back to the window (about every 10 seconds at most), except while a range push runs.

## Sync logs
Open **Sync logs** from the menu. It is the history of what the app did: pushes to Hier Payroll, device syncs, user pulls,
connection tests, setting changes and skipped runs. Entries are kept for **30 days** and then deleted. Times show the
day, month, year and time in **Asia/Manila** time ("5 Dec 2026, 14:03:09"; the column is headed "Time (Asia/Manila)").

- **Strip at the top:** **Entries** (the total; **Matching entries** when a filter is applied), **Records pushed (24 h)** and
  **Errors (24 h)**.
- **Table columns:** Time, Type, Level, Device (with its serial), Records (with how long it took) and Message. 50 entries
  per page, newest first. On a narrow window the table scrolls sideways inside its card.
- **Types:** *Push to payroll*, *Device sync*, *Pull users*, *Connection test*, *Settings* and *Skipped* (a push run that did
  not start, for example because the password is missing or the app is waiting before a retry).
- **Levels:** *Success* (it worked), *Error* (it failed), *Warning* (skipped or needs attention) and *Info* (a note, such as
  a setting change). Each level has a word and an icon.

### Filters
Choose a **Device**, **Type** and **Level**, and optionally **From** and **To** dates, then press **Filter**. Nothing is
filtered until you press **Filter** (or Enter). **Reset** (shown only while a filter is applied) clears every filter and
puts you back on the first page. Paging keeps the filters.

If a filter is wrong the page shows a message under the field and keeps the other filters:
- "Enter a valid date, for example 2026-12-05." (an impossible date such as 30 February counts too)
- "The end date can't be before the start date."
- "Enter a complete date." (a date that is only partly typed; nothing is sent)
- "Choose a device from the list." (also when a bookmarked device was removed), "Choose a type from the list.", "Choose a level from the list."

A page number that is too high or not a number takes you to the nearest real page.

### Export CSV
**Export CSV** (top right) downloads a spreadsheet file of **every entry that matches the filters you applied**, not only the
page you see. The link changes only after you press **Filter**. Text that starts with `=`, `+`, `-` or `@` is saved with a
leading `'` so a spreadsheet shows it as text instead of running it as a formula. The columns are Time, Type, Level,
Device, Serial, Records, Duration ms and Message.

### Payroll Sync and Sync logs FAQ

#### What does "Unsent records" mean?
Attendance records pulled from a device that Hier Payroll has not accepted yet. The automatic push sends them, together
with today's records, on the push interval. Records that older versions set aside after a rejection are not counted.

#### Why are some records waiting for a serial number?
Hier Payroll identifies a device by its serial number. A device added here has no serial until you press **Test** on its
card (**Devices**, **More actions**, **Test**) or pull its logs. Until then its records wait, and Payroll Sync says "N records
are waiting because their device has no serial number yet." They are sent after the serial is known and the device is
registered in Hier Payroll.

#### Does a date-range push send records twice?
Yes, it re-sends records that were already sent, and it is meant for fixing gaps. It covers both end dates. The automatic
push already re-sends today's records every time, so Hier Payroll is expected to ignore a record it already has, but this
has not been confirmed (an open question in [PUSH-API.md](PUSH-API.md)).

#### Why does the page say "Open this page in the Hier Sync Local desktop app"?
The range push goes through the desktop app. In a normal web browser the form is hidden.

#### Why is there no "Retry rejected" button any more?
Hier Payroll does not report which single records it refuses, so the app never recorded rejected records and the old list
and button never had anything to show. Failed pushes are retried automatically (the wait grows 2, 4, 8, 16 then 30 minutes).

#### The times look different from my PC clock
All times in Sync logs are Asia/Manila. Entries written by older versions in UTC read 8 hours earlier until they are
deleted after 30 days.

## Keyboard and accessibility
- A **Skip to main content** link is the first Tab stop.
- Every control has a name; the card's controls include the device name ("Pull logs, Main entrance"). Focus is visible.
- The **More actions** menu opens with Enter, Space or Down arrow. Arrow keys, Home and End move, Esc closes and returns
  focus to the button, Tab closes it. After a menu action focus returns to the button.
- Dialogs keep Tab inside, close with Esc (not while saving) and return focus to where you were.
- Connection results are announced with the device name ("Main entrance: Device link connected").
- Times can be reached with Tab and show the exact time in a tooltip that stays open while focus stays on it; Esc closes it.
- Light and dark follow the Windows theme. Animations are switched off when Windows asks for reduced motion.
- **Not verified yet:** screen reader speech (NVDA, Narrator), a real Windows High Contrast theme, real 200 percent Windows zoom, and the
  real Electron window and installer. See the manual checklist in [TESTING.md](TESTING.md#manual-electron-checklist-not-verified-yet).
