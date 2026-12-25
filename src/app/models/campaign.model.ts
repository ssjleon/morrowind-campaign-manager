/**
 * Campaigns (CLAUDE.md, Data, Campaigns). Three collections:
 *
 * - campaigns/{campaignId} (Campaign): the campaign. Read by its DM and its members only.
 * - joinCodes/{CODE} (JoinPreview): what a player sees before asking to join. Anyone signed
 *   in with a verified email who knows the code can read it; it always matches the campaign
 *   (the rules compare every field) and is replaced by "New code".
 * - joinRequests/{characterId} (JoinRequest): a character's request to join, and afterwards
 *   the DM's answer or notice (accepted, declined, removed, closed) until the player's app
 *   has written it to the character's Journal and deleted it. One per character.
 *
 * The character document's `campaignId` says which campaign it plays in. Only the DM sets
 * it (accepting a request) or clears it (removing); the player can only clear it (leaving).
 */
import { Sex } from './races.model';

/** What the DM types on the create form and in the settings. */
export interface CampaignSettings {
  /** 1-60 characters. */
  name: string;
  /** The setting or premise, 0-1000 characters. Shown on the join page. */
  description: string;
  /** 1-20. Only shown: a request from a character of another level gets a note. */
  startingLevel: number;
  /** 1-12 characters in the campaign. Requests are refused while it is full. */
  maxPlayers: number;
  /** House rules, 0-5000 characters. Shown to players in the campaign. */
  tableRules: string;
}

/** A character in the campaign, keyed by its player's uid (one character per player). */
export interface CampaignMember {
  characterId: string;
  /** The player's display name when the request was sent. */
  playerName: string;
  /** The character's name, for the other players (who can't read it). Missing before trades. */
  characterName?: string;
}

export interface Campaign extends CampaignSettings {
  /** The uid of the user who created it, the DM. Never changes. */
  dmId: string;
  dmName: string;
  /** The current join code (joinCodes/{joinCode}). */
  joinCode: string;
  /** Player uid -> their character. members.size() is the player count. */
  members: Record<string, CampaignMember>;
  /** 'deleting' while the DM deletes it: no more requests, characters are released. */
  status: 'active' | 'deleting';
  createdAt: Date | null;
  updatedAt: Date | null;
}

/** joinCodes/{code}: the campaign as a player sees it before joining. */
export interface JoinPreview extends CampaignSettings {
  campaignId: string;
  dmId: string;
  dmName: string;
  /** The number of characters in the campaign (campaign.members). */
  playerCount: number;
}

/** A character as the DM sees it in a request (copied when the request was sent). */
export interface CharacterSummary {
  name: string;
  raceId: string;
  sex: Sex;
  classId: string;
  level: number;
}

/**
 * - pending: waiting for the DM;
 * - accepted / declined: the DM's answer;
 * - removed: the DM removed the character from the campaign;
 * - closed: the DM deleted the campaign (the request or the membership ended with it).
 */
export type JoinRequestStatus = 'pending' | 'accepted' | 'declined' | 'removed' | 'closed';

export interface JoinRequest {
  characterId: string;
  ownerId: string;
  campaignId: string;
  dmId: string;
  campaignName: string;
  /** The join code the request was sent with. */
  code: string;
  playerName: string;
  character: CharacterSummary;
  status: JoinRequestStatus;
  createdAt: Date | null;
  updatedAt: Date | null;
}
