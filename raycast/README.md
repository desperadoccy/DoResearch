# DoResearch for Raycast

A Raycast widget that shows the open tasks on DoResearch's **Today** list (flagged, due today or earlier, or in progress) above Root Search. Needs Raycast 2.16 or later.

## Setup

1. In DoResearch, turn on **Settings → API → Enable local API**. The widget reads the token from `~/Library/Application Support/DoResearch/api.json`, so there's nothing to paste.
2. Load the extension:

   ```bash
   cd raycast
   npm install
   npm run dev
   ```

3. In Raycast, run **Manage Widgets**, pick **Today's Tasks**, and press Enter.

`npm run dev` installs the extension into Raycast; it stays installed after you stop it.

## What it shows

Up to 12 tasks, most important first (priority, then due date). Each row shows:

- the kind's icon, colored by priority (red high, orange medium, blue low);
- the status, or the count for tracked items (*4/10 papers*);
- *Today* or the overdue date, and checklist progress.

Rows fit more tasks; switch to tiles in the widget's settings (**Configure Widget**).

## Actions

Click a task or press ⌘1–⌘9 to open DoResearch. ⌘K on a task also has:

| Action | Shortcut | |
|---|---|---|
| Mark as Done | ⌘⇧D | Sets the status to done; the task leaves the list |
| Add One to Progress | ⌘⇧= | Only for tracked items below their target |
| Copy Title | | |

Changes go through the local API, so they appear in the app at once and are logged with author *API*.

## Refreshing

The card checks for changes every minute while it's visible and every 10 minutes while Raycast is hidden.

When the app is closed, the API is off, or the token was regenerated, the card says so instead of showing an old list. **Open DoResearch** stays the card's first action.

If you run DoResearch with `DORESEARCH_DB=/path/x.sqlite`, set **Connection File** in the extension's settings to `/path/api.json`.
