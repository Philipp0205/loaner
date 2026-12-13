/** Every string the mascot shows. */
export const MASCOT_COPY = {
  hintTitle: "Need something?",
  hintSub: "Tap to ask the group",
  buttonLabel: "Ask the group for something you need",
  bubbleLabel: "The box says",
  wantedMany: (n) => `${n} new wanted items`,
  requestText: (name, thing, range) => `${name} would like your ${thing}, ${range}`,
  wantedText: (name, text) => `${name} asks: "${text}"`,
};
