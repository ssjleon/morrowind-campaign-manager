# Morrowind TTRPG Campaign Manager

College project: a campaign manager for my own Morrowind tabletop ruleset.
The rulebooks are in docs/rules/ (Basic Rules, Classes, Spellbook, Armory,
Bestiary). They are the single source of truth for every number.

## Stack (do not change)
- Angular + TypeScript, standalone components, Angular Router with auth and ownership guards.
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
  Firestore.
- Accounts: one account type, no stored role. users/{uid} is { displayName, createdAt },
  written at sign-up (email/password, or the first Google sign-in). A user is the DM of
  the campaigns they created (campaigns/{id}.dmId == uid) and a player through the
  characters they own (characters/{id}.ownerId == uid). The same user can be both.
  DM-only campaign pages will get a guard that compares campaign.dmId with the uid.
- Email verification: email/password accounts get a verification email at sign-up and
  must verify before creating or joining characters and campaigns (verifiedGuard in the
  app). Google accounts count as verified. **Every future Firestore rule that creates or
  writes characters, campaigns (and their subcollections, e.g. inventory and initiative)
  must require `request.auth.token.email_verified == true`.** The guard is only for the
  UI; the rules are what actually enforce it. users/{uid} is the exception: it is written
  at sign-up, before verification.
- Password reset never says whether an email has an account (decided on purpose). Email
  enumeration protection stays on in the Firebase console: Firebase only sends the email
  when the account exists and doesn't tell the app, so the page shows one neutral message.
- Inventory is the subcollection characters/{id}/inventory, one document per item,
  not a field on the character. This lets the campaign's DM add or remove items
  without write access to the character document; Firestore rules must allow that.
- Gold is a field on the character, not in the inventory: the player manages their
  own gold, and the DM tells them when to add or remove it. The DM does not write it.
- Deleting: a character is deleted together with its inventory subcollection (Firestore
  never deletes subcollections with their parent). Deleting the account deletes the
  user's characters (with inventories), then users/{uid}, then the Firebase Auth user, in
  that order (`pages/account/account-deletion.ts`). **When campaigns exist, account
  deletion must also cover the campaigns the user runs (and their subcollections), and
  anything else the user owns that gets added later.**
- Passwords: the policy is set in the Firebase console (Require enforcement: 8-4096
  characters, an uppercase letter, a lowercase letter and a number; special characters
  not required). The app reads it with `validatePassword` and only checks it on Create
  account; existing accounts with older passwords still sign in (no forced upgrade).

## How to work with me
- Work in small steps. Explain the plan before large changes.
- Run ng test after changing anything in src/app/rules/.
- Keep loading, empty and error states, keyboard use and mobile layout in mind.
- I am a student: explain new Angular or Firebase concepts briefly as you use them.

## Current state

