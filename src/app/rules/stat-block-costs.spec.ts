import creaturesJson from '../../../public/data/creatures.json';
import classesJson from '../../../public/data/classes.json';
import racesJson from '../../../public/data/races.json';
import skillsJson from '../../../public/data/skills.json';
import { bestiaryEntries } from '../campaigns/bestiary';
import { bestiaryBook } from '../campaigns/npc-race';
import { EnemyBlock } from '../campaigns/stat-block';
import { ClassesData, CreaturesData, RacesData, SkillsData } from '../models';
import { costsOf } from './stat-block-costs';

const data = creaturesJson as unknown as CreaturesData;
const races = racesJson as unknown as RacesData;
const book = bestiaryBook(data, {
  races,
  classes: classesJson as unknown as ClassesData,
  skills: skillsJson as unknown as SkillsData,
});
const keys = bestiaryEntries(data).map((e) => e.key);

/**
 * Every printed cost in the Bestiary, with how many stat blocks have it (every creature, NPC rank
 * and named NPC). "free": the block has Conditioned, so Block costs it nothing.
 */
const COSTS = [
  `Grave Curse: 10 magicka × 1`,
  `Second Barrier: 12 magicka × 7`,
  `Fireball: 7 magicka × 14`,
  `Cruel Firebloom: 30 magicka × 1`,
  `Frost Storm: 34 magicka × 6`,
  `Firebite: 6 magicka × 1`,
  `Paralysis: 20 magicka × 10`,
  `Shockbloom: 34 magicka × 3`,
  `Poison Bloom: 38 magicka × 1`,
  `Third Barrier: 18 magicka × 3`,
  `Shockball: 8 magicka × 10`,
  `Far Silence: 20 magicka × 2`,
  `Dispel: 14 magicka × 4`,
  `Lightning Bolt: 80 magicka × 12`,
  `Fire Storm: 30 magicka × 14`,
  `Summon Skeletal Minion: 16 magicka × 2`,
  `Summon Bonelord: 36 magicka × 3`,
  `Fourth Barrier: 28 magicka × 7`,
  `First Barrier: 7 magicka × 4`,
  `Sanctuary: 6 magicka × 6`,
  `Chameleon: 3 magicka × 5`,
  `Charm Mortal: 20 magicka × 3`,
  `Calm Humanoid: 16 magicka × 4`,
  `Father’s Hand: 15 magicka × 3`,
  `Balyna’s Soothing Balm: 6 magicka × 7`,
  `Greater Fireball: 20 magicka × 3`,
  `Mother’s Kiss: 11 magicka × 10`,
  `Block: 1 fatigue × 12`,
  `Block: 1 fatigue free × 12`,
  `Holy Strike: 5 magicka × 7`,
  `Vivec’s Tears: 12 magicka × 3`,
  `Regenerate: 28 magicka × 8`,
  `Rilm’s Gift: 16 magicka × 7`,
  `Rilm’s Cure: 6 magicka × 2`,
  `Whirlwind: 3 fatigue × 1`,
  `Soul Trap: 5 magicka × 5`,
  `Bound Dagger: 6 magicka × 2`,
  `Turn Undead: 28 magicka × 4`,
  `Bound Longsword: 14 magicka × 2`,
  `Jump: 2 magicka × 2`,
  `Levitate: 18 magicka × 7`,
  `Night Eye: 4 magicka × 4`,
  `Shadowstep: 5 magicka × 3`,
  `Hide: 14 magicka × 1`,
  `Shadow Weave: 10 magicka × 3`,
  `Invisibility: 18 magicka × 2`,
  `Flurry of Blows: 2 fatigue × 4`,
  `Patient Defense: 1 fatigue × 4`,
  `Step of the Wind: 1 fatigue × 4`,
  `Drunken Sway: 1 fatigue × 2`,
  `Demoralize Humanoid: 32 magicka × 3`,
  `Frenzy Humanoid: 34 magicka × 1`,
  `Summon Scamp: 18 magicka × 3`,
  `Silence: 10 magicka × 1`,
  `Summon Flame Atronach: 34 magicka × 2`,
  `Sparks: 32 magicka × 3`,
  `Summon Clannfear: 32 magicka × 1`,
  `Elemental Edge: 3 magicka × 2`,
  `Fifth Barrier: 40 magicka × 2`,
  `Summon Dremora: 44 magicka × 3`,
  `Heal Companion: 7 magicka × 3`,
  `Hearth Heal: 60 magicka × 3`,
  `Panacea: 30 magicka × 2`,
  `Almsivi Intervention: 32 magicka × 2`,
  `God’s Fire: 85 magicka × 3`,
  `Sixth Barrier: 65 magicka × 4`,
  `Summon Golden Saint: 150 magicka × 2`,
  `Command Humanoid: 100 magicka × 2`,
  `Shocking Grasp: 5 magicka × 1`,
  `Stormhand: 12 magicka × 2`,
  `Summon Least Bonewalker: 16 magicka × 1`,
  `Black Hand: 4 magicka × 1`,
  `Summon Greater Bonewalker: 22 magicka × 1`,
  `Heartbite: 12 magicka × 3`,
  `Deadly Poison: 32 magicka × 1`,
  `Command Creature: 85 magicka × 1`,
  `Frostbite: 7 magicka × 1`,
  `Empty Body: 6 fatigue × 1`,
  `Toxic Cloud: 85 magicka × 1`,
  `Llivam’s Reversal: 70 magicka × 1`,
  `Summon Winged Twilight: 120 magicka × 1`,
];

