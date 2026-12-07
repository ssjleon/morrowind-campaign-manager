import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { RacesData } from '../models';
import { RulesDataService } from './rules-data.service';

describe('RulesDataService', () => {
  let service: RulesDataService;
  // HttpTestingController replaces the real network: tests decide what each request returns.
  let http: HttpTestingController;

  const races: RacesData = { source: 'test', notes: '', races: [] };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(RulesDataService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify()); // fails the test if a request was made but not expected

  it('loads a file from /data/<name>.json', () => {
    let result: RacesData | undefined;
    service.load('races').subscribe((data) => (result = data));

    http.expectOne('/data/races.json').flush(races);

    expect(result).toEqual(races);
  });

  it('downloads each file only once', () => {
    const results: RacesData[] = [];
    service.load('races').subscribe((data) => results.push(data));
    http.expectOne('/data/races.json').flush(races);

    service.load('races').subscribe((data) => results.push(data));
    http.expectNone('/data/races.json');

    expect(results).toEqual([races, races]);
  });

  it('tries again after a failed request', () => {
    let error: unknown;
    service.load('races').subscribe({ error: (e) => (error = e) });
    http.expectOne('/data/races.json').flush('not found', { status: 404, statusText: 'Not Found' });
    expect(error).toBeTruthy();

    let result: RacesData | undefined;
    service.load('races').subscribe((data) => (result = data));
    http.expectOne('/data/races.json').flush(races);

    expect(result).toEqual(races);
  });
});
