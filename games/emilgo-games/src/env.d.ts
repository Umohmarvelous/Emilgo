/// <reference types="vite/client" />

/** "emilgo" for the single-file copy embedded in the EMILGO app, else "web". */
declare const __HOST_BUILD__: "web" | "emilgo" | "playgama";

declare module "virtual:custom-assets" {
  const t: Record<"music" | "sfx" | "voice" | "pictures", Record<string, string>>;
  export default t;
}
