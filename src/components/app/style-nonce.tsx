"use client";

import { setNonce } from "get-nonce";

/** Lets the dialog's scroll lock add its style sheet under our Content Security Policy. */
export function StyleNonce({ nonce }: { nonce?: string }) {
  if (nonce && typeof window !== "undefined") setNonce(nonce);
  return null;
}
