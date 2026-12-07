import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, Routes, provideRouter } from '@angular/router';
import { BackgroundImage, BackgroundManifest } from '../models';
import {
  BACKGROUND_PRELOAD,
  BACKGROUND_RANDOM,
  BackgroundService,
  pickBackground,
} from './background.service';

const image = (id: string, overlay = 0.5): BackgroundImage => ({
  id,
  small: `/backgrounds/${id}-1280.webp`,
  large: `/backgrounds/${id}-1920.webp`,
  overlay,
});
const images = [image('balmora', 0.7), image('vivec-city', 0.72), image('volcano', 0.3)];

describe('pickBackground', () => {
  it('uses the random number to choose', () => {
    expect(pickBackground(images, null, () => 0)?.id).toBe('balmora');
    expect(pickBackground(images, null, () => 0.5)?.id).toBe('vivec-city');
    expect(pickBackground(images, null, () => 0.999)?.id).toBe('volcano');
  });

  it('never picks the previous image twice in a row', () => {
    for (const previous of images) {
      for (let r = 0; r < 1; r += 0.05) {
        expect(pickBackground(images, previous.id, () => r)?.id).not.toBe(previous.id);
      }
    }
  });

  it('can still pick from all the others', () => {
    const picked = new Set([0, 0.99].map((r) => pickBackground(images, 'balmora', () => r)?.id));
    expect([...picked].sort()).toEqual(['vivec-city', 'volcano']);
  });

  it('repeats the only image when there is just one', () => {
    expect(pickBackground([image('volcano')], 'volcano', () => 0)?.id).toBe('volcano');
  });

  it('returns null without images', () => {
    expect(pickBackground([], null, () => 0)).toBeNull();
  });
});

@Component({ template: '' })
class Blank {}

const testRoutes: Routes = [
  { path: 'plain', component: Blank },
  { path: 'scenic', component: Blank, data: { background: true } },
  { path: 'scenic-too', component: Blank, data: { background: true } },
  { path: 'parent', data: { background: true }, children: [{ path: 'child', component: Blank }] },
];

describe('BackgroundService', () => {
  let service: BackgroundService;
  let router: Router;
  let http: HttpTestingController;
  let randomValues: number[];
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  beforeEach(() => {
    sessionStorage.clear();
    randomValues = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter(testRoutes),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: BACKGROUND_RANDOM, useValue: () => randomValues.shift() ?? 0 },
        { provide: BACKGROUND_PRELOAD, useValue: () => Promise.resolve() },
      ],
    });
    service = TestBed.inject(BackgroundService);
    router = TestBed.inject(Router);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function go(url: string, manifest?: BackgroundManifest): Promise<void> {
    await router.navigateByUrl(url);
    if (manifest) http.expectOne('/backgrounds/manifest.json').flush(manifest);
    await settle();
  }

  it('is off by default for routes without background data', async () => {
    await go('/plain');
    expect(service.enabled()).toBe(false);
    expect(service.layers()).toEqual([]);
    http.expectNone('/backgrounds/manifest.json');
  });

  it('only follows the deepest route, so children must opt in themselves', async () => {
    await go('/parent/child');
    expect(service.enabled()).toBe(false);
  });

  it('shows a random image on a route with background: true', async () => {
    randomValues = [0.5];
    await go('/scenic', { images });
    expect(service.enabled()).toBe(true);
    expect(service.layers()).toEqual([
      { key: 0, url: '/backgrounds/vivec-city-1280.webp', overlay: 0.72 },
    ]);
  });

  it("uses each image's own overlay strength", async () => {
    randomValues = [0.999, 0];
    await go('/scenic', { images });
    await go('/scenic-too');
    expect(service.layers().map((layer) => layer.overlay)).toEqual([0.3, 0.7]);
  });

  it('picks a different image on every navigation, loading the manifest once', async () => {
    await go('/scenic', { images });
    const first = service.layers().at(-1)!.url;
    // random() always returns 0, which would pick the same image again without the rule.
    await go('/scenic-too');
    const second = service.layers().at(-1)!.url;
    expect(second).not.toBe(first);
    // The previous image stays underneath while the new one fades in.
    expect(service.layers().map((layer) => layer.url)).toEqual([first, second]);
  });

  it("doesn't repeat the image from before a page reload", async () => {
    sessionStorage.setItem('mcm.lastBackground', 'balmora');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(testRoutes),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: BACKGROUND_RANDOM, useValue: () => 0 },
        { provide: BACKGROUND_PRELOAD, useValue: () => Promise.resolve() },
      ],
    });
    service = TestBed.inject(BackgroundService);
    router = TestBed.inject(Router);
    http = TestBed.inject(HttpTestingController);

    await go('/scenic', { images });
    expect(service.layers()[0].url).not.toContain('balmora');
  });

  it('turns off again on a plain route', async () => {
    await go('/scenic', { images });
    await go('/plain');
    expect(service.enabled()).toBe(false);
    expect(service.layers()).toEqual([]);
  });

  it('stays plain when the manifest fails to load, and retries later', async () => {
    await router.navigateByUrl('/scenic');
    http.expectOne('/backgrounds/manifest.json').flush(null, { status: 404, statusText: 'Gone' });
    await settle();
    expect(service.layers()).toEqual([]);

    await go('/scenic-too', { images });
    expect(service.layers()).toHaveLength(1);
  });
});