Angular 22, Firebase JS SDK 13. Accounts (with the password policy checklist and account deletion), the home page, the dashboard (with the user's characters, which can be deleted), the look (with random background screenshots and the disclaimer footer) and character creation (with Firestore drafts) are done; the character sheet is a placeholder, and campaigns are placeholder pages.

Done so far:
- `src/app/models/`: one types file per data file, plus `character.model.ts` (the saved character, choices only), `inventory.model.ts` (inventory subcollection documents), `user.model.ts` (`UserProfile` for users/{uid}, `AppUser` for the signed-in user) and `modifier.model.ts` (the shared `Modifier` union). Import from the `models` barrel (`index.ts`). The types match the JSON exactly, so when the data's shape changes, update the types too.
  - `classes.json` has structured fields next to the rulebook text: `skillProficiencies` ({ fixed, choose, options }, skill ids), `magicSchools`, `savingThrows` (= favored attributes), `levelOneChoice` (Warrior/Archer `fightingStyle` with options, styles with an AC effect carry `acBonus`; Thief `expertise` count 2) and `unarmoredDefense` (Barbarian, Monk). `models/classes-data.spec.ts` checks them against the text; keep both in step.
  - `character.model.ts`: one document per character, `status: 'draft'` (`CharacterDraft` = `CreationChoices` + owner, everything may be missing, plus draft-only `currentStep`, `furthestStep`, `attributePool`, `warwyrdDice`) or `'active'` (`Character`). A draft's `birthsignRoll` is a `DraftRoll`: besides a valid roll it may be `{ method: 'manual', value: null | number }` while the player is still typing ("Enter my own roll" with nothing or e.g. 5 typed), so the option and the typed number survive a reload; `finishedWarwyrd()` (`logic/creation-data.ts`) turns it into a valid `Roll` or null, and only a valid one can finish. Rolled draft attributes carry `poolIndex` (each pooled score used once); it and the draft-only fields are dropped at finish. `resources: null` means "full" (a new character), so no worked-out number is stored. `CREATION_STEPS` lists the 7 steps.
- `src/app/services/rules-data.service.ts`: `load('races')` etc. fetches `/data/<file>.json` once and caches it (needs `provideHttpClient()`, which is in `app.config.ts`).
- `src/app/rules/` (each file has a spec; specs import the JSON from `public/data/` directly, which is fine because specs are not bundled):
  - `rolls.ts`: valid ranges and averages for health, Warwyrd and attribute rolls.
  - `race-modifiers.ts`: `raceModifiers(race, sex)`.
  - `attribute-modifier.ts`: `attributeModifier(score)`.
  - `fatigue.ts`: `maxFatigue` (minimum 1), `fatigueRegen` (0 when Overloaded, never below 0), `fatigueBand`, `fatigueBandModifier`.
  - `encumbrance.ts`: `carryingCapacity`, `encumbranceTier`.
  - `armor-class.ts`: `armorClass` (mixed-armor rules) plus `totalArmorPoints`, `armorBonus`, `hasHeavierPieces`, `paysHeavyArmorFatigue`. Takes attribute mods, not scores; pairs (pauldrons, gauntlets) are listed as two pieces. Optional class inputs: `unarmoredDefense` (adds its attribute mod with no armor; Monk only without a shield) and `fightingStyle` (Sword and Board +1 with a shield, Skirmisher +1 in light or no armor).
  - `final-attributes.ts`: `attributeBonus`, `finalAttribute(s)` (base + race/birthsign attribute modifiers + 1 per favored attribute, clamped 1-30).
  - `health.ts`: `startingHealth` (hit die max + End + Str mods, minimum 1). `magicka.ts`: `baseMagicka` (Int + Int mod, minimum 1), `magickaPercent`, `maxMagicka` (percentages summed, applied once, rounded down). `movement.ts`: `movement` (30 + 10 × Speed mod, minimum 5 ft). `proficiency.ts`: `proficiencyBonus(level)`.
  - `starting-spells.ts`: `startingSpells(cls, spells)`: the Spellbook's starting spells in the class's `magicSchools` (Mage 9, Sorcerer 6, Bard 2, others none).
  - `dice.ts`: `rollDie`, `rollAttributeSet` (4d6, `dropped` = index of the lowest), `attributeSetScore`, `rollAttributePool` (8 sets), `rollWarwyrd` (3d4), `warwyrdValue`. They take a `random` function; the app passes `DICE_RANDOM` (Math.random), tests a fixed sequence.
- Rule decisions not spelled out in the books:
  - Percentage bands (fatigue, encumbrance) start just above the previous band, so 49.5% fatigue is Winded and 25.1% load is Burdened.
  - Only the racial armor bonus of the armor type that decides AC counts; the Unarmored bonus only when no armor is worn.
  - Heavy and Overloaded encumbrance give -1 to Agility in AC, applied before taking the lower mod for heavier pieces, and only once even when the Thief adds Agility twice.
  - Without a cuirass the heavier-pieces rule doesn't apply; on a type tie with equal mods, the higher racial bonus decides.
  - Shield AC adds whether or not armor is worn.
  - Level 1 magicka is at least 1 (the book says "minimum 1" only for later levels); movement is at least 5 ft; level 1 health at least 1.
  - Thief Expertise goes to two of the character's skill proficiencies (fixed + chosen), not weapon skills.
- `src/app/core/` (accounts):
  - `firebase.ts`: the only place that starts Firebase (`firebaseApp()`, `firebaseAuth()`, async `firestore()`), created on first use.
  - `auth-backend.ts`: `AuthBackend`, a logic-free wrapper around the Firebase SDK calls. Tests replace it through DI, because the Angular test runner can't `vi.mock` modules. Put decisions in `AuthService`, not here. Besides sign-in/up it has `passwordPolicy()` (`validatePassword(auth, '')` → the console's `customStrengthOptions`) and, for account deletion, `providerIds()`, `authTime()`, `reauthenticateWithPassword`, `reauthenticateWithGoogle`, `deleteProfile(uid)` (dynamic Firestore import) and `deleteCurrentUser()`.
  - `password-policy.ts` (pure): `PasswordPolicy`, `FALLBACK_POLICY` (the console policy, used when it can't be read), `policyFromFirebase`, `checkPassword(password, policy)` (the checklist lines; same A-Z / a-z / 0-9 tests as Firebase, the max length only listed once exceeded), `missingRequirements`.
  - `notice.service.ts`: `NoticeService.show(text)` / `take()`, a one-off message for the next page (the home page shows it, e.g. "Your account was deleted.").
  - `auth.service.ts`: `user` signal (`undefined` while the session loads, `null` signed out, else `AppUser`), `ready()`, `signIn`, `signUp` (also sends the verification email), `signInWithGoogle`, `signOut`, `needsVerification`, `sendVerificationEmail` (60 s cooldown, `resendAvailableAt`), `refreshUser` (reloads the user and refreshes the ID token so rules see `email_verified`), `sendPasswordReset` (succeeds whether or not the email has an account), `clearUser()` (after the account is deleted), `passwordPolicy()` (falls back to `FALLBACK_POLICY`). Display names are trimmed to 60 characters (`cleanDisplayName`). `AppUser.emailVerified` is true for Google accounts.
  - `auth.guard.ts`: `authGuard` (signed-out users go to `/login?returnUrl=...`), `verifiedGuard` (unverified users go to `/verify-email?returnUrl=...`), `guestGuard` (for `/login`), `safeReturnUrl` (only in-app paths).
  - `auth-errors.ts`: `authErrorCode(error)` and `authErrorMessage(error)`. On Create account, the login page replaces the `auth/password-does-not-meet-requirements` message with what exactly is missing (after reading the policy again).
  - `unsaved-changes.guard.ts`: `unsavedChangesGuard` (`canDeactivate`) calls the page's `canLeave()` (`CanLeave` interface). It imports nothing heavy on purpose; the page asks the player.
- Routes (`app.routes.ts`, all lazy-loaded): `/` home, `/login` (sign in, create account with the live password checklist (submit disabled until it is all met), and the "Forgot password?" view), `/dashboard`, `/account` (`authGuard` only, so unverified accounts can delete themselves; plain, no background; "Account" link in the header), `/verify-email`, `/characters/new` and `/characters/:id/create` (character creation, background on, `unsavedChangesGuard`), `/characters/:id` (placeholder sheet, no background), and placeholders `/campaigns/new`, `/campaigns/join` (`pages/coming-soon`). Everything under `/characters` and `/campaigns` is behind `authGuard` + `verifiedGuard`. `withComponentInputBinding()` is on, so route params such as `:id` arrive as `input()`s. Pages live in `src/app/pages/`. The app shell shows a verification banner on every page except `/verify-email` for unverified users; it and the verify page share `<app-verify-email-actions>` (Resend with countdown, "I've verified").
- Characters in Firestore: `services/character-backend.ts` (`CharacterBackend`, logic-free like `AuthBackend`, replaced by fakes in tests): `newId`, `saveDraft` (whole document, stamps `updatedAt`), `saveNewCharacter` (stamps `createdAt` + `updatedAt`), `get`, `listMine(uid)` (`where ownerId == uid`, sorted in the app so no composite index), `deleteWithInventory(id)` (inventory items first, in batches of 450, then the character; safe to run again after a failure). Timestamps come back as `Date`. It imports Firestore statically, so only lazy pages may use it.
- Character creation (`pages/character-creation/`):
  - `draft-store.ts` (`DraftStore`, provided by the page): `choices` signal, `patch()`. Nothing is saved before the first Next; `start()` creates the draft, then every change is saved 1 s after the last one, one save at a time, always the latest state, failed saves retried after 2, 4, 8 ... 30 s. `saveState` drives "Saving…" / "Saved" / "Couldn't save, retrying". Offline, a Firestore write doesn't fail, it waits, so a save still running after 10 s also shows the retry message (the SDK resends it; the store doesn't). `load(id)` returns 'draft' | 'active' | 'missing' (permission-denied counts as missing). `finish()` blocks draft saves, then writes the active character.
  - `logic/` (pure, tested without Angular): `steps.ts` (`stepProblems` per step = the "what's missing" messages, `canVisit`, `withStep`), `attribute-pool.ts` (assign pooled / type / clear, `attributeProblems`), `invalidation.ts` (`applyChange`: a new class clears chosen skills, Fighting Style, Expertise; leaving The Warrior clears its roll; unticking a skill clears its Expertise; reroll clears rolled scores, keeps typed ones; returns the patch and what is `lost`), `summary.ts` (`summarize`: every number in the summary and the attributes table, via the rules functions), `finish.ts` (`buildCharacter`), `testing.ts` (spec-only fixtures).
  - `creation-actions.ts` (`CreationActions`, `DICE_RANDOM`): `change()` asks before applying a change that loses something. Steps live in `steps/` (one component each, shared `step.scss`); `restore-input.ts` puts a radio/checkbox back when the player cancels. Lists are native radio groups (arrow keys). Attributes: drag a pooled score onto a row (CDK drag and drop) or use the row's "From pool" select; the Score field types a manual score.
  - The URL switches from `/characters/new` to `/characters/:id/create` with `Location.replaceState` on the first Next (no navigation, so the page keeps its state). The page warns on `beforeunload` and through `canLeave()` (after giving a pending save 3 s).
  - The Warwyrd is rolled when The Warrior is picked; there is no reroll. "Use this roll" highlights the highest die and shows "Result: N". "Enter my own roll" shows "Your roll (1-4)" right under it, focused when picked (not when a draft loads); anything but a whole number 1-4 shows an inline error and a step problem, so Next stays disabled. The selected option comes straight from the saved `birthsignRoll` (no local state). "Reroll all" for attributes is offered only until the player has gone past that step.
  - Rolled attribute cards: the total, then "Dice:" with four chips inside the card (the dropped die dimmed with `$dropped-die-opacity` and a "dropped" caption, no strike-through), then "Unused" / the attribute. The screen-reader text comes from `poolSetLabel` ("Score 15: dice 6, 6, 3, dropped 2; unused"). Cards are at least 8.5rem wide (2 per row on phones). The assignment table's fields have hidden `<label>`s, a "Pick" empty option and a "3-18" placeholder, and brighter `$color-input-border` borders. The Score field (6.5rem, room for the browser's spin arrows) only takes 3-18: non-digit keys are blocked, and `classifyScoreText` refuses anything that can't become a score (the field goes back to its last text); a lone "1" is shown but not saved, and is cleared on blur.
  - The review note is the Basic Rules "Starting Gear" text; keep it in line with the book.
