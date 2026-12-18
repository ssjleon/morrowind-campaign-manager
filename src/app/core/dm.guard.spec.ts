import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, convertToParamMap, provideRouter, UrlTree } from '@angular/router';
import { FakeCampaignBackend, testCampaign } from '../campaigns/testing';
import { AppUser } from '../models';
import { CampaignBackend } from '../services/campaign-backend';
import { AuthService } from './auth.service';
import { dmGuard, NOT_YOUR_CAMPAIGN } from './dm.guard';
import { NoticeService } from './notice.service';

const dm: AppUser = { uid: 'dm', displayName: 'Dmitri', email: 'd@x', emailVerified: true };

describe('dmGuard', () => {
  let campaigns: FakeCampaignBackend;

  function setUp(user: AppUser | null) {
    campaigns = new FakeCampaignBackend();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { ready: async () => user } },
        { provide: CampaignBackend, useValue: campaigns.asBackend() },
      ],
    });
  }

  function run(id: string, params: Record<string, string> = { id }) {
    const route = { paramMap: convertToParamMap(params) } as ActivatedRouteSnapshot;
    return TestBed.runInInjectionContext(() => dmGuard(route, {} as never)) as Promise<
      boolean | UrlTree
    >;
  }

  it("lets the campaign's DM in", async () => {
    setUp(dm);
    campaigns.add(testCampaign({ dmId: 'dm' }));
    expect(await run('camp-1')).toBe(true);
  });

  it('sends anyone else, and missing campaigns, to the dashboard with a notice', async () => {
    setUp({ ...dm, uid: 'alice' });
    campaigns.add(testCampaign({ dmId: 'dm' }));
    expect(String(await run('camp-1'))).toBe('/dashboard');
    expect(TestBed.inject(NoticeService).take()).toBe(NOT_YOUR_CAMPAIGN);
    expect(String(await run('nope'))).toBe('/dashboard');
  });

  it('checks :campaignId on the party sheet route, not the character id', async () => {
    setUp(dm);
    campaigns.add(testCampaign({ dmId: 'dm' }));
    expect(await run('', { campaignId: 'camp-1', id: 'char-1' })).toBe(true);
  });

  it('keeps other users off the party sheet route', async () => {
    setUp({ ...dm, uid: 'alice' });
    campaigns.add(testCampaign({ dmId: 'dm' }));
    expect(String(await run('', { campaignId: 'camp-1', id: 'char-1' }))).toBe('/dashboard');
  });

  it('lets the page show its own error when the campaign cannot be loaded', async () => {
    setUp(dm);
    vi.spyOn(campaigns, 'get').mockRejectedValueOnce(
      Object.assign(new Error('x'), { code: 'unavailable' }),
    );
    expect(await run('camp-1')).toBe(true);
  });
});
