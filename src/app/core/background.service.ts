import { HttpClient } from '@angular/common/http';
import { Injectable, InjectionToken, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRouteSnapshot, NavigationEnd, Router } from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { BackgroundImage, BackgroundManifest } from '../models';

/** One image on screen. While a new image fades in, the previous one stays underneath. */
export interface BackgroundLayer {
  key: number;
  url: string;
  /** Alpha of this image's dark overlay, from the manifest. */
  overlay: number;
}

/** Random number in [0, 1). Tests swap in a fixed sequence. */
export const BACKGROUND_RANDOM = new InjectionToken<() => number>('BACKGROUND_RANDOM', {
  providedIn: 'root',
  factory: () => Math.random,
});

/** Downloads and decodes an image; resolves once it can be shown without a flash. */
export const BACKGROUND_PRELOAD = new InjectionToken<(url: string) => Promise<void>>(
  'BACKGROUND_PRELOAD',
  {
    providedIn: 'root',
    factory: () => (url: string) => {
      const image = new Image();
      image.src = url;
      return image.decode();
    },
  },
);

const MANIFEST_URL = '/backgrounds/manifest.json';
/** Wider than the small image: use the 1920px version. */
const WIDE_QUERY = '(min-width: 1281px)';
const LAST_ID_KEY = 'mcm.lastBackground';

/**
 * Picks a random image that isn't `previousId` (unless it's the only one).
 * Returns null for an empty list.
 */
export function pickBackground(
  images: readonly BackgroundImage[],
  previousId: string | null,
  random: () => number,
): BackgroundImage | null {
  const choices = images.length > 1 ? images.filter((image) => image.id !== previousId) : images;
  if (choices.length === 0) return null;
  return choices[Math.min(Math.floor(random() * choices.length), choices.length - 1)];
}

/**
 * True only when the deepest active route's own config has `data: { background: true }`.
 * Off by default. Reads `routeConfig.data` rather than `data`, because Angular copies a
 * componentless parent's data into its children: a page has to opt in itself.
 */
export function routeWantsBackground(root: ActivatedRouteSnapshot): boolean {
  let route = root;
  while (route.firstChild) route = route.firstChild;
  return route.routeConfig?.data?.['background'] === true;
}

/**
 * Chooses the decorative background image. Pages opt in with route data
 * `{ background: true }`; on those, every navigation (and every page load) shows a random
 * screenshot, never the same one twice in a row. Other pages stay plain.
 */
@Injectable({ providedIn: 'root' })
export class BackgroundService {
  private readonly router = inject(Router);
  private readonly http = inject(HttpClient);
  private readonly random = inject(BACKGROUND_RANDOM);
  private readonly preload = inject(BACKGROUND_PRELOAD);

  private readonly enabledSignal = signal(false);
  private readonly layersSignal = signal<BackgroundLayer[]>([]);
  /** Whether the current page shows a background. */
  readonly enabled = this.enabledSignal.asReadonly();
  /** At most two layers: the previous image and the newest one (fading in on top). */
  readonly layers = this.layersSignal.asReadonly();

  private manifest: Promise<BackgroundImage[]> | null = null;
  private lastId: string | null = readLastId();
  private nextKey = 0;
  /** Increases on every navigation, so a slow preload from an older one is dropped. */
  private request = 0;

  constructor() {
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.update());
    // In case the service starts after the first navigation has already finished.
    this.update();
  }

  private update(): void {
    const request = ++this.request;
    const enabled = routeWantsBackground(this.router.routerState.snapshot.root);
    this.enabledSignal.set(enabled);
    if (!enabled) {
      this.layersSignal.set([]);
      return;
    }
    void this.showNext(request);
  }

  private async showNext(request: number): Promise<void> {
    try {
      const image = pickBackground(await this.loadManifest(), this.lastId, this.random);
      if (!image) return;
      const url = isWideScreen() ? image.large : image.small;
      await this.preload(url);
      if (request !== this.request) return;
      this.lastId = image.id;
      saveLastId(image.id);
      this.layersSignal.update((layers) => [
        ...layers.slice(-1),
        { key: this.nextKey++, url, overlay: image.overlay },
      ]);
    } catch {
      // Decorative only: if the manifest or image fails, keep what's on screen.
    }
  }

  private loadManifest(): Promise<BackgroundImage[]> {
    this.manifest ??= firstValueFrom(this.http.get<BackgroundManifest>(MANIFEST_URL)).then(
      (manifest) => manifest.images,
      (error: unknown) => {
        this.manifest = null; // try again on the next navigation
        throw error;
      },
    );
    return this.manifest;
  }
}

function isWideScreen(): boolean {
  return typeof matchMedia === 'function' && matchMedia(WIDE_QUERY).matches;
}

// sessionStorage keeps the last image across reloads in the same tab, so a reload doesn't
// repeat it. It can throw (e.g. storage disabled), which is fine to ignore.
function readLastId(): string | null {
  try {
    return sessionStorage.getItem(LAST_ID_KEY);
  } catch {
    return null;
  }
}

function saveLastId(id: string): void {
  try {
    sessionStorage.setItem(LAST_ID_KEY, id);
  } catch {
    // ignore
  }
}
