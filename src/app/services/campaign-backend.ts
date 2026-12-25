/**
 * The Firestore calls for campaigns (campaign.model.ts): campaigns/{id}, joinCodes/{code} and
 * joinRequests/{characterId}. Like CharacterBackend it is replaced by fakes in page tests, and
 * the rules tests (firestore-tests/campaigns.test.ts) write through it, so every batch here
 * is exactly what firestore.rules checks. Keep decisions in the pages and in campaigns/.
 *
 * Firestore is imported statically: only lazy pages (and dmGuard's dynamic import) use it.
 */
import { Injectable } from '@angular/core';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  DocumentData,
  DocumentReference,
  DocumentSnapshot,
  FieldPath,
  getDoc,
  Firestore,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
  WriteBatch,
} from 'firebase/firestore';
import { previewOf } from '../campaigns/join';
import { firestore } from '../core/firebase';
import { INITIATIVE, InitiativeBackend } from './initiative-backend';
import { JournalBackend, postEvent } from './journal-backend';
import { OfferBackend, OFFERS } from './offer-backend';
import { PreparedBackend } from './prepared-backend';
import { cancelTrades, TradeBackend } from './trade-backend';
import {
  Campaign,
  CampaignMember,
  CampaignSettings,
  Character,
  CharacterDoc,
  JoinPreview,
  JoinRequest,
  NewLogEntry,
  WithId,
} from '../models';

const CAMPAIGNS = 'campaigns';
const CODES = 'joinCodes';
const REQUESTS = 'joinRequests';
const CHARACTERS = 'characters';
/** Firestore allows 500 writes per batch; stay below it. */
const BATCH_SIZE = 450;

type JournalWrite = { path: [string, ...string[]]; entry: NewLogEntry };

const toDate = (value: unknown) => (value instanceof Timestamp ? value.toDate() : null);

function toCampaign(snapshot: DocumentSnapshot<DocumentData>): WithId<Campaign> {
  const data = snapshot.data({ serverTimestamps: 'estimate' })!;
  return {
    ...(data as Campaign),
    members: (data['members'] ?? {}) as Record<string, CampaignMember>,
    id: snapshot.id,
    createdAt: toDate(data['createdAt']),
    updatedAt: toDate(data['updatedAt']),
  };
}

function toRequest(data: DocumentData): JoinRequest {
  return {
    ...(data as JoinRequest),
    createdAt: toDate(data['createdAt']),
    updatedAt: toDate(data['updatedAt']),
  };
}

/** A campaign after a member change, for its preview's player count. */
function withMembers(
  campaign: WithId<Campaign>,
  change: (members: Record<string, CampaignMember>) => void,
): WithId<Campaign> {
  const members = { ...campaign.members };
  change(members);
  return { ...campaign, members };
}

/**
 * A player leaves the campaign: their pending offers are cancelled in the same batch, before
 * they stop being a member. Items they accepted stay theirs.
 */
async function cancelOffers(
  db: Firestore,
  batch: WriteBatch,
  campaignId: string,
  playerId: string,
): Promise<void> {
  const pending = await getDocs(
    query(
      collection(db, CAMPAIGNS, campaignId, OFFERS),
      where('ownerId', '==', playerId),
      where('status', '==', 'pending'),
    ),
  );
  for (const d of pending.docs) {
    batch.update(d.ref, { status: 'cancelled', updatedAt: serverTimestamp() });
  }
}

@Injectable({ providedIn: 'root' })
export class CampaignBackend {
  /** No dependencies: CharacterBackend creates a CampaignBackend with `new` too. */
  private readonly initiative = new InitiativeBackend();
  private readonly prepared = new PreparedBackend();
  private readonly offers = new OfferBackend();
  private readonly trades = new TradeBackend();
  private readonly journal = new JournalBackend();

  /** A new, unused campaign id (no network). */
  async newId(): Promise<string> {
    return doc(collection(await firestore(), CAMPAIGNS)).id;
  }

