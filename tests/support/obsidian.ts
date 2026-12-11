// The runtime pieces of the obsidian package that the code under test touches; the real package ships types only.
export class TFile {
  path = "";
  extension = "";
}

/** Tests set `globalThis.__obsidianLanguage` to try another app language; English otherwise. */
export function getLanguage(): string {
  return (globalThis as { __obsidianLanguage?: string }).__obsidianLanguage ?? "en";
}

/** Enough of Modal for the window hand-offs under test; nothing is drawn. */
export class Modal {
  constructor(readonly app: unknown) {}
  open(): void {}
  close(): void {}
}

export class Notice {
  constructor(readonly message: string) {}
}

export class Setting {}

export class Scope {}
