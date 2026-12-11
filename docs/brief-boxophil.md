# Boxophil: redesign brief

This is a docs-only brief for the redesign of Loan some as **Boxophil**. Nothing here is built yet.

## Why

Philipp's friend group jokingly calls its main group the "Eurobox fetishists". A Eurobox is the standard gray stackable 600 x 400 mm crate, with a handle cutout on each short side and a label slot on the front. The redesign renames the app to Boxophil and gives it that group's look. It also copies how the group stores things, in boxes on shelves, and helps people organize their own stuff without pushing them to lend it.

## The concept

- **Inserts are today's items.** An insert is a small bin or tray that sits inside a Eurobox or stands alone. The thing you lend is still one insert, with the same requests, dates, comments and history as today.
- **Cellar.** Each person has their own cellar. The cellar holds that person's shelves, and the shelves hold their boxes and loose inserts.
- **Boxes are new and optional.** A box holds inserts, for example a "Camping box" or a "Raclette box". People name their boxes freely.
- **Box colors.** Each box has one of the seven Eurobox colors: gray, blue, red, green, yellow, black or natural. The owner chooses it per box, and the crate front is drawn in that color. The label stays cream in every color.
- **Lending is opt-in at two levels.** Each box is lendable or private. Each insert is lendable or private. A private insert inside a lendable box stays private. New boxes and inserts are private by default.
- **Two ways to borrow from a box.** You can borrow the whole box, or one insert out of it.
- **What a whole-box loan leaves out.** It leaves out any insert that is out on its own loan, and any private insert. The loan covers the rest of the box.
- **QR label per box.** Each box gets a printable QR label. Scanning it opens that box.

## Screens

The mockups are static HTML drafts with fake example data. Their tab bar still shows the old six tabs (Browse, My items, Scan, Requests, Chat, You). The decided tab bar is described below.

| Shelf, the group view (light) | Shelf, the group view (dark) |
|---|---|
| ![Shelf, light](mockups/boxophil/shelf-light.png) | ![Shelf, dark](mockups/boxophil/shelf-dark.png) |

| Open box | Scan |
|---|---|
| ![Open box](mockups/boxophil/box-light.png) | ![Scan](mockups/boxophil/scan-light.png) |

- **Shelf (was Browse).** The group view shows only what members marked lendable. It is a rack of Eurobox fronts. Each crate shows its label, how many inserts it holds, and a status: "On the shelf", or "with Anna" with her avatar. Below it, "Loose stuff" is a row of standalone lendable inserts, drawn smaller than the crates. Requests move onto this screen, as a button in the header with a count (see Decided).
- **Cellar (was My items).** The personal view shows my shelves, boxes and inserts, including private ones. I can create, rename and reorder shelves, move boxes between shelves, and move inserts between boxes or to loose. Each box and insert has a lendable or private switch. There is no mockup yet (see follow-ups).
- **Open box.** The box header is a crate front with its QR sticker. Below it, a top view of the crate shows the inserts inside. An insert that is out is an empty dashed slot, marked "out · Jonas". Each insert has a Borrow button, or Ask when it is out. "Borrow whole box" is the main action. Comments and loan history have entry cards. In the group view, private inserts are hidden. In my Cellar, they show with a "private" tag.
- **Scan.** A camera view with a teal QR frame over a crate label. A sheet below shows the box it found, with Open box, Borrow whole box and Borrow an insert.
- **Tab bar.** Shelf, Cellar, Scan, Chat, You. Scan is raised in the middle. The bell stays at the top right and opens Alerts.

### Icon

