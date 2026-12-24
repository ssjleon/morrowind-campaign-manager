import { buildCharacter } from '../pages/character-creation/logic/finish';
import { completeChoices, testData } from '../pages/character-creation/logic/testing';
import { Character, WithId } from '../models';
import {
  answerText,
  ALREADY_PLAYING,
  joinProblem,
  levelNote,
  newJoinRequest,
  playerCountText,
  previewOf,
  shownName,
  UNKNOWN_CODE,
} from './join';
import { testCampaign, testRequest } from './testing';

const manami: WithId<Character> = {
  ...buildCharacter(completeChoices({ name: 'Manami' }), 'alice', testData),
  id: 'char-1',
  createdAt: null,
  updatedAt: null,
};
const preview = previewOf('camp-1', testCampaign());

describe('joinProblem', () => {
  const ok = { preview, character: manami, uid: 'alice', request: null };

  it('one character per player: says so before the campaign is called full', () => {
    const mine = [manami, { id: 'other', campaignId: 'camp-1' }];
    expect(joinProblem({ ...ok, mine })).toBe(ALREADY_PLAYING);
    expect(joinProblem({ ...ok, mine, preview: { ...preview, playerCount: 4 } })).toBe(
      ALREADY_PLAYING,
    );
    expect(joinProblem({ ...ok, mine: [manami, { id: 'x', campaignId: 'camp-2' }] })).toBeNull();
  });

  it('lets a finished character without a campaign or request ask', () => {
    expect(joinProblem(ok)).toBeNull();
  });

  it('refuses each case with a clear message', () => {
    expect(joinProblem({ ...ok, preview: null })).toBe(UNKNOWN_CODE);
    expect(joinProblem({ ...ok, uid: 'dm' })).toContain("Only the character's player");
    expect(joinProblem({ ...ok, uid: 'dm', character: { ...manami, ownerId: 'dm' } })).toContain(
      'You run this campaign',
    );
    expect(joinProblem({ ...ok, character: { ...manami, status: 'draft' } as never })).toContain(
      "drafts can't join",
    );
    expect(joinProblem({ ...ok, character: { ...manami, campaignId: 'camp-1' } })).toContain(
      'already in this campaign',
    );
    expect(joinProblem({ ...ok, character: { ...manami, campaignId: 'other' } })).toContain(
      'already in a campaign',
    );
    expect(joinProblem({ ...ok, request: testRequest({ campaignName: 'Ashlands' }) })).toContain(
      'already has a request waiting (Ashlands)',
    );
    expect(joinProblem({ ...ok, preview: { ...preview, playerCount: 4 } })).toContain(
      'full (4 / 4 players)',
    );
  });

  it("an answer the player hasn't seen yet doesn't block a new request", () => {
    expect(joinProblem({ ...ok, request: testRequest({ status: 'declined' }) })).toBeNull();
  });
});

describe('join helpers', () => {
  it('notes a level other than the starting level', () => {
    expect(levelNote(1, 1)).toBeNull();
    expect(levelNote(1, 5)).toBe('Level 5: the campaign starts at level 1.');
  });

  it('counts players', () => {
    expect(playerCountText(2, 6)).toBe('2 / 6 players');
    expect(playerCountText(1, 1)).toBe('1 / 1 player');
  });

  it('builds the preview and the request from the campaign and the character', () => {
    const campaign = testCampaign({ members: { bob: { characterId: 'x', playerName: 'Bob' } } });
    expect(previewOf('camp-1', campaign)).toMatchObject({ campaignId: 'camp-1', playerCount: 1 });
    expect(newJoinRequest(manami, preview, 'ABC234', 'Alice')).toMatchObject({
      characterId: 'char-1',
      ownerId: 'alice',
      dmId: 'dm',
      status: 'pending',
      character: { name: 'Manami', level: 1, raceId: manami.raceId, classId: manami.classId },
    });
    expect(shownName('  ', 'A player')).toBe('A player');
    expect(shownName('x'.repeat(70), '')).toHaveLength(60);
  });

  it('words every answer', () => {
    expect(answerText('accepted', 'Manami', 'X')).toContain('Manami joined X');
    expect(answerText('declined', 'Manami', 'X')).toContain('declined');
    expect(answerText('removed', 'Manami', 'X')).toContain('removed Manami from X');
    expect(answerText('closed', 'Manami', 'X')).toContain('deleted');
  });
});
