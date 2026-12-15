/** The campaign form's limits and checks (create and settings). Pure. */
import { CampaignSettings } from '../models';

export const CAMPAIGN_NAME_MAX = 60;
export const CAMPAIGN_DESCRIPTION_MAX = 1000;
export const TABLE_RULES_MAX = 5000;
export const MAX_PLAYERS_LIMIT = 12;

export function defaultSettings(): CampaignSettings {
  return { name: '', description: '', startingLevel: 1, maxPlayers: 6, tableRules: '' };
}

/** The settings as saved: names and texts trimmed. */
export function cleanSettings(s: CampaignSettings): CampaignSettings {
  return {
    name: s.name.trim(),
    description: s.description.trim(),
    startingLevel: s.startingLevel,
    maxPlayers: s.maxPlayers,
    tableRules: s.tableRules.trim(),
  };
}

export type SettingsField = keyof CampaignSettings;

/**
 * What's wrong with each field (empty when they can be saved). `memberCount` is the number
 * of characters already in the campaign: Max players can't go below it.
 */
export function settingsProblems(
  raw: CampaignSettings,
  memberCount = 0,
): Partial<Record<SettingsField, string>> {
  const s = cleanSettings(raw);
  const problems: Partial<Record<SettingsField, string>> = {};
  if (!s.name) problems.name = 'Give the campaign a name.';
  else if (s.name.length > CAMPAIGN_NAME_MAX) {
    problems.name = `At most ${CAMPAIGN_NAME_MAX} characters.`;
  }
  if (s.description.length > CAMPAIGN_DESCRIPTION_MAX) {
    problems.description = `At most ${CAMPAIGN_DESCRIPTION_MAX} characters.`;
  }
  if (!Number.isInteger(s.startingLevel) || s.startingLevel < 1 || s.startingLevel > 20) {
    problems.startingLevel = 'A level from 1 to 20.';
  }
  if (!Number.isInteger(s.maxPlayers) || s.maxPlayers < 1 || s.maxPlayers > MAX_PLAYERS_LIMIT) {
    problems.maxPlayers = `From 1 to ${MAX_PLAYERS_LIMIT} players.`;
  } else if (s.maxPlayers < memberCount) {
    problems.maxPlayers = `There are already ${memberCount} characters in the campaign: remove some first.`;
  }
  if (s.tableRules.length > TABLE_RULES_MAX) {
    problems.tableRules = `At most ${TABLE_RULES_MAX} characters.`;
  }
  return problems;
}
