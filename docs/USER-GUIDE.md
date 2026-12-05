# User guide: Devices, Users, Attendance, Settings, Payroll Sync and Sync logs

For the people who use Hier Sync Local to pull attendance from ZKTeco terminals and send it to Hier Payroll. Technical
details are in [INTERNAL-API.md](INTERNAL-API.md) and [ARCHITECTURE.md](ARCHITECTURE.md).

## The menu on the left
Six links, in this order: **Devices**, **Users**, **Attendance**, **Payroll Sync**, **Sync logs**, **Settings**.

Every page has the new design, and the links switch pages without a full page load. A narrow window (under 860 pixels
wide) turns the menu into a slim strip of icons; hover or Tab to an icon to see its name. The version number is at the
bottom of the menu.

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

## Users
Open **Users** from the menu. It lists the people pulled from your terminals, so you can find someone, change the name or
card number stored on a terminal, and switch a user on or off. The sub line under the title says how many users match,
for example "124 users. Edit a card number to write it to the device." ("1 user." for one; just "0 users." when there are none). If the list is empty, press **Pull users** on a device card (**Devices**, **More actions**,
**Pull users**). Users are never created or deleted here.

- **Filters:** choose a **Device** ("All devices" first) and/or type in **Search**, then press **Filter** (or Enter).
  Nothing is filtered until you do. **Reset** (shown only while a filter is applied) clears both and returns to the first
  page. Paging keeps the filters.
- **Empty pages:** with no users at all the page says "No users yet" ("Use Pull users on the Devices page.") with an **Open
  Devices** button. When the filters match nobody it says "No users match these filters" with **Reset**. With no devices it
  says "No devices yet" ("Add a device on the Devices page.") with **Open Devices**.
- **Search** matches the name, the display name, the enroll number and the card number, upper or lower case for letters
  A to Z (accented and other letters must match exactly). It matches part of the text. Characters such as `%` and `_`
  are searched literally. Spaces at the start and end are ignored, and spaces only count as no search.
- **The list** has 50 users per page, ordered by device and then enroll number. Columns: **Employee** (the name, or
  "Unnamed", with the enroll number as `#7`), **Card no.** (a dash when there is none), **Device** and **Status**.
  On a narrow window the table scrolls sideways inside its card.
- **Status** is a pill with a word and an icon: **Enabled** (check) or **Disabled** (minus). A disabled user is a normal
  state, not an error: the terminal does not let that user punch.
- **Device stores: NAME** appears under a name when the terminal keeps a different (shorter) name than the one shown here
  (see "Why does it say Device stores?" below).
- If the SDK is not registered, a banner explains it at the top. The **Edit** buttons stay available; a save should then fail
  with an error message.

### Edit a user
Press **Edit** on a row (its full name for screen readers is, for example, "Edit Jane Cruz, #7, on Door"). The dialog
is titled "Edit user" and shows "#7 on Door".
- **Name:** up to 60 characters. The dialog opens with the current full name filled in (empty only for a user shown as
  "Unnamed"). If you clear it and save, the current name is kept; a name cannot be removed here. Older terminals keep only
  the first 8 characters; the full name stays in this app.
- **Card number:** digits only, up to 10. Letters and symbols are removed as you type or paste. Leave it blank, or enter
  `0`, to clear the card. Leading zeros are allowed (`007` is the same card as `7`).
- **Enabled:** the switch turns the user on or off on the terminal ("A disabled user can't punch on the device").
- Press **Save to device**. **Cancel** closes the dialog and drops what you typed.

**The save is written to the terminal, and the app waits for it.** While it works the dialog is locked (fields are
read-only, Esc, **Cancel** and a second press of **Save to device** do nothing) and shows "Saving to device…". After about
8 seconds it adds "Still waiting for the device…". There is no time limit on the app's side:
- A normal save is usually done within a few seconds (not yet measured on real hardware).
- If the terminal is switched off or cannot be reached, the error should appear within about 3 seconds (an estimate from the
  code, not yet measured on real hardware).