  /** The preview behind a code, or null when no campaign has it (wrong or replaced). */
  async preview(code: string): Promise<JoinPreview | null> {
    const snapshot = await getDoc(doc(await firestore(), CODES, code));
    return snapshot.exists() ? (snapshot.data() as JoinPreview) : null;
  }

  /** Whether a code is already used by a campaign. */
  async codeTaken(code: string): Promise<boolean> {
    return (await this.preview(code)) !== null;
  }

  /** Creates the campaign and its code document in one batch. */
  async create(
    id: string,
    dm: { uid: string; name: string },
    settings: CampaignSettings,
    code: string,
  ): Promise<void> {
    const db = await firestore();
    const campaign = {
      ...settings,
      dmId: dm.uid,
      dmName: dm.name,
      joinCode: code,
      members: {},
      status: 'active' as const,
    };
    const batch = writeBatch(db);
    batch.set(doc(db, CAMPAIGNS, id), {
      ...campaign,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, CODES, code), previewOf(id, campaign));
    await batch.commit();
  }

  /** The campaign, or null when it doesn't exist (any longer). */
  async get(id: string): Promise<WithId<Campaign> | null> {
    const snapshot = await getDoc(doc(await firestore(), CAMPAIGNS, id));
    return snapshot.exists() ? toCampaign(snapshot) : null;
  }

  /**
   * Live: the campaign now and after every change (null once deleted). Returns the stop.
   * The app's own writes arrive once the server has confirmed them, not before: whoever
   * watches the members reads their characters, which the rules refuse until then.
   */
  watch(
    id: string,
    next: (campaign: WithId<Campaign> | null) => void,
    error: (error: unknown) => void,
  ): () => void {
    return listen(
      (db) =>
        onSnapshot(
          doc(db, CAMPAIGNS, id),
          // Without metadata changes, the confirmation itself wouldn't be reported.
          { includeMetadataChanges: true },
          (s) => {
            if (!s.metadata.hasPendingWrites) next(s.exists() ? toCampaign(s) : null);
          },
          error,
        ),
      error,
    );
  }

  /** The campaigns the user runs (not ordered: no composite index needed). */
  async listMine(uid: string): Promise<WithId<Campaign>[]> {
    const db = await firestore();
    const snapshot = await getDocs(query(collection(db, CAMPAIGNS), where('dmId', '==', uid)));
    return snapshot.docs.map(toCampaign);
  }

  /** New settings: the campaign and its preview. */
  async saveSettings(campaign: WithId<Campaign>, settings: CampaignSettings): Promise<void> {
    const db = await firestore();
    const batch = writeBatch(db);
    batch.update(doc(db, CAMPAIGNS, campaign.id), { ...settings, updatedAt: serverTimestamp() });
    batch.set(
      doc(db, CODES, campaign.joinCode),
      previewOf(campaign.id, { ...campaign, ...settings }),
    );
    await batch.commit();
  }

  /** A new code: the old code document goes, so the old code and link stop working. */
  async newCode(campaign: WithId<Campaign>, code: string): Promise<void> {
    const db = await firestore();
    const batch = writeBatch(db);
    batch.update(doc(db, CAMPAIGNS, campaign.id), { joinCode: code, updatedAt: serverTimestamp() });
    batch.delete(doc(db, CODES, campaign.joinCode));
    batch.set(doc(db, CODES, code), previewOf(campaign.id, campaign));
    await batch.commit();
  }

  /** Live: the campaign's pending requests, oldest first. */
  watchRequests(
    campaignId: string,
    dmId: string,
    next: (requests: JoinRequest[]) => void,
    error: (error: unknown) => void,
  ): () => void {
    return listen(
      (db) =>
        onSnapshot(
          query(
            collection(db, REQUESTS),
            where('dmId', '==', dmId),
            where('campaignId', '==', campaignId),
            where('status', '==', 'pending'),
          ),
          (snapshot) =>
            next(
              snapshot.docs
                .map((d) => toRequest(d.data({ serverTimestamps: 'estimate' })))
                .sort((a, b) => (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0)),
            ),
          error,
        ),
      error,
    );
  }

