/**
 * Diseases (Bestiary, "Diseases"): what each one does, who can catch it, the save against it,
 * the symptoms after a long rest and what cures it. A disease is one entry in the character's
 * `effects`; days are never counted. Pure.
 */
import {
  AttributeId,
  AttributeScores,
  DiseaseEffect,
  DiseaseId,
  DiseaseKind,
  FortifyEffect,
  PlayEffect,
  PotionEffect,
  RollPart,
  Spell,
} from '../models';
import { AppliedModifier } from './features';
import { ATTRIBUTE_MAX, ATTRIBUTE_MIN } from './final-attributes';
import { fold } from './fold';
import { fortifyBonus } from './resources';
import { ModeSource } from './roll-mode';

export interface DiseaseInfo {
  id: DiseaseId;
  name: string;
  kind: DiseaseKind;
  /** The attribute it drains when the book names it; otherwise the player picks. */
  attribute?: AttributeId;
}

export const DISEASES: readonly DiseaseInfo[] = [
  { id: 'witbane', name: 'Witbane', kind: 'common', attribute: 'intelligence' },
  { id: 'rotbone', name: 'Rotbone', kind: 'common', attribute: 'strength' },
  { id: 'brown-rot', name: 'Brown Rot', kind: 'common', attribute: 'endurance' },
  { id: 'other-common', name: 'Another common disease', kind: 'common' },
  { id: 'ash-woe', name: 'Ash Woe', kind: 'blight' },
  { id: 'black-heart', name: 'Black-Heart', kind: 'blight' },
  { id: 'ash-chancre', name: 'Ash-Chancre', kind: 'blight' },
  { id: 'chantrax', name: 'Chantrax', kind: 'blight' },
  { id: 'other-blight', name: 'Another blight', kind: 'blight' },
  { id: 'corprus', name: 'Corprus', kind: 'corprus' },
  { id: 'sanies-lupinus', name: 'Sanies Lupinus', kind: 'lycanthropy' },
];

export const DISEASE_KIND_LABEL: Record<DiseaseKind, string> = {
  common: 'Common disease',
  blight: 'Blight',
  corprus: 'Corprus',
  lycanthropy: 'Lycanthropy',
};

/** How many attributes each kind drains by 1d4 when the symptoms start. */
export const DRAINED: Record<DiseaseKind, number> = {
  common: 1,
  blight: 2,
  corprus: 0,
  lycanthropy: 0,
};

export const DISEASE_DRAIN = '1d4';
const CORPRUS_RAISES: readonly AttributeId[] = ['strength', 'endurance'];
const CORPRUS_LOWERS: readonly AttributeId[] = ['intelligence', 'agility', 'speed', 'personality'];
const CORPRUS_STEP = 2;

export function diseaseInfo(id: DiseaseId): DiseaseInfo {
  return DISEASES.find((d) => d.id === id)!;
}

export function isDisease(effect: PlayEffect): effect is DiseaseEffect {
  return effect.target === 'disease';
}

export function diseaseEffects(effects: readonly PlayEffect[]): DiseaseEffect[] {
  return effects.filter(isDisease);
}

export function attributeLabel(id: AttributeId): string {
  return id[0].toUpperCase() + id.slice(1);
}

