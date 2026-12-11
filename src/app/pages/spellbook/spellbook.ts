import { Component, computed, inject, input, linkedSignal, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { firestoreErrorCode, reportWriteError, withTimeout } from '../../core/firestore-errors';
import { Character, KnownSpell, Spell, WithId } from '../../models';
import { PAGE_SIZE, pageOf } from '../../rules/catalog';
import { canLearn } from '../../rules/spell-learning';
import { CharacterBackend } from '../../services/character-backend';
import { RulesDataService } from '../../services/rules-data.service';
import { logCollectionPath } from '../../services/session-channels';
import { schoolClass, spellFacts } from '../../shared/spell-row/spell-facts';
import { SpellRow } from '../../shared/spell-row/spell-row';
import { damageLabel, spellDamageViews } from '../character-sheet/logic/spell-text';
import { LearnHow, Learner, learnProblem, learnSpell, LearnState } from './logic/spell-actions';
import { levelState } from '../../rules/levels';
import {
  emptySpellFilters,
  filterSpells,
  groupOptions,
  orderBySchool,
  SpellFilters,
  SpellSort,
  sortSpells,
  spellSections,
} from '../../shared/spell-row/spell-filter';

/** Why the page can't learn for the character in ?character=, or 'ready'. */
type LearnMode =
  'none' | 'loading' | 'signedOut' | 'unverified' | 'unavailable' | 'error' | 'ready';

/** The outcome of the last Buy or Add, shown under that spell. */
interface LearnMessage {
  spellId: string;
  text: string;
  problem: boolean;
}

/**
 * The Spellbook at /spellbook: all 201 spells, public (signed out too). Search, filters
 * (school, level, group, price), sorting and 50 per page, like the Armory. Sorted by name,
 * the spells are grouped under school headings; by level or price they are one list. Each
 * spell is an `app-spell-row` (school colour bar, name, cost, price or Buy / Add, facts,
 * expandable description).
 *
 * Opened from a character (/spellbook?character=:id, the owner only), each spell also
 * shows Known, or Buy (its price comes off the gold) and Add (free), checked with
 * canLearn(). There is no shop and no DM switch: when spells may be learned is the table's
 * rule, and the DM sees every one in the journal.
 */
@Component({
  selector: 'app-spellbook',
  imports: [RouterLink, SpellRow],
  templateUrl: './spellbook.html',
  styleUrl: './spellbook.scss',
})
export class SpellbookPage {
  private readonly rulesData = inject(RulesDataService);
  private readonly backend = inject(CharacterBackend);
  protected readonly auth = inject(AuthService);

  /** ?character=:id, via withComponentInputBinding(). */
  readonly character = input<string | undefined>();

  protected readonly schoolClass = schoolClass;

  protected readonly spellsData = resource({
    loader: () => firstValueFrom(this.rulesData.load('spells')),
  });
  protected readonly spells = computed(() => this.spellsData.value()?.spells ?? []);
  /** In the Spellbook's order. */
  protected readonly schools = computed(
    () => this.spellsData.value()?.schools.map((s) => s.name) ?? [],
  );
  protected readonly levels = computed(() => this.spellsData.value()?.levels ?? []);

  protected readonly filters = signal<SpellFilters>(emptySpellFilters());
  protected readonly sort = signal<SpellSort>('name');
  private readonly pageIndex = signal(0);
  /** Spells whose description is open. */
  protected readonly openIds = signal<ReadonlySet<string>>(new Set());

  protected readonly groups = computed(() => groupOptions(this.spells(), this.filters().school));
  /** Sorting by name groups the spells by school; by level or price is one list. */
  protected readonly grouped = computed(() => this.sort() === 'name');
  protected readonly results = computed(() => {
    const sorted = sortSpells(filterSpells(this.spells(), this.filters()), this.sort());
    return this.grouped() ? orderBySchool(sorted, this.schools()) : sorted;
  });
  protected readonly page = computed(() => pageOf(this.results(), this.pageIndex()));
  protected readonly sections = computed(() => {
    const { items, page } = this.page();
    const before = page > 0 ? this.results()[page * PAGE_SIZE - 1] : null;
    return spellSections(items, this.grouped(), before);
  });

  /** Row 2 of every spell: level, cast time, duration, attack/save, damage. */
  protected readonly facts = computed(
    () =>
      new Map(
        this.spells().map((s) => [
          s.id,
          spellFacts(
            s,
            spellDamageViews(s).map((d) => damageLabel(d)),
          ),
        ]),
      ),
  );

  // ---- Learning for a character ----

  /** The owner's active character and the class data, when ?character= is set. */
  private readonly learnerData = resource({
    params: () => {
      const id = this.character();
      const user = this.auth.user();
      if (!id || !user?.emailVerified) return undefined;
      return { id, uid: user.uid };
    },
    loader: async ({ params }) => {
      let found;
      try {
        found = await this.backend.get(params.id);
      } catch (error) {
        // Not yours: the rules refuse to read it.
        if (firestoreErrorCode(error) === 'permission-denied') return null;
        throw error;
      }
      if (!found || found.status !== 'active' || found.ownerId !== params.uid) return null;
      const character = found as WithId<Character>;
      const classes = await firstValueFrom(this.rulesData.load('classes'));
      const cls = classes.classes.find((c) => c.id === character.classId);
      if (!cls) return null;
      // Subclass, tales and Learned schools come from the level history.
      const levels = levelState(cls, character.levelHistory, character.level);
      const learner: Learner = {
        cls,
        subclass: levels.subclass,
        level: character.level,
        casterTracks: classes.casterTracks,
        learnedSchools: levels.learnedSchools,
        tales: levels.tales,
      };
      return { character, learner };
    },
  });

  protected readonly mode = computed<LearnMode>(() => {
    if (!this.character()) return 'none';
    const user = this.auth.user();
    if (user === undefined) return 'loading';
    if (user === null) return 'signedOut';
    if (!user.emailVerified) return 'unverified';
    if (this.learnerData.status() === 'error') return 'error';
    if (this.learnerData.isLoading() || !this.learnerData.hasValue()) return 'loading';
    return this.learnerData.value() ? 'ready' : 'unavailable';
  });

  protected readonly learning = computed(() =>
    this.mode() === 'ready' ? this.learnerData.value()! : null,
  );

  /** Known spells and gold: from the loaded character, then after every Buy or Add. */
  protected readonly state = linkedSignal<LearnState | null>(() => {
    const c = this.learning()?.character;
    return c ? { knownSpells: c.knownSpells, gold: c.gold } : null;
  });

  protected readonly knownIds = computed(
    () => new Set(this.state()?.knownSpells.map((k) => k.spellId) ?? []),
  );

  /** The spell being written, so its buttons wait. */
  protected readonly busy = signal<string | null>(null);
  protected readonly message = signal<LearnMessage | null>(null);

  protected known(spell: Spell): KnownSpell | null {
    return this.state()?.knownSpells.find((k) => k.spellId === spell.id) ?? null;
  }

  /** Why Buy / Add is disabled for this spell, or null. */
  protected problem(spell: Spell, how: LearnHow): string | null {
    const learning = this.learning();
    const state = this.state();
    if (!learning || !state) return 'The character is still loading';
    return learnProblem(spell, learning.learner, state, how);
  }

  /** The id of the text that says why a button is disabled (one text when both agree). */
  protected whyId(spell: Spell, how: LearnHow, buy: string | null, add: string | null): string {
    return buy && buy === add ? `why-${spell.id}` : `${how}-why-${spell.id}`;
  }

  /** e.g. "Not your school: cast without your proficiency bonus". */
  protected learnNote(spell: Spell): string | null {
    const learning = this.learning();
    if (!learning || this.knownIds().has(spell.id)) return null;
    const check = canLearn(spell, { ...learning.learner, knownSpellIds: [...this.knownIds()] });
    return check.ok ? check.note : null;
  }

  protected async learn(spell: Spell, how: LearnHow): Promise<void> {
    const learning = this.learning();
    const state = this.state();
    const uid = this.auth.user()?.uid;
    if (!learning || !state || !uid || this.busy()) return;
    const { character, learner } = learning;
    const result = learnSpell(spell, learner, state, how, character.name);
    if ('problem' in result) {
      this.message.set({ spellId: spell.id, text: result.problem, problem: true });
      return;
    }
    const { knownSpells, gold, log } = result.learned;
    this.busy.set(spell.id);
    this.message.set(null);
    try {
      await withTimeout(
        this.backend.learnSpell(
          character.id,
          {
            resources: character.resources,
            gold,
            knownSpells,
            attributeDamage: character.attributeDamage,
            effects: character.effects,
            conditions: character.conditions,
            powerUses: character.powerUses,
            notes: character.notes,
            learnedIngredientEffects: character.learnedIngredientEffects,
            weaponPoisons: character.weaponPoisons,
          },
          {
            path: logCollectionPath(character),
            entry: {
              ...log,
              authorId: uid,
              characterId: character.id,
              characterName: character.name,
            },
          },
        ),
      );
      this.state.set({ knownSpells, gold });
      this.message.set({ spellId: spell.id, text: `Learned ${spell.name}.`, problem: false });
    } catch (error) {
      this.message.set({
        spellId: spell.id,
        text: `Couldn't learn ${spell.name}: ${reportWriteError('Learning a spell', error)}`,
        problem: true,
      });
    } finally {
      this.busy.set(null);
    }
  }

  // ---- Filters ----

  private update(change: Partial<SpellFilters>): void {
    this.filters.update((f) => ({ ...f, ...change }));
    this.pageIndex.set(0);
    this.openIds.set(new Set());
  }

  protected setText(key: 'search' | 'level' | 'group', value: string): void {
    this.update({ [key]: value });
  }

  /** A new school keeps the group only if the school has it. */
  protected setSchool(value: string): void {
    const school = value as SpellFilters['school'];
    const group = this.filters().group;
    const keep = groupOptions(this.spells(), school).includes(group);
    this.update({ school, group: keep ? group : '' });
  }

  protected setPrice(key: 'minPrice' | 'maxPrice', text: string): void {
    const value = text.trim() === '' ? null : Number(text);
    this.update({ [key]: value === null || Number.isNaN(value) ? null : value });
  }

  protected setSort(value: string): void {
    this.sort.set(value as SpellSort);
    this.pageIndex.set(0);
  }

  protected clear(): void {
    this.update(emptySpellFilters());
  }

  protected go(step: number): void {
    this.pageIndex.set(this.page().page + step);
    this.openIds.set(new Set());
  }

  protected setOpen(spell: Spell, open: boolean): void {
    this.openIds.update((ids) => {
      if (ids.has(spell.id) === open) return ids;
      const next = new Set(ids);
      if (open) next.add(spell.id);
      else next.delete(spell.id);
      return next;
    });
  }

  /** Buy or Add: learns, or (when disabled) opens the description, where the reason is. */
  protected press(spell: Spell, how: LearnHow, problem: string | null): void {
    if (problem) this.setOpen(spell, true);
    else void this.learn(spell, how);
  }

  protected retry(): void {
    this.learnerData.reload();
  }
}
