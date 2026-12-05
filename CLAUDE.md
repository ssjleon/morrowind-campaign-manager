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
- Race and birthsign effects are data (lists of modifiers) in public/data/.
- The character sheet uses computed signals built from those functions.
- Every rule gets unit tests taken from examples in the rulebooks,
  e.g. High Elf + Mage birthsign: base magicka 20 becomes 60.
- Initiative is d20 + Agility modifier.

## Data
- Rules data: JSON in public/data/, loaded with HttpClient.
- User data (users, characters, campaigns, inventories, initiative):
  Firestore. Each user has a users/{uid} document with role 'player' or 'dm'.

## How to work with me
- Work in small steps. Explain the plan before large changes.
- Run ng test after changing anything in src/app/rules/.
- Keep loading, empty and error states, keyboard use and mobile layout in mind.
- I am a student: explain new Angular or Firebase concepts briefly as you use them.

## Current state

Angular 22, Firebase JS SDK 13. The app is still the Angular CLI scaffold: `routes` is empty, `app.html` is a placeholder, and neither Firebase nor `provideHttpClient()` is set up in `app.config.ts` yet. `src/app/rules/` does not exist yet.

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