/** "Witbane", "Witbane and Ash Woe", "Witbane, Rotbone and Ash Woe". */
export function nameList(names: readonly string[]): string {
  return names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// ---------------------------------------------------------------- catching

/** Sanies Lupinus counts as a common disease for saves, immunity and cures (decided). */
function countsAs(kind: DiseaseKind): 'common' | 'blight' | 'corprus' {
  return kind === 'lycanthropy' ? 'common' : kind;
}

/**
 * Whether a text such as "common disease", "against common diseases and poison" or "disease"
 * is about this kind. Common and blight are never mixed; the plain word means every disease.
 */
function isAbout(text: string, kind: DiseaseKind): boolean {
  const t = text.toLowerCase();
  if (!/\bdiseases?\b/.test(t)) return false;
  const named = (['common', 'blight'] as const).filter((k) => t.includes(k));
  return !named.length || named.some((k) => k === countsAs(kind));
}

/** Why the character can't catch it, or null. */
export function catchProblem(
  disease: Pick<DiseaseEffect, 'source' | 'kind'>,
  effects: readonly PlayEffect[],
  defenses: readonly { defense: string; to: string; source: string }[],
): string | null {
  const immune = defenses.find((d) => d.defense === 'immunity' && isAbout(d.to, disease.kind));
  if (immune)
    return `You are immune to ${immune.to} (${immune.source}): you can't catch ${disease.source}`;
  const sick = diseaseEffects(effects);
  if (sick.some((d) => fold(d.source) === fold(disease.source))) {
    return `You already have ${disease.source}`;
  }
  if (sick.some((d) => d.kind === 'corprus')) {
    return `You have Corprus: you can't catch other diseases`;
  }
  return null;
}

/**
 * What gives this save advantage or disadvantage. The sheet knows what the save is against, so
 * a source for this kind of disease always applies, and what is for something else goes.
 * Corprus isn't a blight for the races, but its carriers' stat blocks call it one: an advantage
 * against blights is only a hint there.
 */
export function diseaseSaveModes(modes: readonly ModeSource[], kind: DiseaseKind): ModeSource[] {
  return modes.flatMap((m) => {
    if (m.situation === null) return [m];
    if (isAbout(m.situation, kind)) return [{ ...m, situation: null }];
    return kind === 'corprus' && isAbout(m.situation, 'blight') ? [m] : [];
  });
}

/**
 * The Endurance save, with the races' proficiency bonus against common diseases. It is added on
 * top of a class's proficiency in Endurance saves (decided).
 */
export function diseaseSaveParts(
  save: readonly RollPart[],
  applied: readonly AppliedModifier[],
  kind: DiseaseKind,
  proficiencyBonus: number,
): RollPart[] {
  const extra = applied.flatMap(({ modifier, feature }): RollPart[] =>
    modifier.type === 'diseaseSave' && modifier.against === countsAs(kind)
      ? [{ label: `Prof (${feature.name})`, value: proficiencyBonus }]
      : [],
  );
  return [...save, ...extra];
}

// ---------------------------------------------------------------- symptoms

/** Diseases that do something at the next long rest. */
export function symptomsDue(effects: readonly PlayEffect[]): DiseaseEffect[] {
  return diseaseEffects(effects).filter(
    (d) => d.kind === 'corprus' || (d.kind !== 'lycanthropy' && !d.symptoms),
  );
}

/**
 * A long rest: the drain of a new common disease or blight is rolled once, Corprus takes 2 more
 * points every time. A drain never takes the character's own score below 1. `lines` say what
 * happened, `rolls` the dice.
 */
export function startSymptoms(
  effects: readonly PlayEffect[],
  normal: AttributeScores,
  damage: Partial<Record<AttributeId, number>>,
  roll: (dice: string) => number,
): { effects: PlayEffect[]; lines: string[]; rolls: string[] } {
  const due = symptomsDue(effects);
  const lines: string[] = [];
  const rolls: string[] = [];
  let next = [...effects];
  for (const disease of due) {
    const corprus = disease.kind === 'corprus';
    const drain = { ...disease.drain };
    const texts: string[] =
      corprus && !disease.symptoms ? [`Strength and Endurance +${CORPRUS_STEP}`] : [];
    for (const a of corprus ? CORPRUS_LOWERS : disease.attributes) {
      const wanted = corprus ? CORPRUS_STEP : roll(DISEASE_DRAIN);
      if (!corprus)
        rolls.push(`${disease.source}: ${attributeLabel(a)} ${DISEASE_DRAIN} (${wanted})`);
      const drained = diseaseEffects(next).reduce((sum, d) => sum + (d.drain[a] ?? 0), 0);
      const points = Math.min(
        wanted,
        Math.max(0, normal[a] - (damage[a] ?? 0) - drained - ATTRIBUTE_MIN),
      );
      if (points) drain[a] = (drain[a] ?? 0) + points;
      texts.push(`${attributeLabel(a)} ${points ? `−${points}` : "can't go lower"}`);
    }
    next = next.map((e) => (e.id === disease.id ? { ...disease, symptoms: true, drain } : e));
    lines.push(`${disease.source}: ${texts.join(', ')}`);
  }
  return { effects: next, lines, rolls };
}

/**
 * What the diseases do to the attributes now, as effects named after them (never saved).
 * `others` is everything else on the attributes: Corprus stops at 30 and a drain at 1, whatever
 * else changes. (A score that attribute damage already took lower stays there.)
 */
export function diseasePlayEffects(
  effects: readonly PlayEffect[],
  normal: AttributeScores,
  damage: Partial<Record<AttributeId, number>>,
  others: readonly PlayEffect[],
): FortifyEffect[] {
  const sick = diseaseEffects(effects).filter((d) => d.symptoms);
  const out: FortifyEffect[] = [];
  if (!sick.length) return out;
  for (const a of Object.keys(normal) as AttributeId[]) {
    let score = normal[a] - (damage[a] ?? 0) + fortifyBonus(others, a);
    const add = (d: DiseaseEffect, amount: number) => {
      if (!amount) return;
      score += amount;
      out.push({ id: `${CHANGE_KEY}${d.id}:${a}:${amount}`, source: d.source, target: a, amount });
    };
    for (const d of sick) {
      if (d.kind === 'corprus' && CORPRUS_RAISES.includes(a)) {
        add(d, Math.max(0, Math.min(CORPRUS_STEP, ATTRIBUTE_MAX - score)));
      }
    }
    // Fortify above 30 is lost before the drain counts, like everywhere else.
    score = Math.min(ATTRIBUTE_MAX, score);
    for (const d of sick) {
      add(d, -Math.max(0, Math.min(d.drain[a] ?? 0, score - ATTRIBUTE_MIN)));
    }
  }
  return out;
}

const CHANGE_KEY = 'disease:';
/** One of diseasePlayEffects' changes. */
export function isDiseaseChange(effect: PlayEffect): boolean {
  return effect.id.startsWith(CHANGE_KEY);
}

/** Points the diseases have drained from an attribute. */
export function drainedPoints(effects: readonly PlayEffect[], attribute: AttributeId): number {
  return diseaseEffects(effects).reduce((sum, d) => sum + (d.drain[attribute] ?? 0), 0);
}

/** Restore Attribute (Armory: points "lost to Damage effects or disease"): the disease stays. */
export function restoreDrain(
  effects: readonly PlayEffect[],
  attribute: AttributeId,
  points: number,
): PlayEffect[] {
  let left = points;
  return effects.map((e) => {
    if (!isDisease(e) || !left || !e.drain[attribute]) return e;
    const back = Math.min(left, e.drain[attribute]);
    left -= back;
    const drain = { ...e.drain };
    if (drain[attribute] === back) delete drain[attribute];
    else drain[attribute] = drain[attribute]! - back;
    return { ...e, drain };
  });
}

/** Blights with symptoms: disadvantage on Endurance checks (not saves). */
export function diseaseCheckModes(
  effects: readonly PlayEffect[],
  attribute: AttributeId,
): ModeSource[] {
  if (attribute !== 'endurance') return [];
  return diseaseEffects(effects)
    .filter((d) => d.kind === 'blight' && d.symptoms)
    .map((d) => ({ mode: 'disadvantage', source: d.source, situation: null }));
}

// ---------------------------------------------------------------- cures

/** What a cure works on. Corprus is never cured this way. */
export type CureKind = 'common' | 'blight';

const SPELL_CURES: Readonly<Record<string, readonly CureKind[]>> = {
  'rilms-cure': ['common'],
  'vivecs-tears': ['blight'],
  'rilms-gift': ['common', 'blight'],
  panacea: ['common', 'blight'],
};

export function curesOfSpell(spell: Pick<Spell, 'id'>): readonly CureKind[] {
  return SPELL_CURES[spell.id] ?? [];
}

const KINDS: readonly CureKind[] = ['common', 'blight'];

/** A drunk potion's or an eaten ingredient's effects ("Cure Common Disease"). */
export function curesOfEffects(effects: readonly Pick<PotionEffect, 'effect'>[]): CureKind[] {
  return KINDS.filter((k) => effects.some((e) => e.effect.toLowerCase() === `cure ${k} disease`));
}

/**
 * What drinking this potion cures: its effects, or its text for potions without effects
 * ("Cures common disease, but −3 Luck...": spoiled and special potions, the DM's own).
 */
export function curesOfPotion(potion: {
  effects: readonly Pick<PotionEffect, 'effect'>[];
  description: string | null;
}): CureKind[] {
  const byEffect = curesOfEffects(potion.effects);
  const text = potion.description ?? '';
  return KINDS.filter(
    (k) =>
      byEffect.includes(k) ||
      new RegExp(`\\bcures?\\b(?: \\w+(?: and|,))* ${k}\\b(?: and \\w+)? diseases?\\b`, 'i').test(
        text,
      ),
  );
}

/** The diseases a cure of these kinds ends. `sanies`: still within its three days. */
export function curedBy(
  effects: readonly PlayEffect[],
  cures: readonly CureKind[],
  sanies = true,
): DiseaseEffect[] {
  return diseaseEffects(effects).filter((d) =>
    d.kind === 'lycanthropy'
      ? sanies && cures.includes('common')
      : d.kind !== 'corprus' && cures.includes(d.kind),
  );
}

/** What "Mark as cured" may name, by kind (Bestiary, "Cured by"). */
export const CURED_HOW: Record<DiseaseKind, readonly { id: string; label: string }[]> = {
  common: [
    { id: 'temple', label: 'A temple' },
    { id: 'medicine', label: 'A long rest and a DC 15 Medicine check by someone else' },
    { id: 'spell', label: "Someone else's spell or potion" },
    { id: 'quest', label: 'A quest' },
  ],
  blight: [
    { id: 'temple', label: 'A blessing at a temple or Ashlander shrine' },
    { id: 'spell', label: "Someone else's spell or potion" },
    { id: 'quest', label: 'A quest' },
  ],
  corprus: [{ id: 'quest', label: 'The cure in the Main Quest' }],
  lycanthropy: [
    { id: 'spell', label: "Someone else's spell or potion, within three days" },
    { id: 'quest', label: 'A quest' },
  ],
};
export const ADDED_BY_MISTAKE = { id: 'mistake', label: 'Added by mistake' };

const CURE_TEXT: Record<DiseaseKind, string> = {
  common:
    'Cured by Cure Common Disease, a temple, or a long rest with a DC 15 Medicine check by someone else.',
  blight: 'Cured by Cure Blight Disease, or a blessing at a temple or Ashlander shrine.',
  corprus: 'Only the cure in the Main Quest ends it.',
  lycanthropy: 'Cured by Cure Common Disease within three days; afterwards only by a quest.',
};

// ---------------------------------------------------------------- on the sheet

export interface DiseaseView {
  id: string;
  name: string;
  kind: DiseaseKind;
  /** For badges: "no symptoms yet", "Intelligence −3". */
  short: string;
  /** What it does now. */
  text: string;
  cure: string;
}

export function diseaseView(d: DiseaseEffect): DiseaseView {
  const view = (short: string, text: string): DiseaseView => ({
    id: d.id,
    name: d.source,
    kind: d.kind,
    short,
    text,
    cure: CURE_TEXT[d.kind],
  });
  if (d.kind === 'lycanthropy') {
    return view(
      'cure within three days',
      'Unless it is cured within three days, you become a werewolf on the next night. The days are not counted here.',
    );
  }
  if (!d.symptoms) {
    return view(
      'no symptoms yet',
      'Caught, no symptoms yet: they start after your next long rest.',
    );
  }
  // Always in the same order: Firestore doesn't keep the order of a map's keys.
  const drains = (d.kind === 'corprus' ? CORPRUS_LOWERS : d.attributes)
    .filter((a) => d.drain[a])
    .map((a) => `${attributeLabel(a)} −${d.drain[a]}`);
  if (d.kind === 'corprus') {
    return view(
      ['Strength, Endurance +2', ...drains].join(', '),
      `Strength and Endurance +2${drains.length ? `; ${drains.join(', ')}` : ''}. Intelligence, Agility, Speed and Personality lose 2 more at every long rest. You can't catch other diseases.`,
    );
  }
  const now = drains.join(', ') || 'drain restored';
  return view(
    now,
    `${drains.length ? `${now} until cured.` : 'The drained points are restored.'}${d.kind === 'blight' ? ' Disadvantage on Endurance checks.' : ''}`,
  );
}
