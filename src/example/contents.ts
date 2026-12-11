/** The example box every group starts with, and its inserts. Names are English; the note is optional. */
export const EXAMPLE_BOX = { name: "Camping box", color: "gray", category: "Camping" };

/** `photo` is a file name in src/example/photos/. */
export type ExampleInsert = { name: string; note: string; photo: string };

export const EXAMPLE_INSERTS: ExampleInsert[] = [
  { name: "Tent", note: "", photo: "tent.jpg" },
  { name: "Sleeping bag", note: "", photo: "sleeping-bag.jpg" },
  { name: "Sleeping mats", note: "2 pcs", photo: "sleeping-mats.jpg" },
  { name: "Camping stove", note: "", photo: "camping-stove.jpg" },
  { name: "Lamp", note: "", photo: "lamp.jpg" },
  { name: "Dishes", note: "", photo: "dishes.jpg" },
];
