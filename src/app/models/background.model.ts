/** One background screenshot, in public/backgrounds/manifest.json. */
export interface BackgroundImage {
  /** Kebab-case name of the original screenshot, e.g. "vivec-city". */
  id: string;
  /** 1280px-wide WebP, for narrow screens. */
  small: string;
  /** 1920px-wide WebP, for wide screens. */
  large: string;
}

/** public/backgrounds/manifest.json, written by `npm run backgrounds`. */
export interface BackgroundManifest {
  images: BackgroundImage[];
}
