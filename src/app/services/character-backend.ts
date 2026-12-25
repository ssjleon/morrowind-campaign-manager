/**
 * Thin wrapper around the Firestore calls for characters/{id}, like AuthBackend for auth:
 * tests replace it through DI with a fake, so keep decisions out of here.
 *
 * Firestore is imported statically here. That's fine because only lazy-loaded pages
 * (character creation, dashboard) use this service, so the Firestore code lands in their
 * chunks, never in the first download.
 */
import { Injectable } from '@angular/core';
import {
  collection,
  deleteDoc,
  deleteField,
  onSnapshot,
  updateDoc,
  doc,
  DocumentData,
  DocumentSnapshot,
  getDoc,
  getDocFromServer,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { firestore } from '../core/firebase';
import { firestoreErrorCode, ItemGoneError } from '../core/firestore-errors';
import { CampaignBackend } from './campaign-backend';
import {
  Character,
  BrewedPotion,
  CustomEnchantment,
  CustomItem,
  CharacterDoc,
  DraftToSave,
  InventoryItem,
  InventoryItemChange,
  NewCharacter,
  NewInventoryItem,
  NewLogEntry,
  normalizeCharacter,
  WithId,
} from '../models';

/** What a level change writes (see saveLevel). */
export interface LevelSave {
  level: number;
  levelHistory: Character['levelHistory'];
  rememberedLevels: Character['rememberedLevels'];
  playState: PlayStateToSave;
}

/** The writes of one inventory action (see commitInventory). */
export interface InventoryBatch {
  create?: NewInventoryItem[];
  update?: { id: string; change: InventoryItemChange }[];
  remove?: string[];
  /** The whole play state, with the new gold (Buy). */
  playState?: PlayStateToSave;
}

const COLLECTION = 'characters';
const INVENTORY = 'inventory';
const LOG = 'log';
/** Firestore allows 500 writes per batch; stay below it. */
const BATCH_SIZE = 450;

/** Firestore Timestamps become Dates. Pending server timestamps are estimated locally. */
function toCharacter(snapshot: DocumentSnapshot<DocumentData>): WithId<CharacterDoc> {
  // Older active documents are brought up to the current shape (normalizeCharacter).
  const data = normalizeCharacter(snapshot.data({ serverTimestamps: 'estimate' })!);
  const date = (value: unknown) => (value instanceof Timestamp ? value.toDate() : null);
  return {
    ...data,
    id: snapshot.id,
    updatedAt: date(data['updatedAt']),
    ...(data['status'] !== 'draft' ? { createdAt: date(data['createdAt']) } : {}),
  } as WithId<CharacterDoc>;
}

/** A stored custom enchantment, or null when it is missing or unreadable. */
function toCustomEnchantment(value: unknown): CustomEnchantment | null {
  if (!value || typeof value !== 'object') return null;
  const e = value as Record<string, unknown>;
  const kinds = ['strikes', 'used', 'constant', 'scroll'];
  if (!kinds.includes(e['kind'] as string) || !Array.isArray(e['spells'])) return null;
  const num = (v: unknown) => (typeof v === 'number' ? v : 0);
  const part = (v: unknown) => (typeof v === 'number' || typeof v === 'string' ? v : null);
  return {
    kind: e['kind'] as CustomEnchantment['kind'],
    spells: (e['spells'] as Record<string, unknown>[])
      .filter((s) => s && typeof s['spellId'] === 'string')
      .map((s) => ({
        spellId: s['spellId'] as string,
        magnitude: part(s['magnitude']),
        duration: part(s['duration']),
      })),
    fullCharge: num(e['fullCharge']),
    costPerUse: num(e['costPerUse']),
    saveDC: num(e['saveDC']),
    spellAttack: num(e['spellAttack']),
  };
}

const QUALITIES = ['Bargain', 'Cheap', 'Standard', 'Quality', 'Exclusive'];

/** A stored brewed potion, or null when it is missing or unreadable. */
function toBrew(value: unknown): BrewedPotion | null {
  if (!value || typeof value !== 'object') return null;
  const b = value as Record<string, unknown>;
  if (!QUALITIES.includes(b['quality'] as string) || !Array.isArray(b['effects'])) return null;
  const text = (v: unknown) => (typeof v === 'string' ? v : null);
  return {
    quality: b['quality'] as BrewedPotion['quality'],
    poison: b['poison'] === true,
    effects: (b['effects'] as Record<string, unknown>[])
      .filter((e) => e && typeof e['effect'] === 'string')
      .map((e) => ({
        effect: e['effect'] as string,
        quality: (QUALITIES.includes(e['quality'] as string)
          ? e['quality']
          : b['quality']) as BrewedPotion['quality'],
        strength: text(e['strength']),
        durationRounds: typeof e['durationRounds'] === 'number' ? e['durationRounds'] : null,
        harmful: e['harmful'] === true,
      })),
  };
}

/** A stored custom item: enough to show it (the rules and the form checked the rest). */
export function isCustomItem(value: unknown): value is CustomItem {
  const v = value as Partial<CustomItem> | null | undefined;
  return !!v && typeof v === 'object' && typeof v.name === 'string' && !!v.category && !!v.stats;
}

/**
 * An inventory document as the app uses it, or null for a document it can't read (e.g.
 * one written before items pointed at the catalog). Missing counters default to 0 / null.
 */
export function toInventoryItem(data: DocumentData): InventoryItem | null {
  if (typeof data['catalogId'] !== 'string') return null;
  const added = data['addedAt'];
  return {
    catalogId: data['catalogId'],
    quantity: typeof data['quantity'] === 'number' ? data['quantity'] : 1,
    equipped: data['equipped'] === true,
    acquiredBy: data['acquiredBy'] === 'bought' ? 'bought' : 'added',
    pricePaid: typeof data['pricePaid'] === 'number' ? data['pricePaid'] : null,
    usesSpent: typeof data['usesSpent'] === 'number' ? data['usesSpent'] : 0,
    charge: typeof data['charge'] === 'number' ? data['charge'] : null,
    soul: typeof data['soul'] === 'number' ? data['soul'] : null,
    customName: typeof data['customName'] === 'string' ? data['customName'] : null,
    customEnchantment: toCustomEnchantment(data['customEnchantment']),
    brew: toBrew(data['brew']),
    addedAt: added instanceof Timestamp ? added.toDate() : null,
    ...(data['fades'] === true ? { fades: true as const } : {}),
    ...(typeof data['durability'] === 'number' ? { durability: data['durability'] } : {}),
    ...(typeof data['shot'] === 'number' && data['shot'] > 0 ? { shot: data['shot'] } : {}),
    // Checked by the DM's form and never changed since, so it is taken as it is.
    ...(isCustomItem(data['custom']) ? { custom: data['custom'] } : {}),
    ...(typeof data['from'] === 'string' ? { from: data['from'] } : {}),
  };
}

/**
 * What the character sheet saves while playing: the current resources, gold, known
 * spells and the play state. Everything else on an active character is set at creation
 * (and, later, by levelling up).
 */
export type PlayStateToSave = Pick<
  Character,
  | 'resources'
  | 'gold'
  | 'knownSpells'
  | 'attributeDamage'
  | 'effects'
  | 'conditions'
  | 'addedDefenses'
  | 'powerUses'
  | 'notes'
  | 'learnedIngredientEffects'
  | 'weaponPoisons'
  | 'activeFeatures'
  | 'tempHealth'
  | 'deathSaves'
>;

@Injectable({ providedIn: 'root' })
export class CharacterBackend {
  /** Stateless, so its own instance (the rules tests build backends with `new`). */
  private readonly campaigns = new CampaignBackend();

  /** A new, unused document id (no network). */
  async newId(): Promise<string> {
    return doc(collection(await firestore(), COLLECTION)).id;
  }

  /** Writes the whole draft (creating it the first time) and stamps updatedAt. */
  async saveDraft(id: string, draft: DraftToSave): Promise<void> {
    const db = await firestore();
    await setDoc(doc(db, COLLECTION, id), { ...draft, updatedAt: serverTimestamp() });
  }

  /** Replaces the draft with the finished character and stamps createdAt and updatedAt. */
  async saveNewCharacter(id: string, character: NewCharacter): Promise<void> {
    const db = await firestore();
    await setDoc(doc(db, COLLECTION, id), {
      ...character,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  /** The character, or null if there is none with that id. */
  async get(id: string): Promise<WithId<CharacterDoc> | null> {
    const snapshot = await getDoc(doc(await firestore(), COLLECTION, id));
    return snapshot.exists() ? toCharacter(snapshot) : null;
  }

  /**
   * Listens to one character document (the DM's read-only party sheets and party cards):
   * null when it doesn't exist. A permission error (the DM lost access: the character was
   * removed or left) goes to `error`. Returns the function that stops listening.
   */
  watch(
    id: string,
    next: (character: WithId<CharacterDoc> | null) => void,
    error: (error: unknown) => void,
  ): () => void {
    let stop: (() => void) | null = null;
    let stopped = false;
    void firestore().then((db) => {
      if (stopped) return;
      stop = onSnapshot(
        doc(db, COLLECTION, id),
        (snapshot) => next(snapshot.exists() ? toCharacter(snapshot) : null),
        error,
      );
    }, error);
    return () => {
      stopped = true;
      stop?.();
    };
  }

  /**
   * Every character the user owns, drafts included. Not ordered: sorting here would need a
   * composite index (ownerId + updatedAt), and a player has only a few characters.
   */
  async listMine(uid: string): Promise<WithId<CharacterDoc>[]> {
    const db = await firestore();
    const snapshot = await getDocs(query(collection(db, COLLECTION), where('ownerId', '==', uid)));
    return snapshot.docs.map(toCharacter);
  }

  /**
   * Saves the sheet's play state on an active character. The whole set is always sent, so
   * an older document gets every field at once (the rules check the complete document),
   * and its old `knownSpellIds` field is removed.
   */
  async savePlayState(id: string, state: PlayStateToSave): Promise<void> {
    const db = await firestore();
    await updateDoc(doc(db, COLLECTION, id), {
      ...state,
      knownSpellIds: deleteField(),
      updatedAt: serverTimestamp(),
    });
  }

  /**
   * Calls `next` with the character's inventory now and after every change (a live
   * listener: the DM will add items while the sheet is open). Returns the function that
   * stops listening.
   */
  watchInventory(
    characterId: string,
    next: (items: WithId<InventoryItem>[]) => void,
    error: (error: unknown) => void,
  ): () => void {
    let stop: (() => void) | null = null;
    let stopped = false;
    void firestore().then((db) => {
      if (stopped) return;
      stop = onSnapshot(
        collection(db, COLLECTION, characterId, INVENTORY),
        (snapshot) =>
          next(
            snapshot.docs.flatMap((d) => {
              const item = toInventoryItem(d.data({ serverTimestamps: 'estimate' }));
              return item ? [{ ...item, id: d.id }] : [];
            }),
          ),
        error,
      );
    }, error);
    return () => {
      stopped = true;
      stop?.();
    };
  }

  /**
   * Writes one inventory action as a single batch, so it all succeeds or nothing does:
   * new items (addedAt = server time), changed and removed items, optionally the play
   * state with the new gold (Buy), and the log entry.
   *
   * The play state goes as a whole (like savePlayState), so an older character document
   * is brought up to date by the same write.
   */
  async commitInventory(
    characterId: string,
    change: InventoryBatch,
    log: { path: [string, ...string[]]; entry: NewLogEntry },
  ): Promise<void> {
    const db = await firestore();
    const batch = writeBatch(db);
    const items = collection(db, COLLECTION, characterId, INVENTORY);
    for (const item of change.create ?? []) {
      batch.set(doc(items), { ...item, addedAt: serverTimestamp() });
    }
    for (const { id, change: fields } of change.update ?? []) {
      // Full durability and nothing to pick up aren't stored: the field goes.
      batch.update(doc(items, id), {
        ...fields,
        ...(fields.durability === null ? { durability: deleteField() } : {}),
        ...(fields.shot === null ? { shot: deleteField() } : {}),
      });
    }
    for (const id of change.remove ?? []) batch.delete(doc(items, id));
    if (change.playState) {
      batch.update(doc(db, COLLECTION, characterId), {
        ...change.playState,
        knownSpellIds: deleteField(),
        updatedAt: serverTimestamp(),
      });
    }
    const [first, ...rest] = log.path;
    batch.set(doc(collection(db, first, ...rest)), {
      ...log.entry,
      createdAt: serverTimestamp(),
    });
    const ids = [...(change.update ?? []).map((u) => u.id), ...(change.remove ?? [])];
    await batch.commit().catch((error) => this.explain(characterId, ids, error));
  }

  /**
   * Why an inventory write was refused: when one of its items was traded away or used up
   * meanwhile, an ItemGoneError instead of the database's own error.
   */
  private async explain(characterId: string, ids: string[], error: unknown): Promise<never> {
    if (ids.length && ['permission-denied', 'not-found'].includes(firestoreErrorCode(error))) {
      const db = await firestore();
      const now = await Promise.all(
        ids.map((id) => getDocFromServer(doc(db, COLLECTION, characterId, INVENTORY, id))),
      ).catch(() => []);
      // A traded item leaves a marker without a catalogId (trade.model.ts).
      if (now.some((s) => !s.get('catalogId'))) throw new ItemGoneError();
    }
    throw error;
  }

  /**
   * Learning a spell on the Spellbook page, as one batch: the play state with the new
   * known spells and gold, and the log entry (all or nothing).
   */
  learnSpell(
    characterId: string,
    playState: PlayStateToSave,
    log: { path: [string, ...string[]]; entry: NewLogEntry },
  ): Promise<void> {
    return this.commitInventory(characterId, { playState }, log);
  }

  /**
   * A level change, as one batch: the level, the level history and the remembered levels,
   * the play state (resources clamped or raised), and the journal entry. The level fields
   * from before levelling (subclassId, bardTales, attributeScoreImprovements, healthRolls)
   * are removed: the history replaces them.
   */
  async saveLevel(
    characterId: string,
    change: LevelSave,
    log: { path: [string, ...string[]]; entry: NewLogEntry },
  ): Promise<void> {
    const db = await firestore();
    const batch = writeBatch(db);
    batch.update(doc(db, COLLECTION, characterId), {
      ...change.playState,
      level: change.level,
      levelHistory: change.levelHistory,
      rememberedLevels: change.rememberedLevels,
      knownSpellIds: deleteField(),
      subclassId: deleteField(),
      bardTales: deleteField(),
      attributeScoreImprovements: deleteField(),
      healthRolls: deleteField(),
      updatedAt: serverTimestamp(),
    });
    const [first, ...rest] = log.path;
    batch.set(doc(collection(db, first, ...rest)), { ...log.entry, createdAt: serverTimestamp() });
    await batch.commit();
  }

  /** Equips or unequips an inventory item. */
  async setEquipped(characterId: string, itemId: string, equipped: boolean): Promise<void> {
    const db = await firestore();
    await updateDoc(doc(db, COLLECTION, characterId, INVENTORY, itemId), { equipped }).catch(
      (error) => this.explain(characterId, [itemId], error),
    );
  }

  /**
   * Deletes a character with its subcollections (Firestore never deletes subcollections
   * along with their parent document).
   *
   * An active character is first marked 'deleting': its journal is append-only, and
   * the rules let log entries be deleted only in that state. Then the inventory and the
   * log go, in batches (several deletes sent as one request), and the character last,
   * because the subcollection rules read the owner from it. If this stops halfway,
   * calling it again finishes the job. A draft has no log, so it is deleted straight away.
   *
   * An active character first leaves its campaign (the campaign's members and preview stay
   * right) and its join request goes (pending, or an answer not seen yet).
   */
  async deleteCharacter(
    character: Pick<WithId<CharacterDoc>, 'id' | 'status' | 'ownerId' | 'campaignId'>,
  ): Promise<void> {
    const db = await firestore();
    const { id } = character;
    if (character.status === 'active') {
      if (character.campaignId) {
        await this.campaigns.leave({ ...character, campaignId: character.campaignId }, null);
      }
      if (await this.campaigns.getRequest(id)) await this.campaigns.closeRequest(id, null);
      await updateDoc(doc(db, COLLECTION, id), {
        status: 'deleting',
        updatedAt: serverTimestamp(),
      });
    }
    for (const sub of [INVENTORY, LOG]) {
      if (sub === LOG && character.status === 'draft') continue;
      const docs = await getDocs(collection(db, COLLECTION, id, sub));
      for (let start = 0; start < docs.docs.length; start += BATCH_SIZE) {
        const batch = writeBatch(db);
        for (const item of docs.docs.slice(start, start + BATCH_SIZE)) batch.delete(item.ref);
        await batch.commit();
      }
    }
    await deleteDoc(doc(db, COLLECTION, id));
  }
}