/** Every other sentence about magicka or fatigue: gains, losses and discounts, never a button. */
const NOT_COSTS = [
  `Ghostly Touch | Hit: 6 (1d6 + 2) frost damage, and the target loses 2 fatigue.`,
  `Freezing Body | A creature that hits it with a melee attack loses 1 fatigue.`,
  `Ghostly Touch | The target loses 3 fatigue (Ghost Curse).`,
  `Efficient Casting | Novice spells cost you 1 less magicka (minimum 1).`,
  `Meditation | Once per long rest, a short rest recovers magicka equal to 5 × your level and gives one enchanted item you carry 1 use back.`,
  `Second Wind | As a bonus action, regain 1d10 + your level in Health and 2 fatigue.`,
  `Conditioned | Your power attacks cost 1 less fatigue (minimum 1), Block costs you no fatigue, and you no longer pay the heavy armor fatigue cost.`,
  `Potent Draughts | Potions you drink restore extra Health, magicka or fatigue equal to your proficiency bonus.`,
  `Cleansing Touch | No magicka needed.`,
  `Battle Fury | You gain +2 damage on Strength melee attacks, resistance to physical damage, advantage on Strength checks and saving throws, and your power attacks cost no fatigue.`,
  `Practiced Dual Strike | A dual-wielding power attack costs you 2 fatigue instead of 3.`,
  `Hit and Run | Sprinting costs you 1 fatigue.`,
  `Featherfall | You take no falling damage from falls of 60 ft or less, and leaps cost you 1 fatigue.`,
  `Weightless | Jump, Levitate, Slowfall and Feather spells cost you half magicka (round up).`,
  `Cloak of Night | Chameleon and Invisibility spells cost you half magicka (round up), and you can cast them as a bonus action.`,
  `Iron Liver | Each alcoholic drink also restores 1d8 Health and 2 fatigue.`,
  `Efficient Casting (2) | Apprentice spells now cost you 2 less magicka as well.`,
  `Armored Caster | You no longer pay the heavy armor fatigue cost.`,
  `Curing Touch | Cast any Cure spell of Apprentice level or lower for no magicka.`,
  `Mender | Restoration spells cost you 2 less magicka (minimum 1).`,
  `Soul Siphon | When a creature you damaged this turn drops to 0 Health, regain magicka equal to your level.`,
  `Armored Arcanist | You no longer pay the heavy armor fatigue cost, and Conjuration spells cost you 2 less magicka.`,
  `Grave Binding | Undead summon spells (Skeletal Minion, Bonewalkers, Bonelord, Ancestral Ghost) cost you half magicka (round up).`,
  `Soul Harvest | Soultrap costs you no magicka, and a creature that dies while soul trapped by you restores magicka equal to its level.`,
  `Second Breath | When you roll initiative with fewer than 4 fatigue, regain 4 fatigue.`,
  `Star of the West (once per long rest) | Absorbs all of a target's fatigue; an unwilling target makes a Personality save against its Illusion DC.`,
  `Spells | Casts any spell from the Spellbook as an action, without spending magicka, using DC 22 and +14 to hit.`,
  `The Heart Breaks | When it breaks, Dagoth Ur loses all his magicka and his Health drops to 150; he can now die.`,
  `Spells | Casts Fire Storm, Frost Storm, Lightning Bolt, God's Fire or Medusa's Gaze as an action, without spending magicka while the Heart beats, using DC 22 and +14 to hit.`,
  `Scroll of Hellfire | Reads it as a bonus action (Scroll and Ring): God's Fire at DC 20, with no magicka spent.`,
  `Arcane Resilience | You have advantage on saving throws against spells, and Journeyman spells cost you 4 less magicka.`,
  `Shadow Step | You can Sneak as a bonus action, and sprinting costs you no fatigue.`,
  `Absorbing Blade | When you deal Sneak Attack damage, you regain magicka equal to the number of Sneak Attack dice.`,
  `Archmage | Spell Weaving can be used twice per short rest, and Master and Expert spells cost you 10% less magicka (round down).`,
];