Philipp picked variant A, a gray crate front with a small heart in the handle hole, and then asked for Eurobox gray instead of teal. The shipped icon is a light crate on Eurobox gray (#8f969b, about RAL 7001).

![Icon variants](mockups/boxophil/icon-variants.png)

## Data model sketch

The database stays node:sqlite. Migrations follow the current pattern in `src/db.ts` and the domain `schema.ts` files: `CREATE TABLE IF NOT EXISTS` plus `ALTER TABLE ... ADD COLUMN` for new columns.

Today, `items` holds the lendable thing. `item_groups` says which groups see an item. `requests` holds one loan of one item, with status pending, approved, declined, cancelled, lent or returned. `item_comments`, item messages and the loan history all read from `items` or `requests`.

**Cellar and shelves.** The cellar is not a table. It is the set of shelves a user owns. A new domain folder `src/cellar/`:

```sql
CREATE TABLE shelves (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position INTEGER NOT NULL,       -- order in the Cellar
  created_at INTEGER NOT NULL
);
CREATE INDEX shelves_owner ON shelves(owner_id, position);
```

**Boxes.**

```sql
CREATE TABLE boxes (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  shelf_id TEXT NOT NULL REFERENCES shelves(id),
  name TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'gray',    -- gray, blue, red, green, yellow, black or natural
  lendable INTEGER NOT NULL DEFAULT 0,   -- 0 private (default), 1 lendable
  position INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
```

The color is validated against the seven names. The palette for each color lives in one place in the client, `public/boxes/pure.js`.

**Inserts.** Keep the `items` table as the insert. Add three columns:

```sql
ALTER TABLE items ADD COLUMN shelf_id TEXT REFERENCES shelves(id);
ALTER TABLE items ADD COLUMN box_id TEXT REFERENCES boxes(id) ON DELETE SET NULL;
ALTER TABLE items ADD COLUMN lendable INTEGER NOT NULL DEFAULT 0;
```

An insert with `box_id` set sits in that box, and its shelf is the box's shelf. An insert with `box_id` null is loose and sits on its own `shelf_id`. Deleting a box makes its inserts loose on the box's shelf. It does not delete them. The server checks that a shelf, a box and its inserts have the same owner.

**Group visibility.** Each box and insert has a `lendable` flag. Inserts already pick their groups through `item_groups`. Boxes get the same kind of list:

```sql
CREATE TABLE box_groups (          -- which groups see the box, like item_groups
  box_id TEXT NOT NULL REFERENCES boxes(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  PRIMARY KEY (box_id, group_id)
);
```

Two shapes were considered:

1. No `box_groups`. A lendable box shows in every group its owner belongs to.
2. Add `box_groups`, the same way `item_groups` works for inserts. The owner picks the groups for each box.

Shape 2 wins because a person can be in several groups, and a lendable box should not appear in all of them by surprise.

Rules for the group Shelf, viewed in one group:

- A box shows when `boxes.lendable = 1` and `box_groups` lists the group.
- An insert shows when `items.lendable = 1` and `item_groups` lists the group, as today. The insert's box does not decide this.
- Where an insert shows depends on its box. If its box shows in the group, the insert sits inside that box. If the insert is loose, or its box is private or not shared with the group, it shows on its own in "Loose stuff". The box stays hidden, and the insert page does not name it.
- The owner always sees everything of their own in the Cellar.

As a query, for a viewer in group G, the group Shelf lists these inserts:

```sql
SELECT i.* FROM items i
JOIN item_groups ig ON ig.item_id = i.id AND ig.group_id = :G
WHERE i.lendable = 1;
```

and these boxes:

```sql
SELECT b.* FROM boxes b
JOIN box_groups bg ON bg.box_id = b.id AND bg.group_id = :G
WHERE b.lendable = 1;
```

The app then puts each insert into its box if that box is in the second list, and into "Loose stuff" if not. A whole-box loan still covers only the box's lendable inserts, so the two lists agree on what a borrower can take.

**Box-level loans and insert-level loans.** Two shapes were considered:

1. Add a `box_loans` table with its own status, dates, handover and return, next to `requests`. Every piece of loan logic would then exist twice: overlap checks, approve, handover, return, reminders, notifications and history.
2. Keep `requests` as the one place a loan lives. A whole-box loan is one new `requests` row that points at the box, plus one child row per insert that goes with the box.

Shape 2 wins because a loan has one owner. It needs `requests.item_id` to become nullable and two new columns:

SQLite cannot drop NOT NULL in place, so the migration creates a new `requests` table, copies every row, and swaps it in:

```sql
CREATE TABLE requests_new (
  -- all current columns, with:
  item_id TEXT REFERENCES items(id) ON DELETE CASCADE,          -- now nullable
  box_id TEXT REFERENCES boxes(id) ON DELETE CASCADE,            -- parent row of a whole-box loan
  parent_request_id TEXT REFERENCES requests_new(id) ON DELETE CASCADE  -- child row, points at its parent
);
```

Rules:

- An insert loan is a row with `item_id` set and `box_id` null. This is every row that exists today.
- A whole-box loan is a parent row with `box_id` set and `item_id` null. Each included insert gets a child row with `item_id` set and `parent_request_id` pointing at the parent.
- The included inserts are the box's lendable inserts that have no overlapping approved or lent loan. Private inserts and inserts that are out stay behind, so the box goes without them.
- Child rows copy the parent's borrower and dates. They follow the parent's status on approve, decline, cancel, handover and return, in the same transaction.
- The existing overlap check (`overlaps` in `src/routes-requests.ts`) keeps working per insert, because each included insert has its own row. So an insert that travels with a box cannot be lent to someone else for those dates.
- The loan history on a box lists parent rows. The history on an insert lists its own rows, including the ones where it went with its box.

**QR label tokens.** One token per box:

```sql
CREATE TABLE box_labels (
  token TEXT PRIMARY KEY,          -- random, unguessable, printed as the QR content
  code TEXT NOT NULL,              -- 6 characters to type, unique among active labels
  box_id TEXT NOT NULL REFERENCES boxes(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER               -- set when the owner prints a new label
);
```

The QR holds a URL like `https://www.loanso.me/#/b/<token>`. The server looks up the box and applies the group visibility rules above. Someone who is not in the group, or anyone but the owner for a private box, gets 404. The owner can scan their own private box.

**Migration of existing items.** Nothing moves and nothing is lost. In one transaction:

1. Add `items.lendable` with default 0, then set `lendable = 1` on every item that exists at that moment. The column is added only once, so later starts do not flip new private inserts back to lendable.
2. Create one default shelf per user who owns items, named "My shelf", to keep it apart from the group Shelf tab.
3. Every existing item gets that shelf as `shelf_id` and `box_id = null`. So every existing item becomes a lendable loose insert on its owner's default shelf, and nothing that is visible in groups today disappears.
4. Existing `requests`, comments, messages, photos and history keep their `item_id`.

The one change to an existing table that is more than an added column is the `requests` rebuild that makes `item_id` nullable. It copies all rows and runs in one transaction.

## PR plan

Each step is small and can ship on its own.

1. **Rename and icon.** Change the visible name to Boxophil and swap in icon A. Keep the manifest `id`, `start_url`, the origin, the storage keys and the database file name as they are (see Decided).
2. **Eurobox theme.** Draw the current item tiles and the item page as Eurobox inserts and crates, in light and dark. No data change.
3. **Cellar and shelves.** Add `shelves`, `items.shelf_id` and `items.lendable`, and the migration that gives each owner a default shelf with their existing items as lendable loose inserts. The My items screen becomes the Cellar, with create, rename and reorder shelves.
4. **Boxes and inserts.** Add `boxes`, `box_groups` and `items.box_id`, with API routes to create a box, put an insert in it, take it out, and move things between shelves. No box loans yet.
5. **Open box and whole-box loans.** Rebuild `requests` for the parent and child rows, add the whole-box loan flow that skips private and out inserts, and build the open box screen with the top view of inserts.
6. **QR labels and scan.** Add `box_labels`, a printable sticker sheet as a PDF or print page, and the Scan screen with a camera and a typed-code fallback.
7. **Tab restructure.** Rename Browse to Shelf and show only lendable things there, rename My items to Cellar, move Requests onto the Shelf screen, and put Scan in the middle of the tab bar.

## Out of scope

- Payments, deposits, ratings and maps, as in the current brief.
- Boxes inside boxes.
- Buying or changing the domain.
- Changing the database engine.

## Follow-ups

- A Cellar screen mockup: my shelves, boxes, loose inserts, private tags and the arrange actions.
- Update the tab bar in the existing mockups to Shelf, Cellar, Scan, Chat, You.

## Decided

- **Private by default.** New boxes and new inserts are private. Nothing is shared by surprise. Existing items stay lendable through the migration.
- **Lendable insert in a private box.** It shows on the group Shelf on its own, as a loose insert. The private box itself stays hidden.
- **Requests on the Shelf.** A Requests button with a count on the Shelf header opens the Requests screen. The count is the pending requests on my items and boxes plus the approved ones waiting for handover. The Requests tab is gone. The Requests screen stays at `#/requests`, has a back button to the Shelf, and highlights the Shelf tab.

- **Domain.** loanso.me stays for now. Nothing gets bought.
- **Installed apps and push.** The manifest `id` is `/`. With `id`, `start_url`, the origin, the storage keys and the database file name unchanged, installed home-screen apps and push subscriptions keep working. Only the name and icon change. PR 1 does this.
- **Camera and fallback.** Scan reads QR codes with `BarcodeDetector` where the browser has it (every 250 ms, back camera). Everywhere else, and when the camera is missing or refused, the app shows the camera fallback text. A typed 6 character code printed under the QR works in every browser, and the typed-code form is always shown below the viewfinder. The codes avoid look-alikes (no 0, O, 1, I, L).
- **Sticker size.** A4 sheet, 2 columns by 5 rows, about 95 x 54 mm per sticker, QR about 34 mm, with the box name, the code, a small color chip and "Boxophil". The QR content is `<origin>/app#/b/<token>`. Printing a new label revokes the old token and code.

## Open questions

- **QR sticker placement.** The QR sits in the label slot on the front, as in the mockups (decided in PR 6). The only part still open is whether a second sticker on the short side, next to the handle, is useful.
- **Early return of one insert.** Can one insert from a whole-box loan be returned before the rest of the box?
