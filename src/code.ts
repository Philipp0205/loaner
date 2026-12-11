import crypto from "node:crypto";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function fromAlphabet(length: number): string {
  return Array.from(crypto.randomBytes(length), (byte) => ALPHABET[byte % ALPHABET.length]).join("");
}

/** A group invite code used in /join/<code>. */
export function newInviteCode(): string {
  return fromAlphabet(10);
}

/** A label token: 24 random bytes (192 bits), URL safe. Printed in the QR, so it must not be guessable. */
export function newLabelToken(): string {
  return crypto.randomBytes(24).toString("base64url");
}

const LABEL_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/** A 6 character label code for typing. The alphabet has no 0/O, 1/I/L look-alikes. */
export function newLabelCode(): string {
  return Array.from(crypto.randomBytes(6), (byte) => LABEL_ALPHABET[byte % LABEL_ALPHABET.length]).join("");
}

export function newId(): string {
  return crypto.randomBytes(9).toString("base64url");
}
