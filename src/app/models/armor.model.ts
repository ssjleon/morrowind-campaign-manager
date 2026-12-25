/** public/data/armor.json: armor sets and shields from the Armory. */
import { ArmorType, AttributeId, ContentSource, SourcedFile } from './common';

export type ArmorSlot = 'cuirass' | 'helm' | 'pauldron' | 'gauntlet' | 'greaves' | 'boots';

export interface ArmorSlotInfo {
  id: ArmorSlot;
  /** How many of this piece are worn, e.g. 2 pauldrons. */
  count: number;
  note?: string;
}

export interface ArmorPiece {
  slot: ArmorSlot;
  name: string;
  /** Helms only: an open one, which Argonians and Khajiit can wear. */
  open?: boolean;
  armorPoints: number;
  weight: number;
  durability: number;
  price: number;
  /** True for pieces added by this ruleset that the original game doesn't have. */
  notInMorrowind: boolean;
  /** True when the stats are for a left + right pair. */
  wornAsPair: boolean;
}

export interface ArmorSet {
  id: string;
  name: string;
  type: ArmorType;
  /** Material rating R, used to work out armor points. */
  rating: number;
  source: ContentSource;
  note: string | null;
  pieces: ArmorPiece[];
}

export interface Shield {
  id: string;
  name: string;
  type: ArmorType;
  ac: number;
  /**
   * The material rating R (Armory: "A shield uses its material's rating"), from the armor
   * set of the same material; decided for shields without one (Nordic Leather, Riekling,
   * Goblin 1; Guard 3 like Bonemold; Dragonscale 3; Imperial 4 like Imperial Steel).
   */
  rating: number;
  tower: boolean;
  weight: number;
  durability: number;
  price: number;
  source: ContentSource;
}

export interface ArmorData extends SourcedFile {
  slots: ArmorSlotInfo[];
  /** The attribute whose modifier adds to AC for each armor type. */
  governingAttribute: Record<ArmorType | 'Unarmored', AttributeId>;
  rules: string;
  armorSets: ArmorSet[];
  shields: Shield[];
}