- If the terminal accepts the connection but then does not answer, the wait could last a minute or more (also an estimate).
While it waits, the whole app is busy: other pages and buttons respond only after the save ends.

On success the dialog closes, a message appears at the bottom right ("Updated #7 on Door.") and focus returns to that row's
**Edit** button. If the terminal keeps a shorter name, the message is instead `Updated #7. The device stores "Jane Cru"; the full
name is kept in this app.` and the row shows "Device stores: Jane Cru". If the saved user no longer matches your filter (for example you cleared a card while searching by that
card), focus moves to the "User list" heading and the new count is announced.

If something goes wrong the dialog stays open with what you typed:
- **"Card 12345 is already assigned to another user on this device."** under **Card number**. Nothing was sent to the
  terminal. Use a different number, or clear the card of the other user first. The check compares numbers, so `0012345`
  and `12345` are the same card. The same card on another device is fine.
- **"Enter 1 to 10 digits, or leave it empty to clear the card."** or **"Enter a name of up to 60 characters."** under the
  field.
- **The device could not be reached** (or refused the write): an error message appears at the bottom right with the
  reason, such as "Device 192.168.1.50:4370 is not reachable". The terminal and this app are unchanged. Check the device
  cable, power and address, then press **Save to device** again.
- **"Saved to the device, but this app could not update its copy. Pull users to refresh."** The terminal has the change,
  but this app's list does not yet. Press **Pull users** on that device on the Devices page.

### Users FAQ

#### Why does it say "Device stores: NAME"?
Older terminals keep only the first 8 characters of a name. This app keeps the full name you typed and shows it as the
employee's name. When the terminal's own name differs, the line "Device stores: NAME" tells you what is on the terminal.
When you pull users again, the full name is kept unless the name on the terminal changed.

#### How do I clear a card?
Leave **Card number** blank or enter `0`, then press **Save to device**. The row then shows a dash.

#### Why does saving take a few seconds?
The change is written to the terminal and read back before the dialog closes. See the waiting times above.

#### The name field is empty. Does saving erase the name?
Only users shown as "Unnamed" have an empty Name field. Saving without a name keeps the current name (none for Unnamed). To
rename a user, type the new name.

#### Why can't I add or delete a user here?
Users come from the terminals. Add users on the terminal and press **Pull users** on the Devices page. Creating and
deleting users from this app is not supported.

#### I disabled a user. Why does the list still show them?
The list shows every user pulled from the terminal. A disabled user stays in the list with the **Disabled** pill.

#### The page says "Choose a device from the list." or "Search text can be up to 100 characters."
An address you opened or bookmarked had a device that no longer exists, or a search that is too long. The page keeps the
other filters and shows the message under the field.

## Attendance
Open **Attendance** from the menu. It lists every punch pulled from your terminals, newest first, and lets you filter them
and download them as a CSV file. The sub line under the title says how many records match, for example "1,240 records"
("1 record", "0 records"). Pull new punches with **Pull logs** on the Devices page.

### Filters
Choose a **Device** ("All devices" first), type an **Enroll no.**, and/or pick **From** and **To** dates, then press
**Filter** (or Enter). Nothing is filtered until you do. **Reset** (shown only while a filter is applied) clears every
filter, returns to the first page and puts focus on **Device**. Paging keeps the filters.
- **Enroll no.** is an **exact match**: `1` finds only `1`, not `10` or `101`. `0` and `00` are real enroll numbers and
  are searched like any other. Spaces at the start and end are ignored. It can be up to 24 characters and may contain
  letters, because some terminals use text IDs.
- **From** and **To** include both days (From starts at 00:00:00 and To ends at 23:59:59). Leave one empty for no limit
  on that side.
- Filters combine with AND.

If a filter is wrong the page shows a message under the field and keeps the other valid filters:
- "Enter a valid date, for example 2026-12-05." (an impossible date such as 30 February counts too)
- "Enter a complete date." (a date that is only partly typed; nothing is sent)
- "The end date can't be before the start date." This appears under **To** only. The wrong end date is dropped, but the
  start date still applies.
- "Enter up to 24 characters." (Enroll no.)
- "Choose a device from the list." (also when a bookmarked device was removed)

