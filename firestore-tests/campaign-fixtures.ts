/**
 * Campaigns for the rules tests, made the way the app makes them: CampaignBackend's batches
 * with the app's own builders (newJoinRequest, journalWrite + campaignLine).
 */
import { campaignLine, newJoinRequest, requestSentText } from '../src/app/campaigns/join';
import {
  Campaign,
  CampaignSettings,
  Character,
  journalWrite,
  JoinRequest,
  WithId,
} from '../src/app/models';
import { CampaignBackend } from '../src/app/services/campaign-backend';
import { signInAs } from './emulator';

/** The DM of the test campaigns (a different user from ALICE and MALLORY). */
export const DM = 'dungeon-master';
export const BOB = 'bob';

export const campaigns = new CampaignBackend();

export const SETTINGS: CampaignSettings = {
  name: 'The Red Year',
  description: 'Ash falls on Vvardenfell.',
  startingLevel: 1,
  maxPlayers: 2,
  tableRules: 'Spells are bought in town only.',
};

/** A campaign created by `dm` (signed in as them afterwards). */
export async function createCampaign(
  code = 'ABC234',
  settings: Partial<CampaignSettings> = {},
  dm = DM,
): Promise<WithId<Campaign>> {
  signInAs(dm);
  const id = await campaigns.newId();
  await campaigns.create(id, { uid: dm, name: 'Dmitri' }, { ...SETTINGS, ...settings }, code);
  return (await campaigns.get(id))!;
}

/** The request the character's player sends with `code` (signed in as the player). */
export async function sendRequest(character: WithId<Character>, code: string): Promise<void> {
  signInAs(character.ownerId);
  const preview = await campaigns.preview(code);
  if (!preview) throw new Error(`No campaign with code ${code}`);
  await campaigns.sendRequest(
    newJoinRequest(character, preview, code, `Player ${character.ownerId}`),
    journalWrite(
      character,
      campaignLine(requestSentText(character.name, preview.name)),
      character.ownerId,
    ),
  );
}

/** The DM's view of a request. */
export async function requestOf(characterId: string, dm = DM): Promise<JoinRequest> {
  signInAs(dm);
  const request = await campaigns.getRequest(characterId);
  if (!request) throw new Error(`No request for ${characterId}`);
  return request;
}

/** Asks with the code and is accepted by the DM (signed in as the DM afterwards). */
export async function join(
  character: WithId<Character>,
  campaignId: string,
  dm = DM,
): Promise<WithId<Campaign>> {
  signInAs(dm);
  const campaign = (await campaigns.get(campaignId))!;
  await sendRequest(character, campaign.joinCode);
  const request = await requestOf(character.id, dm);
  await campaigns.accept((await campaigns.get(campaignId))!, request);
  return (await campaigns.get(campaignId))!;
}