const entries = (b: EnemyBlock) => [
  ...b.traits,
  ...b.racialTraits,
  ...b.actions,
  ...b.reactions,
  ...b.spells,
];
const costLines = (b: EnemyBlock) =>
  entries(b).flatMap((i) =>
    costsOf(i, b.traits).map(
      (c) => `${c.label}: ${c.amount} ${c.pool}${c.free ? ` free (${c.free})` : ''}`,
    ),
  );

describe('printed magicka and fatigue costs', () => {
  it('finds every cost of every stat block', () => {
    const counts = new Map<string, number>();
    for (const line of keys.flatMap((k) => costLines(book.block(k)!))) {
      const key = line.replace(' (Conditioned)', '');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect([...counts].map(([line, n]) => `${line} × ${n}`).sort()).toEqual([...COSTS].sort());
  });

  it('names every sentence about magicka or fatigue that is not a cost', () => {
    const others = new Set<string>();
    for (const key of keys) {
      const b = book.block(key)!;
      for (const i of entries(b)) {
        if (costsOf(i, b.traits).length) continue;
        for (const s of i.text.split(/(?<=\.) /)) {
          if (/magicka|fatigue/i.test(s)) others.add(`${i.name} | ${s}`);
        }
      }
    }
    expect([...others].sort()).toEqual([...NOT_COSTS].sort());
  });

  it('gives every listed spell a cost, except the ones cast without magicka', () => {
    const without = keys.flatMap((k) =>
      book
        .block(k)!
        .spells.filter((s) => !costsOf(s).length)
        .map((s) => s.name),
    );
    expect(without).toEqual([]);
  });

  it('keeps the costs the same with every race and sex', () => {
    for (const key of keys.filter((k) => k.startsWith('npc:'))) {
      const plain = costLines(book.block(key)!);
      for (const race of races.races) {
        for (const sex of ['male', 'female']) {
          const raced = book.block(`${key}:${race.id}:${sex}`);
          if (raced) expect(costLines(raced), `${key} ${race.id} ${sex}`).toEqual(plain);
        }
      }
    }
  });

  it('lists the 12 stat blocks whose Block is free', () => {
    const free = keys.filter((k) => costLines(book.block(k)!).some((l) => l.includes('free')));
    expect(free).toHaveLength(12);
  });

  it('gives each technique of Disciplined Breath its own cost', () => {
    const text =
      'You spend fatigue on techniques. Flurry of Blows: two unarmed strikes (2 fatigue). Patient Defense: attacks have disadvantage (1 fatigue).';
    expect(costsOf({ name: 'Disciplined Breath', text })).toMatchObject([
      { label: 'Flurry of Blows', amount: 2, pool: 'fatigue' },
      { label: 'Patient Defense', amount: 1, pool: 'fatigue' },
    ]);
  });
});
