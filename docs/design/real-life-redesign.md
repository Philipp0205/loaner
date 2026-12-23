# Boxophil redesign: handle boxes like real Euroboxes

Proposal only. Nothing here is built yet. Mockups: /workspace/loaner-shots/redesign-1223/.

Revision 4 (Dec 23). Philipp changed his mind on the lid: it goes back behind the box, as in v2. This is final. The other v3 answers stay. Mockup v4: mockup/index.html, frames in after-v4/. Earlier versions are kept as mockup-v1/, mockup-v2/, mockup-v3/, after-v2/, after-v3/ and real-life-redesign.v1.md.

## 0. Decisions (Philipp, Dec 23)

1. **Lid: lift off and set aside.** No swing. The lid rises straight up off the box, tilts and slides aside, and settles behind the box at a smaller scale, slightly tilted. Closing reverses it. Details in section 5.
2. **Dragging a thing out of your own box** means it is in your hand, with Put back. It does not become loose. Loose stays a separate, explicit action (Details, Move out of box).
3. **Cellar and Shared merge** into one Shelf screen with a Mine / Shared switch at the top. One tab instead of two.
4. **Scan stays** the raised center button.
5. **Mascot only in empty states.**
6. **Tap first.** Every action works by tap. Drag gestures come in later PRs. The mockup still has drag as an extra.

Revision 3 answers:

7. **Lid behind the box (final).** Philipp first picked next to the box, then went back: the lid lifts up, slides up and to the right, and settles behind the box, smaller and slightly tilted. The box stays full size. Closing reverses it. This was the v2 lid, with one fix: the lid now keeps its size and place when the view turns into the top view (before, it grew a little at that moment).
8. **Borrow whole box** shows only once the box is open, for borrowers. The closed box shows no borrow bar.
9. **Filters** stay hidden until something is lent out.

Goal: make the app as easy as handling a real Eurobox. You see the shelf, take a box out, open the lid, take things out, put them back. Each screen gets one obvious thing to do.

## 1. Problems found (current main, f4c8e89)

Screenshots at 390x844, light mode: `/workspace/loaner-shots/redesign-1223/before/`. Counts are visible controls, tab bar excluded.

**Cellar** (before/02-cellar.png): 9 controls around one box.
- Header: "Add an item", bell.
- Below: "Print labels", "New shelf".
- Per shelf: "Rename", "New box", "Move up", "Move down". Move up and down are disabled but still shown.
- Three ways to add something (Add an item, New box, New shelf) sit at three levels.
- Shelf management is always on screen, even though it is rare.

**Shared** (before/01-shared.png): 5 controls.
- Two round icon buttons top right (Requests and wanted, Alerts). The Requests icon is not self explanatory.
- The mascot row "Need something? Tap to ask the group" takes a full band above the shelf.
- "Available only" filter is shown even with one box.
- Requests and wanted opens a sheet that only offers two more buttons, Requests and Wanted. That is two taps to reach a list.

**Box, closed, owner** (before/06-box-closed-owner.png): the box front is good, but under it the page turns into a form.
- Hint "Tap the box or its lid to open it", "EUROBOX", "Example", description, counts, three chips.
- "Add item" plus "You have no loose inserts to put in."
- Then the whole edit form inline: Color (7 swatches), Size (3 footprints, 4 heights), Transparent, Label emoji, QR label, Shelf, Lend to my groups, Share with, Save, Delete box, Loan history. About 145 words on the page.
- The name is repeated on the label, and the settings compete with the one thing you came for: opening the box.

**Box, open, owner** (before/07-box-open-alice.png): 18 controls.
- "Close the lid" link, title, "Inside the box", "top view", three filter chips (All 6, In the box 6, Lent out 0).
- A "Take out" button on every insert (6).
- Below the box the edit form continues.

**Box, closed, borrower** (before/20-box-closed-borrower.png): calmer, but "Borrow whole box" sits in a bottom bar before you have looked inside.

**Box, open, borrower** (before/21-box-open-bob.png): 18 controls. A black "Borrow" button under every insert (6), plus "Borrow whole box", plus the three filters. The pictures shrink to make room for the buttons.

