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

## How to work with me
- Work in small steps. Explain the plan before large changes.
- Run ng test after changing anything in src/app/rules/.
- Keep loading, empty and error states, keyboard use and mobile layout in mind.
- I am a student: explain new Angular or Firebase concepts briefly as you use them.

## Current state

Angular 22, Firebase JS SDK 13. Accounts, the home page, the dashboard (empty states only), the look (with random background screenshots and the disclaimer footer) are done; character creation and campaigns are placeholder pages.

Done so far:
- `src/app/models/`: one types file per data file, plus `character.model.ts` (the saved character, choices only), `inventory.model.ts` (inventory subcollection documents), `user.model.ts` (`UserProfile` for users/{uid}, `AppUser` for the signed-in user) and `modifier.model.ts` (the shared `Modifier` union). Import from the `models` barrel (`index.ts`). The types match the JSON exactly, so when the data's shape changes, update the types too.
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
- `src/app/core/` (accounts):
  - `firebase.ts`: the only place that starts Firebase (`firebaseApp()`, `firebaseAuth()`, async `firestore()`), created on first use.
  - `auth-backend.ts`: `AuthBackend`, a logic-free wrapper around the Firebase SDK calls. Tests replace it through DI, because the Angular test runner can't `vi.mock` modules. Put decisions in `AuthService`, not here.
  - `auth.service.ts`: `user` signal (`undefined` while the session loads, `null` signed out, else `AppUser`), `ready()`, `signIn`, `signUp` (also sends the verification email), `signInWithGoogle`, `signOut`, `needsVerification`, `sendVerificationEmail` (60 s cooldown, `resendAvailableAt`), `refreshUser` (reloads the user and refreshes the ID token so rules see `email_verified`), `sendPasswordReset` (succeeds whether or not the email has an account). Display names are trimmed to 60 characters (`cleanDisplayName`). `AppUser.emailVerified` is true for Google accounts.
  - `auth.guard.ts`: `authGuard` (signed-out users go to `/login?returnUrl=...`), `verifiedGuard` (unverified users go to `/verify-email?returnUrl=...`), `guestGuard` (for `/login`), `safeReturnUrl` (only in-app paths).
  - `auth-errors.ts`: `authErrorMessage(error)` for the login form.
- Routes (`app.routes.ts`, all lazy-loaded): `/` home, `/login` (sign in, create account, and the "Forgot password?" view), `/dashboard`, `/verify-email`, and placeholders `/characters/new`, `/campaigns/new`, `/campaigns/join` (`pages/coming-soon`, behind `authGuard` + `verifiedGuard`). Pages live in `src/app/pages/`. The app shell shows a verification banner on every page except `/verify-email` for unverified users; it and the verify page share `<app-verify-email-actions>` (Resend with countdown, "I've verified").
- Look: `src/styles/` holds `_tokens.scss` (every colour, border, font and size), `_fonts.scss` (`@font-face`) and `_mixins.scss` (`bevel-border`, `panel-surface`, `button`, `tab-button`, `list-row`, `item-slot`, `focus-ring`). `src/app/shared/` has `<app-panel heading="...">` (title tab on the top border) and `<app-resource-bar kind="health|magicka|fatigue" [current] [max]>`. Global `.button`, `.button-primary`, form field and `.visually-hidden` styles are in `src/styles.scss`. Never hard-code colours in components; add a token.
- Background images: `core/background.service.ts` (`BackgroundService`) and `shared/background/` (`<app-background>`, the first element of the app shell). On every page load and every navigation to a page that opts in, it shows a random screenshot from `public/backgrounds/manifest.json`, never the same one twice in a row (the last id is kept in `sessionStorage`). Narrow screens (up to 1280px) get the 1280px WebP and wider ones the 1920px. The image is preloaded, then fades in over 400 ms (no fade with `prefers-reduced-motion`). Each image has its own dark overlay: `overlay` in the manifest is the alpha of `$color-page` (`$color-backdrop-rgb`) drawn over it, `$backdrop-overlay-bottom-extra` darker at the bottom. `npm run backgrounds` works it out as the lowest alpha that keeps `$color-text-muted` at 4.8:1 (AA's 4.5 plus a margin for brighter areas like the sky behind the home heading) against the image's 99.5th-percentile brightness, clamped to 0.3-0.75 (`MIN_OVERLAY` / `MAX_OVERLAY` in the script). So night shots get a light overlay and bright daytime shots a strong one. Don't hand-edit the overlays. Text placed straight on the image (not in a panel) also gets `$backdrop-text-shadow`. Tests swap `BACKGROUND_RANDOM` and `BACKGROUND_PRELOAD` through DI.
  - **Rule: backgrounds are opt-in per route with `data: { background: true }`, and off by default.** Only overview pages opt in (home, login, verify-email, dashboard, the coming-soon placeholders). The character sheet and every DM / campaign management page stay plain, now and in future. The service reads the deepest route's own `routeConfig.data`, so a child route doesn't inherit it from its parent.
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
- **Bundle size.** The initial bundle is about 403 kB against the 500 kB warning budget. Pages are lazy-loaded, and Firestore is loaded with dynamic `import()` (see `firebase.ts`, `AuthBackend.saveProfile`), never imported statically from code in the initial bundle (`core/`, `app.ts`). Lazy pages may import it statically.
- **Environments.** `src/environments/environment.ts` holds the Firebase web config (`environment.firebaseConfig`). The development build swaps in `environment.development.ts` through `fileReplacements` in `angular.json`. Always import `environment.ts`, never the development file.
- **Rules data files.** `public/data/` is served at `/data/*.json`, not bundled: `rules`, `skills`, `races`, `birthsigns`, `classes`, `spells`, `weapons`, `armor`, `creatures`. Each is an object with a `source` field naming the rulebook it came from, plus domain collections (e.g. `classes.json` has `classes`, `casterTracks`, `shouts`; `creatures.json` has `creatures`, `npcTemplates`, `namedNpcs`). Don't import them into the bundle: `creatures.json` alone is about 440 KB, against a 500 kB initial-bundle warning budget.
- **Firestore.** `firestore.rules` allows only a user's own users/{uid} (create with exactly `displayName` (1-60 chars) and `createdAt == request.time`; update only `displayName`) and denies everything else, so every new Firestore feature needs matching rules. Rules for characters and campaigns must also require `request.auth.token.email_verified == true` (see Data). The database location is `eur3`.
- **Hosting.** `firebase.json` serves the build output with a catch-all rewrite to `index.html` for client-side routing.

## Agent skills

`.claude/skills/` (mirrored in `.agents/skills/`, tracked by `skills-lock.json`) holds installed Firebase skills (Firestore, Auth, Hosting, security rules and others). Use them for Firebase work instead of relying on memory.