A page number that is too high or not a number takes you to the nearest real page.

### The table
50 records per page. Columns:
- **Employee:** the name (or "Unknown" when the device has no name for that enroll number) with the enroll number as
  `#7`. The name is looked up per device: enroll `7` on two devices can be two different people.
- **Date and time:** for example "5 Dec 2026" and "14:03:09" (24-hour, with seconds). These are the terminal's own clock
  (Manila time).
- **Type:** a pill with a word and an icon, not only a colour: **Check in** (green), **Check out**, **Break out**,
  **Break in**, **Overtime in**, **Overtime out** (grey). A type the app does not know shows as "Mode N", for example
  "Mode 7". Check in, Break in and Overtime in count as "in" (green); the others as "out". Many terminals only ever send
  Check in.
- **Verified by:** how the person identified themselves (Fingerprint, Card, Password, Face and combinations).
- **Device:** the device's name.

On a narrow window the table scrolls sideways inside its card. Use **Newer** and **Older** under the table to move
between pages (the table is newest first). Each search or page change is announced as "N records, page X of Y." and, after
paging, focus moves to the "Attendance log" heading.

When there is nothing to show the page says one of:
- **No devices yet** ("Add a device on the Devices page.") with **Open Devices**.
- **No records match these filters** with **Reset**.
- **No records yet** ("Use Pull logs on the Devices page.") with **Open Devices**.

### Export CSV
**Export CSV** (top right) downloads a file of **every record that matches the filters you applied**, not only the page
you see, in the same order as the page. The link changes only after you press **Filter**; the hint under it says "Exports
every record" or "Exports the applied filters". The file is named `attendance-YYYYMMDD-HHMMSS.csv` (Manila time).
- **Columns:** Device, Enroll No, Name, Punched At (`2026-12-05 14:03:09`), Type (the same words as the page, "Mode N" for
  an unknown one) and Verify. The header row quotes the two names that contain a space (`Device,"Enroll No",Name,"Punched
  At",Type,Verify`). That is valid CSV and Excel reads it the same.
- **Excel and non-Latin names:** the file starts with a UTF-8 byte-order mark, so Excel shows names in any alphabet
  correctly. Enroll numbers with leading zeros (`007`) may lose the zeros when Excel converts them to numbers; the file
  itself keeps them. To keep them, import the column as text.
- **Formula safety:** a text cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return, or that has only spaces
  before one of those characters, is saved with a leading `'` so a spreadsheet shows it as text instead of running it as a
  formula. Excel shows that apostrophe. The Punched At column is not changed.
- **Nothing matches:** you still get a file, with the header row only.
- A very large export keeps the whole app busy until it finishes (the local server handles one request at a time).
- In the desktop app, Windows shows a Save dialog (not yet verified: manual check X-07 in
  [TESTING.md](TESTING.md#manual-electron-checklist-not-verified-yet)).

### Attendance FAQ

#### Why is a name shown as "Unknown"?
This app has no name for that enroll number on that device. Press **Pull users** on the device's card (**Devices**, **More
actions**) and it fills in.

#### Why does the Enroll no. search not find part of a number?
It is an exact match on purpose. Type the whole enroll number.

#### The times differ from my PC clock
The times are the terminal's own clock, shown as Manila time. If a terminal's clock is wrong, use **Set device time** in
the card's **More actions** menu on the Devices page.

#### Why does the CSV start with an apostrophe in some cells?
Those cells began with `=`, `+`, `-` or `@` (or a tab or carriage return) and could have run as a formula in Excel.
The apostrophe makes Excel treat them as text.

#### Why did the page change my address and show a message?
An address you opened or bookmarked had a filter that is not valid (a removed device, an impossible date). The page keeps
the valid filters, drops the bad one and shows the message under the field.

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
page you see. The link changes only after you press **Filter**. Text that starts with `=`, `+`, `-` or `@` (also after leading spaces, or
after a tab or line break) is saved with a leading `'` so a spreadsheet shows it as text instead of running it as a
formula, the same rule as Attendance. The columns are Time, Type, Level,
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
