/**
 * Joining campaigns: why a character can't ask to join, the DM's level note, and the journal
 * lines. Pure; the Firestore rules refuse the same cases (firestore.rules, joinRequests).
 */
import {
  Campaign,
  CampaignSettings,
  Character,
  CharacterDoc,
  CharacterSummary,
  JoinPreview,
  JoinRequest,
  JoinRequestStatus,
  LogLine,
  WithId,
} from '../models';

/** A request still waiting for the DM (not an answer the player hasn't seen yet). */
export function isPending(request: JoinRequest | null): boolean {
  return request?.status === 'pending';
}

export const UNKNOWN_CODE =
  'No campaign has this code. Check it with your DM: it may be an old one that was replaced.';

/** One character per player per campaign. */
export const ALREADY_PLAYING = 'You already have a character in this campaign.';

/**
 * Why this character can't ask to join this campaign, or null when it can. `preview` null =
 * the code matches no campaign. `request` is the character's join request document, if any.
 */
export function joinProblem(input: {
  preview: JoinPreview | null;
  character: Pick<WithId<CharacterDoc>, 'id' | 'status' | 'name' | 'ownerId' | 'campaignId'>;
  uid: string;
  request: JoinRequest | null;
  /** The player's characters, to find one that is already in this campaign. */
  mine?: readonly Pick<WithId<CharacterDoc>, 'id' | 'campaignId'>[];
}): string | null {
  const { preview, character, uid, request, mine = [] } = input;
  const name = character.name || 'This character';
  if (!preview) return UNKNOWN_CODE;
  if (character.ownerId !== uid) return "Only the character's player can ask to join.";
  if (preview.dmId === uid) {
    return 'You run this campaign: your own characters can’t join it.';
  }
  if (character.status !== 'active') {
    return `Finish creating ${name} first: drafts can't join campaigns.`;
  }
  if (character.campaignId === preview.campaignId) return `${name} is already in this campaign.`;
  if (character.campaignId) return `${name} is already in a campaign. Leave it first.`;
  if (request && isPending(request)) {
    return `${name} already has a request waiting (${request.campaignName}). Cancel it first.`;
  }
  if (mine.some((c) => c.id !== character.id && c.campaignId === preview.campaignId)) {
    return ALREADY_PLAYING;
  }
  if (preview.playerCount >= preview.maxPlayers) {
    return `${preview.name} is full (${preview.playerCount} / ${preview.maxPlayers} players).`;
  }
  return null;
}

/** The DM's note when the character's level isn't the campaign's starting level. */
export function levelNote(startingLevel: number, level: number): string | null {
  return level === startingLevel
    ? null
    : `Level ${level}: the campaign starts at level ${startingLevel}.`;
}

/** What a request shows the DM about the character (checked against it by the rules). */
export function summaryOf(character: Character): CharacterSummary {
  return {
    name: character.name,
    raceId: character.raceId,
    sex: character.sex,
    classId: character.classId,
    level: character.level,
  };
}

/** "3 / 6 players". */
export function playerCountText(count: number, max: number): string {
  return `${count} / ${max} ${max === 1 ? 'player' : 'players'}`;
}

/** What happened, for the sheet's notice and the journal (`answer`: the DM's side). */
export function answerText(
  status: Exclude<JoinRequestStatus, 'pending'>,
  characterName: string,
  campaignName: string,
): string {
  switch (status) {
    case 'accepted':
      return `${characterName} joined ${campaignName}: the DM accepted the request.`;
    case 'declined':
      return `The DM of ${campaignName} declined ${characterName}'s request to join.`;
    case 'removed':
      return `The DM removed ${characterName} from ${campaignName}.`;
    case 'closed':
      return `${campaignName} was deleted by its DM; ${characterName} is no longer in it.`;
  }
}

/** A 'campaign' journal line. */
export function campaignLine(text: string): LogLine {
  return { kind: 'campaign', text, detail: null, flag: null };
}

export const requestSentText = (characterName: string, campaignName: string) =>
  `${characterName} asked to join ${campaignName}.`;
export const requestCancelledText = (characterName: string, campaignName: string) =>
  `${characterName} cancelled the request to join ${campaignName}.`;
export const leftText = (characterName: string, campaignName: string) =>
  `${characterName} left ${campaignName}.`;

/** The campaign's code document (joinCodes/{code}), as the rules expect it: equal to it. */
export function previewOf(
  campaignId: string,
  c: Pick<Campaign, keyof CampaignSettings | 'dmId' | 'dmName' | 'members'>,
): JoinPreview {
  return {
    campaignId,
    dmId: c.dmId,
    dmName: c.dmName,
    name: c.name,
    description: c.description,
    startingLevel: c.startingLevel,
    maxPlayers: c.maxPlayers,
    tableRules: c.tableRules,
    playerCount: Object.keys(c.members).length,
  };
}

/** A display name as the campaign documents keep it (1-60 characters). */
export function shownName(name: string | null | undefined, fallback: string): string {
  return (name?.trim() || fallback).slice(0, 60);
}

/** The request a player sends (the server stamps the times). */
export function newJoinRequest(
  character: WithId<Character>,
  preview: JoinPreview,
  code: string,
  playerName: string,
): Omit<JoinRequest, 'createdAt' | 'updatedAt'> {
  return {
    characterId: character.id,
    ownerId: character.ownerId,
    campaignId: preview.campaignId,
    dmId: preview.dmId,
    campaignName: preview.name,
    code,
    playerName,
    character: summaryOf(character),
    status: 'pending',
  };
}