- `shared/confirm-dialog/`: `ConfirmService.ask({ title, message, items?, confirmLabel, cancelLabel?, requireText? })` → `Promise<boolean>`, a CDK `Dialog` (`alertdialog`, focus trapped, Escape cancels, Cancel focused first). `requireText: { label, value }` adds a field (focused first) and keeps Confirm disabled until the value is typed exactly (`matchesRequiredText`: trimmed, case-sensitive). Only lazy pages use it. Tests replace it through DI.
- Dashboard: "My characters" lists the user's characters (verified accounts only), most recently edited first; drafts show a Draft badge, the furthest step and the edit time, with Continue. Every character has Delete: a simple confirm for drafts, typing the name for finished characters; both delete the inventory too.
- Account page (`pages/account/`): the account's name, email and sign-in method, and "Delete my account" (what goes, "Type DELETE to confirm", a `.button-danger`). `AccountDeletion` (provided by the page, tested with fake backends) runs the deletion (see Data). If the sign-in is older than 5 minutes (`RECENT_SIGN_IN_MS`, from the ID token's `authTime`) it asks to sign in again before deleting anything; `auth/requires-recent-login` asks too. Email accounts confirm their password, Google accounts get the popup, then the whole (repeatable) flow runs again. Afterwards: `clearUser()`, a notice, and the home page.
- Look: `src/styles/` holds `_tokens.scss` (every colour, border, font and size), `_fonts.scss` (`@font-face`) and `_mixins.scss` (`bevel-border`, `panel-surface`, `button`, `tab-button`, `list-row`, `item-slot`, `focus-ring`). `src/app/shared/` has `<app-panel heading="...">` (title tab on the top border) and `<app-resource-bar kind="health|magicka|fatigue" [current] [max]>`. Global `.button`, `.button-primary`, `.button-danger`, form field (with `$color-placeholder` placeholders) and `.visually-hidden` styles are in `src/styles.scss`. Never hard-code colours in components; add a token.
- Background images: `core/background.service.ts` (`BackgroundService`) and `shared/background/` (`<app-background>`, the first element of the app shell). On every page load and every navigation to a page that opts in, it shows a random screenshot from `public/backgrounds/manifest.json`, never the same one twice in a row (the last id is kept in `sessionStorage`). Narrow screens (up to 1280px) get the 1280px WebP and wider ones the 1920px. The image is preloaded, then fades in over 400 ms (no fade with `prefers-reduced-motion`). Each image has its own dark overlay: `overlay` in the manifest is the alpha of `$color-page` (`$color-backdrop-rgb`) drawn over it, `$backdrop-overlay-bottom-extra` darker at the bottom. `npm run backgrounds` works it out as the lowest alpha that keeps `$color-text-muted` at 4.8:1 (AA's 4.5 plus a margin for brighter areas like the sky behind the home heading) against the image's 99.5th-percentile brightness, clamped to 0.3-0.75 (`MIN_OVERLAY` / `MAX_OVERLAY` in the script). So night shots get a light overlay and bright daytime shots a strong one. Don't hand-edit the overlays. Text placed straight on the image (not in a panel) also gets `$backdrop-text-shadow`. Tests swap `BACKGROUND_RANDOM` and `BACKGROUND_PRELOAD` through DI.
  - **Rule: backgrounds are opt-in per route with `data: { background: true }`, and off by default.** Only overview pages opt in (home, login, verify-email, dashboard, character creation, the coming-soon placeholders). The character sheet and every DM / campaign management page stay plain, now and in future. The service reads the deepest route's own `routeConfig.data`, so a child route doesn't inherit it from its parent.
  - Originals (1920x1080 PNG) live in `design/backgrounds/`. They're gitignored and never deployed. `npm run backgrounds` (`scripts/build-backgrounds.mjs`, sharp) rewrites `public/backgrounds/<id>-1280.webp` / `<id>-1920.webp` (quality 70) and the manifest (with each image's `overlay`), and prints the overlays. Commit the WebPs and the manifest.
