import { normalizeEntries } from "./whats-new.js";

/**
 * What's new entries, newest first. Add new ones at the top.
 * id: lowercase letters, digits and dashes. date: YYYY-MM-DD. Keep copy short and plain.
 * @type {import("./whats-new.js").Entry[]}
 */
const RAW = [
  {
    id: "2026-12-24-polish",
    date: "2026-12-24",
    title: "Calmer motion, small taps",
    bullets: [
      "With reduced motion on, boxes, lids and things switch at once.",
      "On Android, pulling a box, lifting the lid and putting a thing back give a tiny tick.",
    ],
  },
  {
    id: "2026-12-24-put-back",
    date: "2026-12-24",
    title: "Put things back",
    bullets: [
      "Tap a thing in an open box and it lifts out of its slot into your hand.",
      "Put back, or closing the sheet, drops it back into its slot.",
      "With reduced motion on, it just switches.",
    ],
  },
  {
    id: "2026-12-24-lid",
    date: "2026-12-24",
    title: "The lid lifts off",
    bullets: [
      "Tap the lid or the box and the lid lifts off and rests behind the box.",
      "Tap the lid behind the box to put it back on.",
      "The Close the lid link is gone. With reduced motion on, the lid just switches.",
    ],
  },
  {
    id: "2026-12-24-pull-out",
    date: "2026-12-24",
    title: "Pull a box off the shelf",
    bullets: [
      "Tap a box on the shelf and it slides out of its slot to the middle of the screen.",
      "Back puts it into its slot again.",
      "With reduced motion on, the box just opens.",
    ],
  },
  {
    id: "2026-12-24-item-readonly",
    date: "2026-12-24",
    title: "A calmer item page",
    bullets: [
      "An item page now just shows the photo, name, status and owner.",
      "Owners tap Edit to change the box or the details.",
      "Borrowers tap Borrow, then pick dates and send the request.",
    ],
  },
  {
    id: "2026-12-24-in-hand",
    date: "2026-12-24",
    title: "Pick things up from a box",
    bullets: [
      "Tap a thing in an open box to hold it. The owner can put it back or see its details.",
      "Borrowers get Borrow and Ask in the same place, so the buttons on every insert are gone.",
      "The filters show only when something is lent out.",
    ],
  },
  {
    id: "2026-12-24-box-actions-sheet",
    date: "2026-12-24",
    title: "A calmer box page",
    bullets: [
      "A closed box shows just the box, its name and one status line.",
      "Edit box, Add item, QR label, Loan history and Delete box are behind the ... button.",
      "Borrow whole box shows once you open the box.",
    ],
  },
  {
    id: "2026-12-24-shelf-merge",
    date: "2026-12-24",
    title: "One Shelf for Mine and Shared",
    bullets: [
      "Cellar and Shared are now one Shelf tab.",
      "Flip between Mine and Shared with the switch under the title.",
      "Scan only lights up while it is open.",
    ],
  },
  {
    id: "2026-12-23-shared-cleanup",
    date: "2026-12-23",
    title: "A tidier Shared tab",
    bullets: [
      "The Shared tab starts with your group's boxes, no banner on top.",
      "Ask the group now lives in the Requests and wanted menu.",
      "Available only shows up once something is lent out.",
    ],
  },
  {
    id: "2026-12-23-cellar-cleanup",
    date: "2026-12-23",
    title: "A calmer Cellar",
    bullets: [
      "Tap + to add an item, a box or a shelf.",
      "Tap or long press a shelf name to rename, move, print labels or delete it.",
    ],
  },
  {
    id: "2026-12-21-box-loans",
    date: "2026-12-21",
    title: "See what is out of your box",
    bullets: [
      "Filter the open box and see who has each item.",
      "Tap a lent item to send a reminder or mark it returned.",
    ],
  },
  {
    id: "2026-12-20-label-big-emoji",
    date: "2026-12-20",
    title: "Big box emoji on labels",
    bullets: [
      "The box emoji now sits big on the label, so you can see from afar what is in the box.",
      "The QR code is plain again and scans easier.",
    ],
  },
  {
    id: "2026-12-19-size-hint",
    date: "2026-12-19",
    title: "Size hint stays right",
    bullets: [
      "When you look at another length, the hint now names the size you picked.",
      "It hides again when you are back on the length of your size.",
    ],
  },
  {
    id: "2026-12-19-label-emoji",
    date: "2026-12-19",
    title: "Your own emoji on box labels",
    bullets: [
      "Give a box an emoji in its form. It sits in the middle of the QR code on the printed label.",
      "The label no longer shows the Boxophil name.",
    ],
  },
  {
    id: "2026-12-18-back-closes-lid",
    date: "2026-12-18",
    title: "Back closes the lid first",
    bullets: [
      "On an open box, Back now shuts the lid and keeps you on the box.",
      "Press Back again to leave the box.",
    ],
  },
  {
    id: "2026-12-18-shared-first",
    date: "2026-12-18",
    title: "Shared comes first again",
    bullets: [
      "The app opens on Shared, the first tab on the left.",
      "Your Cellar is the second tab.",
    ],
  },
  {
    id: "2026-12-16-inside-on-open",
    date: "2026-12-16",
    title: "Open the box to see inside",
    bullets: [
      "The inside shows once you open the lid. Tap a picture to open that insert.",
      "Anyone can open a box, not just its owner.",
    ],
  },
  {
    id: "2026-12-15-box-tap",
    date: "2026-12-15",
    title: "Open the box with a tap",
    bullets: [
      "Tap anywhere on a closed box to open it.",
      "Mark a box as transparent and you see its contents through the front.",
    ],
  },
  {
    id: "2026-12-15-size-picker",
    date: "2026-12-15",
    title: "Choose the length first",
    bullets: [
      "The box size picker now asks for the length first, then shows the four heights.",
      "It takes up much less room on the screen.",
    ],
  },
  {
    id: "2026-12-15-box-sizes",
    date: "2026-12-15",
    title: "Pick your Eurobox size",
    bullets: [
      "Choose one of 12 Eurobox sizes when you make a box, or change it later on the box page.",
      "The crate and its top view now follow the real proportions.",
    ],
  },
  {
    id: "2026-12-15-lid-spring",
    date: "2026-12-15",
    title: "Smoother lid",
    bullets: [
      "The lid opens in one smooth motion.",
    ],
  },
  {
    id: "2026-12-14-lid-animation",
    date: "2026-12-14",
    title: "Open the lid",
    bullets: [
      "Tap the lid of your box to open it and see inside.",
    ],
  },
  {
    id: "2026-12-13-box-title",
    date: "2026-12-13",
    title: "Rename a box from its label",
    bullets: [
      "Tap the label on your box to rename it.",
      "The QR label is now in that dialog.",
    ],
  },
  {
    id: "2026-12-13-cellar-home",
    date: "2026-12-13",
    title: "The Cellar comes first",
    bullets: [
      "The app now opens on your Cellar.",
      "Shelf is now called Shared.",
      "Old links still work.",
    ],
  },
  {
    id: "2026-12-13-launch-logo",
    date: "2026-12-13",
    title: "The Boxophil icon when the app opens",
    bullets: [
      "The launch screen and home screen icon now pick up the Boxophil Eurobox icon on phones that kept an older one.",
      "If your phone still shows the old icon, remove the app from the home screen and install it again from Chrome.",
    ],
  },
  {
    id: "2026-12-13-camera-in-form",
    date: "2026-12-13",
    title: "Take photos in the item form",
    bullets: [
      "A new Take photo button sits in the photo picker, when adding an item and when editing one.",
      "The camera opens over the form, so what you typed, the box and the insert stay as they were.",
    ],
  },
  {
    id: "2026-12-13-box-items",
    date: "2026-12-13",
    title: "Add items from a box",
    bullets: [
      "A new box opens its page with Add item.",
      "The form has the box preselected, plus Where in the box: an insert, or loose.",
      "Add and add another keeps the box and insert choice.",
    ],
  },
  {
    id: "2026-12-13-needs-menu",
    date: "2026-12-13",
    title: "Requests and wanted in a menu",
    bullets: [
      "A new menu button left of the bell opens Requests and wanted.",
      "Requests and Wanted moved off the Shelf.",
      "The box on your Shelf shows a speech bubble you can tap to open it.",
    ],
  },
  {
    id: "2026-12-11-mentions",
    date: "2026-12-11",
    title: "Mention people in chat",
    bullets: ["Type @ to tag a group member.", "Everyone gets their own color."],
  },
  {
    id: "2026-12-11-mascot",
    date: "2026-12-11",
    title: "Meet the box",
    bullets: [
      "The box on your Shelf opens Ask the group.",
      "It tells you when someone needs something.",
    ],
  },
  {
    id: "2026-12-11-chat",
    date: "2026-12-11",
    title: "A new chat",
    bullets: [
      "React to a message with an emoji. Hold it on your phone, or use the smile on a computer.",
      "Reply to a message. Swipe it to the right, or pick Reply.",
      "Edit or delete your own messages.",
    ],
  },
  {
    id: "2026-12-11-loose-box",
    date: "2026-12-11",
    title: "Loose stuff gets a box",
    bullets: [
      "Inserts that are not in a box now sit in a gray Loose stuff box on the Shelf.",
      "The Cellar does the same on every shelf, so everything is in a box.",
    ],
  },
  {
    id: "2026-12-11-switcher",
    date: "2026-12-11",
    title: "Easier group switching",
    bullets: [
      "Switch group from the name above the title. A red dot shows which group has unread chat.",
      "The Chat tab opens the chat of your selected group straight away.",
      "The Shelf and the Cellar keep their place when you come back from an item or a box.",
    ],
  },
  {
    id: "2026-12-11-tabs",
    date: "2026-12-11",
    title: "New tab bar",
    bullets: [
      "Browse is now Shelf.",
      "Scan sits in the middle of the tab bar.",
      "Requests are on the Shelf, behind the Requests button with a count.",
    ],
  },
  {
    id: "2026-12-11-qr-labels",
    date: "2026-12-11",
    title: "QR labels for your boxes",
    bullets: [
      "Print a sheet of QR stickers for your boxes from the Cellar.",
      "Scan a sticker or type its code to open the box.",
      "Printing a new label switches the old one off.",
    ],
  },
  {
    id: "2026-12-11-whole-box",
    date: "2026-12-11",
    title: "Borrow a whole box",
    bullets: [
      "Open a box to see what is inside, and borrow one insert or the whole box.",
      "Inserts that are out or private stay behind.",
      "The owner approves, hands over and gets it back like any request.",
    ],
  },
  {
    id: "2026-12-11-boxes",
    date: "2026-12-11",
    title: "Boxes",
    bullets: [
      "Put your inserts into named Eurobox boxes in seven colors.",
      "Share a whole box with your groups or keep it private.",
      "A lendable insert in a private box still shows on its own.",
    ],
  },
  {
    id: "2026-12-11-cellar",
    date: "2026-12-11",
    title: "Your Cellar",
    bullets: [
      "My items is now your Cellar, with shelves you can name and sort.",
      "New things are private until you switch on Lend to my groups.",
      "Everything you shared before is still shared.",
    ],
  },
  {
    id: "2026-12-11-eurobox-look",
    date: "2026-12-11",
    title: "The Eurobox look",
    bullets: [
      "Your things now look like Eurobox inserts on a shelf.",
      "The accent colour is now Eurobox blue.",
    ],
  },
  {
    id: "2026-12-10-boxophil",
    date: "2026-12-10",
    title: "Loan some is now Boxophil",
    bullets: [
      "New name, same app. Your groups and things are all still here, and there is nothing to do.",
      "New icon: a light Eurobox crate on Eurobox gray. The home screen icon updates by itself, or after you reinstall the app on some phones.",
    ],
  },
  {
    id: "2026-11-30-item-comments-history",
    date: "2026-11-30",
    title: "Comments and loan history",
    bullets: [
      "Comments on an item: ask a question or leave a tip, and everyone who can see the item can read it. The owner gets an alert.",
      "Loan history on an item is now clearer, and everyone in the group can see who had it and when.",
    ],
  },
  {
    id: "2026-11-30-wanted",
    date: "2026-11-30",
    title: "Ask your group for something",
    bullets: [
      "On Browse, tap Ask the group to say what you are looking for.",
      "Members tap I have it, and you get an alert with who has it.",
      "Close the request when you are sorted.",
    ],
  },
  {
    id: "2026-11-30-chat-ptr",
    date: "2026-11-30",
    title: "Scrolling in a group chat",
    bullets: [
      "Pull to refresh no longer starts when you scroll up in a group chat.",
    ],
  },
  {
    id: "2026-11-21-chat-tab",
    date: "2026-11-21",
    title: "A Chat tab, and alerts in the bell",
    bullets: [
      "The new Chat tab lists your group chats, with the last message and a badge for what you have not read.",
      "Alerts moved to the bell at the top right of every tab. Tap it to see them, and Back to return.",
    ],
  },
  {
    id: "2026-11-21-group-chat",
    date: "2026-11-21",
    title: "A chat for each group",
    bullets: [
      "Open the group chat from the Chat tab and talk with everyone in a group.",
      "A badge shows how many messages you have not read.",
      "Mute a chat when it gets busy. Notifications never include the message text.",
    ],
  },
  {
    id: "2026-11-21-pull-to-refresh",
    date: "2026-11-21",
    title: "Pull down to refresh",
    bullets: [
      "Pull down from the top of any screen to load the latest items, requests and messages.",
      "A small spinner shows while it loads, and the page stays where it is.",
    ],
  },
  {
    id: "2026-11-20-photos-and-donation",
    date: "2026-11-20",
    title: "More photos, and a donation in words",
    bullets: [
      "Add up to 6 photos to an item. Swipe through them on the item page, and tap one to see it full screen.",
      "The app no longer guesses a name from your photo, so nothing is downloaded when you add an item.",
      "A suggested donation can be words, like a beer, as well as an amount.",
    ],
  },
  {
    id: "2026-11-17-native-feel",
    date: "2026-11-17",
    title: "Feels more like an app",
    bullets: [
      "Screens slide in and out, and you can swipe back from the left edge once the app is installed.",
      "Lists show right away from the last visit, then update. Tap the tab you are on to jump back to the top.",
      "When a new version is ready you get a bar with a Reload button.",
    ],
  },
  {
    id: "2026-11-16-app-kit-v041",
    date: "2026-11-16",
    title: "Sign up with your email, and a Donate button",
    bullets: [
      "New accounts add an email and confirm it with a link. It also lets you get back in if you lose your recovery code.",
      "If you joined before, the app asks for your email once.",
      "The You tab has an optional Donate button. It only opens a PayPal link.",
    ],
  },
  {
    id: "2026-11-16-item-added",
    date: "2026-11-16",
    title: "Get an alert when a friend adds an item",
    bullets: [
      "When someone in your group adds an item, you get an alert and a push if you have them on.",
      "Tap Open on the alert to see the item.",
    ],
  },
  {
    id: "2026-11-15-photo-fullscreen",
    date: "2026-11-15",
    title: "Tap an item photo to see it full screen",
    bullets: [
      "On an item page, tap the photo to see all of it on a dark background.",
      "Close it with the X, a tap outside the photo, or the Back button.",
    ],
  },
  {
    id: "2026-11-15-welcome",
    date: "2026-11-15",
    title: "A home page you can always open",
    bullets: [
      "The /welcome link always opens the home page, even when you are signed in.",
      "The home page now shows the app with real item photos, and a second screenshot of a shelf.",
    ],
  },
  {
    id: "2026-11-15-landing",
    date: "2026-11-15",
    title: "A short home page for new visitors",
    bullets: [
      "People who are not signed in now see a short home page that explains Loan some.",
      "Once you sign in, or open the installed app, it works as before.",
    ],
  },
  {
    id: "2026-11-15-app-kit-v030",
    date: "2026-11-15",
    title: "Easier to read, and a fix for iPhone Chrome",
    bullets: [
      "Grey text, red warnings and the error pop-up are easier to read in light and dark mode.",
      "On iPhone Chrome, the install prompt shows the Share steps again.",
      "Sheets still sit above the tab bar, so Done and Send always work.",
    ],
  },
  {
    id: "2026-11-15-notification-tap",
    date: "2026-11-15",
    title: "Notifications open the right screen",
    bullets: [
      "Tapping a notification now takes you to the right screen, even if the app is already open.",
      "Sign-up and recovery limits are now counted per person, and notification setup is more reliable.",
    ],
  },
  {
    id: "2026-11-15-app-kit",
    date: "2026-11-15",
    title: "A shared look",
    bullets: [
      "Loan some now shares its buttons, sheets and tab bar with our other apps.",
      "Colours are crisper in dark and light mode, and the phone's Back button closes a sheet.",
    ],
  },
  {
    id: "2026-11-15-status-bar",
    date: "2026-11-15",
    title: "Status bar matches the page",
    bullets: [
      "The installed app's status bar now matches the page, not the teal accent.",
      "If it still looks teal, reinstall the app.",
    ],
  },
  {
    id: "2026-11-15-messages",
    date: "2026-11-15",
    title: "Messages",
    bullets: [
      "You can message the person who is lending something, from the item or from a request.",
      "They can reply, and you will see a dot when there is something new.",
    ],
  },
  {
    id: "2026-11-15-group-members",
    date: "2026-11-15",
    title: "See who is in your group",
    bullets: [
      "The You tab now lists everyone in each group.",
      "Each person shows whether their notifications are on.",
    ],
  },
  {
    id: "2026-11-15-dark-mode",
    date: "2026-11-15",
    title: "Dark mode",
    bullets: [
      "Loan some follows your phone's light or dark setting.",
      "The logo stays readable on a dark background.",
    ],
  },
  {
    id: "2026-11-15-install-prompt",
    date: "2026-11-15",
    title: "Install the app",
    bullets: [
      "You can install Loan some on your phone from a prompt in the app.",
      "On iPhone, use Share, then Add to Home Screen.",
    ],
  },
  {
    id: "2026-11-14-rename-group",
    date: "2026-11-14",
    title: "Rename a group",
    bullets: [
      "You can rename a group from the You tab. Anyone in the group can do it.",
      "The new name shows up for everyone in the group.",
    ],
  },
  {
    id: "2026-11-14-logo",
    date: "2026-11-14",
    title: "A new logo",
    bullets: [
      "Loan some has a wordmark now. The o is a teal circular arrow, like something lent and returned.",
      "The app icon uses the same arrow.",
    ],
  },
  {
    id: "2026-11-14-loan-some",
    date: "2026-11-14",
    title: "We are now Loan some",
    bullets: [
      "The app used to be called Loaner. It is now Loan some.",
      "Everything else works the same.",
    ],
  },
  {
    id: "2026-11-14-photo-never-stuck",
    date: "2026-11-14",
    title: "Photos no longer get stuck",
    bullets: [
      "If Loaner cannot name your photo within about 15 seconds, the form opens anyway.",
      "Your photo stays attached. Type the name, or let it fill in if it finishes.",
      "Type it in now works while Loaner is looking at the photo.",
    ],
  },
  {
    id: "2026-11-14-camera-add",
    date: "2026-11-14",
    title: "Add an item with the camera",
    bullets: [
      "Add an item now opens the camera. Snap a photo, or pick one from your gallery.",
      "Loaner suggests a name and category on your phone. You can change both.",
      "Prefer typing? Tap Type it in. Items now have a category too.",
    ],
  },
  {
    id: "2026-11-14-send-feedback",
    date: "2026-11-14",
    title: "Send feedback",
    bullets: [
      "Got an idea or hit a bug? Tap Send feedback on the You tab.",
      "Write a message, and add a photo or screenshot if it helps.",
      "Your name is sent with it, so we know who to thank.",
    ],
  },
  {
    id: "2026-11-14-whats-new-sheet",
    date: "2026-11-14",
    title: "A What's new note",
    bullets: [
      "When Loaner changes, a short note slides up the next time you open it.",
      "Tap Got it, tap outside it, or swipe it down to close it.",
      "You can read it again any time from the You tab.",
    ],
  },
  {
    id: "2026-11-14-shelf-redesign",
    date: "2026-11-14",
    title: "A new look",
    bullets: [
      "Every screen is restyled: light, clean and easy to use on a phone.",
      "Loaner now uses the Inter font and a teal accent.",
      "The styles are split into small files, so updates stay quick.",
    ],
  },
  {
    id: "2026-11-13-euros-and-tabs",
    date: "2026-11-13",
    title: "Euros and a steadier You tab",
    bullets: [
      "Suggested donations now show with a euro sign, like €5.",
      "Creating a group no longer pulls you back to Browse if you have already moved to another tab.",
    ],
  },
];

export const CHANGELOG = normalizeEntries(RAW);
