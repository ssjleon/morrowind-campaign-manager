import { firstValueFrom } from 'rxjs';
import { RulesDataService } from '../services/rules-data.service';

/** Race and class ids -> their names, for character rows (dashboard, campaigns, join page). */
export async function raceClassNames(rulesData: RulesDataService): Promise<Map<string, string>> {
  const [races, classes] = await Promise.all([
    firstValueFrom(rulesData.load('races')),
    firstValueFrom(rulesData.load('classes')),
  ]);
  return new Map([...races.races, ...classes.classes].map((x) => [x.id, x.name]));
}
