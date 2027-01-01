# Money Manager

Double-click `index.html` to open the app. There is nothing to install.

- **Home**: what is left to spend, favourites, where money went, and six months compared
- **Entries**: daily, calendar, weekly and monthly views, with search, filters and CSV export
- **Stats**: category chart for a month or a year
- **Plan**: monthly budgets and repeating entries such as rent or salary
- **Accounts**: cash, bank, cards, savings and loans, with a twelve-month trend
- **Settings**: currency, light or dark, category icons and colours, backup and restore

**Shared bills:** when you pay for everyone, add the total and tick "Split with friends".
Only your share counts as spending. Home and Accounts list who owes you; tap a friend when
they pay you back.

The amount box does sums (`1200+350`), and an entry can keep a receipt photo.

## On a phone

Open the app's web address in Chrome (Android) or Safari (iPhone), then go to Settings >
Install the app. It works offline. Each device keeps its own data: to move entries, use
Download backup on one device and Restore backup on the other.

## Your data

Entries are saved in the browser you use, on this device. Nothing is sent online.
Other browsers and devices do not see them, and clearing browser data deletes them.
Use **Settings > Download backup** regularly. Moving or renaming this folder can also
make the app start empty, so download a backup first and restore it afterwards.

The app also keeps its own copy for each of the last 14 days you used it (**Settings >
Earlier versions**) and brings the newest one back by itself if the saved data goes missing.

## For developers

- `js/core.js`: money, dates, budgets and validation (no screen code)
- `js/store.js`: saving and undo
- `js/photos.js`: receipt photos and automatic daily copies
- `js/ui.js`: shared elements and charts
- `js/dialogs.js`: forms
- `js/app.js`: screens
- `js/install.js`, `sw.js`, `manifest.webmanifest`: phone install and offline use.
  A new app file must also be added to the list in `sw.js`.
- Tests: `node --test`