- Illustrations: `src/app/shared/illustrations/` holds original SVGs drawn in code (`character.svg`, `campaign.svg`, `join.svg`; engraved-emblem style; no game assets or recognisable Morrowind designs), one component each in `illustrations.ts` with the SVG as its `templateUrl`, so it's inline and CSS can style it. The home-page action boxes show one at the top, flush with the box edges at 4:3 (`.action-illustration` in `home.scss`).
  - Colours only through the `ill-*` classes in `illustration.scss` (`ill-silhouette`, `ill-bronze`, `ill-line`, `ill-highlight`, `ill-stop-*` for gradient stops...), never hard-coded in the SVG.
  - `viewBox="0 0 400 300"`, `aria-hidden="true" focusable="false"` on the `<svg>`. Gradient/pattern ids need a per-file prefix (`ca-`, `pa-`, `ja-`), because several SVGs share one page.
  - Inside a link, `:host-context(a:hover / a:focus-visible)` brightens `.ill-line` and `.ill-highlight` (no transition with `prefers-reduced-motion`). Angular 22 renames CSS custom properties per component, so don't pass hover state into them through a CSS variable from the parent.
- Home title: `.hero h1` uses `$font-size-app-title` (about 12% above `$font-size-h1`) and `$font-weight-bold` (Almendra Bold).
- App icon: an original crescent, star and volcano emblem. The two masters are in `design/icon/`: `icon-small.svg` (32px grid, thick shapes only, for 16-48px) and `icon-large.svg` (detail, for 64px and up). They use the same `ill-*` classes as the illustrations.
  - `npm run icons` (`scripts/build-icons.mjs`, sharp) fills in the colours from `_tokens.scss` and writes to `public/`: `favicon.svg` (small), `favicon.ico` (16/32/48 PNG entries, written by the script itself), `apple-touch-icon.png` (180, solid `$color-page` background), `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (emblem in the 80% safe zone) and `manifest.webmanifest` (name, short_name "MW Campaigns", theme/background colour = `$color-page`).
  - Never edit the generated files; change a master and re-run. `index.html` links the icons and the manifest.
  - The header shows `favicon.svg` before the app name inside the home link (`alt=""`, `$brand-icon-size` = 1.5em, one line of the title), centred beside the name even when it wraps.
- Footer: the app shell's `.site-footer` shows the fan-project / trademark disclaimer on every page. It sits in the normal flow (never fixed), so it can't cover content. Keep the wording when editing.
- Fonts are self-hosted in `public/fonts/` (Almendra headings, EB Garamond body, both OFL). To swap the heading font, put the file in `public/fonts/` and change `$heading-font-file` / `$heading-font-file-bold` in `_tokens.scss`.
- The Email/Password and Google sign-in providers must be enabled in the Firebase console (Authentication > Sign-in method).

## Commands

- `npm start` (`ng serve`): dev server at http://localhost:4200 (development configuration by default)
- `npm run build` (`ng build`): production build to `dist/morrowind-campaign-manager/browser`
- `npm run backgrounds`: converts `design/backgrounds/*.png` to WebP in `public/backgrounds/` and rewrites the manifest
- `npm run icons`: regenerates the favicon, app icons and web app manifest in `public/` from `design/icon/`
- `npm test` (`ng test`): runs Vitest in jsdom via `@angular/build:unit-test`
- Run a single spec file: `ng test --include src/app/app.spec.ts`
- Format: `npx prettier --write <files>` (100 chars, single quotes, Angular parser for `.html`; no linter is set up). Pass only the files you changed: older files aren't Prettier-formatted.
- Deploy: `ng build`, then `firebase deploy` (or `--only hosting` / `--only firestore:rules`)

## Architecture

- **Bootstrap.** `src/main.ts` bootstraps `App` with `appConfig` (`src/app/app.config.ts`). App-wide providers go there and routes go in `app.routes.ts`. `App` is the shell (background layer, header with account links, `<main>` with the router outlet, footer). Components use SCSS and the `app` selector prefix; `src/styles` is on the SCSS include path, so components write `@use 'tokens' as *;` and `@use 'mixins' as *;`.
- **Bundle size.** The initial bundle is about 433 kB against the 500 kB warning budget. Pages are lazy-loaded, and Firestore is loaded with dynamic `import()` (see `firebase.ts`, `AuthBackend.saveProfile`), never imported statically from code in the initial bundle (`core/`, `app.ts`). Lazy pages may import it statically.
  - Watch out: the builder puts library code that lazy pages share with the first download into the first download. A module file the initial code already uses comes in whole: `rxResource` (same file as `toSignal`) and `DatePipe` (with all of `@angular/common`'s pipes) each added kB, so lazy pages use `resource()` + `firstValueFrom` and `Intl.DateTimeFormat` instead. Some rxjs operators used by the CDK also landed there (about 24 kB, accepted). After adding a library to a lazy page, compare the `main` size from `ng build`.
- **Environments.** `src/environments/environment.ts` holds the Firebase web config (`environment.firebaseConfig`). The development build swaps in `environment.development.ts` through `fileReplacements` in `angular.json`. Always import `environment.ts`, never the development file.
- **Rules data files.** `public/data/` is served at `/data/*.json`, not bundled: `rules`, `skills`, `races`, `birthsigns`, `classes`, `spells`, `weapons`, `armor`, `creatures`. Each is an object with a `source` field naming the rulebook it came from, plus domain collections (e.g. `classes.json` has `classes`, `casterTracks`, `shouts`; `creatures.json` has `creatures`, `npcTemplates`, `namedNpcs`). Don't import them into the bundle: `creatures.json` alone is about 440 KB, against a 500 kB initial-bundle warning budget.
- **Firestore.** `firestore.rules` (with an "Assumed Data Model" header; keep it in step with the models) allows only a user's own users/{uid} (create with exactly `displayName` (1-60 chars) and `createdAt == request.time`; update only `displayName`) and the owner's own characters/{id} (verified email; read covers the `ownerId == uid` list query; create only as a draft with `ownerId == uid`; `ownerId` never changes; draft → draft, draft → active (`createdAt == request.time`) and active → active (`createdAt` unchanged), never back to draft; strict field lists per status, `updatedAt == request.time` on every write, `campaignId == null` until joining campaigns is built), the owner's delete of their users/{uid} and characters, and read + delete of characters/{id}/inventory items for the character's owner (checked with `get()` on the parent, which is why inventory is deleted before the character; item writes and the DM's access come with the inventory feature). It denies everything else, so every new Firestore feature needs matching rules. Draft rules are deliberately looser than the app (e.g. a draft may hold a typed score, or a manual Warwyrd of `null` or 5, that the app still flags; the active rule keeps 1-4): a draft rule stricter than the UI would make autosave fail forever. Lists can only be size-checked in rules. Check with `firebase deploy --only firestore:rules --dry-run` before deploying. Rules for characters and campaigns must also require `request.auth.token.email_verified == true` (see Data). The database location is `eur3`.
- **Hosting.** `firebase.json` serves the build output with a catch-all rewrite to `index.html` for client-side routing.

## Agent skills

`.claude/skills/` (mirrored in `.agents/skills/`, tracked by `skills-lock.json`) holds installed Firebase skills (Firestore, Auth, Hosting, security rules and others). Use them for Firebase work instead of relying on memory.
