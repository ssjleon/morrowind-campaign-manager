import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AuthBackend } from '../../core/auth-backend';
import { AuthService } from '../../core/auth.service';
import { NoticeService } from '../../core/notice.service';
import { AppUser } from '../../models';
import { CampaignBackend } from '../../services/campaign-backend';
import { CharacterBackend } from '../../services/character-backend';
import { CustomItemBackend } from '../../services/custom-item-backend';
import { PreparedBackend } from '../../services/prepared-backend';
import {
  ACCOUNT_DELETED_NOTICE,
  AccountDeletion,
  DELETION_NOW,
  RECENT_SIGN_IN_MS,
} from './account-deletion';

const NOW = new Date('2026-12-08T12:00:00Z').getTime();
const alice: AppUser = { uid: 'alice', displayName: 'Alice', email: 'a@x', emailVerified: true };
const recentLogin = { code: 'auth/requires-recent-login' };

describe('AccountDeletion', () => {
  let calls: string[];
  let user: ReturnType<typeof signal<AppUser | null>>;
  let authBackend: Record<string, ReturnType<typeof vi.fn>>;
  let characters: Record<string, ReturnType<typeof vi.fn>>;
  let campaigns: Record<string, ReturnType<typeof vi.fn>>;
  let clearUser: ReturnType<typeof vi.fn>;
  let navigate: ReturnType<typeof vi.fn>;
  let deletion: AccountDeletion;

  beforeEach(() => {
    calls = [];
    user = signal<AppUser | null>(alice);
    clearUser = vi.fn();
    navigate = vi.fn(async () => true);
    // Each fake records its call, so the tests can check the order.
    const record =
      <T>(name: string, result?: T) =>
      async (...args: unknown[]) => {
        const text = (arg: unknown) =>
          typeof arg === 'object' && arg && 'id' in arg
            ? String(arg.id)
            : typeof arg === 'object' && arg && 'uid' in arg
              ? `uid ${arg.uid}`
              : String(arg);
        calls.push(args.length ? `${name}(${args.map(text).join(',')})` : name);
        return result;
      };
    authBackend = {
      providerIds: vi.fn(() => ['password']),
      authTime: vi.fn(async () => new Date(NOW - 60_000)),
      reauthenticateWithPassword: vi.fn(record('reauthPassword')),
      reauthenticateWithGoogle: vi.fn(record('reauthGoogle')),
      deleteProfile: vi.fn(record('deleteProfile')),
      deleteCurrentUser: vi.fn(record('deleteUser')),
    };
    characters = {
      listMine: vi.fn(
        record('listMine', [
          { id: 'c1', status: 'active' },
          { id: 'c2', status: 'draft' },
        ]),
      ),
      deleteCharacter: vi.fn(record('deleteCharacter')),
    };
    campaigns = {
      listMine: vi.fn(record('listCampaigns', [{ id: 'camp-1' }])),
      deleteCampaign: vi.fn(record('deleteCampaign')),
    };
    TestBed.configureTestingModule({
      providers: [
        AccountDeletion,
        { provide: AuthService, useValue: { user, clearUser } },
        { provide: AuthBackend, useValue: authBackend },
        { provide: CharacterBackend, useValue: characters },
        { provide: CampaignBackend, useValue: campaigns },
        {
          provide: PreparedBackend,
          useValue: { deleteAll: vi.fn(record('deleteLibrary')) },
        },
        {
          provide: CustomItemBackend,
          useValue: { deleteAll: vi.fn(record('deleteCustomItems')) },
        },
        { provide: Router, useValue: { navigateByUrl: navigate } },
        { provide: DELETION_NOW, useValue: () => NOW },
      ],
    });
    deletion = TestBed.inject(AccountDeletion);
  });

  it('deletes the characters (with inventory and log), the campaigns run, then the profile, then the account', async () => {
    await deletion.deleteAccount();
    expect(calls).toEqual([
      'listMine(alice)',
      'deleteCharacter(c1)',
      'deleteCharacter(c2)',
      'listCampaigns(alice)',
      'deleteCampaign(camp-1)',
      'deleteLibrary(uid alice)',
      'deleteCustomItems(alice)',
      'deleteProfile(alice)',
      'deleteUser',
    ]);
    expect(deletion.state()).toEqual({ kind: 'done' });
  });

  it('afterwards forgets the user and goes home with a message', async () => {
    await deletion.deleteAccount();
    expect(clearUser).toHaveBeenCalled();
    expect(TestBed.inject(NoticeService).take()).toBe(ACCOUNT_DELETED_NOTICE);
    expect(navigate).toHaveBeenCalledWith('/');
  });

  it('skips characters for an unverified email (it cannot have any)', async () => {
    user.set({ ...alice, emailVerified: false });
    await deletion.deleteAccount();
    expect(calls).toEqual(['deleteProfile(alice)', 'deleteUser']);
  });

  it('asks to sign in again, before deleting anything, when the sign-in is old', async () => {
    authBackend['authTime'].mockResolvedValue(new Date(NOW - RECENT_SIGN_IN_MS - 1000));
    await deletion.deleteAccount();
    expect(calls).toEqual([]);
    expect(deletion.state()).toEqual({ kind: 'needsReauth', method: 'password', error: null });
  });

  it('on requires-recent-login, asks to sign in again, then finishes the job', async () => {
    authBackend['deleteCurrentUser'].mockRejectedValueOnce(recentLogin);
    await deletion.deleteAccount();
    expect(deletion.state()).toEqual({ kind: 'needsReauth', method: 'password', error: null });
    expect(navigate).not.toHaveBeenCalled();

    calls = [];
    characters['listMine'].mockResolvedValueOnce([]); // already deleted the first time
    campaigns['listMine'].mockResolvedValueOnce([]);
    await deletion.signInAgainAndDelete('s3cret');
    expect(authBackend['reauthenticateWithPassword']).toHaveBeenCalledWith('s3cret');
    expect(calls).toEqual([
      'reauthPassword(s3cret)',
      'deleteLibrary(uid alice)',
      'deleteCustomItems(alice)',
      'deleteProfile(alice)',
      'deleteUser',
    ]);
    expect(deletion.state()).toEqual({ kind: 'done' });
  });

  it('uses the Google popup for Google accounts', async () => {
    authBackend['providerIds'].mockReturnValue(['google.com']);
    authBackend['authTime'].mockResolvedValue(new Date(NOW - RECENT_SIGN_IN_MS - 1000));
    await deletion.deleteAccount();
    expect(deletion.state()).toEqual({ kind: 'needsReauth', method: 'google', error: null });

    authBackend['authTime'].mockResolvedValue(new Date(NOW));
    await deletion.signInAgainAndDelete();
    expect(authBackend['reauthenticateWithGoogle']).toHaveBeenCalled();
    expect(deletion.state()).toEqual({ kind: 'done' });
  });

  it('shows why signing in again failed and deletes nothing', async () => {
    authBackend['reauthenticateWithPassword'].mockRejectedValueOnce({
      code: 'auth/invalid-credential',
    });
    await deletion.signInAgainAndDelete('wrong');
    expect(deletion.state()).toEqual({
      kind: 'needsReauth',
      method: 'password',
      error: 'Wrong email or password.',
    });
    expect(calls).toEqual([]);
  });

  it('reports other failures and stays signed in', async () => {
    characters['deleteCharacter'].mockRejectedValueOnce(new Error('offline'));
    await deletion.deleteAccount();
    expect(deletion.state().kind).toBe('error');
    expect(authBackend['deleteCurrentUser']).not.toHaveBeenCalled();
    expect(clearUser).not.toHaveBeenCalled();
  });
});