**Item, owner** (before/08-item-owner.png): name shown as a text field, 4 chips, "Lent by you", "Inside this insert", "Add item", a Box dropdown always visible, bottom bar "Free to borrow" with "Edit item".

**Item, borrower** (before/22-item-borrower.png): the request form (From, Until, Message) is always open, plus a Message button, plus comments. The bottom button says "Request" while the insert button said "Borrow".

**Scan, Chat**: fine, few controls. The Scan tab is a big raised center button that is always blue, so it looks selected on every tab. Philipp decided to keep it; it should only look selected when Scan is open.

**You** (before/05-you.png): a long settings page, fine for settings.

Across screens: the same job has several entry points, rare actions are always visible, and every list item carries its own action button.

## 2. References (Mobbin, public pages)

The Mobbin MCP needs a paid plan, so these come from public Mobbin pages. Mobbin's public pages show titles and one line descriptions, not the full screens.

1. Shelf iOS, collection selected: https://mobbin.com/explore/screens/c5b18992-c13f-4cb5-8c4b-68502a2aa7d0. Collections shown as simple shelves, content first.
2. Cosmos iOS, media library: https://mobbin.com/explore/screens/b5a53d73-3302-4c4a-ba5a-5dec6fe5a873. A grid where filters only appear when needed.
3. Apple Photos iOS, library: https://mobbin.com/explore/screens/39508827-52db-483c-8aec-1289ea0e3744. A plain grid of pictures; actions live in a separate mode.
4. Apple Wallet card stack (via Wealthsimple): https://mobbin.com/explore/screens/81cb0aa6-12de-4fba-be9b-ef97e03cef8a. Physical cards that come forward when picked.
5. Google iOS, dragging card: https://mobbin.com/explore/screens/ad70bb2c-1d2a-4939-83d3-d788fdae9af4. A dragged card lifts with a shadow, the others stay put.
6. Airbnb iOS, listing detail: https://mobbin.com/explore/screens/6a54e53d-d01d-40e1-b26a-d84a020993c0. One sticky primary button (Reserve) on the detail screen.
7. IKEA iOS, product details: https://mobbin.com/explore/screens/f40b4bb3-ea25-454c-ba39-aaca2fa8d35b. Big product image, one add to cart button.
8. OLIO iOS, adding a borrow listing: https://mobbin.com/explore/flows/c27323dd-5dd0-4b43-a4b1-c123cdb139d5. A sharing app that keeps listing and borrowing as short step flows.
9. Bottom sheet guidance: https://mobbin.com/glossary/bottom-sheet. Sheets for short, contextual actions without leaving the screen.
10. Context menus: https://mobbin.com/glossary/context-menu. Secondary actions hidden until asked for, so the main screen stays clean.

What I took from them: content first grids, one primary action on the detail, secondary actions in a sheet or menu, and objects that lift when dragged.

## 3. Proposed flow

1. **Shelf.** One Shelf tab. A Mine / Shared switch at the top picks your shelves or the shelves of your groups. Only box fronts on boards. Tap a box to take it out (pulling it down comes later).
2. **Pull out.** The box slides out of its slot and grows into the middle of the screen, like taking it off the shelf. Its slot stays as a faint outline.
3. **Box in hand, closed.** The closed box, its name, and one line of status. Tap the lid or the box to lift the lid off.
4. **Lid lifts off.** The lid rises straight up, slides up and to the right, and settles behind the box, smaller and slightly tilted. Then the view turns into the top view. The lid rests behind the box; tap it to put it back on.
5. **Inside.** Pictures of the inserts fill the box. No button on each insert. Tap a thing (dragging it out comes later).
6. **Thing in hand.** The thing lifts out and lands in a sheet: photo, name, where it came from, one primary action. Owner: Put back (plus Details). Borrower: Borrow (plus Ask).
7. **Put back.** Put back, or swipe the sheet down, drops it back into its slot. Back closes the lid, then puts the box back on the shelf.

Lending stays the same underneath: Borrow sends the usual request (dates and message move into the Borrow step), Ask opens the message thread when a thing is out, Borrow whole box stays on the open box for borrowers.

## 4. Per screen changes

