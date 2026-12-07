# Morrowind TTRPG Campaign Manager

College project: a campaign manager for my own Morrowind tabletop ruleset.
The rulebooks are in docs/rules/ (Basic Rules, Classes, Spellbook, Armory,
Bestiary). They are the single source of truth for every number.

## Stack (do not change)
- Angular + TypeScript, standalone components, Angular Router with role guards.
- State: signals and services. No NgRx.
- Firebase Auth, Cloud Firestore, Firebase Hosting. No Node backend.
- Angular CDK drag and drop for the initiative tracker.
- Tests with Angular's built-in test runner (ng test).

## Rules engine
- Save only the player's choices (race, birthsign, class, attributes,
  level, items, current resources). Never save worked-out numbers.
- Every rule is a pure TypeScript function in src/app/rules/, with no
  Angular imports, e.g. maxHealth, maxMagicka, fatigueBand, armorClass.
- Race and birthsign effects are data in public/data/. Birthsigns store a list of
  modifiers (the `Modifier` type); races.json keeps its own fields, and
  raceModifiers(race, sex) in src/app/rules/ converts a race into that same list
  (attribute bonuses for the sex, skill bonuses, magicka percent, and
  immunity/resistance/weakness modifiers). The rest of the rules engine only reads
  Modifier lists.
- The character sheet uses computed signals built from those functions.
- Every rule gets unit tests taken from examples in the rulebooks,
  e.g. High Elf + Mage birthsign: base magicka 20 becomes 60.
- Initiative is d20 + Agility modifier.

## Data
- Rules data: JSON in public/data/, loaded with HttpClient.
- User data (users, characters, campaigns, inventories, initiative):
  Firestore. Each user has a users/{uid} document with role 'player' or 'dm'.
- Inventory is the subcollection characters/{id}/inventory, one document per item,
  not a field on the character. This lets the campaign's DM add or remove items
  without write access to the character document; Firestore rules must allow that.
- Gold is a field on the character, not in the inventory: the player manages their
  own gold, and the DM tells them when to add or remove it. The DM does not write it.

## How to work with me
- Work in small steps. Explain the plan before large changes.
- Run ng test after changing anything in src/app/rules/.
- Keep loading, empty and error states, keyboard use and mobile layout in mind.
- I am a student: explain new Angular or Firebase concepts briefly as you use them.

## Current state

Angular 22, Firebase JS SDK 13. The UI is still the Angular CLI scaffold: `routes` is empty, `app.html` is a placeholder, and Firebase is not set up in `app.config.ts` yet.

Done so far:
- `src/app/models/`: one types file per data file, plus `character.model.ts` (the saved character, choices only), `inventory.model.ts` (inventory subcollection documents) and `modifier.model.ts` (the shared `Modifier` union). Import from the `models` barrel (`index.ts`). The types match the JSON exactly, so when the data's shape changes, update the types too.
- `src/app/services/rules-data.service.ts`: `load('races')` etc. fetches `/data/<file>.json` once and caches it (needs `provideHttpClient()`, which is in `app.config.ts`).
- `src/app/rules/` (each file has a spec; specs import the JSON from `public/data/` directly, which is fine because specs are not bundled):
  - `rolls.ts`: valid ranges and averages for health, Warwyrd and attribute rolls.
  - `race-modifiers.ts`: `raceModifiers(race, sex)`.
  - `attribute-modifier.ts`: `attributeModifier(score)`.
  - `fatigue.ts`: `maxFatigue` (minimum 1), `fatigueRegen` (0 when Overloaded, never below 0), `fatigueBand`, `fatigueBandModifier`.
  - `encumbrance.ts`: `carryingCapacity`, `encumbranceTier`.
  - `armor-class.ts`: `armorClass` (mixed-armor rules) plus `totalArmorPoints`, `armorBonus`, `hasHeavierPieces`, `paysHeavyArmorFatigue`. Takes attribute mods, not scores; pairs (pauldrons, gauntlets) are listed as two pieces.
- Rule decisions not spelled out in the books:
  - Percentage bands (fatigue, encumbrance) start just above the previous band, so 49.5% fatigue is Winded and 25.1% load is Burdened.
  - Only the racial armor bonus of the armor type that decides AC counts; the Unarmored bonus only when no armor is worn.
  - Heavy and Overloaded encumbrance give -1 to Agility in AC, applied before taking the lower mod for heavier pieces, and only once even when the Thief adds Agility twice.
  - Without a cuirass the heavier-pieces rule doesn't apply; on a type tie with equal mods, the higher racial bonus decides.
  - Shield AC adds whether or not armor is worn.

## Commands

- `npm start` (`ng serve`): dev server at http://localhost:4200 (development configuration by default)
- `npm run build` (`ng build`): production build to `dist/morrowind-campaign-manager/browser`
- `npm test` (`ng test`): runs Vitest in jsdom via `@angular/build:unit-test`
- Run a single spec file: `ng test --include src/app/app.spec.ts`
- Format: `npx prettier --write <files>` (100 chars, single quotes, Angular parser for `.html`; no linter is set up)
- Deploy: `ng build`, then `firebase deploy` (or `--only hosting` / `--only firestore:rules`)

## Architecture

- **Bootstrap.** `src/main.ts` bootstraps `App` with `appConfig` (`src/app/app.config.ts`). App-wide providers go there and routes go in `app.routes.ts`. Components use SCSS and the `app` selector prefix.
- **Environments.** `src/environments/environment.ts` holds the Firebase web config (`environment.firebase`). The development build swaps in `environment.development.ts` through `fileReplacements` in `angular.json`. Always import `environment.ts`, never the development file.
- **Rules data files.** `public/data/` is served at `/data/*.json`, not bundled: `rules`, `skills`, `races`, `birthsigns`, `classes`, `spells`, `weapons`, `armor`, `creatures`. Each is an object with a `source` field naming the rulebook it came from, plus domain collections (e.g. `classes.json` has `classes`, `casterTracks`, `shouts`; `creatures.json` has `creatures`, `npcTemplates`, `namedNpcs`). Don't import them into the bundle: `creatures.json` alone is about 440 KB, against a 500 kB initial-bundle warning budget.
- **Firestore.** `firestore.rules` currently denies all reads and writes, so every Firestore feature needs matching rules. The database location is `eur3`.
- **Hosting.** `firebase.json` serves the build output with a catch-all rewrite to `index.html` for client-side routing.

## Agent skills

`.claude/skills/` (mirrored in `.agents/skills/`, tracked by `skills-lock.json`) holds installed Firebase skills (Firestore, Auth, Hosting, security rules and others). Use them for Firebase work instead of relying on memory.
