// v9: the owner's drop-in files (custom-assets/, tools/customAssets.ts). A name found here wins over the
// game's own asset of that name; nothing here costs anything when the folder is empty.
import table from "virtual:custom-assets";

export const CUSTOM: Readonly<Record<"music" | "sfx" | "voice" | "pictures", Readonly<Record<string, string>>>> = table;

/** The dropped-in file for `name`, or null. */
export function customUrl(kind: "music" | "sfx" | "voice" | "pictures", name: string): string | null {
  return CUSTOM[kind][name] ?? null;
}