**Shelf (Cellar and Shared merged)**
- One tab "Shelf". Segmented switch Mine / Shared under the title. The chosen side is remembered.
- Mine is the Cellar below; Shared is the Shared view below. The bottom bar is Shelf, Scan (raised center), Chat, You.

**Mine**
- Header: title, one "+" button, bell. The "+" opens a sheet: New box, Add item, New shelf.
- Remove from the page: Print labels, New shelf, and the per shelf Rename, New box, Move up, Move down.
- Shelf management moves to a long press on the shelf name (Rename, Move up, Move down, Print labels).
- Boxes sit on boards as today, stacked by shelf vertically, so the shelf reads as a rack.
- Small hint under the shelves: "Tap a box to take it out". Goes away after first use.
- Empty shelf: mascot, "Nothing on this shelf yet", New box.

**Shared**
- Same shelf look, grouped by owner.
- Group switcher becomes a small segmented control under the title when there is more than one group.
- Mascot "Need something?" row goes away. Asking the group moves into Requests and wanted. The mascot shows only when a group shelf is empty.
- "Available only" shows only when something is lent out.
- Requests and wanted keeps its button, with a dot when something needs you.

**Box, closed**
- Only: back, "...", the box, name, one status line, at most two chips.
- Remove the inline edit form, Add item, hints and repeated labels.
- "..." opens a sheet: Edit box (color, size, transparent, emoji, shelf, sharing), Add item, QR label, Loan history, Delete box.
- The lid is a loose lid on top of the box. Tap the lid or the box to lift it off.

**Box, open**
- Remove the per insert Take out or Borrow buttons, the filter chips (shown only when something is lent out), "Inside the box", "top view" and "Close the lid". Tap the lid set aside behind the box to put it back on.
- Borrower: no "Borrow whole box" on the closed box; it appears in the bottom bar only once the box is open.
- Lent out inserts stay as named gaps, as today.
- Borrower: one bottom bar with "Borrow whole box" and "6 of 6 inserts in".

**Thing in hand (new sheet)**
- Owner: Put back (primary), Details (opens the item page). "Take out" of today means the insert becomes loose. In the new flow, taking a thing in hand (tap, or later drag) keeps it in the box; it only shows Put back. Loose stays explicit: Details, Move out of box.
- Borrower: Borrow (primary), Ask (secondary). Borrow opens the dates and message step.

**Item page**
- Read only by default: photo, name, status, owner. Owner edits through "..." or Edit.
- The Box dropdown moves into Edit.
- Borrower: one primary Borrow button; the dates form appears after tapping it.

**Tab bar**
- Shelf (Mine + Shared), Scan as the raised center button (kept), Chat, You. Scan looks selected only when it is open.

## 5. Animation plan

Stack: plain CSS, Web Animations API and View Transitions. No new dependency.

| Moment | Technique | Time |
|---|---|---|
| Pull box out | FLIP: clone the shelf crate, animate left, top, width, height to the hero spot with WAAPI. Shelf slot fades to an outline. | 520 ms, ease out |
| Drag to pull | Pointer events, the box follows the finger down and grows a little. Past about 60 px it completes, else it springs back. | follows finger |
| Lid lifts off | WAAPI on the lid: rises straight up about 26 px with a slightly bigger shadow (0 to 30%), tilts and slides up and to the side while it turns from the front edge into the lid seen from above (30 to 60%), settles behind the box at about 0.42 scale, tilted 7 degrees (60 to 100%, linear() settle on the last part). Then the front fades into the top view (about 220 ms). | 540 ms |
| Lid back on | Tap the set aside lid: top view returns to the front, the lid comes back along the same path and drops onto the box with a soft settle (linear() on the last part). | 540 ms + hand back |
| Drag the lid (later PR) | Not planned for the first lid PR. Tap covers open and close. | |
| Take a thing out | Drag moves a clone with the finger, slight scale and tilt. On release outside, or on tap, it lifts and the sheet rises with the spring. | 420 ms |
| Put back | Sheet drops, the thing shrinks back into its slot. | 300 ms |
| Close lid, put box back | Reverse of open and pull out. Back button does the same. | 300 to 500 ms |

