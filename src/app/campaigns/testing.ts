/**
 * Spec-only: an in-memory CampaignBackend for page specs (the rules tests use the real one
 * against the emulator). Live methods call back at once and again after every change.
 */
import { Campaign, CampaignSettings, JoinPreview, JoinRequest, WithId } from '../models';
import { CampaignBackend } from '../services/campaign-backend';
import { previewOf } from './join';

type Listener = () => void;

export const TEST_SETTINGS: CampaignSettings = {
  name: 'The Red Year',
  description: 'Ash falls on Vvardenfell.',
  startingLevel: 1,
  maxPlayers: 4,
  tableRules: 'Spells are bought in town only.',
};

export function testCampaign(overrides: Partial<WithId<Campaign>> = {}): WithId<Campaign> {
  return {
    ...TEST_SETTINGS,
    id: 'camp-1',
    dmId: 'dm',
    dmName: 'Dmitri',
    joinCode: 'ABC234',
    members: {},
    status: 'active',
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

export function testRequest(overrides: Partial<JoinRequest> = {}): JoinRequest {
  return {
    characterId: 'char-1',
    ownerId: 'alice',
    campaignId: 'camp-1',
    dmId: 'dm',
    campaignName: TEST_SETTINGS.name,
    code: 'ABC234',
    playerName: 'Alice',
    character: { name: 'Manami', raceId: 'high-elf', sex: 'female', classId: 'mage', level: 1 },
    status: 'pending',
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

export class FakeCampaignBackend {
  campaigns = new Map<string, WithId<Campaign>>();
  requests = new Map<string, JoinRequest>();
  calls: string[] = [];
  /** Set to make the next write fail. */
  failNext: Error | null = null;
  private listeners = new Set<Listener>();

  /** As the app sees it (for TestBed providers). */
  asBackend(): CampaignBackend {
    return this as unknown as CampaignBackend;
  }

  add(campaign: WithId<Campaign>): void {
    this.campaigns.set(campaign.id, campaign);
    this.changed();
  }

  setRequest(request: JoinRequest | null, characterId = request?.characterId ?? ''): void {
    if (request) this.requests.set(characterId, request);
    else this.requests.delete(characterId);
    this.changed();
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }

  private live<T>(read: () => T, next: (value: T) => void): () => void {
    const listener = () => next(read());
    this.listeners.add(listener);
    listener();
    return () => this.listeners.delete(listener);
  }

  private write(name: string): void {
    this.calls.push(name);
    const error = this.failNext;
    this.failNext = null;
    if (error) throw error;
  }

  async newId(): Promise<string> {
    return `camp-${this.campaigns.size + 1}`;
  }

  async preview(code: string): Promise<JoinPreview | null> {
    const c = [...this.campaigns.values()].find(
      (x) => x.joinCode === code && x.status === 'active',
    );
    return c ? previewOf(c.id, c) : null;
  }

  async codeTaken(code: string): Promise<boolean> {
    return (await this.preview(code)) !== null;
  }

  async create(id: string, dm: { uid: string; name: string }, s: CampaignSettings, code: string) {
    this.write(`create(${s.name})`);
    this.add(testCampaign({ ...s, id, dmId: dm.uid, dmName: dm.name, joinCode: code }));
  }

  async get(id: string): Promise<WithId<Campaign> | null> {
    return this.campaigns.get(id) ?? null;
  }

  watch(id: string, next: (c: WithId<Campaign> | null) => void): () => void {
    return this.live(() => this.campaigns.get(id) ?? null, next);
  }

  async listMine(uid: string): Promise<WithId<Campaign>[]> {
    return [...this.campaigns.values()].filter((c) => c.dmId === uid);
  }

  async saveSettings(campaign: WithId<Campaign>, settings: CampaignSettings): Promise<void> {
    this.write(`saveSettings(${settings.name})`);
    this.add({ ...this.campaigns.get(campaign.id)!, ...settings });
  }

  async newCode(campaign: WithId<Campaign>, code: string): Promise<void> {
    this.write(`newCode(${code})`);
    this.add({ ...this.campaigns.get(campaign.id)!, joinCode: code });
  }

  watchRequests(campaignId: string, _dm: string, next: (r: JoinRequest[]) => void): () => void {
    return this.live(
      () =>
        [...this.requests.values()].filter(
          (r) => r.campaignId === campaignId && r.status === 'pending',
        ),
      next,
    );
  }

  async getRequest(characterId: string): Promise<JoinRequest | null> {
    return this.requests.get(characterId) ?? null;
  }

  watchRequest(characterId: string, next: (r: JoinRequest | null) => void): () => void {
    return this.live(() => this.requests.get(characterId) ?? null, next);
  }

  async sendRequest(request: Omit<JoinRequest, 'createdAt' | 'updatedAt'>): Promise<void> {
    this.write(`sendRequest(${request.characterId})`);
    this.setRequest({ ...request, createdAt: null, updatedAt: null });
  }

  async closeRequest(characterId: string): Promise<void> {
    this.write(`closeRequest(${characterId})`);
    this.setRequest(null, characterId);
  }

  async accept(campaign: WithId<Campaign>, request: JoinRequest): Promise<void> {
    this.write(`accept(${request.characterId})`);
    const c = this.campaigns.get(campaign.id)!;
    this.requests.set(request.characterId, { ...request, status: 'accepted' });
    this.add({
      ...c,
      members: {
        ...c.members,
        [request.ownerId]: { characterId: request.characterId, playerName: request.playerName },
      },
    });
  }

  async answer(characterId: string, status: 'declined' | 'closed'): Promise<void> {
    this.write(`answer(${characterId}, ${status})`);
    this.setRequest({ ...this.requests.get(characterId)!, status });
  }

  async removeMember(campaign: WithId<Campaign>, playerId: string): Promise<void> {
    this.write(`removeMember(${playerId})`);
    const c = this.campaigns.get(campaign.id)!;
    const members = { ...c.members };
    delete members[playerId];
    this.add({ ...c, members });
  }

  async leave(character: { id: string; campaignId: string | null }): Promise<void> {
    this.write(`leave(${character.id})`);
  }

  async deleteCampaign(id: string): Promise<void> {
    this.write(`deleteCampaign(${id})`);
    this.campaigns.delete(id);
    this.changed();
  }
}