  /** A character's request (or the DM's answer not seen yet), or null. */
  async getRequest(characterId: string): Promise<JoinRequest | null> {
    const snapshot = await getDoc(doc(await firestore(), REQUESTS, characterId));
    return snapshot.exists() ? toRequest(snapshot.data({ serverTimestamps: 'estimate' })) : null;
  }

  /** Live: a character's request, null when there is none. */
  watchRequest(
    characterId: string,
    next: (request: JoinRequest | null) => void,
    error: (error: unknown) => void,
  ): () => void {
    return listen(
      (db) =>
        onSnapshot(
          doc(db, REQUESTS, characterId),
          (s) => next(s.exists() ? toRequest(s.data({ serverTimestamps: 'estimate' })) : null),
          error,
        ),
      error,
    );
  }

  /** Sends a request, with its journal line. */
  async sendRequest(
    request: Omit<JoinRequest, 'createdAt' | 'updatedAt'>,
    log: JournalWrite,
  ): Promise<void> {
    const db = await firestore();
    const batch = writeBatch(db);
    batch.set(doc(db, REQUESTS, request.characterId), {
      ...request,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    addLog(db, batch, log);
    await batch.commit();
  }

  /**
   * Deletes the character's request document with a journal line: cancelling a pending
   * request, or the DM's answer written to the journal. Without a log: just the delete.
   */
  async closeRequest(characterId: string, log: JournalWrite | null): Promise<void> {
    const db = await firestore();
    const batch = writeBatch(db);
    batch.delete(doc(db, REQUESTS, characterId));
    if (log) addLog(db, batch, log);
    await batch.commit();
  }

  /**
   * The DM accepts: the request, the character, the member, the preview's count and the party
   * Journal's event.
   */
  async accept(campaign: WithId<Campaign>, request: JoinRequest): Promise<void> {
    const db = await firestore();
    const member: CampaignMember = {
      characterId: request.characterId,
      playerName: request.playerName,
      characterName: request.character.name,
    };
    const after = withMembers(campaign, (m) => (m[request.ownerId] = member));
    const batch = writeBatch(db);
    batch.update(doc(db, REQUESTS, request.characterId), {
      status: 'accepted',
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, CHARACTERS, request.characterId), {
      campaignId: campaign.id,
      updatedAt: serverTimestamp(),
    });
    batch.update(
      doc(db, CAMPAIGNS, campaign.id),
      new FieldPath('members', request.ownerId),
      member,
      'updatedAt',
      serverTimestamp(),
    );
    batch.set(doc(db, CODES, campaign.joinCode), previewOf(campaign.id, after));
    postEvent(batch, db, campaign.id, {
      event: 'joined',
      characterId: request.characterId,
      characterName: request.character.name,
      data: {},
    });
    await batch.commit();
  }

  /** The DM declines (or, deleting the campaign, closes) a pending request. */
  async answer(characterId: string, status: 'declined' | 'closed'): Promise<void> {
    const db = await firestore();
    const batch = writeBatch(db);
    batch.update(doc(db, REQUESTS, characterId), { status, updatedAt: serverTimestamp() });
    await batch.commit();
  }

  /**
   * The DM takes a player's character out of the campaign: the member goes, the character's
   * campaignId is cleared and the player gets a notice ('removed', or 'closed' when the
   * campaign is being deleted). A character that no longer exists (or isn't active) only
   * loses its place.
   */
  async removeMember(
    campaign: WithId<Campaign>,
    playerId: string,
    status: 'removed' | 'closed',
  ): Promise<void> {
    const db = await firestore();
    const member = campaign.members[playerId];
    if (!member) return;
    let character: Character | null = null;
    try {
      const snapshot = await getDoc(doc(db, CHARACTERS, member.characterId));
      const data = snapshot.exists() ? (snapshot.data() as CharacterDoc) : null;
      if (data?.status === 'active' && data.campaignId === campaign.id) character = data;
    } catch {
      // Unreadable (deleted meanwhile): only the place in the campaign goes.
    }
    const after = withMembers(campaign, (m) => delete m[playerId]);
    const batch = writeBatch(db);
    batch.update(
      doc(db, CAMPAIGNS, campaign.id),
      new FieldPath('members', playerId),
      deleteField(),
      'updatedAt',
      serverTimestamp(),
    );
    if (character) {
      batch.update(doc(db, CHARACTERS, member.characterId), {
        campaignId: null,
        updatedAt: serverTimestamp(),
      });
      const notice: Omit<JoinRequest, 'createdAt' | 'updatedAt'> = {
        characterId: member.characterId,
        ownerId: character.ownerId,
        campaignId: campaign.id,
        dmId: campaign.dmId,
        campaignName: campaign.name,
        code: campaign.joinCode,
        playerName: member.playerName,
        character: {
          name: character.name,
          raceId: character.raceId,
          sex: character.sex,
          classId: character.classId,
          level: character.level,
        },
        status,
      };
      batch.set(doc(db, REQUESTS, member.characterId), {
        ...notice,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await cancelOffers(db, batch, campaign.id, playerId);
    await cancelTrades(db, batch, campaign.id, playerId, campaign.dmId);
    // Their place in the initiative order goes too, and their creatures'.
    for (const ref of await orderEntriesOf(db, campaign.id, member.characterId)) batch.delete(ref);
    if (campaign.status === 'active') {
      batch.set(doc(db, CODES, campaign.joinCode), previewOf(campaign.id, after));
      if (character && status === 'removed') {
        postEvent(batch, db, campaign.id, {
          event: 'removed',
          characterId: member.characterId,
          characterName: character.name,
          data: {},
        });
      }
    }
    await batch.commit();
  }

  /**
   * The player takes their character out: campaignId cleared, their place in the campaign,
   * the preview's count and the party Journal's event (when they still have one), and the
   * journal line. A campaign
   * that is gone or no longer has them (removed meanwhile) only clears the character.
   */
  async leave(
    character: Pick<WithId<Character>, 'id' | 'ownerId' | 'campaignId'>,
    log: JournalWrite | null,
  ): Promise<void> {
    const db = await firestore();
    const campaignId = character.campaignId;
    if (!campaignId) return;
    let campaign: WithId<Campaign> | null = null;
    let inOrder: DocumentReference[] = [];
    try {
      campaign = await this.get(campaignId);
      // Their initiative entries go in the same batch; the rules refuse deleting one that
      // doesn't exist, so it is read first (still a member, so readable).
      if (campaign) {
        inOrder = await orderEntriesOf(db, campaignId, character.id);
      }
    } catch {
      // Not readable: no longer a member.
    }
    const batch = writeBatch(db);
    batch.update(doc(db, CHARACTERS, character.id), {
      campaignId: null,
      knownSpellIds: deleteField(),
      updatedAt: serverTimestamp(),
    });
    if (campaign && campaign.members[character.ownerId]?.characterId === character.id) {
      batch.update(
        doc(db, CAMPAIGNS, campaignId),
        new FieldPath('members', character.ownerId),
        deleteField(),
        'updatedAt',
        serverTimestamp(),
      );
      if (campaign.status === 'active') {
        const after = withMembers(campaign, (m) => delete m[character.ownerId]);
        batch.set(doc(db, CODES, campaign.joinCode), previewOf(campaignId, after));
        const own = await getDoc(doc(db, CHARACTERS, character.id));
        postEvent(batch, db, campaignId, {
          event: 'left',
          characterId: character.id,
          characterName: own.get('name') as string,
          data: {},
        });
      }
      await cancelOffers(db, batch, campaignId, character.ownerId);
      await cancelTrades(db, batch, campaignId, character.ownerId, character.ownerId);
      for (const ref of inOrder) batch.delete(ref);
    }
    if (log) addLog(db, batch, log);
    await batch.commit();
  }

  /**
   * Deletes a campaign (repeatable after a failure): it is marked 'deleting' and its code
   * goes (no more requests), pending requests are closed, every character is released with
   * a notice, the encounter, initiative order and prepared encounters, offers and the party
   * Journal go, then the campaign document goes.
   * Nothing about the characters is deleted.
   */
  async deleteCampaign(campaignId: string): Promise<void> {
    const db = await firestore();
    let campaign = await this.get(campaignId);
    if (!campaign) return;
    if (campaign.status === 'active') {
      const batch = writeBatch(db);
      batch.update(doc(db, CAMPAIGNS, campaignId), {
        status: 'deleting',
        updatedAt: serverTimestamp(),
      });
      batch.delete(doc(db, CODES, campaign.joinCode));
      await batch.commit();
      campaign = { ...campaign, status: 'deleting' };
    }
    const pending = await getDocs(
      query(
        collection(db, REQUESTS),
        where('dmId', '==', campaign.dmId),
        where('campaignId', '==', campaignId),
        where('status', '==', 'pending'),
      ),
    );
    for (let start = 0; start < pending.docs.length; start += BATCH_SIZE) {
      const batch = writeBatch(db);
      for (const d of pending.docs.slice(start, start + BATCH_SIZE)) {
        batch.update(d.ref, { status: 'closed', updatedAt: serverTimestamp() });
      }
      await batch.commit();
    }
    // The encounter, its order and the hidden enemy details (subcollections outlive their
    // parent in Firestore, so they go first).
    await this.initiative.deleteAll(campaignId);
    // The DM's prepared encounters for this campaign.
    await this.prepared.deleteAll({ campaignId });
    // Items offered here; what was accepted stays in the characters' inventories.
    await this.offers.deleteAll(campaignId);
    // Open trades move nothing: every item is still in its owner's inventory.
    await this.trades.deleteAll(campaignId);
    await this.journal.deleteAll(campaignId);
    for (const playerId of Object.keys(campaign.members)) {
      await this.removeMember(campaign, playerId, 'closed');
      campaign = withMembers(campaign, (m) => delete m[playerId]);
    }
    await deleteDoc(doc(db, CAMPAIGNS, campaignId));
  }
}

/** The initiative entries of a character: its own and its creatures'. */
async function orderEntriesOf(
  db: Awaited<ReturnType<typeof firestore>>,
  campaignId: string,
  characterId: string,
): Promise<DocumentReference[]> {
  const own = await getDocs(
    query(
      collection(db, CAMPAIGNS, campaignId, INITIATIVE),
      where('characterId', '==', characterId),
    ),
  );
  return own.docs.map((d) => d.ref);
}

function addLog(
  db: Awaited<ReturnType<typeof firestore>>,
  batch: ReturnType<typeof writeBatch>,
  log: JournalWrite,
): void {
  const [first, ...rest] = log.path;
  batch.set(doc(collection(db, first, ...rest)), { ...log.entry, createdAt: serverTimestamp() });
}

/** Starts a listener once Firestore has loaded; returns the stop, even before it started. */
function listen(
  start: (db: Awaited<ReturnType<typeof firestore>>) => () => void,
  onError: (error: unknown) => void,
): () => void {
  let stop: (() => void) | null = null;
  let stopped = false;
  void firestore().then((db) => {
    if (!stopped) stop = start(db);
  }, onError);
  return () => {
    stopped = true;
    stop?.();
  };
}