Browser support:
- Same document View Transitions: Chrome 111+, iOS Safari 18.0+. Already used by the lid today.
- Cross document View Transitions: Chrome 126+, Safari 18.2+. Not needed, the app is a hash routed single page.
- CSS linear() springs: Chrome 113+, Safari 17.2+. Already used.
- Scroll driven animations: Chrome 115+, Safari 26.0+. Not needed for this flow.
- navigator.vibrate: works on Android Chrome, never on iOS Safari. Use short 8 to 10 ms ticks on snap points on Android, nothing on iOS. The iOS switch haptic trick broke in iOS 26.5.
- 3D transforms (rotateX, perspective) work everywhere.

Libraries considered (minified and gzipped, from motion.dev, Nov 2026): Motion mini 3.12 kB plus 1.55 kB for springs, full Motion about 24 kB, GSAP 27.29 kB. None is needed: WAAPI covers playback and interruption, linear() covers springs, pointer events cover drags.

The lid moves with transform and opacity only; the shadow is a separate layer whose opacity changes. About 450 to 600 ms total, calm, no bounce beyond the small settle.

Reduced motion: skip the pull, lid and lift, and switch states directly. Every gesture has a tap equivalent.

Performance on mid range Android: animate only transform and opacity, keep the dragged clone in its own layer, avoid animating filter and box shadow (use a static shadow on the lifted clone), avoid layout reads inside pointermove. View transitions take snapshots, so keep the snapshot area to the box, not the whole page.

Recommendation: stay with the platform. Use pointer driven transforms for the drag parts, WAAPI with the existing linear() spring for release and settle, and same document view transitions with a shared name for the shelf to box and front to top view handoffs. This keeps zero dependencies and works on Android Chrome and iOS Safari 18+.

## 6. Removed or moved

| Now | Proposed |
|---|---|
| Cellar: Print labels, New shelf, Rename, New box, Move up, Move down | "+" sheet and long press on shelf name |
| Cellar and box: Add an item, Add item | "+" sheet on Cellar, "..." sheet on the box |
| Shared: mascot "Need something?" row | Requests and wanted, Ask the group |
| Shared: Available only always shown | only when something is lent out |
| Box: inline edit form | "..." sheet, Edit box |
| Box open: Take out or Borrow on each insert | tap or drag the thing, action in the sheet |
| Box open: filter chips, "Inside the box", "top view", "Close the lid" | only when something is lent out; tap the set aside lid to close |
| Item: Box dropdown, edit field look | Edit |
| Cellar tab and Shared tab | one Shelf tab with Mine / Shared switch |

## 7. Suggested PRs (stacked, small, revised)

1. Cellar cleanup: "+" sheet for New box, Add item, New shelf; shelf actions behind long press. No animation.
2. Shared cleanup: remove mascot row (mascot only in empty states), move Ask the group into Requests and wanted, hide Available only when nothing is lent.
3. Shelf merge: Cellar and Shared become one Shelf tab with a Mine / Shared switch; bottom bar Shelf, Scan (raised, unchanged), Chat, You.
4. Box page cleanup: move the edit form and owner actions into a "..." sheet; closed box shows only the box and status.
5. Open box cleanup: remove per insert buttons and unused filters; tapping an insert opens the thing in hand sheet with Put back, Details, Borrow, Ask. Taking a thing in hand never makes it loose.
6. Item page: read only by default, request form after Borrow, same wording Borrow everywhere.
7. Pull out animation: shelf to box, tap only.
8. Lid and inside: tap the lid or box, lid lifts off and sets aside, hand off to top view; tap the set aside lid to put it back. Reduced motion instant.
9. Put back animation: the thing lifts into the sheet and drops back into its slot, tap only.
10. Reduced motion, Android haptics, and polish pass.
11. Later: drag gestures (pull a box out, drag a thing out of the box, drag the sheet down).

Dropped: the Scan tab PR. Added: the Cellar + Shared merge (PR 3).

Each PR keeps lending working and goes through the normal check and screenshot flow.

## 8. Open questions for Philipp

Decided: drag out of own box = in hand with Put back; one Shelf with Mine / Shared; Scan stays raised; mascot only in empty states; tap first, drag later; lid rests behind the box (final, after trying next to the box in v3); Borrow whole box only once the box is open; filters hidden until something is lent out.

Still open: none from the last review.
