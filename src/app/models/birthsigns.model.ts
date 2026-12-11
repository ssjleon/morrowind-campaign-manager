/** public/data/birthsigns.json: birthsigns and their mechanical effects. */
import { NamedText, SourcedFile } from './common';
import { WithFeatureEffect } from './feature-effect.model';
import { Modifier } from './modifier.model';

export interface BirthsignFeature extends NamedText, WithFeatureEffect {
  /** Rules text shown on the sheet; the mechanics are in Birthsign.modifiers. */
  kind: 'ability' | 'spell' | 'power';
  uses?: string;
}

export type BirthsignGroup = 'The Guardians' | 'The Serpent' | 'The Charges';

export interface Birthsign {
  id: string;
  name: string;
  group: BirthsignGroup;
  season: string | null;
  description: string;
  features: BirthsignFeature[];
  modifiers: Modifier[];
}

export interface BirthsignsData extends SourcedFile {
  notes: string;
  birthsigns: Birthsign[];
}
