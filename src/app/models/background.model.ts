/** One background screenshot, in public/backgrounds/manifest.json. */
export interface BackgroundImage {
  /** Kebab-case name of the original screenshot, e.g. "vivec-city". */
  id: string;
  /** 1280px-wide WebP, for narrow screens. */
  small: string;
  /** 1920px-wide WebP, for wide screens. */
  large: string;
  /**
   * Alpha (0.3-0.75) of the dark overlay drawn on top of this image: just enough that muted
   * text stays readable (4.5:1 or more) on it. Worked out by `npm run backgrounds`.
   */
  overlay: number;
}

/** public/backgrounds/manifest.json, written by `npm run backgrounds`. */
export interface BackgroundManifest {
  images: BackgroundImage[];
}
