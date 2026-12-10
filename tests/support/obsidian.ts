// The runtime pieces of the obsidian package that the code under test touches; the real package ships types only.
export class TFile {
  path = "";
  extension = "";
}

/** Tests set `globalThis.__obsidianLanguage` to try another app language; English otherwise. */
export function getLanguage(): string {
  return (globalThis as { __obsidianLanguage?: string }).__obsidianLanguage ?? "en";
}
