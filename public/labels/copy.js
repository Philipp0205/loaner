/** Every string the QR label screens show: the box label sheet, the sticker sheet, Scan and the dead label page. */
export const LABELS_COPY = {
  // Box page
  qrLabel: "QR label",
  labelTitle: (name) => `QR label for ${name}`,
  labelHint: "Print it and stick it on the crate, in the label slot.",
  code: (code) => `Code: ${code}`,
  print: "Print",
  newLabel: "New label",
  newLabelConfirm: "Make a new label? The old sticker on the crate stops working. You need to print and stick the new one.",
  newLabelDone: "New label made. The old sticker is off.",
  labelFailed: "Could not load the label.",
  // Sticker sheet
  sheetTitle: "Print labels",
  back: "\u2190 Back",
  sheetHint: "Tick the boxes to print. A4 sheet, 8 labels per sheet (2 by 4). Print at 100% (actual size) with margins set to None, not \"fit to page\".",
  tickAll: "Tick all",
  tickNone: "Tick none",
  printSheet: "Print",
  nothingTicked: "Tick at least one box to print its label.",
  noBoxes: "You have no boxes yet. Make a box in the Cellar first.",
  count: (n) => (n === 1 ? "1 sticker" : `${n} stickers`),
  brand: "Boxophil",
  colorChip: (name) => `${name} crate`,
  // Cellar and Shelf
  printLabels: "Print labels",
  // Scan
  scanTitle: "Scan a box label",
  scanHint: "Point at the QR label on the crate.",
  scanStarting: "Starting the camera...",
  codeLabel: "Type the code under the QR",
  codePlaceholder: "K7M2QX",
  find: "Find",
  badCode: "A code has 6 letters and numbers.",
  noMatch: "We could not find a box for that code. Check it and try again.",
  notOurs: "That QR code is not a Boxophil label.",
  boxFound: "Box found",
  openBox: "Open box",
  borrowWhole: "Borrow whole box",
  foundLine: (n, ownerName) => `${n === 1 ? "1 insert" : `${n} inserts`} \u00b7 ${ownerName}'s box`,
  foundMine: (n) => `${n === 1 ? "1 insert" : `${n} inserts`} \u00b7 Your box`,
  // Camera fallbacks, same wording style as the photo camera
  noPermission: "We need permission to use the camera. Allow it in your browser settings, or type the code under the QR.",
  noCamera: "No camera found on this device. Type the code under the QR instead.",
  noDetector: "This browser cannot read QR codes from the camera. Type the code under the QR instead.",
  // The dead label page (#/b/<token>)
  deadTitle: "This label does not work any more or is not shared with you",
  deadScan: "Scan",
};
