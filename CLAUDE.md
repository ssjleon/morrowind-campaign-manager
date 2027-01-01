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
  e.g. High Elf + Mage birthsign: base magicka 20 becomes 40.
- Initiative is d20 + Agility modifier.
- **The app never tracks rounds or turns (permanent design decision).** Players and the DM
  track them at the table. Durations, cooldowns and "once per turn" limits are shown as text
  ("lasts 10 rounds") and never counted, expired or enforced; the player ends things with
  Wipe, End or "Voice ready", or a rest does. Don't add round counters or timed expiry.
- **Initiative is the turn order only (permanent)**: the encounter's combatants in order. No
  current-turn marker or highlight, no round counter, no "next turn" button, anywhere (DM
  screen, sheet drawer). Players add themselves by rolling on their sheet; the DM adds
  Bestiary enemies, types players' numbers, edits, reorders by drag and drop (or Move up /
  Move down) and sorts by number (see Data, Campaigns, part 3).

## Data
- Rules data: JSON in public/data/, loaded with HttpClient.
- User data (users, characters, campaigns, inventories, initiative):
  Firestore.
- Accounts: one account type, no stored role. users/{uid} is { displayName, createdAt },
  written at sign-up (email/password, or the first Google sign-in). A user is the DM of
  the campaigns they created (campaigns/{id}.dmId == uid) and a player through the
  characters they own (characters/{id}.ownerId == uid). The same user can be both.
  DM-only campaign pages use `dmGuard` (`core/dm.guard.ts`), which compares campaign.dmId with
  the uid (it loads the campaign backend with a dynamic `import()`, so Firestore stays out of
  the first download).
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
  not a field on the character. Only the owner writes it, except for the last step of a trade
  (Campaigns, Trades between players); the campaign's DM reads it and offers items the player
  accepts (Campaigns, part 6).
- Gold is a field on the character, not in the inventory: the player manages their
  own gold, and the DM tells them when to add or remove it. The DM does not write it.
- Campaigns (part 1: creating, joining, the DM's page; `models/campaign.model.ts`,
  `services/campaign-backend.ts`, pure logic in `src/app/campaigns/`):
  - `campaigns/{id}`: `{ dmId, dmName, name (1-60), description (<= 1000), startingLevel 1-20,
    maxPlayers 1-12, tableRules (<= 5000), joinCode, members: { [playerUid]: { characterId,
    playerName } }, status: 'active' | 'deleting', createdAt, updatedAt }`. **One character per
    player per campaign (decided)**: members are keyed by the player's uid, which is how the
    rules let members read the campaign (`uid in members`). The player count is
    `members.size()`, never above `maxPlayers`.
  - `joinCodes/{CODE}`: the preview a player sees before joining (`JoinPreview`: the settings,
    dmId, dmName, campaignId, playerCount). Codes are 6 characters from
    `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no 0/O, 1/I/L; `campaigns/join-code.ts`). Any verified
    user who knows the code may get it, nobody may list them. **It always equals the campaign**:
    the rules compare every field both ways, so every campaign write while active rewrites it
    (`previewOf` in `campaigns/join.ts`). "New code" deletes the old document in the same batch,
    so old codes and links stop working at once.
  - `joinRequests/{characterId}` (`JoinRequest`, one per character): the player creates it
    'pending' (the rules check the character is theirs, active and not in a campaign, the summary
    `{ name, raceId, sex, classId, level }` equals the character, the code is the campaign's
    current one, the campaign isn't full or theirs, and they have no character in it yet; the app
    says that last one (`ALREADY_PLAYING`) before Send request, from the player's own characters, and `/join` then offers no new character). The DM
    answers 'accepted' / 'declined', and writes 'removed' / 'closed' (campaign deleted) notices.
    Only the owner deletes it: Cancel request, or **the player's own app confirms an answer**
    (`CampaignMembership` on the sheet: shows it, writes the 'campaign' journal line and deletes
    the document in one batch), because only the owner writes the character's journal.
  - `characters/{id}.campaignId`: only the DM sets it (accepting: in one batch with the request
    marked accepted, the member added and the preview's count) or clears it (removing, with the
    member taken out and a notice); the owner may only clear it, and only when the same batch
    takes them out of members (leaving). The DM reads the characters in their campaign
    (`members[ownerId].characterId == id`, `isPartyDm`), with the same check on their `inventory`
    and `log` subcollections (read only; the DM never writes them; see part 2 below).
    `/characters/:id` shows "Another player's character" to anyone but the owner (`SheetStore`
    status 'notYours').
  - **Part 2: the DM sees the party.**
    - `CampaignBackend.watch` only reports writes the server confirmed (`hasPendingWrites`): the DM
      may read a new member's character only once the accept has landed. `PartyWatch` also retries a
      refused read (1, 2, 4, 8 s) before the card says it can't be read.
    - Party cards on the campaign page (`pages/campaign/party-watch.ts` `PartyWatch`, provided by
      the page; `party-card-model.ts` `partyCard()`, `party-card.ts` `<app-party-card>`): each
      member's character document and inventory are watched live (`CharacterBackend.watch`,
      `watchInventory`; started and stopped as members come and go), and every number comes from
      the sheet's own `deriveSheet` (inputs built with `logic/sheet-data.ts`: `loadSheetData`,
      `playStateOf`, `sheetCatalog`, `needsFullCatalog`, shared with `SheetStore`; items.json loads
      when an inventory needs it). A card: portrait, name, level, race, class (+ specialty) in the
      class colour, the player, Health / Magicka / Fatigue bars (+N temporary), AC, the passives
      and the badge strip (`parts/badge-strip.ts` fed by `logic/affliction-badges.ts`
      `afflictionBadges()`, the same as the sheet's `AfflictionStrip`, automatic conditions too).
      At 0 Health the death saves (pips), Dying / Stable / Dead and the massive-damage note come
      first and the bars are dimmed. The name is a stretched link over the whole card to the
      read-only sheet; Remove stays a separate button under it. Grid: 1 column on phones, 2 from
      `$breakpoint-tablet`, 3 from `$breakpoint-desktop`; the Party panel is full width above the
      page's two columns.
    - Read-only sheet: `/campaigns/:campaignId/party/:id` loads the same `CharacterSheetPage`
      (`campaignId` input; `dmGuard` reads `:campaignId`), a full-screen work page without a
      background (in `WORK_PAGES`). `SheetStore.load(id, campaignId)` (DM mode): `readOnly` is true,
      the campaign and the character are watched live, and the sheet shows only while the user is
      the campaign's DM and the character is an active member of it (`members[ownerId].characterId
      == id`, `campaignId` matches); otherwise, also later (removed, left, campaign deleted, a
      permission error), every listener closes and the status is 'notYours' ("isn't in your
      campaign", Back to the campaign). The banner (`.viewing`, `store.viewing()`): "Viewing <name>
      (played by <player>) — read-only" with a link back. **Every write path refuses with
      `READ_ONLY_PROBLEM`** (`apply`, `setNotes`, `writeLog`, `setEquipped`, `commitInventory`,
      `changeLevel`, `longRestCharges`, the autosaver's save, the journal's `append`),
      `CampaignMembership` starts no watchers (confirming an answer would write), `SheetUi` and the
      dice roller open nothing. In the UI every control that changes the character is removed
      (`store.readOnly()` in each part; `RollButton` shows a roll's bonus as text and an action not
      at all); tabs, folds, info tips, disclosures, filters, paging and the drawers still work, the
      notes are a `readonly` textarea, the death save boxes `disabled`, inventory rows say
      "Equipped". **A new sheet control that writes must be hidden in read-only too**:
      `character-sheet-read-only.spec.ts` walks every tab (and opens Armory rows and Adjust) and
      fails on any enabled control that isn't a tab, disclosure, info tip, filter or paging, and
      clicks everything to check nothing is written; its control test proves the check finds the
      player's own actions.
  - Deleting a campaign (`deleteCampaign`, repeatable): status 'deleting' + its code gone, pending
    requests 'closed', the encounter, prepared encounters, offers and party Journal deleted, each
    member released with a 'closed' notice, then the campaign. Nothing
    about the characters is deleted. Deleting a character first leaves its campaign and deletes
    its request; deleting the account deletes the user's characters, then the campaigns they run.
  - The character's own journal stays at `characters/{id}/log` while in a campaign
    (`logCollectionPath`); the party Journal is separate (part 6, half B).
  - The DM page's header links to the DM screen ("Run session") and the party Journal; the DM screen is also linked from the dashboard's "Campaigns I run".
  - **Part 3: the DM screen and initiative** (`models/initiative.model.ts`,
    `services/initiative-backend.ts` `InitiativeBackend`, pure logic in
    `campaigns/initiative-order.ts`, `campaigns/encounter-actions.ts`, `campaigns/bestiary.ts`,
    `rules/creature-initiative.ts`). The app only keeps the ORDER, never rounds or turns.
    - `campaigns/{id}/encounter/current` (`{ startedAt, updatedAt, lastEnemyNo }`): exists while
      an encounter runs; one fixed id, so one at a time. `lastEnemyNo` is the highest enemy
      number ever used in the encounter (0 at Start; missing on older documents = 0): the batch
      that adds enemies raises it (DM only, never lower), and **enemy numbers are never reused**
      (add 3, remove "Enemy 3", add 1 → "Enemy 4"; `nextEnemyNo(list, lastEnemyNo)`). The rules
      check a new enemy's `enemyNo` is above the counter before the batch and at most the one
      after it. The DM creates it (Start encounter) and deletes it
      (End encounter: asks first; the encounter document goes first so players can't add
      themselves, then every entry and enemy detail, `endEncounter`, repeatable; Start clears
      leftovers too).
    - `campaigns/{id}/initiative/{entryId}` (the public order, read by the DM and members):
      character entries `{ kind: 'character', characterId (== doc id), ownerId, name, value,
      order, dmSet, updatedAt }`, enemy entries `{ kind: 'enemy', name (null while hidden),
      enemyNo, value, order, updatedAt }`. `value` int -20..99. The list sorts by `order` (a
      number), never by `value`, so drags stick: a new or changed number goes after every entry
      with the same or a higher number (ties keep their order), drags take the midpoint between
      the neighbours, and the DM's write renumbers everyone (steps of 1024) when a gap gets below
      1e-6 (`placeAt`); "Sort by initiative" is a stable sort by number.
    - `campaigns/{id}/enemies/{entryId}` (DM only, read and write): `{ name, baseName, sourceKey,
      initiativeMod, advantage, updatedAt }`. **A hidden enemy's real name and creature are only
      here, so players can't read them at all**; players see "Enemy" (the only enemy) or "Enemy
      <enemyNo>" (`publicName`; enemyNo is fixed when added), and never stats. The per-enemy "Shown to players" switch
      (Reveal) copies the real name into the public entry (the rules check it equals the details'
      name) or sets it back to null. Renaming a revealed enemy changes both.
    - Enemies come from all of creatures.json (creatures, every NPC template rank (named by the
      rank, e.g. "Bandit chief"), named NPCs; `bestiaryEntries`, `searchBestiary`), loaded only
      when the Add enemies panel opens. The app rolls each one's initiative: d20 + Agility mod
      (`rollCreatureInitiative`), with advantage when a trait says "advantage on initiative"
      (Feral Instinct). Several of the same are numbered "Cliff Racer 1", "Cliff Racer 2"...,
      continuing after the highest number already there; a lone unnumbered one becomes "... 1"
      (`numberEnemies`). Re-roll and Edit (number, name) move the entry to its number's place.
    - Characters: the player's own roll (the sheet), or the DM types a party member's number in
      "Not rolled yet" (`notRolled`). **`dmSet`**: true when the DM typed or edited a character's
      number (drags and sorting leave it); then the player can't replace or remove it (the rules
      refuse; the sheet says "The DM has set your initiative"), except in the leave-campaign
      batch. The DM clears it by removing the entry.
    - Rules: members and the DM read entries and the encounter; non-members nothing. The DM
      writes any entry (characters only for members) while the campaign is active, adds only
      while an encounter runs, deletes anything. A player creates/updates only
      `initiative/<members[uid].characterId>` while an encounter runs, `kind: 'character'`,
      their uid, the character's own name, `dmSet: false`, never over a dmSet entry; deletes it
      unless dmSet. Known limit: a player's own value and order come from their client (the roll
      is in their journal; the DM can edit or drag). Character document rules are unchanged.
    - Cleanup: leaving (`CampaignBackend.leave` reads the entry first: the rules refuse deleting
      a missing one for players) and removing (`removeMember`) delete the character's entry in
      the same batch; deleting a character leaves first; `deleteCampaign` deletes the encounter,
      the order and the enemy details before the campaign (and so does account deletion).
    - The sheet (`session-channels.ts`): `SessionChannelsFactory.open` gives a character in a
      campaign `CampaignInitiative` (`NoInitiative` outside one; `SheetStore.setCampaign`
      reopens it on joining or leaving). Rolling Initiative works as before (mode choice, own
      dice, Second Breath / Living Legend, the journal line); while an encounter runs the result
      offers "Add to initiative (17)" (`playerAddPlan`): already in, it says "You're already in
      the order at 12." and offers "Replace 12 with 17"; set by the DM, refused. Adding writes a
      journal line. The Initiative drawer shows the order live (numbers, public names, "(you)",
      "set by the DM"), and Leave. The DM's read-only party sheet shows the same order through
      `ReadOnlyInitiative` (writes refuse with `READ_ONLY_PROBLEM`, no Leave).
    - The DM screen (`/campaigns/:id/run`, `pages/campaign-run/`, `dmGuard`, a full-screen work
      page without a background, in `WORK_PAGES`): `EncounterStore` (provided by the page; the
      campaign, encounter, order and enemy details live; one action at a time, failures say why;
      moves show at once) with `OrderPanel` (CDK drag by the handle, Move up / Move down, a live
      status "Kagouti moved to 2nd", Edit, Re-roll, the Reveal switch, Remove, Sort by
      initiative), `NotRolledPanel` and `AddEnemies` (search, kind, 25 shown, how many 1-20),
      plus the part 2 party cards (`PartyWatch`, `<app-party-card>`). Layout: phones stacked
      (order, Not rolled yet, Add enemies, party); tablets the party as a sideways-scrolling strip
      above the order; desktops the party in a sticky right sidebar. Stat blocks, Health and rolls: see part 5.
  - **Part 4: prepared encounters** (`models/prepared-encounter.model.ts`,
    `services/prepared-backend.ts` `PreparedBackend` (logic-free; `PreparedPlace` =
    `{ campaignId } | { uid }`), pure logic in `campaigns/prepared-encounters.ts`, the load in
    `campaigns/load-prepared.ts` `runLoad`, shared UI in `src/app/encounters/`). The DM prepares
    encounters in advance and loads one at the table. **DM only: players never read a prepared
    encounter, its notes or its enemies.**
    - Shape (`PreparedEncounter`, the same in both places): `{ name (1-60), notes (<= 5000),
      enemies: PreparedEnemy[] (<= 50), createdAt, updatedAt }`, `PreparedEnemy = { sourceKey
      (Bestiary key), baseName (the Bestiary name when saved, for summaries without
      creatures.json), color (the `BestiaryColor` key when saved, likewise; null = unknown),
      name (custom, or null = the usual numbering), shown (default false) }`. **Older
      encounters have no `color`**: `PreparedBackend` reads it as null (neutral), copies keep
      what they have, and the editor's Save fills missing ones from the Bestiary (`withColors`),
      so they get colours from their next save; the rules accept the key missing, null or one of
      the 17 keys (`isBestiaryColor`), no migration. The lists (DM screen, `/encounters`) show
      the summary through `<app-enemy-summary>` (`encounters/enemy-summary.ts`, `summaryParts`,
      each "3 Cliff Racer" in its colour; the mixin is included only there).
      **A flat list on purpose**: the rules can only size-check lists, so the 50 limit is
      enforced there; the editor groups it into rows by `sourceKey` (`toRows` / `fromRows`; at
      most 20 rows, 1-20 per row, app-checked by `preparedProblems`). A custom name equal to the
      Bestiary name counts as none. **No initiative numbers are stored**: every load rolls them.
    - `campaigns/{id}/prepared/{eid}`: the campaign's list (the DM reads and deletes; writes
      while the campaign is active). `users/{uid}/encounters/{eid}`: the DM's library (the owner
      only). Copies (Copy to campaign, Save to library, From library…, Duplicate "<name>
      (copy)") are new documents (`copyOf`), so editing one never changes the other.
    - `campaigns/{id}/encounterDm/current` (`LoadedEncounters { loaded: { preparedId, name }[]
      (<= 10), updatedAt }`): DM only, which prepared encounters were loaded into the running
      one (not on `encounter/current`, which members read). Written in the load's enemies batch,
      deleted with the order (`clearOrder`: End, Start, deleting the campaign). The DM screen
      shows each one's name and its **live** notes from the prepared document ("deleted since"
      when it is gone).
    - Loading (`EncounterStore.load`, `runLoad`) uses only the existing initiative writes:
      `loadSteps(running, choice)`: nothing running → Start, then the enemies; running → the DM
      picks (`ConfirmService.choose`) **Replace** (End's cleanup, Start, the enemies), **Add as
      reinforcements** (the enemies only), or Cancel. Start and the enemies are two writes (the
      rules check the encounter exists before the batch); if the second fails the error says an
      empty encounter was started (Load → Add fills it). Enemies come from `addEnemySpawns`
      (`encounter-actions.ts`; `addEnemies` is now its wrapper): rolled d20 + Agility mod,
      custom names kept, unnamed ones numbered by `spawnNames` / `numberEnemies` (custom-named
      ones of the same kind count, so 3 Bandits with the first named "Bandit Leader" load as
      "Bandit Leader", "Bandit 1", "Bandit 2"), enemy numbers after `lastEnemyNo` (never
      reused), shown ones with their real name public, placed by their numbers; changes aimed at
      a new enemy are folded into it. A Bestiary key that no longer exists refuses the load
      (`resolveEnemies`). Loading never writes the prepared encounter.
    - UI: the DM screen's "Prepared encounters" panel (`pages/campaign-run/prepared-panel.ts`:
      Load, Edit, Duplicate, More → Save to library / Delete (asks); New encounter, From
      library… (`PickDialogService`)), under the "No encounter" note, or after Add enemies (full
      width) while one runs, plus "Loaded encounter (only you see this)" above the order. The
      library page `/encounters` (`pages/encounter-library/`, a normal page with a background,
      "Encounter library" link under the dashboard's Campaigns I run): New, Edit, Duplicate, Copy
      to campaign… (active campaigns the user runs), Delete. Both use `PreparedList`
      (`encounters/prepared-list.ts`, provided by the page) and the editor
      `PreparedDialogService` (`encounters/prepared-dialog.ts`: full screen on phones; name,
      notes, rows with How many, per enemy a custom name (placeholder = the name it gets) and
      "Shown to players", the `BestiaryPicker`; Cancel asks only when something changed). The
      Bestiary search is `encounters/bestiary-picker.ts` (also in Add enemies) and the list is
      loaded once by `BestiaryService` (`encounters/bestiary.service.ts`).
  - **Part 5: the Bestiary in play** (enemies you fight on the DM screen; pure logic in
    `rules/enemy-health.ts`, `rules/stat-block-rolls.ts`, `campaigns/enemy-actions.ts`,
    `campaigns/enemy-rolls.ts`, `campaigns/stat-block.ts`; UI in `encounters/` and
    `pages/campaign-run/`). Still no rounds or turns: durations are text.
    - Colours (Bestiary PDF, the stat-block headings): creatures by family, NPCs by class (the
      Classes colours). Tokens `$color-bestiary-<key>` (the book's, reference only) and
      `-text` (on screen: 4.8:1 on `$color-panel`, 4.5:1 raised; `shared/bestiary-color.spec.ts`),
      the `$bestiary-colors` map (class keys map to `$color-class-*-text`), the `bestiary-color`
      mixin and `bestiaryColorClass()` (`bestiary-<key>`); `expansion-color` for the TRIBUNAL
      (gold) / BLOODMOON (blue) tags. Keys: beasts, goblins, undead, daedra, constructs (data
      family "Dwemer"), sixth-house (also the Dreamer), common ("no class", Yagrum Bagarn),
      divine (Vivec, Dagoth Ur), then the class ids. Only names, headings, borders and bars; a
      component uses the mixin **once** on the coloured element and takes borders from
      `currentColor` (each include is ~1 kB of CSS, the 4 kB style budget). **A hidden enemy
      shows no colour to players** (`color` null on the public entry, the rules check it).
    - Search (`BestiaryPicker`, `filterBestiary`, `bestiaryOptions`): text + Kind, Group (the
      book's 13 chapters), Type (the book's creature types; NPC classes), Level from/to, Game;
      only options that exist under the other choices. Rows: name and type line in colour, group,
      tag, Level · AC · Health · Init, and a separate "Stat block" button (read only).
    - Stat blocks: `statBlockOf(data, key)` → `EnemyBlock` (creatures, template ranks with the
      ranks table, named NPCs; passive Perception 10 + listed bonus or Luck mod),
      `<app-stat-block>` laid out like the book. `StatBlockDialogService` (read only: picker,
      prepared editor rows) and `EnemyDialogService` (live, from the enemy's name in the order:
      Health, Damage / Heal, conditions, roll buttons, the last roll) share `sidePanelConfig`:
      full screen on phones, a right-side panel (36rem) from `$breakpoint-tablet`.
    - Health (`campaigns/{id}/enemies/{eid}` gains `health`, `maxHealth` (the Bestiary's, never
      changed), `state` 'alive' | 'unconscious' | 'dead' (`health == 0` ⇔ not alive),
      `conditions` (<= 12 `{ id, source, duration }`, never Collapsed); the public entry gains
      `bar` (`ceil(health × 100 / max)`, so 0 only at 0), `state`, `conditions` ([] while hidden)
      and `color` (null while hidden); nothing else, so the real Health never reaches players.
      The rules mirror the entry against `getAfter` of the details. **Older enemies have none of
      the fields: read as full Bestiary Health, alive (`enemyHealthOf`), no migration**; the first
      change writes them all.) Players' drawer: `<app-enemy-bar>` (#EE0000, `$color-enemy-health`,
      no numbers; `aria-label` "Health: Badly hurt", `healthWords` bands 100 / 75 / 50 / 25),
      the Dead / Unconscious mark; colour and conditions only when revealed.
    - Damage / Heal (`<app-enemy-health-form>` in the order row and the panel, around the shared `<app-health-form>`): amount, damage
      type (or Untyped), "Not a normal weapon" when a defense says "from normal weapons" (book p.
      6: silver-grade or better, bound, enchanted, spells bypass). `enemyDefenses(block)` parses
      the stat block's immunities / resistances / weaknesses into `Defense[]` and **`damageTaken`
      / `netDefense` do the maths, as for characters** (never a second rule). At 0 the DM picks
      Remove / Keep as dead / Keep as unconscious (`ConfirmService.choose`; Cancel deals nothing);
      healing above 0 clears the mark. Conditions (`<app-enemy-conditions>`): the Basic Rules list
      without Collapsed; immune ones refused with the reason (`conditionProblem`).
    - **Every enemy change is a Firestore transaction** (`InitiativeBackend.changeEnemy(campaignId,
      id, compute)`: reads details + entry, `compute` = a pure builder from `enemy-actions.ts`
      (`damageUpdate`, `healUpdate`, `addConditionUpdate`, `removeConditionUpdate`,
      `revealUpdate`) on the fresh values, writes both or deletes both), so two clicks or two DM
      tabs add up. The store previews from the screen to ask the 0-Health question; if the fresh
      result needs an answer that wasn't asked, it refuses ("Health changed meanwhile",
      `EnemyRefusedError`) and writes nothing. Transactions need a connection (no offline queue).
    - Rolls (`EnemyRoller`, provided by the page): stat block buttons (attacks and spells "Roll to
      hit", damage (dice doubled on a critical), other dice, checks, saves (the listed bonus or the
      mod), skills) use the book's numbers (`parseRollText`), ask Normal / Advantage /
      Disadvantage through the sheet's `RollModeDialogService` (**it stayed in
      `pages/character-sheet/parts/`**; the DM page imports it from there), pre-selected from the
      enemy's own conditions, trait "advantage on ..." sentences as hints; can't-act conditions
      refuse, Str/Agi saves auto-fail. Nothing is applied to characters: the DM tells the player.
      Each result goes to `encounterDm/current.rolls` (<= 30 `DmRoll { title 1-80, text 1-300, at
      ms }`, newest first, `addRoll` transaction; the load writes `encounterDm` with `merge`, so
      rolls survive loading; deleted with the order) and the "Recent rolls (only you see this)"
      panel under the order.
    - **NPC races** (Bestiary p. 91-92; `campaigns/npc-race.ts`, `rules/stat-block-text.ts` (also used by
      `creatureBlock`), `encounters/race-select.ts` `<app-race-select>`): a race and sex for the "any
      race" templates, in Add enemies, each row of the prepared encounter editor, and the search's stat
      block (only a preview there). Creatures and named NPCs have no select.
      - The choice is only in the Bestiary key: `npc:guard:1:orc:female` (`splitRaceKey`,
        `withRaceKey`). No race = "Any race" = the template as printed. An unknown race or sex = not in
        the Bestiary. So `sourceKey` carries it everywhere and the Firestore rules know nothing about it.
      - **Look a key up with `BestiaryService.entry(key)` / `block(key)`** (the pure `BestiaryBook`), never
        in `entries()`: the list has only the templates without a race.
      - `racedBlock()` builds the whole block, texts too, so what is shown and what is rolled agree.
        Printed to-hit, damage, DCs, saves, listed skills and AC move by the change in the attribute mod
        plus the racial bonus (School Focus, styles and shields stay in). Health, magicka and fatigue
        are worked out again; magicka is level × (Int + Int mod, at least 1), then the race's
        percentage. A text it can't read throws; `npc-race.spec.ts` builds every rank × race × sex.
      - Decided: movement is 30 + 10 × Speed mod once a race is chosen (Monks + 10 ft); racial skill
        bonuses only go to the skills the block lists. races.json wins over the Bestiary's race table,
        which leaves out some traits (Breton and Redguard resistances, skill bonuses).
      - Bite and Claws are attacks that roll. Racial save advantages are hints on the saves only.
      - Names: "Orc Guard 1"; male and female share one numbering (`numberingKey`). Custom names win.
        More than 20 of the same race and sex over several rows is refused.
    - **Magicka and fatigue** (`rules/creature-pools.ts`, `rules/stat-block-costs.ts`,
      `encounters/pools-form.ts`; Bestiary p. 6): every enemy, NPC and player's creature. Only what was
      spent is stored, `magickaSpent?` / `fatigueSpent?` on `enemies/{eid}` (or on the `CreatureEffect`);
      missing = full, no migration, and the maximum is always the stat block's (race included). No
      magicka = fatigue only; "unlimited" (Vivec, Dagoth Ur) is shown, never tracked.
      - Spend / Restore, "Regain N" (1 + Endurance mod, minimum 1, by hand) and a button at every printed
        cost (`costsOf`: "Spend 7 magicka"). **Rolling never pays.** More than is left is refused and
        nothing changes. Cost buttons are also refused when it can't act; Block while Weary too. Block
        with Conditioned is "Free (Conditioned)", no button. No button for discounts or changed costs of
        general actions ("Sprinting costs you 1 fatigue"). `stat-block-costs.spec.ts` pins every cost
        and every other sentence about magicka or fatigue, so a new text needs a line there.
      - **The printed bonuses don't include the fatigue band**: `d20Plan` adds it as its own part to hits,
        checks, saves and skills (not damage, DCs, Passive Perception or initiative).
      - 0 fatigue = Collapsed (and prone): worked out (`withCollapsed`), never in the conditions list.
        **Players learn only that**: `collapsed?: boolean` on the public entry, also while hidden, never a
        number or a band. Dead and Unconscious win. Only magicka and fatigue changes write it. Known
        limit: the rules only check that some fatigue was spent, not that it is exactly 0.
      - `EncounterStore.changePools` (the same transaction as damage) shows the **transaction's own
        result** at once, next to the controls and in the row (`poolResult`, `savedPools`), until the
        listener has a newer version: a silent connection (Known limit, below) would make the DM pay
        twice. The enemy's buttons stay disabled until the write has really finished, also after the 15 s
        message.
    - Rules headroom (measured 2027-01-01 with a padded copy of the rules against the emulator, every
      field changed at once; before -> after magicka and fatigue): enemy update with 12 conditions,
      revealed: details 61 -> **54 (the lowest)**, entry 65 -> 62; hidden 62 -> 55 and 72 -> 70; adding 20
      enemies at once: entry 61 -> 59, details 73 -> 67. Character levels unchanged.
      `firestore-tests/enemies.test.ts`.
  - **Part 6, half A: items from the DM** (`models/offer.model.ts`, `models/custom-item.model.ts`,
    `services/offer-backend.ts` `OfferBackend`, `services/custom-item-backend.ts`
    `CustomItemBackend`, pure logic in `campaigns/offers.ts`, `campaigns/loot.ts`,
    `rules/custom-items.ts`, UI in `src/app/items/`). **The DM never writes a character or an
    inventory**: they offer, and nothing enters the inventory until the player accepts. Gold isn't
    part of it.
    - `campaigns/{id}/offers/{offerId}` (`Offer`): `{ characterId, ownerId, characterName, item:
      { catalogId, name, custom: CustomItem | null }, quantity 1-999, message (<= 500), status:
      'pending' | 'accepted' | 'declined' | 'withdrawn' | 'cancelled', noted, quiet?,
      createdAt, updatedAt }`. The DM reads all, players only their own (`ownerId == uid`, also in lists).
    - Accepting is one transaction: the offer pending -> accepted, `inventory/{offerId}` created
      (**the same id, so an offer can only be received once**) and the Journal line. A second tab
      gets `'alreadyAnswered'`. `noted` is the last status the player's app wrote to the
      character's Journal (only the owner writes it), so new and withdrawn offers are logged once
      (`CharacterOffers`, provided by the sheet page).
    - Things that stack are one offer with a quantity, **thrown weapons too (`stackable`; they
      have no durability)**; the rest one offer per piece, at most 10 at once (`newOffers`).
    - Leaving, being removed and deleting the character set pending offers to 'cancelled' in the
      same batch; received items stay. `deleteCampaign` deletes the offers.
    - **Custom items**: `users/{uid}/customItems/{id}` `{ item: CustomItem, createdAt, updatedAt }`,
      the DM's library (page `/items`, `pages/item-library/`, usable in every campaign they run).
      `CustomItem` = category + shared fields (name, description, weight, price, enchantment) +
      `stats` by category. **null = "none"; never fill in a value the source item lacks**
      (`fromCatalogEntry`, "Start from an Armory item"; a spec runs it over the whole catalog).
      The offer and the inventory document hold a **full copy**, so library edits never change a
      received item.
    - On the sheet: `InventoryItem.custom` (the copy, never changed; `catalogId: 'custom-item'`)
      and `from` (the document it was split off, when the player enchants it or fills one soul gem
      of a stack). `customItemEntry` turns the copy into a normal `CatalogEntry` under
      `custom:<docId>` (`withCustomEntries`), so `deriveSheet` and every action work unchanged.
      Read an item through `entryOf()`, never `catalog.get(catalogId)`.
    - Enchantments: one or two Spellbook spells (as players make them), or an Armory item's,
      unchanged. **No other effect types**: anything else goes in the description. Weapons have no
      damage type field (the books give none). A poison's DC follows its quality.
    - Category "Quest & other items" (`other`): the tick "Quest item: can't be sold or damaged,
      asks before dropping" is on by default, off when the form opens from loot; without it the
      item sells like any other. `text` is readable on the sheet (Read).
    - "Give item" (campaign page, DM screen party cards) opens `GiveDialogService` (Armory, My
      items, New custom item). "Give loot" (an enemy's row and stat block, dead ones too) opens
      `LootDialogService`: the Bestiary's loot line split by `readLoot`; **only an exact Armory
      name (or armor set name) matches, never a guess**; the rest offers the custom form or the
      Armory search with the name filled in; gold and unclear text stay text. `<app-offers-panel>`
      (both pages) shows the states, Withdraw and Clear answered. The player's "Offers" button is
      in the sheet header, and in the phones' pinned bar.
    - **View-only Armory** (`items/armory-view.ts` `<app-armory-view>`, for looking things up): the
      page `/armory` (linked from the dashboard's Campaigns I run and the campaign page) and the DM
      screen's "Armory" button (`ArmoryDialogService`, over the running session). Data from
      `ItemDataService`; no character, gold or action buttons, nothing written. It shows every
      ingredient effect, so never link it from the site header or a player page (any verified user
      who types the address can open it).
    - Shared: `<app-armory-browser>` (the Armory's search and list; the sheet's tab wraps it),
      `<app-item-details>`, `<app-spell-scale>` (also in the Enchant dialog).
    - Rules: an inventory **create** with `custom` needs the pending offer with the same id
      accepted in the same write with the same copy and quantity (`isAcceptedCustom`), or `from`
      with the source shrinking and an enchantment or a soul (`isSplitCustom`). Updates never
      touch `custom`. A custom item's `stats` are checked by the app only. **The character
      document's update rule got no new checks and must not.** Known limit: one item split twice
      in one batch isn't noticed (the app never does it).
    - Headroom (measured 2026-12-22, comparisons `request.auth.uid == request.auth.uid` that still
      fit): level 1 -> 20 in a campaign 27, **20 -> 1 in a campaign 9 (the tightest write; the
      same before part 6, and after half B)**; offer create 62, accept 90 (offer) / 70 (item) / 82
      (event), enchanting a custom item 36; Journal: writing or editing 90, joined 86, left 90, level
      86, encounter started / ended 90, a defeat 82 (event) / 66 (details) / 64 (entry, 12
      conditions).
  - **Part 6, half B: the party Journal** (`models/journal.model.ts`, `services/journal-backend.ts`
    `JournalBackend` + `postEvent`, pure logic in `campaigns/journal.ts`, page
    `pages/campaign-journal/`). One per campaign, shared by the DM and the members, on
    `/campaigns/:id/journal` (linked from the campaign page, the DM screen and, for the owner, the
    sheet header as "Party Journal"). Each character's own Journal is unchanged.
    - `campaigns/{id}/journal/{entryId}`. Written: `{ type: 'written', secret, authorId, authorName,
      characterId, title (<= 100, '' = none), text (1-10000), createdAt, updatedAt }`. Event:
      `{ type: 'event', secret: false, event, characterId, characterName, data, createdAt }`:
      **facts are stored, `eventText()` words them**.
    - **"Only me"** (`secret`, DM only): players' queries always carry `where('secret', '==', false)`,
      and the rules refuse any other query and answer a hidden entry exactly like a missing one, so
      never add `resource == null` to that read rule. "Show to the party" changes only `secret`
      (the entry keeps its date and isn't marked edited).
    - Authors edit and delete their own while in the campaign; the DM deletes anything, edits only
      their own. The rules check the signature (the character's name, or 'DM'). Entries of people
      who left stay, with their name.
    - Events, each posted once: `joined` / `removed` (the DM's accept / remove batch), `left` (the
      leave batch), `item` (the accept transaction, id `item-<offerId>`), `encounterStarted` /
      `encounterEnded` (that write; `endEncounter` is a transaction, so a second End posts nothing),
      `defeated` (`changeEnemy` / `remove`, id `defeated-<entryId>`; Dead, or removed at 0 Health;
      Unconscious doesn't count), `level` (id `level-<characterId>-<level>`), `trade` (the last
      step of a trade, id `trade~<pair>~<key>`: who, never what). Never posted: declined offers,
      levelling down, prepared encounter names, DM notes, closing a campaign.
      **Nobody edits an event** (a fixed id posted again is an update, refused).
    - **`level` is its own write after the level is saved** (`SheetStore.postLevel`): nobody waits
      for it and a failure only goes to the console. It must never join the level batch or the
      character's rules. Known limit: the rules only check it is the character's current level.
    - **Hidden enemies**: `defeatedEvent` uses only the public entry, and the rules require `data`
      to equal its `name` (null while hidden) and `enemyNo`: "Enemy 3 was defeated."
    - **Quiet offers**: `Offer.quiet` ("Don't announce this in the party Journal", off by default;
      missing on older offers = announced): accepting posts nothing and the rules refuse the event;
      the character's own Journal still logs it.
    - Loading: live, newest first, `JOURNAL_PAGE` (20) at a time ("Load older" raises the limit),
      filter All / Written / Events. **The queries need the composite indexes in
      `firestore.indexes.json`; the emulator doesn't check them**, so a new query means: deploy the
      indexes, wait until `firebase firestore:indexes --pretty` says READY, then hosting. Only this
      page reads the Journal: its errors never touch the sheet or the DM screen.
    - **Player rolls (DM only)**: a second tab on that page (`player-rolls.ts` `<app-player-rolls>`,
      `?view=rolls`, linked from the DM screen): every current member's own Journal
      (`characters/{id}/log`) in one live list, newest first, by character, "Everything" (the
      default) or "Rolls only", 20 at a time. `PartyLog` (`services/party-log.ts`) only reads;
      nothing is copied. One listener per member asks for one more than the limit and `mergeLogs`
      (`campaigns/player-rolls.ts`) merges them, so paging skips nothing. A character that can't be
      read is named, the rest still show. Players get no tabs and start no listeners.
      - "Rolls only" is `ROLL_KINDS` ('roll', 'initiative') and needs the `log` index (kind,
        createdAt). **Whatever rolls a check must log its outcome with `checkLine()`
        (`models/log.model.ts`, kind 'roll')**, not as 'item' or 'power', or the DM misses it:
        enchanting, recharging, brewing, repairing, locks and traps, scrolls and Relentless Fury do. Older entries
        keep their kind. Dice inside a power's own line and rests show only under Everything.
  - **Trades between players** (`models/trade.model.ts`, `services/trade-backend.ts` `TradeBackend`,
    pure logic in `campaigns/trades.ts`, `pages/character-sheet/character-trades.ts`
    `CharacterTrades`, `parts/trade-dialog.ts`). Campaign button on the sheet → Trade. A offers
    items; B declines, accepts them as a gift, or adds items in return, which A then confirms or
    declines. Either can cancel before that. No gold. Nobody sees another inventory, only the trade.
    - `campaigns/{id}/trades/{uidA_uidB}` (sorted uids: **one open trade per pair**; a closed one is
      replaced by the next, with a new random `key`): `{ key, players, from, to: { uid, characterId,
      name }, gives, returns: { itemId, item }[], givesText, returnsText, status: 'offered' |
      'countered' | 'completed' | 'declined' | 'cancelled', closedBy, createdAt, updatedAt }`. `item`
      is the stored inventory document without `TRADE_OWN_FIELDS`. The two players and the DM read it.
    - **The last answer is one transaction** (`complete`): trade 'completed', each original replaced
      by a marker `{ tradedTo, tradedAt }`, each item created for its new owner
      (`trade~<pair>~<key>~<a|b>~<slot>`), a line in both Journals (`trade~<pair>~<key>`) and the
      party event 'trade' ("A and B completed a trade.", never the items). The rules open the other
      player's inventory and log only for the write that completes the trade, and each part requires
      the others (`isTradeCompleted`, `isReceivedItem`, `isTradedAway`, `isTradeLine`), so parts can't
      be left out or changed. Every item must still equal the offered copy, or nothing moves.
    - Markers have no `catalogId`, so `toInventoryItem` skips them everywhere. They prove the item
      existed and is gone (with one document read), and stay until the character is deleted.
    - **`TRADE_ITEMS_MAX` is 3 inventory documents per side**: the rules may read 20 documents per
      transaction, and 3 + 3 reads 16 (4 + 2 per item). Pieces got at different times are separate
      documents, so a row made of more than 3 piles can't go in one trade.
    - Part of a stack is split in the offer's own write: the old document is deleted and two new ones
      take its place (one random id + `-1` / `-2`), so a stale write can't bring pieces back. Partly
      used, charged or player-enchanted stacks go whole (`canSplit`).
    - Refused with the reason (`tradeProblem`): equipped, set aside by a bound spell, poison-coated,
      Scroll Hoard scrolls, already in another open trade. Quest and broken items may go.
    - **Deleting an inventory document that isn't there (or is a marker) is refused**, except while
      the character is 'deleting' (so a deletion can be retried). Such a write shows "This item is no
      longer in your inventory" (`ItemGoneError`).
    - Leaving, being removed and deleting the character cancel open trades in the same batch
      (`cancelTrades`); `deleteCampaign` deletes them.
    - `CampaignMember.characterName` is stored on accept; members from before show by player name.
    - After 15 s or a lost connection the dialog says the trade went through whole or not at all; the
      live list shows which. Pressing again is safe (a landed trade answers 'done').
    - **Rules: a ternary's condition must never depend on `get()` / `getAfter()`** (the emulator
      crashes and later tests time out): use `||` / `&&`.
    - Known limits: a modified app could word its own items wrongly in the Journal text; the items
      shown are always the real ones.
    - Headroom (measured 2026-12-25, 3 + 3 of the largest custom items): new trade 49, adding items
      54, split 61, completed 70, received 89, marker 90, event 88, Journal line 95; levels in a
      campaign unchanged (1 -> 20: 27, 20 -> 1: 9).
- Deleting: a character is deleted together with its inventory and log subcollections
  (Firestore never deletes subcollections with their parent). The log is append-only, so
  an active character is first marked `status: 'deleting'` (one way; the rules then allow
  deleting its log entries), then inventory, log and the document go. Deleting the account
  deletes the user's characters (with inventories and logs), then the campaigns they run (with
  their prepared encounters), then their encounter library (`users/{uid}/encounters`), their custom items
  (`users/{uid}/customItems`), then
  users/{uid}, then the Firebase Auth user, in that order (`pages/account/account-deletion.ts`). **Account deletion must also cover the campaigns' future
  subcollections (log, initiative) and anything else the user owns that gets added later.**
- Spells are stored as `knownSpells: { spellId, source: 'starting' | 'bought' | 'added', pricePaid? }[]`
  (`pricePaid` only on bought spells; Firestore has no undefined, so it's left out otherwise).
  Players learn spells on the Spellbook page (`/spellbook?character=:id`): Buy (the spell's
  price comes off their gold) or Add (free: a gift, a quest, a scroll learned), both checked
  with `canLearn()`, written as one batch (known spells, gold, a 'spell' log entry).
  **Decided on purpose: there is no spell shop and no DM switch.** Every spell is always
  available to buy or add; when players may do it is a per-table rule the DM enforces at
  the table, and the journal shows the DM every spell learned.
- Levelling (Basic Rules, Levelling up; Classes): milestones, decided by the DM at the table.
  **The app never gates it**: the "Level" button next to the name on the sheet moves the
  character to any level 1-20 at any time, and every change goes to the Journal ('level'
  entries) so the DM sees it. Everything gained from level 2 up is saved in
  `levelHistory` ("2" ... "<level>" -> `LevelEntry { health: Roll, asi, subclassId, tale,
  choices }`) and **everything level-dependent is derived from it** (`levelState()` in
  `rules/levels.ts`): subclass, tales, ASIs, health rolls, expertise, Learned schools, School
  Focus, devoted schools, Spell Mastery, shouts, features, caster track limits, canLearn. So
  levelling down really removes things. Removed levels go to `rememberedLevels` and pre-fill
  the pages when the character levels up through them again (then they leave it). The old
  fields `subclassId`, `bardTales`, `attributeScoreImprovements` and `healthRolls` are gone
  (`normalizeCharacter` drops them, the first level write deletes them).
- Enchanted items and charge: an enchantment with a charge and a cost per use is measured in
  **charge**: `InventoryItem.charge` is the current charge (`null` = full), uses left =
  floor(charge ÷ cost), full uses = floor(full charge ÷ cost). Each use spends the cost; a
  long rest adds 1 use's worth (2 if proficient in Enchant), a soul gem recharge adds the
  soul's value, never above full. Items with directly given uses (no charge) keep the
  `usesSpent` counter. Older documents counted charged items in `usesSpent`: `currentCharge()`
  reads them as full − usesSpent × cost, and every charge write also sets `usesSpent: 0`.
- Player-made enchanted items and scrolls (Armory, Enchanting): "Enchant…" on a filled soul
  gem opens a step-by-step dialog (item, kind, spells, strength and duration, name,
  preview), then the Enchant check, then one batch: the made item is a **new inventory
  document** with the base `catalogId` plus `customName` (1-40 chars) and
  `customEnchantment` ({ kind: 'strikes' | 'used' | 'constant' | 'scroll', spells (1-2:
  spellId, magnitude, duration), fullCharge, costPerUse, saveDC, spellAttack }, never changed
  afterwards); the source item comes off its row (ammunition: as many pieces as uses; one
  Blank Parchment for a scroll), the gem is used up (Azura's Star emptied) and the log line
  written. A failure breaks the gem only. `withCustomEntries` adds one catalog entry per
  made item (`custom:<docId>`, the base item under the custom name) and `entryOf()` picks
  it, so the rest of the sheet treats it like any enchanted item. Blank Parchment is a 5
  gold `tool` (`toolType: 'parchment'`) that holds a spell of any level.
  - **Scaling (Armory, Enchanting): an effect may be scaled DOWN from the spell, never above
    it.** Dice: fewer dice and/or a smaller die (d12 → d10 → d8 → d6 → d4);
    fixed amounts (Feather 20, +2 AC) from 1 up; durations (fixed rounds or rolled dice) the
    same way; Constant has no duration. Cost per use = ceil(magicka × 3 × (chosen average ÷
    spell's average) × (chosen duration ÷ full duration)), minimum 1; a share is the
    average roll for dice, chosen ÷ full for numbers. Two spells: costs added.
- Alchemy (Armory, "Alchemy"): which ingredient effects a character knows is training
  (anyone the first; proficient in Alchemy 2 at levels 1-8, 3 at 9-12, all at 13+) plus
  `learnedIngredientEffects` on the character (ingredient id -> learned effect indices, from
  eating or brewing; only the learned part is saved). Unknown effects show as "???" everywhere
  (Armory, inventory, brew dialog); `CatalogEntry.ingredientEffects` holds the real list, so
  never show it as it is. Eat is a bonus action (first effect at Bargain strength, learned).
  Brewing needs a Mortar and Pestle and 2-4 different ingredients; one of each is lost whatever
  happens. Every effect shared by two ingredients goes in; none shared fails **without a roll**.
  The brewed potion is a new inventory document: `catalogId: 'brewed-potion'`, `customName`
  (suggested "Standard Restore Health", the player can Rename it later), and `brew`
  (`BrewedPotion { quality, poison, effects: PotionEffect[] }`, never changed). Its numbers are
  stored because they come from a roll and the apparatus owned at the time. Brewing is one batch:
  ingredients, potion, learned effects, log.
- Weapon poisons (Armory, "Poisons"): `weaponPoisons` on the character (weapon inventory id ->
  `WeaponPoison { name, effects, dc }`). Apply on a poison (every effect harmful: bought Burden/
  Paralyze/Silence/Poison or a harmful brew) coats an equipped melee weapon (not Marksman, not
  ammunition): an action, a bonus action with Poisoner (Assassin 1), which also adds Prof to the
  DC (by quality: Bargain 10 ... Exclusive 14). One per weapon; coating again asks first. It ends
  on the next damage roll after a hit (the target's Endurance save and the effects are in the
  breakdown), on Wipe, or when the weapon is unequipped (same batch). The
  badge says "lasts 10 rounds"; the player wipes it when they have passed.
  - Bought poison-damage poisons: items.json has Bargain ... Exclusive Poison (`<quality>-poison`,
    effect "Poison", 1d6 ... 5d6 from the brewed-only "Poison, Damage Health" row, DC 10 ... 14,
    5/15/35/80/175 gold, no `durationRounds`: instant). `PoisonItem.durationRounds` is optional
    for them. On a hit with a coating that deals damage (Poison, Damage Health or Drain Health with
    dice, `poisonDamage()` in `rules/poisons.ts`; a Calcinator brew's "3d6 + 2" too), the weapon
    damage result offers "Roll poison damage: 3d6 (only if the save fails)", never doubled on a
    critical.
- Searching ingredients by effect (Armory, the Inventory's Ingredients tab, the Brew dialog):
  `<app-effect-search>` (`parts/effect-search.ts`: text field, `<datalist>` suggestions, the note
  "Only effects you know are searched"). **Only effects the character knows match, and only they
  are suggested** (`hasKnownEffect`, `effectSuggestions` on `knownEffects()` lists, via
  `SheetStore.knownEffectsOf(entry)`), so a search never reveals a "???". In the Armory it is a
  separate signal (not in `CatalogFilters`; with an effect typed only ingredients show); in the
  Inventory `InventoryFilters.effect` narrows ingredient rows only (shown on the Ingredients tab, or
  while set); in the Brew dialog it filters the list (picked ones stay) and highlights the picked
  ingredients that have it ("Picked with ...").
- The journal (formerly "Combat log"): the header button and drawer say "Journal" because it
  records everything the character does. Only the visible text changed: the Firestore paths
  (`characters/{id}/log`), `LogKind`s, the `CombatLog` interface and the
  drawer id `log` stay.
- Used enchantments roll themselves: "Use charge" on an equipped item with a Used enchantment
  spends the use, then rolls its dice that need no hit (healing, a save's damage; titled
  "<item> effect") and offers "Roll to hit" with the item's fixed spell attack (no fatigue, like
  scrolls), whose damage follows a hit (doubled on a critical); the save DC shows only when the
  text has a save (`usedOf` in `rules/overcharge.ts`). The player still applies the result.
- Strikes enchantments spend themselves: "Roll damage" on an equipped weapon with a Strikes
  enchantment (or with enchanted arrows/bolts picked in the attack's Ammunition select) spends
  one use (ammunition: the piece that hit) in one batch with the log line, and rolls the strike's dice
  with the weapon's (both doubled on a critical). Bought items' dice are `enchantment.strikeDamage`
  in items.json (generated once from the text and checked by hand; `[]` when nothing is rolled);
  custom ones come from the bound spells (`strikeDamageOf`). No use left: the weapon hits normally.
- Class features (feature engine): every class feature, specialty feature, Bard tale, racial
  trait and birthsign feature has an `id` (the name as a slug) and an `effect: FeatureEffect`
  (`models/feature-effect.model.ts`) in classes.json / races.json / birthsigns.json: `kind`
  ('passive' | 'power' | 'toggle' | 'reaction' | 'inPlay'), `modifiers` (a `FeatureModifier`
  union with an optional `when`: 'wearingArmor', 'noArmor', 'heavyArmor', 'shield',
  'dualWielding', 'conscious', `toggle:<id>`...), `uses` ({ count: number | 'prof' |
  { attribute, min } | { byLevel }, reset 'short' | 'long' }), `action`, `cost` (fatigue,
  magicka), `result` (`FeatureResult`s: heal, restore, tempHealth, amount, addCondition,
  freeCast, spellAttack, meditation, dc...), `onEnd`, `trigger` (reactions), `reason`
  (in-play), `duration`. Later features change earlier ones with `uses` / `reset` / `dice` /
  `featureCost` modifiers (Archmage: Spell Weaving 2). `models/feature-effects-data.spec.ts`
  checks every feature has a valid kind and the data its kind needs, ids, references to other
  features / spells / spell groups, and that race and birthsign powers count as their text says.
  - Keys (powerUses and activeFeatures): `feature:<id>` (class, specialty, tale; Spell Mastery
    keeps `feature:spell-mastery`), `race:<Name>`, `birthsign:<Name>` (the old keys).
  - Toggles that are on: `activeFeatures` on the play state (key -> the option picked when turned
    on, e.g. Seven Graces' attribute, or ''), at most 20; a long rest ends them all. Their
    modifiers apply while on and they show in Fortify & toggles with End (the badge
    says "lasts 6 rounds"; the player presses End when it is over). Costs and a use are paid when turned on.
  - Temporary Health: `tempHealth` on the play state (int 0-1000; not in `resources`, which is
    null when full). It doesn't stack (keep the higher), damage takes it first, a long rest
    clears it.
  - `automated(effect)` (`rules/features.ts`) says whether the sheet carries out everything a
    feature does yet; the rest still count uses and log "Apply its effect by hand". Each batch of
    class work turns more of them on (batch 1: the engine, the Mage family, races, birthsigns;
    batch 2: Warrior, Knight, Crusader, Blademaster, fighting styles, damage options, off-hand,
    exertions, save and check follow-ups; batch 3: Thief, Acrobat, Rogue, Assassin, Agent,
    Nightblade; batch 4: Barbarian, Berserker, Ironclad, Tongue, Monk, Drunken Fist, Psijic,
    Clawdancer, Graybeard, unarmed strikes, shouts, initiative triggers; batch 5: Sorcerer,
    Spellsword, Necromancer, Enchanter, Bard and tales, Archer, Witchhunter, Scout). Every
    feature is automated now except the in-play ones (a spec checks it).
  - Damage options (`damageOptionSources` in `rules/features.ts`, `AttackView.damageOptions`): a
    power's `damageOption` result (Charged Steel: a use; Holy Strike: 5 magicka) or a
    `damageOption` modifier that applies now (Feint while on, `endsToggle`). The Attacks panel
    lists them as "On a hit, add" checkboxes; the ticked ones are spent and rolled with the next
    damage roll (`spendDamageOptions`; in the same batch as a Strikes enchantment or poison,
    through `InventoryCommit.state`), then cleared. `dice` modifiers upgrade them (Paragon).
  - Save and check follow-ups: features with `followUp` and a `reroll` (Indomitable) or `succeed`
    (Contingency; Voice of the Emperor: Personality rolls only) result add "Reroll (Indomitable,
    1 left)" / "Succeed instead (...)" to save and check results (`D20Request.followUpKind`,
    `useFollowUp` spends the use).
  - **Save DCs**: everything that makes a target save shows its DC as a number, with the breakdown
    in `<app-dc-tip>` (`parts/dc-tip.ts`), wherever it appears (Features, Powers, Attacks, spells,
    shouts, results). `derive.ts` builds every DC through the one `dcOf()`. In the data a `dc`
    result with `onAttacks` (a `WeaponFilter`) also shows in Attacks on the weapons it fits
    (`AttackView.dcs`); a damage option carries its own (`DamageOptionView.dc`). Items, scrolls and
    poisons say where their fixed number comes from. Lock shows "Lock level DC N" (your Alteration
    DC). `feature-effects-data.spec.ts` fails when a feature's text makes a target save and its data
    has no DC.
  - **Later levels change the number itself, never only a `note`**: `featureCost` upgrades damage
    options too (Clawmaster: Stunning Strike 2 fatigue), `dice` (with `stacks`: Thousand Cuts 1d6,
    up to three bleeds), `optionLabel`, `optionAlso`, `duration`, `technique`, `shoutDice` (Dragon
    Aspect) and `spellAutoHit` (Battle Magus: "Spellstrike: roll damage"). Damage on the target's
    later turns (Rending Claws' bleed) is `damageOption.later`: its own roll buttons
    (`<app-later-damage>`), never added to the hit, and nothing is counted.
  - **Free casts** (`freeCast` results: Curing Touch, Saint's Path, Grand Working; Spell Mastery)
    are the normal cast without magicka. `SpellCaster` (`spell-caster.ts`, provided by the page) is
    the only place that casts, for the Spells tab and the features: checks and questions first, then
    the use and one 'cast' line together, so a cancelled or refused cast spends nothing.
    `SpellView.freeCasts` puts "Cast free (Grand Working)" on every spell it works on.
  - **Overcharging a spell** (`rules/spell-overcharge.ts`): a damage spell rolls one more die;
    otherwise it lasts twice as long or its DC is +2, and the player is asked when the spell has
    both. The duration reaches Feather and Bound too. No Master spell has that choice today.
- Effects & Afflictions: the player puts conditions (never Collapsed by hand) and weaknesses /
  resistances / immunities to a damage type on the character, each with an optional source and
  duration (text, never counted; rests don't clear them). Saved in the play state as
  `conditions: { id, source, duration }[]` (older documents had plain ids; `normalizeCharacter`
  converts them) and `addedDefenses: { id, defense, type, source, duration, resistEffect }[]`
  (at most 20; the same one may be added twice). Every change is a 'condition' journal entry.
- **Feather and Burden** (`rules/carry.ts`, `carryLoad()` in `rules/encumbrance.ts`): `effects` on the
  play state is a union told apart by `target` (`PlayEffect`): Fortify effects as before, and
  `{ target: 'carry', kind: 'feather' | 'burden', amount, source, duration (text), origin? }`. The
  rules only size-check the list (50, `MAX_EFFECTS`; every add checks it), so read Fortify effects
  with `fortifyEffects()`, never by assuming a type. Feather adds to the capacity (Strength × 25),
  Burden to the load; the tier follows. `<app-carry-weight>` (Inventory) shows the breakdown, Remove
  per effect and "Add Feather or Burden…". They stay through rests until removed.
  - Added by themselves in the same write as the magicka, potion or charge (`logic/spell-effects.ts`:
    `gainsOfSpells` / `gainsOfUse` / `gainsOfPotion`, `withCastGains` / `withItemGains`): Feather
    spells, scrolls, homemade Used items, the 5 Feather items (`enchantment.carry` in items.json),
    potions, brews and eaten ingredients (their Burden too). Dice are rolled; a strength that can't
    be read stays text.
  - Stacking: different sources add up; the same spell or item again only restarts it; potions don't
    stack (Armory, "No stacking": the stronger one stays). Effects typed by hand are never replaced.
- **Fatigue recovery** (Basic Rules, Fatigue; `fatigueRecovery()` in `rules/fatigue.ts`,
  `SheetView.fatigueRecovery`, `regainFatigue`): "Regain N" by Fatigue, pressed by the player at the
  end of their turn (nothing is counted). 1 + Endurance mod (minimum 1), then the load (Burdened -1,
  Heavy -2, Overloaded none at all), plus items; the parts always add up to N. It works while Collapsed.
  - Constant items have the `fatigueRegen` item effect (Ring of Azura, Darksun Shield). Used items and
    the Potion of Heroism (`fatigueRegen: { amount, rounds }` in items.json) add one
    `{ target: 'fatigueRegen', amount, source, duration (text) }` to `effects`, removed by the player
    in Fortify & toggles; the same item again only restarts it. No class or race feature changes it.
- **Diseases** (Bestiary p. 7; `rules/diseases.ts`, `parts/disease-list.ts`, `parts/disease-dialog.ts`,
  in Effects & Afflictions): one `{ target: 'disease', source (its name), disease, kind: 'common' |
  'blight' | 'corprus' | 'lycanthropy', attributes, symptoms, drain }` each in `effects` (no Firestore
  rules of their own). The player adds them; days are never counted.
  - "Add disease…": the disease, the attributes the book doesn't name, and an optional DC. With a DC
    the Endurance save is rolled first, and a failure offers "Catch …": **nothing is added before
    that** (Indomitable, Contingency still work). `catchProblem` refuses: immune, already caught,
    anything else while Corprus is active.
  - Saves: matching advantages are pre-selected. **Racial bonuses are for common diseases only**
    (never blights or Corprus): High Elf, Wood Elf and Argonian advantage and Prof (`diseaseSave`
    modifier; it counts **twice** with a class proficient in Endurance saves, Bestiary p. 7), Redguard
    advantage. Against Corprus an advantage on blight saves (Wraithguard) is only a hint. Sanies
    Lupinus counts as common for saves, immunity and cures.
  - Symptoms start with the next **long rest** (`takeLongRest` → `startSymptoms`; the drain is rolled
    once and stored): common 1d4 off one attribute, blight 1d4 off two and disadvantage on Endurance
    checks (not saves), Corprus Strength and Endurance +2 once and Intelligence, Agility, Speed,
    Personality -2 at **every** long rest. Sanies Lupinus is text only.
  - `diseasePlayEffects` turns them into attribute effects named after the disease (never saved).
    **A drain never takes a score below 1 (nor does normal attribute damage), Corprus's +2 stops at
    30**. Restore Attribute gives back normal damage first, then drained points.
  - Cures on yourself, in the same write as what is spent (`CureGain` in `logic/spell-effects.ts`):
    Rilm's Cure, Vivec's Tears, Rilm's Gift, Panacea (also scrolls and Used items), potions, brews and
    ingredients with Cure Common / Blight Disease, potions whose text says so (`curesOfPotion`), and
    Cleansing Touch (one disease the player picks). **Never Corprus.** Asked before anything is paid,
    only when there is something to cure: on yourself or someone else (Rilm's Gift, Panacea), and
    whether Sanies Lupinus is still within three days.
  - "Mark as cured…" covers the rest (temple, Medicine check, someone else's spell, a quest, added by
    mistake). A cure raises the maximums again but never heals.
  - Homemade Constant Shield of Armiger and Seryn's Blessing give advantage on saves against blights.
    Disease Resistance potions aren't tracked: the player picks Advantage.
  - Badges (strip, DM's party card, read-only sheet) come from `afflictionBadges`. Only the character's
    own Journal logs them, never the party Journal.
- **Bound equipment** (`rules/bound.ts`): the 8 Bound spells (also from scrolls and homemade items)
  and the 13 Demon / Fiend / Devil weapons and 8 helms (`enchantment.bound` in items.json). **No
  inventory document is ever written**: the active spell is one `{ target: 'bound', bound: BoundId,
  source, duration }` in `effects`, and `effectiveEquipment(items, effects, catalog, profs)` gives
  what is in use: the bound items (unenchanted Daedric stats from the catalog, weight 0, no
  durability) plus the real gear minus what they replace. Replaced items stay `equipped` in the
  database (`SheetView.setAside`, "Set aside"), still weigh, and are back when the effect goes.
  `deriveSheet` uses only `inUse`; never read `item.equipped` for what counts on the sheet.
  - Weapons: +1 to hit, every real weapon set aside (arrows stay), the longbow uses Agility for
    damage, not a normal weapon, can't be poisoned. Armor: the full set, +2 AC, replaces armor,
    gloves and shoes, robes stay. Shield: +1 AC, sets a two-handed weapon or the second of two
    weapons aside. Bound armor counts as the type with the best AC (the lighter of equals).
  - `boundCheck` runs before anything is paid (`InventoryActions.checkGains`; the Cast button says it
    too): no weapon skill = refused; a two-handed weapon and a bound shield ask first. The same
    spell again only restarts; one bound weapon at a time; Bound Armor ends single pieces.
  - `equipProblemWithBound`: a place a bound item fills refuses Equip; what is set aside keeps its
    place. "End spell" is on the bound row (Inventory, Fortify & toggles) and in Attacks; a long
    rest ends bound spells (other effects stay).
  - Fiend and Devil weapons and the Fiend Helm also add +1 AC (a Fortify effect) and a resistance
    (`addedDefenses`), "2 rounds". The Demon weapons hold 30 charge at 6 per use (the note in the
    book's table, not its 55/11).
- **Versatile weapons** (`rules/two-hands.ts`; the 9 longswords, enchanted ones, Bound Longsword, custom
  weapons with a `versatileDie`): "Use two hands" on the attack, off by default and never switched on by
  the app. The choice is one `{ target: 'twoHands', itemId }` in `effects` (so no inventory field and no
  Firestore rule). `settleTwoHands` runs in `SheetStore.apply` and `gearCommit`: unequipping, a shield, a
  second weapon or a bound shield switches it back in the same write, and it stays off.
  - Only the die changes. The weapon stays one-handed for everything else (Armory: "Two-handed: Needs
    both hands" is another property): the power attack costs 2, the Two-Handed style doesn't reroll,
    Duelist, Blade Discipline and Rogue Parry still count (no shield, no off-hand weapon).
- **Arrows, bolts and thrown weapons** (`rules/ammunition.ts`, `logic/ammo.ts`): every attack roll with
  a bow, crossbow or thrown weapon (power and off-hand too, a bound longbow's as well) uses one piece,
  hit or miss: `AttacksPanel` asks the roll's choice, then `InventoryActions.shoot`, then rolls. None
  left: refused with the reason. A new attack path must call `shoot` too.
  - `InventoryItem.shot` (missing = none): pieces used since the last pickup. `quantity` is what is
    carried and may be 0 only while `shot` is there; the rules let pieces move between the two but never
    let their sum rise (`isValidInventoryUpdate`, `isSplitCustom`).
  - **Rolling damage never uses ordinary ammunition.** An enchanted piece (Strikes) that hits is taken out
    of `shot` (`spendPieces`), so it can't be picked up; with the Damage button alone and nothing shot it
    is a carried one. Overcharge takes one more carried piece.
  - "Pick up" (Attacks, inventory row): 0 to `shot` come back, the rest are lost. Drop and Sell take
    carried pieces only; used ones block a trade.
  - The select lists every arrow or bolt; the choice is a `stackKey()` in localStorage per character and
    weapon (`ammoMemoryKey`). Enchanted ones are never picked for the player.
  - `withAmmo` adds the ammunition's bonus. Corkbulb is always 1 damage in all. `notNormalText` says
    when the weapon or its ammunition is silver-grade or enchanted.
  - Thrown weapons are used from the equipped document first, then the unequipped ones of the same kind.
    Ones the player enchants with Strikes count as ammunition: a bundle, one use per piece.
- **Lockpicks and probes** (`rules/thieves-tools.ts`, `logic/thief-actions.ts`, `parts/thief-dialog.ts`;
  Armory, "Thieves' Tools"): "Pick a lock…" / "Disarm a trap…" on the inventory row
  (`InventoryActions.useThiefTool`): the Security check parts + the tool's bonus, then one use
  (`usesSpent`, `toolUses` / `spendToolUse`, shared with repair tools; the last use breaks it).
  - Optional DC: typed, from the lock's level (5 + level ÷ 5, rounded down) or the trap's spell level
    (10 to 18). Without one the DM says. Failing a trap by 5 or more sets it off.
  - Light Fingers (found by its feature key): a bonus action, a use lost only on a failure; without a DC
    the player is asked "Did it work?".
  - The Skeleton Key (`alwaysOpens` in items.json, `CatalogEntry.pick.always`): no roll, always a use,
    Light Fingers or not. A DM's copy keeps it (`stats.always`).
- **Summons and companions** (`rules/creatures.ts`, `campaigns/creatures.ts`, `creature-actions.ts`
  `CreatureActions`, `logic/creature-results.ts`, `logic/creature-order.ts`, `parts/creatures-panel.ts`;
  Bestiary p. 6, Classes "Green Pact Taming"). Each creature is one `{ target: 'creature', kind: 'summon' |
  'companion', sourceKey, name, color, lost, temp, source, duration (text) }` in `effects`, so the
  character's Firestore rules know nothing about it. **Health is stored as `lost`**; the maximum is
  always worked out, so it follows the player's level.
  - Appearing: the 16 Summoning spells (`creatureOfSpell`), their scrolls, homemade and DM items with
    them, and the 18 items with `summons` in items.json, in the same write as the cost
    (`logic/spell-effects.ts`). Call of Valor, Command Creature and Command Humanoid stay text (no stat
    block). A new summonable creature needs a line in `SUMMONABLE`; a spec checks spells and items.
  - Limits: one summon (Twin Summons two), one companion (Pack Leader two), counted apart. Over the
    limit the player picks which to replace **before anything is paid**. Items that summon several
    (Scourge, Aryon's Helper) bring the whole group and replace every other summon (`mustReplace`).
  - Taming ("Tame a beast..."): the Beasts family up to the player's level. The save and the half-Health
    condition are kept at the table.
  - The numbers: `creatureBlock(block, owner)` changes the stat block itself, texts too, so what is shown
    and what is rolled agree. The owner's part (`SheetView.creatureOwner`) comes from the `creature`
    feature modifiers: Empowered Summons, Twin Summons, Deathly Strength, Green Pact Taming, Bonded
    Beast, Pack Leader, Apex Pack; Binder / Bound Commander double the duration text. Bone Armor is
    automatic (`when: 'undeadSummon'`), Master Conjurer is the `longSummon` result, Apex Pack's
    "1 instead of 0" is `companionStands`, Hunt as One is a damage option. Coordinated Hunt and Shared
    Senses stay in play.
  - Damage uses `damageEnemy` (so `netDefense`), temporary Health first. At 0 a summon disappears; for a
    companion the player is asked. Dismiss / Release remove them. A long rest ends summons and heals
    companions fully; on a short rest companions heal what the hit dice healed.
  - Rolls: `CreatureRoller` and the DM's `EnemyRoller` both extend `StatRoller`
    (`encounters/stat-roller.ts`), with the shared `<app-health-form>` and `<app-last-roll>`. The player's
    go to their Journal as kind 'roll'. creatures.json loads only once a creature is there or the taming
    list opens.
  - Magicka and fatigue (Campaigns, part 5) are `magickaSpent?` / `fatigueSpent?` on the effect, changed in
    the Creatures tab and the stat block (`creaturePoolResult`, one Journal line each); the DM sees them
    read only, everyone else only `collapsed?` on the entry. A short rest restores fatigue (summons too),
    a long rest also magicka.
  - Initiative: `campaigns/{id}/initiative/{characterId}~{effectId}`, `{ kind: 'creature', characterId,
    ownerId, creature, name: "Scamp (Manami)", bar, color, value, order, updatedAt }`. **The owner's app
    writes it** (`planCreatures`): right after the owner, with their number, when both are there. What
    the DM removed isn't put back (the player has "Add to initiative"). Creatures directly behind their
    owner move with them (`groupOf`), and a row moved past an owner passes their creatures too. The DM
    only moves or removes them and opens a read-only stat block (`campaign-run/creature-stats.ts`, real
    Health from the character).
  - Rules: `isPlayerCreature` (own member character, the name is exactly "creature (character's name)":
    up to 56 + 60 characters, never cut; any Bestiary colour or null), `isPlayerCreatureChange`, `isDmCreatureMove`. Leaving, being
    removed and deleting the character delete every entry of the character. Headroom (measured
    2027-01-01): create 71, bar change 72; character level writes unchanged.
  - **Controlled creatures** (`rules/controlled.ts`, `logic/control-results.ts`, `control-actions.ts`
    `ControlActions`, `parts/control-dialog.ts`): the third `kind`, 'controlled', with `by`
    ('beast-tongue' | 'command' | 'command-the-dead') and `max` (a copy of the Bestiary Health, so rests can
    log "23 / 40"). Plain Bestiary numbers: no summon or companion bonus, and Binder doesn't double it.
    - Who: `canControl()`. Beast Tongue: type "beast..."; Command the Dead: "undead..."; Command Creature:
      every creature not "humanoid..." (both Dremora too); Command Humanoid: humanoids, NPC templates (race
      and sex) and named NPCs, never Vivec or Dagoth Ur. Amulet of Domination and Aryon's Dominator
      (`enchantment.control: { rounds, maxLevel }` in items.json): both lists, up to level 10 / 15.
    - The picker (`BestiaryPicker` with `allowed`) asks its current Health. Beast Tongue: picker first, then
      use and creature in one write; cancelling spends nothing.
    - **Save questions**: the others (spells, scrolls, Used, Strikes, Command the Dead) pay first, then ask
      "did it fail its save?" in the result and as a line under the header (`parts/control-questions.ts`),
      from one signal in `ControlActions`. A line stays until No, or until a creature is taken; closing the
      result or the picker keeps it. Never saved, gone on reload, not on the read-only sheet.
    - **Places**: `takesSummonPlace()` (summons and `by: 'command'`) is what counts, for limits,
      `SummonPlaces.ask` and `mustReplace`; `summonsOf()` is only for features about summoned creatures.
      Beast Tongue and Command the Dead take none, one of each at a time. Bone Armor: `controlsUndead()`.
    - Both rests end them; at 0 Health they die without a question. When control ends the Journal line has
      the Health and what is left of any magicka or fatigue that was spent, from copied maximums
      (`maxMagicka?`, `maxFatigue?`, like `max`; older ones have none, so it leaves them out).
  - Known limits: the bar comes from the player's own app; creatures of an owner the DM adds while that
    player's sheet is closed need "Add to initiative".
- **Constant items** (`rules/constant-items.ts`): the 43 Constant enchantments in items.json have
  `effects: ItemEffect[]` (attribute, setAttribute, pool, capacity, ac, hit (`with`: 'this' | 'all' |
  a weapon skill), skill, saveAdvantage, blinded, oneHanded, and `text` for what the sheet can't do:
  per-turn effects, reflect and absorb, darkvision...) next to `defenses`. A new Constant item needs
  both; `logic/constant-items.spec.ts` compares every item's effects with its text and the sheet.
  - Only items in use count (`effectiveEquipment`): not unusable, broken or set aside. So
    `deriveSheet` works out proficiencies, then the equipment, then attributes and maximums.
  - `itemPlayEffects` turns them into Fortify / Feather effects (ids `item:...`, never saved, may be
    negative) and `itemModifiers` into `AppliedModifier`s (origin 'item'; new kinds `attackBonus`,
    `skillBonus`), all labelled with the item's name. `PoolView.items` / `AttributeView.items` are
    their share of `fortify` (`fortifyText`). Maximum magicka never goes below 0, Health and fatigue
    never below 1.
  - Homemade and DM items: `constantSpellEffects` of the bound spells; dice are the **average, rounded
    down** (decided).
  - Boots of Blinding Speed: Blinded (source 'item') unless advantage on saves against spells or a
    resistance to magic cancels it. Skull Crusher is one-handed in the catalog.
  - **Maximums never heal** (`logic/maximums.ts`): every write that changes what is in use goes
    through `SheetStore.gearCommit` (inventory batches, Equip) or `apply` (bound spells), which
    compares the maximums and writes the settled `resources` in the same batch ("full" becomes
    numbers first), with "; maximum Health 24 → 39" on the journal line. Equip stays a plain,
    unlogged write when no maximum changes. A long rest that ends a bound spell stays full.
  - **A saved current value above its maximum** (the rules changed: the magicka percentages were
    halved on 2026-12-26) shows as the maximum everywhere (`currentPools`). `SheetStore.settleLoaded`
    lowers it in memory once per load, when the equipment is known, so the sheet's next save of any
    kind writes the lowered number. No migration, nothing in the Firestore rules; a spell learned on
    the Spellbook page copies the saved number, and the next sheet save lowers it.
  - **Loading guard**: until every *equipped* item is known (`SheetStore.equipmentState`), only what
    changes equipment or current Health, magicka or fatigue (levels too) is refused
    (`equipmentProblem`); rolls, the Journal and notes work. A failed load shows why and Retry.
    Party cards wait too, and say so when the items can't be loaded.
  - "Worn enchantments" (`parts/worn-enchantments.ts`, in Effects & Afflictions): per item what is
    counted and what is done by hand.
- **Combining defenses: `netDefense()` in `rules/defenses.ts` is the only place** (the sheet's line
  per type and `damageTaken` both use it; never add a second rule next to it):
  1. any immunity: x0;
  2. two or more resistances, at least one from a Resist X spell or potion (`resistEffect`): x0
     (Spellbook: "if already resistant then grants immunity"); race, sign and item resistances
     alone don't stack;
  3. net = weaknesses - resistances: <= -1 x1/2 (round down), 0 x1, 1 x2, >= 2 x3;
  4. The Lord's Trollkin (fire) isn't counted in the net: a net resistance loses one resistance
     and nothing is added, otherwise + half the level after the multiplier. Dark Elf x1; with one
     weakness x1 + half; with two x2 + half; two resistances x1/2, no bonus.
  Sources: race, birthsign, features, toggles, `addedDefenses` and equipped items (`defenses` on
  Dragonbone Cuirass, Ebony Mail, Fathasa's Ring in items.json; `SPELL_DEFENSES` for homemade
  Constant items, which count as item resistances).
- Durability (Armory, "Repairing Weapons and Armor"; `rules/durability.ts`,
  `logic/durability-actions.ts`): `InventoryItem.durability` is the current value, **stored only
  below full** (missing = full, so no migration; a change of `null` removes the field in
  `commitInventory`). The full value is `CatalogEntry.durability` (enchanted and homemade items:
  the base item's; the 8 Telvanni helms: 100, "as Chitin", in items.json). It only drops from
  effects that eat gear, never from normal hits.
  - **Artifacts without a base item can't be damaged** (Armory), like
    thrown weapons and ammunition.
  - Damaged works normally. Broken (0): unequipped in the same batch (a weapon's poison is wiped),
    can't be equipped until repaired (`equipProblem`, and `firestore.rules`), never counts
    (`equippedEntries`); it keeps its enchantment and charge. Enchanting a damaged item keeps its
    damage (the made item's `durability`).
  - "Damage…" on an inventory row (`parts/damage-dialog.ts`): an amount, Armor / Weapon Eater (100)
    or Disintegrate (2d10 × 10).
  - "Repair…" on a damaged item or a repair tool (`parts/repair-dialog.ts`): an action, the Armorer
    skill check × the tool's multiplier (`CatalogEntry.repairTool`), never above full; 9 or less
    fails. Every attempt spends a use (`usesSpent`; on a stack it counts the tool in use), the last
    one the tool. "Smith (N gold)": price × missing fraction ÷ 4, rounded up, to full (homemade
    items: the base item's price; Trader's Eye doesn't apply).
  - Features are data (`repair`, `armorFloor` modifiers -> `SheetView.repair`): Armor Training's
    checks never fail at any time (a check below 1 counts as 1), and its short rest option spends
    no use (any repair tool, prongs too); Stronghold Smith repairs as a bonus action and keeps
    **armor pieces only** (not shields) at 1 while conscious.
  - Shown only when damaged (`parts/durability-bar.ts`: inventory, Attacks; the AC breakdown as
    text), because normal hits never lower it; the Armory details show the full value. Selling
    ignores it.
- Selling (`rules/selling.ts`; Basic Rules, Mercantile, and the Armory): half the list price, a
  quarter for poisons and potions with harmful effects, +10% with Trader's Eye, the total rounded
  down. A brew is worth the bought potion of its quality, a homemade enchanted item its base item.
  Not equipped items, items without a price, or totals under 1 gold.
- Drop, Sell, Drink and Eat on a stack ask how many (`parts/quantity-dialog.ts`: 1 to all, Max); a
  single item skips it. One batch and one journal line per action ("Manami drank 3× ..."). Apply
  poison and Read scroll always take one.
- Passwords: the policy is set in the Firebase console (Require enforcement: 8-4096
  characters, an uppercase letter, a lowercase letter and a number; special characters
  not required). The app reads it with `validatePassword` and only checks it on Create
  account; existing accounts with older passwords still sign in (no forced upgrade).

## How to work with me
- Work in small steps. Explain the plan before large changes.
- Run ng test after changing anything in src/app/rules/.
- Run the rules tests (`npm run test:rules`) after changing `firestore.rules` or anything the app
  writes to Firestore, and always before a rules deploy (`firebase.json` also runs them as the
  firestore `predeploy` hook, so `firebase deploy` of the rules stops when one fails).
- Keep loading, empty and error states, keyboard use and mobile layout in mind.
- I am a student: explain new Angular or Firebase concepts briefly as you use them.

## Current state

Angular 22, Firebase JS SDK 13. Accounts (with the password policy checklist and account deletion), the home page, the dashboard (with the user's characters, which can be deleted), the look (with random background screenshots and the disclaimer footer) and character creation (with Firestore drafts) are done; the public Spellbook page (learning spells for a character) is done; campaigns part 1 is done (creating a campaign, join codes and invite links, join requests from the sheet or `/join/<code>` with Accept / Decline, the party with Remove, leaving, settings, deleting; see Data, Campaigns); the character sheet is playable (rolls, resources, effects, rests, spells, inventory, the Armory (buy and add items, scrolls, enchantment charge and uses, soul gems), enchanting your own items and scrolls, alchemy (known ingredient effects, eating, brewing), weapon poisons, automatic Strikes, an Inventory with category tabs, search, filters and paging, scroll descriptions, armor points next to the AC, a searchable paged Spells tab, a Proficiencies block, journal, levelling up and down with
every class and specialty choice, durability (damaging, breaking and repairing gear), and class features through the feature engine (all 5 batches: the engine, Features & Powers, toggles, temporary Health, damage types, the Mage family, races and birthsigns; the Warrior family, fighting styles, damage options, power attacks, dual wielding, exertions, save follow-ups; the Thief and Assassin families: Opportunist, Sneak Attack, Uncanny Dodge, roll floors, Parry; the Barbarian and Monk families, unarmed strikes, shouts with the Voice, initiative triggers; the casters, the Enchanter's enchanting features, the Bard and its tales, the Archer family)); the app always talks to the real Firebase project (the Firestore emulator is used only by the automated rules tests, `npm run test:rules`); campaigns part 2 is done (live party cards on the campaign page and the DM's read-only copy of each party member's sheet); campaigns part 3 is done (the DM screen `/campaigns/:id/run`: encounters, the live initiative order with Bestiary enemies hidden from players, the party's cards, players adding themselves from the sheet); prepared encounters are done (part 4: per-campaign lists and the DM's library at `/encounters`, loaded fresh or as reinforcements); the Bestiary in play is done (part 5: the book's colours, a detailed search, full stat blocks, enemy Health with a players' bar, damage through the same defenses as characters in transactions, conditions, DM-only rolls); items from the DM are done (part 6, half A: offers the player accepts on the sheet, the DM's custom items at `/items`, Give item and Give loot); the party Journal is done (part 6, half B: written entries, the DM's "Only me" entries, automatic events, quiet offers); trades between players are done (from the campaign button on the sheet). Every planned campaign part is built. Diseases are done (catching, symptoms, cures; see Data). Summons and companions are done (on the sheet, in the initiative order and on the DM screen; see Data). Controlled creatures are done (Beast Tongue, the Command spells and items, Command the Dead; see Data). NPC races are done (see Data, Campaigns, part 5). Magicka and fatigue of enemies and players' creatures are done (see Data, Campaigns, part 5).

Done so far:
- `src/app/models/`: one types file per data file, plus `character.model.ts` (the saved character, choices only), `inventory.model.ts` (`InventoryItem { catalogId, quantity, equipped, acquiredBy: 'bought' | 'added', pricePaid, usesSpent, charge, soul, customName, customEnchantment, addedAt, fades?, durability?, shot?, custom?, from? }`: every stat comes from the catalog; `fades: true` only on a Scroll Hoard scroll; `soul` is set only on a filled soul gem; `charge` / `customName` / `customEnchantment` see Data; `CustomEnchantment`, `EnchantedSpell`), `items.model.ts` (`items.json`: a union on `category`, generic enchantments with `charge`/`costPerUse`, unique ones with `usesText` like "5 (300/60)"; `models/items-data.spec.ts` checks `baseItem` and `spellId` resolve), `user.model.ts` (`UserProfile` for users/{uid}, `AppUser` for the signed-in user) and `modifier.model.ts` (the shared `Modifier` union). Import from the `models` barrel (`index.ts`). The types match the JSON exactly, so when the data's shape changes, update the types too.
  - `classes.json` has structured fields next to the rulebook text: `skillProficiencies` ({ fixed, choose, options }, skill ids), `magicSchools`, `savingThrows` (= favored attributes), `levelOneChoice` (Warrior/Archer `fightingStyle` with options, styles with an AC effect carry `acBonus`; Thief `expertise` count 2) `unarmoredDefense` (Barbarian, Monk), `armorProficiencies` ({ types, unarmored, block }) and, per subclass, `proficiencyGrants` ({ armor?, unarmored?, block?, weapons?, schools?, schoolTrack? (the granted schools' caster track, all 'Minor'), skills?, expertise?, saves? }, from the `grants` text; choices like the Wizard's two schools aren't listed). `models/classes-data.spec.ts` checks them against the text; keep both in step.
  - Features are `ClassFeature`s: `choices?: FeatureChoice[]` (what is picked when gained, from level 2: `expertise` (count, 'proficient' or a list), `school` (count, 'any' / 'notProficient', effect 'expertise' (Arcane Devotion) or 'learned' (Bard Learned)), `schoolFocus`, `spellMastery`, `shout` (count, list 'Tongue' / 'Graybeard')), `inPlayChoice` (the text says "choose" about something decided in play: Charged Steel, Overcharge...), `grantsShout` (Call of Valor, Bend Will at 17) and `magickaPerLevel` (Arcane Devotion 2). Every choice feature: Mage School Focus (5) and (2) (13); Wizard Arcane Devotion (3), Spell Mastery (17); Thief Fence's Eye (10); Tongue / Graybeard shouts at 3 (two), 6, 9, 11, 14, 17; Bard Learned (10: 2 expertise + 1 school), Learned (2) (15); Agent Cover Identity (3); Scout Pathfinder (3); plus the specialty at 3, the Bard's tales at 3/6/9/11/14/17/19 and ASIs at 4/8/12/16/20. `classes-data.spec.ts` checks that every feature whose text says choose / your choice / learn N shouts / expertise in one/two has choice data (or is in play, or a level 1 choice) and that the counts match the text. Bard tales are objects `{ name, level, text, grants?, inPlayChoice? }` (Loremaster: expertise Lore; Pilgrim: Road-Hardened: Restoration on the Half track + Survival).
  - `items.json` also has `brewedEffects` (the book's brewed-only table: row, description, strength per quality) and `strikeDamage` on every Strikes enchantment, `usedDice` on every Used one (the amount dice: damage, healing, temporary Health, fatigue/magicka/attribute lost, with `onHit: true` after a spell attack; `[]` when nothing is rolled or the dice are a d10 chance or a distance; generated once from the text and checked by hand; custom Used items get theirs from the bound spells, `usedDiceOf`). The Frost/Lightning Shield potions were named "Fire Frost Shield" by mistake: names and effects are fixed, ids kept (players may own them). `items-data.spec.ts` checks these. `potion.model.ts`: `PotionEffect`, `BrewedPotion`.
  - `creatures.json` (the Bestiary): every creature, NPC template rank and named NPC has an Agility score (initiative: `rules/creature-initiative.ts`; `campaigns/bestiary.spec.ts` checks it).
  - `rules.json` also has `conditions` (the 13 Basic Rules conditions: `id`, `name`, `text`, in the book's order; `CONDITION_IDS` / `ConditionId` in `rules.model.ts`).
  - `character.model.ts`: one document per character, `status: 'draft'` (`CharacterDraft` = `CreationChoices` + owner, everything may be missing, plus draft-only `currentStep`, `furthestStep`, `attributePool`, `warwyrdDice`) or `'active'` (`Character`). A draft's `birthsignRoll` is a `DraftRoll`: besides a valid roll it may be `{ method: 'manual', value: null | number }` while the player is still typing ("Enter my own roll" with nothing or e.g. 5 typed), so the option and the typed number survive a reload; `finishedWarwyrd()` (`logic/creation-data.ts`) turns it into a valid `Roll` or null, and only a valid one can finish. Rolled draft attributes carry `poolIndex` (each pooled score used once); it and the draft-only fields are dropped at finish. `resources: null` means "full" (a new character), so no worked-out number is stored. `CREATION_STEPS` lists the 7 steps.
  - `character.model.ts` also has the play state (`PlayState`, on active characters): `knownSpells` (`KnownSpell`), `attributeDamage` (per attribute), `effects` (`FortifyEffect { id, source, target, amount }`, target = a pool, an attribute or `armorClass`), `conditions` (`AddedCondition[]`, the ones the player added), `addedDefenses` (`AddedDefense[]`), `powerUses` (key `feature:<id>` / `race:<trait>` / `birthsign:<feature>`), `activeFeatures` and `tempHealth` (see Data, Class features), `deathSaves` (`DeathSaves`) and `notes`. A third status, `'deleting'` (`DeletingCharacter`), marks a character being deleted. `character-defaults.ts`: `defaultPlayState()` and `normalizeCharacter()` (older documents: `knownSpellIds` becomes starting `knownSpells`, missing fields get defaults; the first save removes `knownSpellIds`).
  - `character.model.ts` also has the level fields: `level`, `levelHistory` and `rememberedLevels` (`LevelEntry`, `AsiChoice`; `AttributeScoreImprovement` = an `AsiChoice` with its level, read from the history). `chosenSkillProficiencies`, `expertiseSkillIds` (Thief level 1) and `fightingStyle` stay creation choices.
  - `log.model.ts` (`LogEntry`, `NewLogEntry`, `LogKind` (incl. 'level'), `RollPart { label, value }`) and `initiative.model.ts` (`Encounter`, `InitiativeEntry` (character | enemy), `EnemyDetails`, the write shapes `CharacterEntryWrite`, `NewEnemy`, `EntryChange`).
  - `spells.json` has structured fields next to each description: `attack` ('melee' | 'ranged' | null), `save` (attribute or null), `damage` (`SpellDamage[]`: dice, type, `when` 'hit' | 'failedSave' | 'auto', `halfOnSave`...) and `durationTurns`, plus the enchanting fields `magnitude` (`{ dice }` (damage spells: the first damage roll) | `{ amount }` | null), `effectDuration` (`{ rounds }` | `{ dice }` | null), `target` ('self' | 'self-or-other' | 'other' | 'area') and `constant` (can be a Constant enchantment: on yourself, lasts a duration; not healing, summons, bound items, Invisibility, cures, detection...). They were generated once from the descriptions and checked by hand. `classes.json` has `weaponProficiencies` (`{ skill, only?: 'oneHanded' | 'thrown' }`). `spells-data.spec.ts` / `classes-data.spec.ts` check them against the text.
- `src/app/services/rules-data.service.ts`: `load('races')` etc. fetches `/data/<file>.json` once and caches it (needs `provideHttpClient()`, which is in `app.config.ts`).
- `src/app/rules/` (each file has a spec; specs import the JSON from `public/data/` directly, which is fine because specs are not bundled):
  - `rolls.ts`: valid ranges and averages for health, Warwyrd and attribute rolls.
  - `race-modifiers.ts`: `raceModifiers(race, sex)`.
  - `attribute-modifier.ts`: `attributeModifier(score)`.
  - `fatigue.ts`: `maxFatigue` (minimum 1), `fatigueRegen` (0 when Overloaded, never below 0), `fatigueBand`, `fatigueBandModifier`.
  - `encumbrance.ts`: `carryingCapacity`, `encumbranceTier`.
  - `armor-class.ts`: `armorClass` (mixed-armor rules) plus `totalArmorPoints`, `armorBonus`, `hasHeavierPieces`, `paysHeavyArmorFatigue`. Takes attribute mods, not scores; pairs (pauldrons, gauntlets) are listed as two pieces. Optional class inputs: `unarmoredDefense` (adds its attribute mod with no armor; Monk only without a shield) and `fightingStyle` (Sword and Board +1 with a shield, Skirmisher +1 in light or no armor).
  - `final-attributes.ts`: `attributeBonus`, `improvementBonus`, `finalAttribute(s)` (base + race/birthsign attribute modifiers + 1 per favored attribute + attribute score improvements taken up to the level (+2 single, +1 each of a pair), clamped 1-30); `attributesByLevel` (the scores at every level 1..level, each with the ASIs taken at or before it).
  - `armor.json` shields have a `rating` (the material's armor set rating; decided for the ones without a set: Nordic Leather, Riekling, Goblin 1; Guard 3; Dragonscale 3; Imperial 4), checked in `items-data.spec.ts`.
  - `proficiencies.ts`: `proficiencySources(input)` lists every proficiency with its sources ("Warrior (class)", "Crusader (subclass)", "Orc (race)", "Thief (Expertise)", "Loremaster (tale)", "Fence's Eye (Thief)"; `raceName` input for the label); `proficiencies({ cls, subclass, level, chosenSkills, expertiseSkills, modifiers, tales?, featureExpertise? })` is built from it (tale grants and feature-picked expertise come from `levelState`), so they can't disagree → armor types, Unarmored, Block, weapons, schools, skills, expertise, saves. The class, plus the subclass's grants from level 3, plus Block from a racial Block bonus (Orc). Skills include the weapon, armor and school skills (so a Warrior is proficient in Long Blade and Block for checks). The sheet uses it for every proficiency.
  - `diseases.ts`: see Data, Diseases.
  - `conditions.ts`: `activeConditions` (added ones, plus Fatigue 0 → Collapsed + Prone and Health 0 → Unconscious + Paralyzed + Prone, not saved), `actProblem`, `castBlock`, `saveAutoFail`, `checkNotes`.
  - `checks.ts` also has `passiveParts` (Passive Perception and Bargaining).
  - `health.ts`: `startingHealth` (hit die max + End + Str mods, minimum 1). `magicka.ts`: `levelMagicka(int, level)` (level 1 Int + Int mod, later levels half Int rounded down + Int mod, minimum 1), `baseMagicka`, `magickaByLevel`, `magickaPercent`, `maxMagicka` (percentages summed, applied once, rounded down). `movement.ts`: `movement` (30 + 10 × Speed mod, minimum 5 ft). `proficiency.ts`: `proficiencyBonus(level)`.
  - `levels.ts`: the level history (see Data, Levelling): `levelState(cls, history, level)` → `LevelState` (subclass, tales, improvements, healthRolls, features (`GainedFeature`: class / subclass / tale, owner, level), picks, featureExpertise, learnedSchools, devotedSchools, schoolFocus, spellMastery, shouts, shoutWords (1 at 3, 2 at 9, 3 at 14), magickaPerLevel), `featuresAt`, `levelSlots` (health, subclass, tale, asi, feature choices of one level), `choiceOptions` / `choiceProblem` (on a `ChoiceContext`), `healthProblem`, `asiProblem` (max 30 on the normal score) / `asiText`, `historyAfterLevelUp` / `historyAfterLevelDown`. `max-health.ts` has `levelHealth(roll, endMod)` (min 1) and `healthByLevel` (what each level adds).
  - `spell-learning.ts`: `canLearn(spell, learner)` → `{ ok: true, note } | { ok: false, reason }` (learner = cls, subclass, level, knownSpellIds, learnedSchools?, tales?, casterTracks), `spellLevelProblem` (the same without "Already known": a known spell above what the level allows), `schoolAccess` (school → `{ via: 'class' | 'subclass' | 'tale' | 'learned', track, maxRank }`), `maxSpellRank(tracks, track, level)`, `learnedSchoolCount(cls, level)` (the class's "Learned" features up to the level).
  - `starting-spells.ts`: `startingSpells(cls, spells)`: the Spellbook's starting spells in the class's `magicSchools` (Mage 9, Sorcerer 6, Bard 2, others none).
  - `magicka.ts`'s `baseMagicka(intelligenceByLevel, perLevelBonus = 0)` adds, for each level, what `levelMagicka` gives for that level's Int (minimum 1) + the bonus (Arcane Devotion's 2 × level is part of the base pool, so percentages apply to it); a plain number is level 1 (creation). The sheet's `SheetView.magickaByLevel` lists each level's share without the bonus; the level page shows "Base magicka +N: half your Intelligence ... + Int mod" (with the page's ASI, and Arcane Devotion's growth: +6 when gained at 3, then +2), the summary a "Magicka" block per level, the level-down page each level's loss. `movement.ts` also has `movementWithLoad` (Overloaded halves it, in 5 ft steps, minimum 5). `armor-class.ts` has `armorClassParts` (the labelled breakdown) and an `effects` input (Fortify AC).
  - Sheet rolls (each returns labelled `RollPart[]` so the popover and the log show the exact breakdown): `roll-parts.ts` (`sumParts`, `formatBonus`, `formatParts`, `withoutZeros`, `ATTRIBUTE_ABBR`), `dice-expression.ts` (`parseDice`, `rollDamage`: a critical doubles the dice, never the modifiers), `d20.ts` (`rollD20`: natural 20 (or `critMin`) is a critical, natural 1 an automatic miss, on hit rolls), `checks.ts` (attribute, skill (Expertise doubles Prof), saving throw, initiative parts), `attacks.ts` (`weaponHitParts`, `weaponDamage`, `critMin` (Keen 19)), `spell-rolls.ts` (`spellHitParts`, `spellSaveDCParts`, `spellDamage`, `castProblem`).
  - Play state: `resources.ts` (`damageResource` / `restoreResource` (0 to max), `fortifiedMax`, `addFortify` / `removeFortify`, `effectiveAttribute(s)`, attribute damage / restore), `rests.ts` (`parsePowerUses`, `hitDiceAvailable`, `hitDieHealing`, `shortRest`, `longRest`), `max-health.ts` (`maxHealth(hitDie, endModByLevel, strMod, healthRolls)`: each level with its own End mod), `equipment.ts` (on the catalog: `equipProblem`: one cuirass, two pauldrons/gauntlets (a pair in one item needs both), one shield, at most two hands; clothing: one amulet, two rings, one belt, robe, shirt, pants or skirt, shoes, gloves; no gloves under gauntlets, no shoes under boots, pants are fine under greaves; `wornPieces`, `heldShield`, `handsInUse`, `carriedWeight` (no weight counts as 0)).
  - Alchemy: `alchemy.ts` (`trainingKnownCount`, `knownEffects`, `knownEffectNames`, `effectSuggestions`, `hasKnownEffect` (search by known effect, accents folded), `learnByEating`, `learnAfterBrew`, `isHarmful`, `isInstant`, `potionTable(items)`, `effectSource` (ingredient effect -> table row: aliases like Detect Animal -> Detect Creatures, brewed-only rows, single strength, Vampirism; a spec checks every ingredient effect maps), `effectStrength(effect, quality, table)`, `sharedEffects`, `visibleSharedEffects`, `brewQuality(total, proficient)`, `apparatusOf`, `bestApparatus`, `apparatusText`, `addToAmount`, `brewPotion` (Calcinator, Alembic, Retort, poison), `suggestedPotionName`, `potionEffectText(s)`, `eatenEffect`). `poisons.ts` (`POISON_DC`, `POISONER`, `coatProblem`, `canBeCoated`, `poisonDC`, `coatAction`, `coating`, `coatWeapon`, `withoutPoison`, `poisonHitText`, `poisonDamage`). `strikes.ts` (`strikeOf(entry)` -> text, rolls, consumesPiece; `ammoKind(weapon)` (bows Arrow, crossbows Bolt), `isStrikeAmmo`, `spendStrike`).
  - Armory: `catalog.ts` (`buildCatalog(weapons, armor, items | null)` → `CatalogEntry[]`, one shape for everything; ids: weapons/ammunition/shields/items keep theirs, armor pieces are `setId:slot` (what `baseItem` uses); enchanted items take damage, armor points (always the base piece's) and weight from their `baseItem`, artifacts without one get their weapon type's stats + `damageBonus`; `parseUsesText`; `filterCatalog` (accent-folded name words, select filters, price range: no price fails it), `sortCatalog` (unknown last), `pageOf` (50), `filterOptions`). `CatalogEntry` also has `potion` (`{ quality, poison, effects }` for potions, poisons and brews), `ingredientEffects`, `enchantment.strikeDamage`, `armorRating` and `enchantCapacity` (highest spell level rank it can be enchanted with; null when enchanted or not enchantable). `enchantment.ts` (charge and uses: `chargeOf`, `maxUses`, `currentCharge`, `chargeChange`, `itemUses` (`{ kind: 'charge', charge, full, cost, left, max }` or a counter), `chargeAfterLongRest`, `chargeAfterRecharge`, `canRecharge`, `soulProblem`, `RECHARGE_DC` 10). `enchant-capacity.ts` (clothing quality Common 1 ... Exquisite 4; weapons and ammunition by the material's damage bonus in `weapons.json` materials, +0 Novice ... +4 Master (the book's table follows it; Goblin/Riekling/Huntsman Apprentice, Nordic Silver/Adamantium Journeyman, Stalhrim Master); armor and shields by rating 1-2/3/4/5-7/8; parchment Master). `enchanting.ts` (making items: `kindOptions` (Strikes: weapons and ammunition; Used: anything but parchment and ammunition; Constant: armor, shields, clothing with a soul of 400+; Scroll: parchment only), `spellFitProblem` (capacity, Constant needs a `constant` spell, Strikes no spell on yourself), `scaleBounds`, `fullChoice`, `scaleFactor`, `spellCost`, `totalCost`, `fullChargeFor` (+1 use with Master Enchanter), `enchantUses` (Constant none, scroll 1), `makerSaveDC` / `makerSpellAttack`, `enchantDC` (10/12/14/16/18, +4 Constant, +4 second spell (higher level), −2 scroll), `readDC`, `ammoPieces`, `enchantFeatures`, `nameProblem`, `suggestedName`, `enchantmentText`, `scaledSpell`, `customEntry`, `withCustomEntries`, `customKey`).
  - `dice.ts`: `rollDie`, `rollAttributeSet` (4d6, `dropped` = index of the lowest), `attributeSetScore`, `rollAttributePool` (8 sets), `rollWarwyrd` (3d4), `warwyrdValue`. They take a `random` function; the app passes `DICE_RANDOM` (Math.random), tests a fixed sequence.
  - `features.ts` (the feature engine, pure): `activeFeatures({ levels, race, birthsign,
    fightingStyle })` (from `levelState`, so levelling down removes them; the Fighting Style
    feature carries the chosen style's modifiers), `appliedModifiers(features, toggles,
    conditions | null)` (null = an early pass with only modifiers without `when`), `featureUses`,
    `featureCost`, `spellCostParts` (free -> half (round up) -> times (round down) -> minus, every
    reduction min 1, free = 0; parts labelled with the feature: "Efficient Casting -1"),
    `bonusParts` (ac, save, movement), `weaponHitBonuses` / `weaponDamageBonuses` /
    `weaponDamageDice`, `saveDCBonuses`, `spellCritWidening`, `notesFor`, `featureFortifyEffects`,
    `checkBonuses`, `featureDefenses`, `automated`. Damage types, `netDefense` and `damageTaken`
    are in `defenses.ts` (physical, fire, frost, shock, poison, magic; see Data). Specs:
    `features.spec.ts` (Efficient Casting 5 -> 4, 2 -> 1; Apprentice 18 -> 16; Arcane Resilience;
    Archmage 36 -> 32; Mender stacking; halves; free; uses).
  - The existing rules take feature parts as an `extra` input: `armorClassParts`,
    `attributeCheckParts`, `skillCheckParts`, `passiveParts`, `savingThrowParts`,
    `weaponHitParts`, `weaponDamage`, `SchoolExtras.dcExtra`, `movementWithLoad(speedMod, tier,
    bonus)`; `proficiencies` takes `featureSaves`.
  - `exertions.ts` (Basic Rules, Fatigue Costs): `powerAttackCost` (short blades 1, two-handed 3,
    others 2; dual wielding 3). **They follow the load** (Encumbrance table; Feather and Burden
    count): Burdened adds 1 to a sprint (before features), Heavy refuses Sprint and Leap,
    Overloaded every exertion, power attacks too; the reason is written on the sheet.
    `exertionCost` (feature `value` sets it, `minus` lowers it, min 1:
    Conditioned), `exertionProblem` (Weary or Collapsed: refused; never overspend),
    `shieldBashDice` (1d4 / 1d6 / 1d8 by shield type), `canDualWield` (two Light one-handed
    weapons, or any one-handed with `dualWieldAny`). `dice-expression.ts`'s `DamageFormula` has an
    optional `rerollLow` (Two-Handed: dice of 1-2 rolled again once, shown in the detail).
- Rule decisions not spelled out in the books:
  - Percentage bands (fatigue, encumbrance) start just above the previous band, so 49.5% fatigue is Winded and 25.1% load is Burdened.
  - Only the racial armor bonus of the armor type that decides AC counts; the Unarmored bonus only when no armor is worn.
  - Heavy and Overloaded encumbrance give -1 to Agility in AC, applied before taking the lower mod for heavier pieces, and only once even when the Thief adds Agility twice.
  - Without a cuirass the heavier-pieces rule doesn't apply; on a type tie with equal mods, the higher racial bonus decides.
  - Shield AC adds whether or not armor is worn.
  - Movement is at least 5 ft.
  - Thief Expertise goes to two of the character's skill proficiencies (fixed + chosen), not weapon skills. Fence's Eye and Bard Learned expertise ("two more skills"): any skill the character is proficient in at that level, except weapon skills, without expertise yet.
  - Levelling: each level from 2 adds one hit die roll (rolled by the site by default, typed 1..die max, or the average d12 7 / d10 6 / d8 5) + the Endurance mod the character had **at that level** (min 1), base magicka (Basic Rules, Magicka: level 1 Int + Int mod, every later level half that level's Int, rounded down, + that level's Int mod, min 1; percentages from race and birthsign (Breton +25, High Elf +75, The Mage +25, The Apprentice +75, The Atronach +100) still apply once to the whole base pool; Int 16 (+3): level 1 = 19, level 5 = 63, level 10 = 118; High Elf + The Mage ×2: level 10 = 236) and one hit die. **Not retroactive** (Basic Rules: each level adds to the total): an ASI counts from the level it's taken, so an Endurance ASI at 4 raises the health of levels 4+ only and Int 16 -> 18 at level 8 gives 19 + 6 × 11 + 13 = 98 base magicka, not 19 + 7 × 13. The scores per level come from `attributesByLevel` (the sheet's `SheetView.healthByLevel` shows each level's health; the level page's End mod includes that page's ASI). Current attribute damage, Drain and Fortify still recalculate the pools (Spellbook, Damage/Drain Attribute): they shift every level's score by the same amount. Hit die healing on a short rest uses the End mod at the time of the rest. ASIs: +2 to one or +1 to two different; no normal score (before damage and Fortify) may go above 30 (Basic Rules: scores 1-30). Levelling up raises current Health and Magicka by what their maximums rose (`resources: null`, full, stays full); levelling down clamps Health, Magicka, Fatigue and hit dice spent to the new maximums. Gold is never refunded.
  - Known spells above what the level allows (caster track, a lost specialty or Learned school) stay known, marked "Too high for your level: <reason>" and can't be cast (`SpellView.tooHigh`); scrolls can always be read. Gear from a lost grant gets the existing "can't use" flag; nothing is unequipped.
  - School expertise (Battlemage, Healer, Spellsword, Wizard's devoted schools: the school's skill id in `proficiencies().expertise`) doubles Prof on spell hit rolls and the Spell Save DC (Classes: "For a magic school it applies to the hit roll and your Spell Save DC"); Mage School Focus adds +1 to both (+2 when School Focus (2) picks the same school again). `spell-rolls.ts` takes them as `SchoolExtras`.
  - Spell Mastery (Wizard 17): one Apprentice and one Journeyman spell the Wizard already knows, from the devoted schools (if none is known, the page says to learn one on the Spellbook first). The Apprentice one costs no magicka (`SpellView.cost` 0); the Journeyman one has "Cast free" once per short rest (`powerUses['feature:spell-mastery']`, reset by short and long rests).
  - Shouts (Tongue, Graybeard): picked on the level pages (the list's own shouts plus 'Both', not Call of Valor / Bend Will, which come automatically at 17), listed with their 1/2/3-word effects in the Features tab. Shouting and the Voice: see Shouts (`rules/shouts.ts`) below; `knownShoutIds` is for shouts learned outside levelling (not used yet).
  - **The Tongue and the Graybeard are Nord only** (`requiresRace` on the subclass in classes.json; `subclassProblem` in `rules/levels.ts`, "Only Nords can choose this"): refused in the level logic, not pre-filled from `rememberedLevels`, disabled in the dialog. The app only, the rules don't check it. A non-Nord who already has one keeps everything; a notice on the sheet says how to change it, nothing is removed.
  - **"Magicka effects that aren't elemental" means not fire, frost, shock or poison** (High Elf, The Apprentice, Breton, Resist Magicka, Magickguard; damage type `magic`): none of them touches poison. The books and the app's texts name the four types; only the Orc's Thick Skin says "non-elemental".
  - The fatigue band modifier applies to every d20 roll except initiative. Initiative is d20 + Agility mod only.
  - Skill check: d20 + the skill's attribute mod (Hand-to-hand: the higher of Str and Spd) + Prof if proficient (doubled with Expertise) + racial skill bonus + fatigue, and -1 on Agility rolls when Heavy or Overloaded. Save: d20 + mod + Prof if favored + fatigue.
  - Racial weapon and school bonuses add to hit rolls only, never damage or save DC. Spell save DC = 8 + Prof (class school; doubled with school expertise) + the school's attribute mod + School Focus.
  - The Warwyrd adds to melee weapon hit rolls only (not Marksman weapons).
  - A natural 20 on a weapon or spell hit is a critical (Keen weapons 19-20; class features that widen the range come later): the damage dice are doubled, not the modifiers. A natural 1 misses. With advantage or disadvantage all of this looks at the kept die.
  - Enchantment charge: a long rest gives each enchanted item 1 use's worth of charge back, 2 if proficient in Enchant (never above full); a short rest nothing. A soul gem holds one soul (the player types its value, up to `holdsUpTo`; Azura's Star 600). Recharging is an action and a DC 10 Enchant check: success adds the soul's value as charge (never above full), failure nothing; the gem is used up either way, Azura's Star is emptied instead (Soul Saver on 11+ keeps the soul after a failure).
  - Advantage and disadvantage (Basic Rules, Combat): **every d20 roll asks first**: Normal /
    Advantage / Disadvantage (`RollModeDialogService`, `parts/roll-mode-dialog.ts`). **Pre-selected
    only from what always applies at that moment and the sheet knows** (`situation` null: Battle
    Fury, Reckless Attack, Feral Instinct, Steady Hands, Blinded, Prone, Invisible), with the
    reason ("Advantage: Battle Fury"). What depends on a situation ("against spells", Frightened's
    "while you can see...", Feint's one creature) stays on Normal as a one-click hint, "Advantage
    against spells (Arcane Resilience)", that selects its mode and is named in the Journal
    (`D20Choice.hint`, one at a time). Both kinds cancel out to Normal, with both reasons; a
    clicked hint counts for that, an unclicked one doesn't. The player can always pick another
    mode. `logic/roll-modes.spec.ts` lists every source's group: update it with new ones. Two d20, the
    higher or the lower kept; criticals, natural 1s, Keen / crit ranges and roll floors use the
    kept die. "Enter my own dice" takes one d20, or two with advantage or disadvantage. Pure logic
    in `rules/roll-mode.ts` (`ModeSource`, `suggestMode`, `hintsOf`, `hintText`, `modeText`, `ownDiceProblem`,
    `conditionAttackModes`, `conditionCheckModes`) and `rollD20`'s `mode` / `dice`.
    - Sources are data: the `rollMode` feature modifier (`on` save / check / attack / initiative,
      `mode`, optional `attribute`, `skills`, `weapons`, `situation`), read by `featureModes()`,
      plus conditions; in `SheetView` as `modes` / `saveModes` / `checkModes` / `attackModes`.
      Never write advantage on the character's own rolls as a `note`. Without `weapons`, an attack
      modifier counts for spell attacks too.
    - **Ask before paying**: `roller.choose(request)` (null = cancelled, nothing is spent), then
      the cost, then `roller.rollD20(request, choice)`; `roller.askD20` does both when nothing is
      paid in between. Each cost is paid once, whatever the mode.
    - One journal line: "Iron Longsword attack with advantage (Invisible): 17 / 6 → 17 + 5 = 22".
    - Rerolls (Indomitable, Brawler's Luck) keep the mode without asking; only a player using their
      own dice is asked for new ones. Plain d20s without the choice: Soul Saver and
      death saves.
  - Enchanting features: Steady Hands (Knight 14) is advantage on the check to make an item or a potion (not recharging); Artificer (Enchanter 3) adds +2 to every Enchant check (making, recharging, reading scrolls) and makes enchanting take 10 minutes; Soul Saver (Enchanter 6) after a failed make or recharge check, d20 11+ keeps the soul; Master Enchanter (Bard 9) adds one use's worth of charge to items the Bard makes. Deep Charge (Enchanter 9): made items' charge = soul × 1.5, rounded down (`fullChargeFor`). Overcharge Item (11): one extra use, and the player picks "Roll dice twice" or "DC +2" (`rules/overcharge.ts`). A Used enchantment: "Overcharge…" next to Use charge opens the two choices, both uses are spent at once and the roll follows (dice count doubled, modifiers once; or the raised save DC in the result, e.g. "Save DC 14 (12 + 2, Overcharge)"). A Strikes one (weapon or picked arrows/bolts): the Attacks panel's "Overcharge the strike (+1 use)" select, spent with the strike by the next damage roll (`hitSpend`'s `overcharge`, `spendStrike(..., 2)`: two uses, or two pieces of ammunition across stacks; with only one left the strike goes off without it and says so), then cleared. The log line names the choice ("overcharged ..., its dice rolled twice" / "DC 14 (12 + 2)"). Dice twice stacks with a critical hit (Classes: an overcharged 1d8 is 4d8 on a critical). Lesser Bindings (14): Constant from a soul of 200 (`constantMinSoul`). Scroll Hoard (17): the power picks a known spell up to Journeyman and writes a full-strength scroll on Blank Parchment (`hoardScroll`, maker's DC and attack, `fades: true`) in one batch with the use; the long rest batch (`longRestCharges`) removes fading scrolls. Master Artificer (19): made items' DC and attack +2 (`Maker.bonus`); once per long rest the Enchant dialog also offers unknown spells up to Expert from carried scrolls ("from your scroll", one per item), and a success uses up one scroll and the feature's use in the same batch (a failure breaks the gem only); its Use button points there. Master Enchanter (Bard): "Recharge with magicka" on charged items, 3 charge per point, only what fills it (`magickaRecharge`, the magicka in the same batch's play state).
  - Enchanting: the maker's save DC = 8 + Prof (if proficient in Enchant, not doubled by Expertise) + Int mod, spell attack = Prof + Int mod; the check itself is the Enchant skill check (Expertise doubles Prof, fatigue band). Ammunition takes Strikes only (one use per piece). An equipped item that gets enchanted becomes a new, unequipped document. Homemade scrolls are read with the existing Read flow against the DC of their (highest) spell level and cast with the maker's DC/attack at the scaled strength (both spells with two). Unique items' charge and cost come from `usesText`; "—" can't be recharged. Filling one gem of a stack splits it off as its own document.
  - Scrolls: reading is an Enchant check (Int mod + Prof if proficient + fatigue) against `readDC`; success casts at DC 13 / +5 with the hit/damage follow-ups, failure crumbles the scroll; one is used up either way and no magicka is spent. A Sorcerer level 2+ with Scroll and Ring always succeeds, as a bonus action. The result shows in `RollResultDialogService` (`parts/roll-result-dialog.ts`), not a popover on the Read button (the row is gone after the last scroll): a CDK dialog over the inventory on tablets and up, centred on phones, `role="alert"`, open until Close or Escape (not a click outside), focus back to Read or the inventory panel. **Every inventory action that can use up its row shows its result there** (`resultInDialog` on `<app-roll-button>`: Drink, Eat, Apply, Recharge, Enchant…). Popups whose content can grow carry `(appResized)` (`parts/resized.ts`) to stay on screen. A refusal on a row goes once anything on the sheet changes. The headline (`RollOutcome.headline`, success/failure colour) says "Success – you cast Firebite", "Failure – the scroll crumbles" or "Success (bonus action, no check)"; the note has the spell's facts and text at the scroll's strength (`scrollDetails`).
  - Death saves (Basic Rules, "Dropping to 0 Health"; `rules/death-saves.ts`): `deathSaves { successes,
    failures, massive }` on the play state, only used at 0 Health. The roll is a plain d20 (10+ a
    success, 9- a failure, 1 two failures, 20 back with 1 Health and the saves reset). Damage that
    gets through at 0 Health (after defenses and temporary Health) is a failure, two with the
    "Critical hit" checkbox (in the Health controls, only at 0). Three successes show Stable, three
    failures Dead (failures win): the roll stops, but nothing is locked or deleted and the boxes can
    always be ticked by hand. The d20 and "each turn" are the player's job, nothing is counted.
    - Damage while Stable clears the successes and adds the failure (Basic Rules).
    - **Instant death is the DM's call, decided on purpose**: when a hit takes the character from
      above 0 to 0 with at least the maximum Health left over, the sheet only warns ("Massive damage:
      ... the DM decides") on the result, in the panel (`massive`, saved so it survives a reload) and
      in the Journal.
    - `resetDeathSaves()` (`logic/actions.ts`) clears them once Health is above 0 and adds "; death
      saves reset" to the journal line. `SheetStore.apply`, `inventoryWrite` and `levelWrite` all call
      it: any new path that writes the play state must too.
  - Custom dice roller (`rules/custom-roll.ts`, `parts/dice-roller-dialog.ts`): 1-20 of one kind of
    die and a modifier. It only writes a journal line ("Custom roll: 2d6 + 1 → 4, 3 + 1 = 8"), never
    the play state; the last 10 rolls live in `DiceRoller` (provided by the page) for the visit.
  - Collapsed (fatigue 0): attacks, casting and checks are refused ("Collapsed: you can't act"); saves and initiative still roll.
  - Conditions: Unconscious, Paralyzed, Stunned and Collapsed can't act (attacks, casting, checks, powers, enchantment uses, reading scrolls are refused with "<Condition>: you can't act"); drinking and using items stays allowed (an ally may pour a potion). Unconscious, Paralyzed and Stunned fail Strength and Agility saves automatically (logged, no roll). Silenced can't cast spells, but scrolls, enchanted items and potions work. Blinded, Prone and Invisible pre-select advantage or disadvantage on attack rolls, Frightened is a hint on attacks and checks; checks keep the reminder that those needing sight fail while Blinded.
  - Class gear: armor only of the class's types (and the subclass's from level 3); shields need Block (class, subclass or a racial Block bonus) and the shield's armor type; weapons only with a weapon proficiency (Monk: one-handed Blunt Weapons, thrown Marksman). The Basic Rules and Classes both say so. Forbidden items can be bought, added and carried, never equipped; ones already equipped are ignored for AC and attacks and flagged in the inventory, never unequipped automatically.
  - **Argonians and Khajiit** (Basic Rules; `beast` in races.json, `Proficiencies.beast`): no boots, shoes
    or closed helmets, enchanted and unique ones too. `usableProblem` refuses them with the reason, so
    ones already equipped give nothing (no "Use charge" either); carrying, trading and selling are fine.
    Helmets have `open` in armor.json, and in items.json when they have no base item (the others follow
    their base helmet); `logic/beast-races.spec.ts` pins the whole list, so a new helmet needs the flag
    and a line there. Custom helmets: `stats.open`, missing = closed. Bound Armor stays a full set for
    them (Spellbook: any character can wear it).
  - Alchemy: a quality missing from a potion row (Swift Swim and Feather have no Standard) uses
    the next weaker one's strength with the rolled quality's duration; Fortify Attack uses the
    brewed-only table at every quality. Single-strength effects (Cure, Dispel, Detect,
    Telekinesis, Water Breathing/Walking) have the rolled quality's duration (cures, Dispel,
    Restore, Poison and Damage work at once). Harmful = Burden, Paralyze, Silence, Poison,
    Vampirism, Drain/Damage/Weakness. A potion with Vampirism is never a poison ("doesn't work as
    a poison"). Calcinator adds to Restore/Fortify Health, Magicka, Fatigue, Poison, Drain Health,
    Drain/Damage Fatigue and Drain Magicka ("3d6" -> "3d6 + 2", "all of it" unchanged). Alembic only
    on non-poisons; a side effect it removes isn't in the potion, so it isn't learned. Retort:
    helpful effects with a duration last as the next quality (Exclusive 12). The brew check is
    the Alchemy skill check parts (Int, Prof doubled by Expertise, racial skill bonus, fatigue)
    + the Mortar and Pestle; Steady Hands is advantage; it is refused when the character can't act.
  - Passive Perception = 10 + Luck mod + Prof (doubled with Expertise) + racial Perception bonus; Bargaining the same with Personality and Mercantile. No fatigue band or encumbrance (nothing is rolled).
  - Learning spells (Classes, "Spell levels"): in schools the character is proficient in, the highest spell level comes from the caster track (`casterTracks`: Full 1/3/6/10/15, Half 1/4/8/13/never, Minor 3/6/11/17/never; the class level at which each of Novice..Master can first be learned). The class's `magicSchools` use `cls.casterTrack`; a subclass's granted schools (from level 3) use its `schoolTrack` (all "Minor caster track" in the text: Crusader, Acrobat, Nightblade, Psijic Mystic, Witchhunter). Any other school: Novice only, at any level, cast without the proficiency bonus.
  - Bard Learned (level 10) / Learned (2) (level 15): one extra school each where Novice and Apprentice spells can be learned. **Learning only: those spells are cast without the proficiency bonus** (casting uses `proficiencies().schools`, which never includes Learned schools). The chosen schools are picked on the level pages ('learned-school', 'learned-2-school' in the level history); the sheet and the Spellbook pass `levelState().learnedSchools` (and the tales) to `canLearn`.
  - Attribute rows show the modifier and the check bonus separately: checks and saves include the fatigue band, so a Fresh character's +1 mod is a +2 check.
  - Feature decisions (2026-12-11): spell cost reductions as above (Efficient Casting and Mender
    stack; Archmage x0.9 rounded down); free casts cost 0. The Atronach's Wombburn blocks
    Meditation's magicka (the item's +1 use still works). The Health Damage control has a damage
    type select that applies `netDefense` (see Data, Combining defenses). Battle Fury is refused in heavy armor without Iron Hide, also in heavy armor still on after its proficiency is lost. Trader's
    Eye: -10% on Armory and Spellbook purchases, rounded down. Missing DCs: 8 + Prof + Pers / Wil /
    Pers mod (Eye of Fear, Blessed Word, Mantle of Majesty); Trader's Eye takes 10% off the
    total, rounded down (`discountedPrice`, `SheetView.priceDiscount`, the Spellbook's
    `learnPrice` from the tales), and the log line names it; Binder / Bound Commander add
    "lasts twice as long" to bound spells (text only) and double a summon's duration text; Command the Dead uses the Conjuration
    Spell Save DC; Star-Curse is a Destruction spell attack; Lover's Kiss costs half the current
    fatigue, rounded up. Deadeye stacks with Keen (18-20). Jack of All Trades applies to Passive
    Perception and Bargaining, not initiative. Indomitable / Contingency are offered on every
    save. Non-Monk unarmed strikes (batch 4): 1 + the higher of Str and Spd mod. Summons and
    companions: see Data.
  - Exertions and attacks (batch 2): a power attack takes the place of an attack, pays its
    fatigue first, then rolls to hit; its damage adds one weapon die. Dual wielding: the second
    equipped Light weapon is the off-hand attack (a bonus action) and adds no attribute mod to
    damage (Twin Blades does); its power attack costs 3. Block (with a shield, a reaction) rolls
    the Block skill check; a shield bash hits with d20 + Str + Prof (if proficient in Block) +
    fatigue and deals 1d4 / 1d6 / 1d8 + Str. Block shows in
    Exertions and in Features > Reactions, for a usable shield (a bound one too) or Parry, both through
    `<app-exertion-row>` (`parts/exertion-row.ts`). Heavy armor's 1 fatigue per round is paid by hand
    ("Pay 1"); features that remove it say so. Feature crit ranges stack with Keen (Blade
    Discipline 19-20, Master's Precision 18-20). Potent Draughts and Knightly Training are notes
    on Drink (potions are still applied by hand).
  - Thief and Assassin (batch 3): Opportunist and Sneak Attack are damage options (Writ of
    Execution on adds a "vs your mark" option with +1 per die; Spell Strike offers Sneak Attack on
    melee spell attacks; Absorbing Blade restores 1 magicka per Sneak Attack die when rolled).
    Roll floors (`rollD20`'s `floor`: Master Thief, Untouchable) show as "d20 (4 → 10, Master
    Thief)". Uncanny Dodge is a "Halve it" checkbox in the Health Damage control (halved, round
    down, before temporary Health and defenses; logged). Rogue Parry: Block with a one-handed melee
    weapon and no shield, Speed mod instead of Agility (so a heavy load's Agility penalty doesn't
    count), shown as "Block (Parry)". Brawler's Luck (reroll) and Silent Death
    (critical) are follow-ups on attack hit results. AC notes (Lord of Shadows, Champion of the
    Faith) show under Defenses.
  - Barbarian and Monk (batch 4): unarmed strikes are attack rows after the weapons for
    everyone (`rules/unarmed.ts`, synthetic weapons with skill 'Hand-to-hand', item id
    `unarmed` / `unarmed:bite`): hit with the higher of Str and Spd + Prof with the Hand-to-hand
    proficiency; damage 1 + that mod (no dice), the Monk's Martial Arts die + mod, Argonian Bite
    1d6 + Str, Khajiit Claws 2d6 + Spd. Brutal Critical adds one weapon die on a critical, never
    doubled (`DamageOption.noDouble`). `requires` / `refusedWhen` are checked ("Only while Battle
    Fury is on", "Not in heavy armor"; Iron Hide's `allowInHeavyArmor` lifts it). Relentless Fury
    rolls the End save (DC 10 + 5 per earlier try, counted in `powerUses` until a long rest;
    success sets Health to 1). Disciplined Breath picks a technique and pays its fatigue. Damage
    options without dice (Stunning Strike, Mystic Strike, Rending Claws) are offered with their
    cost and DC and put in the damage result's notes. Rolling initiative runs Second Breath and
    Living Legend (`initiativeTriggers`).
  - Shouts (`rules/shouts.ts`): Shout with 1-3 words up to the limit, in Features and in the
    Actions block, each with its own Shouts tab; the result has the effect, the Voice DC (8 + Prof + End) and "Roll 4d6" when the
    text has dice. The Voice is kept in `powerUses` (`shout:voice` = the words while recovering,
    4 = ready at the start of your next turn; `shout:<id>` for Storm Call / Call of Valor, once per
    long rest, whatever the Voice does). After one or two words the player presses "Voice ready";
    **three words lock it until a short rest** ("Recovers on a short rest"). Kynareth's Breath: three
    words -> the 1d4 rounds state, anything shorter -> state 4 (which it can't speed up). Master of the Way: a checkbox on a
    three-word shout (`voiceKept`, `SheetView.voiceKeeper`), the Voice stays ready and the use is
    spent. Dragon Aspect (`voiceEachTurn`): turning it on releases a lock and every shout while on
    gives state 4; so does Throw Voice with three words (its text). Silence doesn't stop a shout; can't-act conditions do.
  - Meditation (Mage 2): an option of the Short rest control, once per long rest: magicka + 5 x
    level (never above max) and one carried enchanted item 1 use back (charge items + the cost
    per use, capped at full; counted items one use fewer spent), all in one inventory batch
    (`InventoryCommit.state` carries the whole play state; `meditationItemChange`,
    `meditationItems`). Song of Rest (Bard 7) is a Short rest option too (+1d6 / 1d8 Health).
  - Short rest: fatigue back in full; each hit die spent heals its roll + End mod (minimum 1); hit dice available = level - spent. Long rest: health, fatigue, hit dice and every power back ("per day" counts as a long rest), magicka too except The Atronach. Fortify effects stay until removed.
  - Effective attribute = final score - damage + Fortify, 1-30 (Basic Rules; older characters may hold damage down to 0: `countedDamage` reads it as 1); Restore never goes above the final score. Fortify Health/Magicka/Fatigue raises the max and the current value; removing it clamps the current value. Fortify Magicka is added after the magicka percentages.
- `src/app/core/` (accounts):
  - `firebase.ts`: the only place that starts Firebase (`firebaseApp()`, `firebaseAuth()`, async `firestore()`), created on first use. Always the real project: the app has no emulator setup (only `firestore-tests/` uses the emulator, see Commands).
  - `auth-backend.ts`: `AuthBackend`, a logic-free wrapper around the Firebase SDK calls. Tests replace it through DI, because the Angular test runner can't `vi.mock` modules. Put decisions in `AuthService`, not here. Besides sign-in/up it has `passwordPolicy()` (`validatePassword(auth, '')` → the console's `customStrengthOptions`) and, for account deletion, `providerIds()`, `authTime()`, `reauthenticateWithPassword`, `reauthenticateWithGoogle`, `deleteProfile(uid)` (dynamic Firestore import) and `deleteCurrentUser()`. `ensureProfile(uid, name)` creates users/{uid} only when it's missing (`getDoc` first: a `setDoc` on an existing profile would be judged by the update rule and refused); `AuthService` calls it after sign-up, every sign-in and once per session restore, so older accounts without a profile get one.
  - `firestore-errors.ts`: `withTimeout` (`WRITE_TIMEOUT_MS` 15 s, `WriteTimeoutError`), `writeErrorMessage` (permission denied, blocked (`unavailable` or a failed fetch while online: `BLOCKED_DATABASE_MESSAGE`, shields / ad blocker), offline, timeout, else the code), `logWriteError` (`console.error` with the Firestore code and message), `reportWriteError` (both). Every "Couldn't save / create / delete" in the UI goes through it, so the real reason is logged and shown, and no button stays on "Creating…" (finishing a character also checks whether the write landed after all).
  - `password-policy.ts` (pure): `PasswordPolicy`, `FALLBACK_POLICY` (the console policy, used when it can't be read), `policyFromFirebase`, `checkPassword(password, policy)` (the checklist lines; same A-Z / a-z / 0-9 tests as Firebase, the max length only listed once exceeded), `missingRequirements`.
  - `notice.service.ts`: `NoticeService.show(text)` / `take()`, a one-off message for the next page (the home page shows it, e.g. "Your account was deleted.").
  - `auth.service.ts`: `user` signal (`undefined` while the session loads, `null` signed out, else `AppUser`), `ready()`, `signIn`, `signUp` (also sends the verification email), `signInWithGoogle`, `signOut`, `needsVerification`, `sendVerificationEmail` (60 s cooldown, `resendAvailableAt`), `refreshUser` (reloads the user and refreshes the ID token so rules see `email_verified`), `sendPasswordReset` (succeeds whether or not the email has an account), `clearUser()` (after the account is deleted), `passwordPolicy()` (falls back to `FALLBACK_POLICY`). Display names are trimmed to 60 characters (`cleanDisplayName`). `AppUser.emailVerified` is true for Google accounts.
  - `auth.guard.ts`: `authGuard` (signed-out users go to `/login?returnUrl=...`), `verifiedGuard` (unverified users go to `/verify-email?returnUrl=...`), `guestGuard` (for `/login`; the login page also leaves on its own, through an `effect`, as soon as a user is signed in and no sign-in is running, e.g. when the session finishes restoring after the page opened), `safeReturnUrl` (only in-app paths).
  - `auth-errors.ts`: `authErrorCode(error)` and `authErrorMessage(error, online?)`. A request that never reached the server (`isBlockedRequest`: `auth/network-request-failed`, an internal error from a failed fetch, a raw "Failed to fetch") shows `BLOCKED_SIGN_IN_MESSAGE` (shields / ad blocker) while online; blocked and unrecognised errors are logged with their real code (`logAuthError`).
  - `app-error-handler.ts`: `AppErrorHandler` (the app's `ErrorHandler`) skips AbortErrors (cancellations such as "signal is aborted without reason") and logs everything else as Angular does. On Create account, the login page replaces the `auth/password-does-not-meet-requirements` message with what exactly is missing (after reading the policy again).
  - `unsaved-changes.guard.ts`: `unsavedChangesGuard` (`canDeactivate`) calls the page's `canLeave()` (`CanLeave` interface). It imports nothing heavy on purpose; the page asks the player.
- Routes (`app.routes.ts`, all lazy-loaded): `/` home, `/login` (sign in, create account with the live password checklist (submit disabled until it is all met), and the "Forgot password?" view), `/dashboard`, `/account` (`authGuard` only, so unverified accounts can delete themselves; "Account" link in the header), `/verify-email`, `/characters/new` and `/characters/:id/create` (character creation, `unsavedChangesGuard`), `/characters/:id` (the character sheet, a full-screen work page with no background, `unsavedChangesGuard`, `data: { fullWidth: true }` lifts the shell's max width), `/spellbook` (public, no guard; `?character=:id` arrives as the `character` input; "Spellbook" link in the header for everyone), `/campaigns/new` (`pages/campaign-new`, the shared `<app-campaign-form>`), `/campaigns/:id` (`pages/campaign`, the DM's page, `dmGuard`; a normal page with a background), `/campaigns/:id/run` (`pages/campaign-run`, the DM screen, `dmGuard`, no background; see Data, Campaigns, part 3), `/campaigns/:id/journal` (`pages/campaign-journal`, the party Journal, `authGuard` + `verifiedGuard` + `unsavedChangesGuard`, a background; the page itself checks the user is the DM or a member), `/campaigns/:campaignId/party/:id` (the DM's read-only copy of a party member's sheet, `dmGuard`, no background; see Data, Campaigns, part 2), `/encounters` (`pages/encounter-library`, the DM's encounter library, `authGuard` + `verifiedGuard`, a background; see Data, Campaigns, part 4), `/items` (`pages/item-library`, the DM's custom items, `authGuard` + `verifiedGuard`, a background; part 6), `/armory` (`pages/armory`, the view-only Armory, `authGuard` + `verifiedGuard`, a background; part 6), `/join` and `/join/:code` (`pages/join`; `/campaigns/join` redirects there). `/characters/new?join=<code>` carries an invite through creation (kept per draft in localStorage, `join-memory.ts`) and sends the request when the character is finished; refused, the sheet opens with `?join=<code>` and its campaign dialog. Everything under `/characters` and `/campaigns` is behind `authGuard` + `verifiedGuard`. `withComponentInputBinding()` is on, so route params such as `:id` arrive as `input()`s. Pages live in `src/app/pages/`. The app shell shows a verification banner on every page except `/verify-email` for unverified users; it and the verify page share `<app-verify-email-actions>` (Resend with countdown, "I've verified").
- Characters in Firestore: `services/character-backend.ts` (`CharacterBackend`, logic-free like `AuthBackend`, replaced by fakes in tests): `newId`, `saveDraft` (whole document, stamps `updatedAt`), `saveNewCharacter` (stamps `createdAt` + `updatedAt`), `get`, `watch(id, next, error)` (live, the DM's party views), `listMine(uid)` (`where ownerId == uid`, sorted in the app so no composite index; the dashboard also shows each character's campaign or "Request sent: <name>"), `savePlayState(id, state)` (`updateDoc` of the play state, removes `knownSpellIds`), `watchInventory` (live; `toInventoryItem` skips documents without a `catalogId`), `setEquipped`, `commitInventory(characterId, { create?, update?, remove?, playState? }, log)` (one `writeBatch`: the item writes, the play state (gold) when it changed, and the log entry, all or nothing), `learnSpell(characterId, playState, log)` (the same batch with only the play state (known spells, gold) and the log entry), `saveLevel(characterId, { level, levelHistory, rememberedLevels, playState }, log)` (one batch: the character with the level fields and the play state, the old level fields deleted, and the 'level' log entry), `deleteCharacter({ id, status, ownerId, campaignId })` (leaves its campaign and deletes its join request first, marks an active character 'deleting', then inventory, then log, in batches of 450, then the document; safe to run again after a failure).
- `services/session-channels.ts`: `CombatLog` and `InitiativeTracker` interfaces; `SessionChannelsFactory.open(character)` returns the character's own log (`characters/{id}/log`) and, in a campaign, `CampaignInitiative` (the encounter's order, `campaigns/{id}/initiative` + `encounter/current`, through `InitiativeBackend`), else `NoInitiative`; `ReadOnlyInitiative` wraps it for the DM's party sheet. Specs use `FakeInitiative` (`sheet-testing.ts`) and `FakeInitiativeBackend` (`campaigns/testing.ts`). The log listens newest first, last 200 (`LOG_LIMIT`). Timestamps come back as `Date`. It imports Firestore statically, so only lazy pages may use it.
- Character creation (`pages/character-creation/`):
  - `draft-store.ts` (`DraftStore`, provided by the page): `choices` signal, `patch()`. Nothing is saved before the first Next; `start()` creates the draft, then every change is saved 1 s after the last one, one save at a time, always the latest state, failed saves retried after 2, 4, 8 ... 30 s. `saveState` drives "Saving…" / "Saved" / "Couldn't save, retrying". Offline, a Firestore write doesn't fail, it waits, so a save still running after 10 s also shows the retry message (the SDK resends it; the store doesn't). `load(id)` returns 'draft' | 'active' | 'missing' (permission-denied counts as missing). `finish()` blocks draft saves, then writes the active character.
  - `logic/` (pure, tested without Angular): `steps.ts` (`stepProblems` per step = the "what's missing" messages, `canVisit`, `withStep`), `attribute-pool.ts` (assign pooled / type / clear, `attributeProblems`), `invalidation.ts` (`applyChange`: a new class clears chosen skills, Fighting Style, Expertise; leaving The Warrior clears its roll; unticking a skill clears its Expertise; reroll clears rolled scores, keeps typed ones; returns the patch and what is `lost`), `summary.ts` (`summarize`: every number in the summary and the attributes table, via the rules functions), `finish.ts` (`buildCharacter`), `testing.ts` (spec-only fixtures).
  - `creation-actions.ts` (`CreationActions`, `DICE_RANDOM`): `change()` asks before applying a change that loses something. Steps live in `steps/` (one component each, shared `step.scss`); `restore-input.ts` puts a radio/checkbox back when the player cancels. Lists are native radio groups (arrow keys). Attributes: drag a pooled score onto a row (CDK drag and drop) or use the row's "From pool" select; the Score field types a manual score.
  - The URL switches from `/characters/new` to `/characters/:id/create` with `Location.replaceState` on the first Next (no navigation, so the page keeps its state). The page warns on `beforeunload` and through `canLeave()` (after giving a pending save 3 s).
  - The Warwyrd is rolled when The Warrior is picked; there is no reroll. "Use this roll" highlights the highest die and shows "Result: N". "Enter my own roll" shows "Your roll (1-4)" right under it, focused when picked (not when a draft loads); anything but a whole number 1-4 shows an inline error and a step problem, so Next stays disabled. The selected option comes straight from the saved `birthsignRoll` (no local state). "Reroll all" for attributes is offered only until the player has gone past that step.
  - Rolled attribute cards: the total, then "Dice:" with four chips inside the card (the dropped die dimmed with `$dropped-die-opacity` and a "dropped" caption, no strike-through), then "Unused" / the attribute. The screen-reader text comes from `poolSetLabel` ("Score 15: dice 6, 6, 3, dropped 2; unused"). Cards are at least 8.5rem wide (2 per row on phones). The assignment table's fields have hidden `<label>`s, a "Pick" empty option and a "3-18" placeholder, and brighter `$color-input-border` borders. The Score field (6.5rem, room for the browser's spin arrows) only takes 3-18: non-digit keys are blocked, and `classifyScoreText` refuses anything that can't become a score (the field goes back to its last text); a lone "1" is shown but not saved, and is cleared on blur.
  - The review note is the Basic Rules "Starting Gear" text; keep it in line with the book.
  - The Spells step uses the shared spell rows (`app-spell-row`, "Free" in the actions column) grouped by school with the coloured headings.
- Character sheet (`pages/character-sheet/`):
  - `logic/` (pure, tested): `derive.ts` (`deriveSheet(character, state, items, data)` → `SheetView`, every number on the sheet; nothing derived is saved), `actions.ts` (every player action → `{ state, log }` or `{ problem }`: damage/restore pools (Health with a damage type and temporary Health) and attributes, add/remove effects, cast (with Overcharge), rests (`takeShortRest(state, view, rolls, { meditate, songOfRest })`), gold; `settle` clamps to new maximums), `feature-actions.ts` (`useFeature(state, view, key, { rolls, amount, choice, hitDice, spellId })` (checks, cost, a use, the results, one 'power' log line "Used X, spent 3 fatigue (0 of 1 left until your next long rest)"), `endFeature`, `diceFor`, `inputNeeded`), `items.ts`, `testing.ts` (spec-only).
  - `sheet-store.ts` (`SheetStore`, provided by the page): loads the character and 8 data files (`SheetData` includes `casterTracks` from classes.json), opens the inventory listener and the channels, `apply(result)` (sets the clamped state, autosaves, logs), `setNotes`, `writeLog`, `setEquipped`, `commitInventory(result)` (flushes the autosaver first when gold changes, sets gold optimistically, sends the batch, reverts on failure), `longRestCharges()`, `levelInput()` and `changeLevel(change)` (flushes the autosaver, sets the level, history and resources at once, one `saveLevel` batch, reverts and says why on failure). The catalog starts as weapons + armor (`catalogState` 'base'); `loadFullCatalog()` (a pending task) adds items.json through `ArmoryCatalogService` (`services/armory-catalog.service.ts`, cached) when the Armory opens or the inventory holds an unknown id. `inventory-actions.ts` (`InventoryActions`, provided by the page): buy, add, sell, drink, eat, drop, use charge, fill gem, read scroll, recharge (picks the item in `parts/recharge-dialog.ts`), brew (`parts/brew-dialog.ts`), rename, coat (`parts/coat-dialog.ts`, confirm before replacing a poison), wipe, and `weaponDamage(attack, ammoKey, critical)` (spends the strike and the poison, `roller.rollDamageGroup` rolls the weapon and strike together; `DamageOption.run` routes the hit follow-up through it). `commitInventory` also takes `learned` and `poisons` (play state, like gold: autosaver flushed, set first, reverted on failure); unequipping a coated weapon goes through it too. Pure logic in `logic/alchemy-actions.ts` (`eatIngredient`, `brewPickProblem`, `brewResult`, `renameBrew`, `coatWeaponResult`, `wipePoison`, `hitSpend`). The store keeps `itemsData` and `potionTable` once items.json is loaded. Pure action logic in `logic/armory-actions.ts` (each returns one `InventoryCommit` with its log line, or a problem) and `logic/items.ts` (`inventoryRows`: unequipped, unused, empty entries with the same `catalogId` are one row with the total; taking from a row takes from the largest document first). `logic/spell-text.ts` has the spell damage text and `scrollCast`. `autosave.ts` (`Autosaver`) is the DraftStore save loop (1 s debounce, retries 2...30 s, slow save = error after 10 s). `roller.ts` (`SheetRoller`): d20 and damage rolls with `DICE_RANDOM`, every roll logged; results carry follow-ups ("Roll damage", crit-doubled after a critical hit). `sheet-ui.ts` opens the Fortify form. `sheet-testing.ts` holds spec fakes (`FakeRollMode` answers the roll's choice with the pre-selected mode). The page loads through `PendingTasks`, so `whenStable()` waits for it in specs.
  - Levelling: `logic/level-wizard.ts` (pure, on a `LevelInput` = character, state, items, data): `levelTargets`, `levelChangeLabel`, `startDrafts` (remembered picks pre-filled), `levelPage` (one level: `gains` (features with text, proficiency change, newly learnable spell levels, automatic shouts), health, subclass, tale, ASI and feature choice slots with their options and problems; Next needs `problems` empty), `finalEntries` (keeps only the choices the level asks for), `levelUpSummary` (before → after rows from two `deriveSheet` runs, features, choices, spell levels), `levelUpResult`, `levelDownPlan` (what each removed level takes, the spells that become too high), `levelDownResult` → `LevelChange` (level, history, remembered, state, log: "Manami reached level 8 (Health +21, ASI: Intelligence +2)" / "Manami went down to level 3 (lost: Spell Mastery, ...)"). `parts/level-dialog.ts` (`LevelDialogService`, CDK dialog opened by `SheetUi.openLevel()` from the header's "Level" button next to the name): target select, then one page per level ("Level 6 · step 1 of 4", focus moves to that line), Back / Next (aria-disabled with the reason), the summary and "Confirm level up"; levelling down shows the warning page and a `.button-danger` "Level down to 3". Nothing is saved before the last button; the hit die is rolled once per page (switching back to "Rolled" never rolls again). The Features tab shows each feature's picks ("Your pick: ...") and the Shouts.
  - `parts/`: one component per panel (each style under the 4 kB budget): header (name with the Level button, then the dice roller's round d20 button (`die-icon.ts` draws the dice) and, right of it on every width, the hit dice and rests (`rests-control.ts`: hit dice left, a compact Spend select only as wide as "0 dice", Short rest, Long rest), then the defense: `ac-shield.ts` (original SVG shield, "Armor points 40 → +4" beside it when armor is worn, and the AC breakdown on hover/focus/tap: each worn piece with its points, the total ÷ 10, then the parts (`SheetView.ac.pieces`, `armorPoints`, `armorBonus`), Escape closes; the number and "AC" are SVG `<text>` placed from the viewBox by `ac-shield-geometry.ts`: the number `numberLift` (4 units) above the inner face's centroid, "AC" where it would sit under a centred number; its spec checks both stay inside the outline at the 60 px (375 px screens) and 72 px (768/1280) shield sizes), Initiative and Fortify AC, then Proficiency and Movement, then the Journal and Initiative drawer buttons with unread badges, then the save status; wraps on phones), attributes (`app-tab-block` "Core Attributes" (Score, Mod, Check columns, the fatigue band hint, Adjust: Damage/Restore/Fortify) / "Saving Throws" (`SavesList`)), skills (Passive Perception and Bargaining with their breakdown above an `app-tab-block` with the Basic Rules groups: Combat (combat + armor), Magic, Additional), proficiencies (`proficiencies-panel.ts` under Skills: Armor, Weapons, Magic ("Destruction: Full track, up to Novice"; "Other schools: Novice only, no proficiency bonus"), Saving throws, Skills (E = expertise) as `<details>` groups, closed on phones; each entry shows its source on hover/focus/tap; groups from `logic/proficiency-groups.ts` on `SheetView.proficiencySources` / `magicAccess`; no class grants tool proficiencies, so there is no Tools group), resources (bars, amount field, Fortify; the fatigue band (book names: Fresh, Steady, Winded, Weary, Collapsed, with the modifier) right of Fatigue's Fortify, coloured by `$color-band-*`; Fortify and the band wrap together), attacks, effects (removable badges), Effects & Afflictions (`afflictions-panel.ts`: badges with the book text, automatic ones dashed and not removable, one form for conditions, weaknesses, resistances and immunities; `affliction-strip.ts` shows them compactly under the header in every layout), Death Saves (`death-saves-panel.ts`: under that strip in every layout, so on every phone tab, only at 0 Health; the roll's result opens in `roll-result-dialog`, because a natural 20 removes the panel), spells (`spells-tab.ts`: search, School and Level selects (only what the character knows), "Castable now", "N spells", Clear filters, 10 per page with Prev / Page X of Y / Next, school sections with "(continued)"; pure logic in `logic/spell-list.ts` on the shared `spell-filter.ts`) / inventory (`inventory-tab.ts`: gold, load and "Brew potion…" (disabled with the reason without a Mortar and Pestle) above an `app-tab-block` of categories with counts (All, Weapons, Apparel, Potions & Poisons, Scrolls, Ingredients, Tools & Misc; `logic/inventory-filter.ts`), search (name, custom and base name), Rarity, Sort (name, value or weight, highest first), Equipped only, Enchanted only, Clear filters, 20 per page, page kept per tab; `inventory-item.ts` rows: Equip, Use charge, Drink, Apply (poisons; disabled with the reason on potions with side effects), Eat, Rename (brews), ingredients show `app-ingredient-effects`, scrolls `app-scroll-details` (`logic/scroll-details.ts`: school colour, facts, DC/attack, read DC; homemade scrolls at their bound strength via `scaledSpell`, the spell text in a `<details>`), Read, Fill/Recharge/Enchant… for soul gems (`enchant-dialog.ts`), Drop; a made item shows its base item under the name and "Charge 280/400 · 7 of 10 uses") / armory (`armory-tab.ts` + `armory-details.ts`: search as you type, category and the filters that apply to it, price range, sort, count, Clear filters, 50 per page, a row opens its details with Buy (disabled with the reason via `aria-disabled`) and Add (loot or gift), a quantity for stackable items) / features (`features-notes.ts`: sub-tabs Powers, Toggles, Reactions, Features & traits and Shouts (`shouts-list.ts`), empty ones left out, the last one kept per character (`tabMemoryKey(id, 'features')`); Powers, Toggles, Reactions as `app-feature-row`s (`parts/feature-row.ts`: uses "2 / 3 left · short rest", action, cost, duration, DCs, the inputs a use needs (amount, hit dice, spell, attribute), Use / Turn on / End, "Counted here; apply its effect by hand" when not automated), then Features and traits (picks, in-play reasons), then Shouts) / notes tabs, drawers (journal and initiative, opening from the right edge on wide screens and from the bottom on phones; their buttons are in the header, nothing is docked to the screen edge; `drawer-state.ts` (`DrawerState`, provided by the page) holds the open drawer (one at a time), the unread counts, and `close()` which refocuses `#drawer-toggle-<id>`; Escape closes), `roll-button` (CDK overlay popover, focus trapped, Escape closes; its content is `roll-results` (`RollResults`: the results with their optional headline, the unused follow-ups, Close), shared with `roll-result-dialog`), `amount-control`, `fortify-dialog`, `tab-list` (ARIA tabs: arrows, Home, End), `tab-block` (`TabBlock`: a tab list plus the `role="tabpanel"` around projected content; `selected` is a `model()` the parent reads through a template reference; with `memoryKey` the last tab is kept in localStorage per character, `tab-memory.ts`: `tabMemoryKey(characterId, block)`, `rememberedTab`, `storeTab`, falling back to the first tab when storage is blocked). The selected tab (`tab-button` mixin) has the heading colour, highlight background and a `$tab-selected-bar` brass bar underneath. The Spells tab links to the Spellbook (`/spellbook?character=:id`). Shared SCSS mixins in `src/styles/_sheet.scss`.
  - Layout by `matchMedia`: 3 columns from `$breakpoint-desktop` (75rem), 2 from `$breakpoint-tablet` (48rem), and on phones section tabs (Stats, Combat, Spells, Inventory, Armory, Features) with the resource bars pinned at the top. The combat column (the Combat section on phones) is Resources (with the Health damage type select, one line per affected type with its net result and sources, "+N temporary" and the last damage's breakdown), then the **Actions block** (`parts/actions-block.ts`: one `app-panel` "Actions", `collapseKey` `actions`, with an `app-tab-list` (prefix `actions`); every tab has its own `role="tabpanel"` and stays mounted, hidden when not selected, so typed text survives switching; the last tab is kept per character with `tabMemoryKey(id, 'actions')`; the tabs and their small counts come from `logic/action-tabs.ts` (`actionTabs`, `quickFeatures`); `TabDef.count` / `countLabel` show a muted number with screen-reader text, e.g. "Fortify & toggles, 1 on"; the old blocks' keys `powers`, `attacks`, `exertions`, `fortify`, `afflictions` are removed once by `forgetCollapsed`). Its tabs: Powers (`PowersPanel`: powers, toggles and reactions with uses or a cost, compact rows; the tab is left out when there are none; count = powers with uses left), Shouts (only once the character knows a shout: the Voice and the shout controls, no longer under Powers), Creatures (`creatures-panel.ts`: summons and companions, taming; only while there is one or the character can tame), Attacks ("Attack action: 2 attacks", "off-hand (bonus action)", a "Power (2)" button, the damage option checkboxes), Exertions (`exertions-panel.ts`: Sprint, Leap, and with a shield Block and Shield bash, each paying its fatigue; heavy armor's "Pay 1"), Fortify & toggles (toggles that are on, with End, then Fortify effects; count = both), Effects & Afflictions (count = conditions, automatic ones too, + added defenses; the affliction strip under the header stays). The AC is in the header. The third column (the second column's end on tablets) is the **Menu block**: one `app-panel` "Menu" (`collapseKey` `menu`) around the tab list (prefix `book`) for Spells, Inventory, Armory, Features and Notes, with no fold button inside the tabs; the last Menu tab is kept per character (`tabMemoryKey(id, 'menu')`). Phones keep their own section tabs (Spells, Inventory, Armory, Features + Notes), each a titled fold panel (keys `spells`, `inventory`, `armory`, `features`, `notes`). Strength and Agility saves "auto-fail". `feature-runner.ts` (`FeatureRunner`, provided by the page) rolls a feature's dice, applies `useFeature` / `endFeature` through `store.apply` and returns the popover result (a spell attack power offers its hit roll). The Spells tab shows "Costs you 4 magicka (Magicka 5 + Efficient Casting -1)", Cast overcharged (Wizard), "Roll healing" / "Roll temporary Health" on every spell that gives it (`spellHealing()`, for every class and on scrolls; Healer's Oath and Saint's Hands only add to it) with "Heal me N" / "Take N temporary Health" (none on Heal Companion), and spell crit ranges. Save, check, initiative and attack popovers show the feature notes ("Add your Prof to saves against common diseases") and, with advantage or disadvantage, both dice with the dropped one dimmed (`RollOutcome.twoDice`). Feature dice on weapons (Berserk +1d6) roll with the weapon's damage. Attacks show a Strikes weapon's uses, an Ammunition select on bows and crossbows (every carried arrow or bolt), and a "Poisoned: <name>, DC N · lasts 10 rounds" badge with Wipe.
  - Players buy and add items in the Armory and equip, use and drop them in the Inventory; every change is logged ("Manami bought Steel Longsword (55 gold)", "Manami added Bargain Restore Health x3 (free)"). Enchanted items show their enchantment text, and equipped Strikes/Used items a uses counter.
- Spellbook (`pages/spellbook/`): all 201 spells, search (accent-folded name words, `fold` from `rules/fold.ts`, re-exported by `catalog.ts`), school, level, spell group (only the chosen school's) and price filters, sort by name/level/price, 50 per page (`pageOf` is generic), rows expand to the details. Pure logic in `shared/spell-row/spell-filter.ts` (also used by the sheet's Spells tab and creation) and `logic/spell-actions.ts` (`learnProblem` (canLearn first, then gold for Buy), `learnSpell` → new known spells, gold and the log line "Manami learned Fleabite (bought, 40 gold)" / "(added, free)"). With `?character=`, a signed-in verified owner of an active character gets Known, or Buy / Add (disabled with the reason through `aria-disabled` + `aria-describedby`), and a note when the spell will be cast without proficiency; signed out, unverified, not the owner, or a draft: browse only, with a message. The sheet reloads the character when the player goes back, so it sees the new spells and gold.
- Spell rows (`shared/spell-row/`): `<li app-spell-row [spell] [facts] [actions]>` is one spell on both the Spells tab and the Spellbook: row 1 name (bold), magicka, actions (`[actions]` slot: Cast, or Buy (N gold) / Add (free) / Known, or the price) in fixed columns (`actions` input 'cast' | 'learn' | 'price' sets the widths; Buy/Add drop under the name in lists narrower than 30rem); row 2 the school (written, in its text colour) and `spellFacts()` (level · cast time · duration · hit/save · damage); a `[status]` slot for lines that stay visible; then a `<details>` Description with the default slot. A projected element only reaches a named slot if it is the single root of its `@if` block, so wrap multi-part actions in one element. Lists use the `spell-list` mixin (dividers between spells only), headings `school-heading` (underline in the school colour, `schoolClass()` → `school-<name>`). The Spellbook groups by school (`orderBySchool`, `spellSections`, "(continued)" across pages) only when sorted by name; by level or price it is one list. Pressing a disabled Buy/Add opens that spell's Description, where the reason is.
- School colours (`_tokens.scss`): the book's exact colours (`$color-school-<name>`) only for accents (the 4px bar left of a spell, heading underlines); text in a school's colour uses `$color-school-<name>-text` (same hue, at least 4.8:1 on `$color-panel`). `$school-colors` maps each school to both, for `@each` loops.
- Class colours (`_tokens.scss`): `$color-class-<id>` is the Classes book's exact colour (the reference only), `$color-class-<id>-text` the same hue lightened (4.8:1 on `$color-panel`, 4.5:1 raised) and used for everything on screen; `dragon-shouts` is the shouts' colour (#2A7DA6 in the book, a pale #BFE6F5 on screen, 14.2:1). The Thief's grey (#a8a8a8) is lighter than needed on purpose, so it never looks like `$color-text-disabled`. Set them with `[class]="classColor(id)"` / `featureColor(feature, classId)` / `SHOUT_COLOR` (`shared/class-color.ts`) and the `class-color($property)` mixin. **Only for names, headings, borders and bars, never body, rules or explanation text**, and never as text on `$color-highlight` (3.4:1; a selected class option uses a class-coloured border on `$color-panel-raised` instead). Race and birthsign features keep the heading colour. `class-color.spec.ts` checks every contrast.
- Art (`shared/art/art.ts`: `racePortrait`, `attributeIcon`, `resourceIcon`, `birthsignIcon`, `portraitAlt`): the original SVGs are in `design/images/` (races, attributes, resources, birthsigns). `npm run art` (`scripts/build-art.mjs`) writes `public/images/` with the book colours that are too dark swapped for their `-art` token; shapes and the Dark Elves' red eyes never change. Never edit `public/images/`: change or add the original (or the token) and re-run. The script deletes nothing, it lists leftovers. Shown with plain `<img>` with width and height (`loading="lazy"` in lists); portraits have alt text, an icon right beside its written name has `alt=""`. The race step always shows both portraits of the chosen race, one under each sex.
- `shared/confirm-dialog/`: `ConfirmService.ask({ title, message, items?, confirmLabel, cancelLabel?, requireText? })` → `Promise<boolean>`, a CDK `Dialog` (`alertdialog`, focus trapped, Escape cancels, Cancel focused first). `requireText: { label, value }` adds a field (focused first) and keeps Confirm disabled until the value is typed exactly (`matchesRequiredText`: trimmed, case-sensitive). `choose({ title, message, choices: { id, label, style? }[], cancelLabel? })` → the picked id or null: several answers besides Cancel (Cancel first and focused; prepared encounters' Replace / Add). Only lazy pages use it. Tests replace it through DI.
- Sheet header: "Join campaign" right after Level (`CampaignMembership`, `parts/campaign-dialog.ts`): enter a code → preview → Send request; "Request sent: <name>" with Cancel request; in a campaign, its name, opening the description, table rules and Leave campaign. The DM's answers show as a notice under the header.
- Dashboard: "Campaigns I run" (name, starting level, n / max players, link to the DM page). "My characters" lists the user's characters (verified accounts only), most recently edited first; drafts show a Draft badge, the furthest step and the edit time, with Continue. Every character has Delete: a simple confirm for drafts, typing the name for finished characters; both delete the inventory too.
- Account page (`pages/account/`): the account's name, email and sign-in method, and "Delete my account" (what goes, "Type DELETE to confirm", a `.button-danger`). `AccountDeletion` (provided by the page, tested with fake backends) runs the deletion (see Data). If the sign-in is older than 5 minutes (`RECENT_SIGN_IN_MS`, from the ID token's `authTime`) it asks to sign in again before deleting anything; `auth/requires-recent-login` asks too. Email accounts confirm their password, Google accounts get the popup, then the whole (repeatable) flow runs again. Afterwards: `clearUser()`, a notice, and the home page.
- Look: `src/styles/` holds `_tokens.scss` (every colour, border, font and size), `_fonts.scss` (`@font-face`) and `_mixins.scss` (`bevel-border`, `panel-surface`, `button`, `tab-button`, `list-row`, `item-slot`, `focus-ring`, `backdrop-plate`). `src/app/shared/` has `<app-panel heading="...">` (title tab on the top border; with `collapseKey` the title is a button that folds the block, kept per browser in localStorage (`collapse-memory.ts`, `sheet-collapsed:<key>`), never in Firestore; the content is hidden, not destroyed; every sheet block has one; `plain` = no frame, for the sheet's tabs) and `<app-resource-bar kind="health|magicka|fatigue" [current] [max]>`. Global `.button`, `.button-primary`, `.button-danger`, form field (with `$color-placeholder` placeholders) `.visually-hidden` and `.backdrop-plate` styles are in `src/styles.scss`. Never hard-code colours in components; add a token.
  - **Every scrolling box (`overflow: auto` / `scroll`) needs `position: relative`** (or fixed / sticky): `.visually-hidden` text inside an unpositioned one escapes it and stretches the page past the footer. `shared/scroll-containers.spec.ts` checks it.
- Background images: `core/background.service.ts` (`BackgroundService`) and `shared/background/` (`<app-background>`, the first element of the app shell). On every page load and every navigation to a page that opts in, it shows a random screenshot from `public/backgrounds/manifest.json`, never the same one twice in a row (the last id is kept in `sessionStorage`). Narrow screens (up to 1280px) get the 1280px WebP and wider ones the 1920px. The image is preloaded, then fades in over 400 ms (no fade with `prefers-reduced-motion`). Each image has its own dark overlay: `overlay` in the manifest is the alpha of `$color-page` (`$color-backdrop-rgb`) drawn over it, `$backdrop-overlay-bottom-extra` darker at the bottom. `npm run backgrounds` works it out as the lowest alpha that keeps `$color-text-muted` at 4.8:1 (AA's 4.5 plus a margin for brighter areas like the sky behind the home heading) against the image's 99.5th-percentile brightness, clamped to 0.3-0.75 (`MIN_OVERLAY` / `MAX_OVERLAY` in the script). So night shots get a light overlay and bright daytime shots a strong one. Don't hand-edit the overlays. **Text that would sit straight on the image (page titles, intro, loading, status and error lines outside a panel) goes on the shared plate**: the global `.backdrop-plate` class (`backdrop-plate` mixin: `$color-plate` = `$color-panel` at `$plate-opacity` 85%, the brass bevel border, a 6 px backdrop blur, `fit-content` width; centre it with `margin-inline: auto`). Put the class on the element itself (`<h1 class="backdrop-plate">`); never a second style or a text shadow. `shared/backdrop-plate.spec.ts` checks that every text colour stays at 4.5:1 or more on it even over pure white (muted 5.7:1); `$color-text-disabled` is too dim for it. Solid panels need nothing. Tests swap `BACKGROUND_RANDOM` and `BACKGROUND_PRELOAD` through DI.
  - **Rule: every page has a background except full-screen work pages (the character sheet, the party sheet and the DM screen).** Each route turns it on with `data: { background: true }` (a route without it is plain); `app.routes.spec.ts` fails when a page other than those in its `WORK_PAGES` list (`characters/:id`, `campaigns/:campaignId/party/:id`, `campaigns/:id/run`) leaves it out; add any new work page there. The service reads the deepest route's own `routeConfig.data`, so a child route doesn't inherit it from its parent.
  - Originals (1920x1080 PNG) live in `design/backgrounds/`. They're gitignored and never deployed. `npm run backgrounds` (`scripts/build-backgrounds.mjs`, sharp) rewrites `public/backgrounds/<id>-1280.webp` / `<id>-1920.webp` (quality 70) and the manifest (with each image's `overlay`), and prints the overlays. Commit the WebPs and the manifest.
- Rulebook downloads: the header's `<app-rulebooks-menu>` (`shared/rulebooks-menu/`, public, left of Spellbook) lists the five PDFs. They are served straight from `docs/rules/` at `/rulebooks/` (an assets entry in `angular.json`; never copy them into `public/`), with `no-cache`, and downloaded under friendly names. `rulebooks.ts` holds each file name and size (hosting sends no Content-Length, so the app can't read it). **After replacing a PDF, run `ng test`: a spec fails when a size or file name there is out of date.** No CDK in it (it is in the first download).
- Explanations: `<app-info-tip [label] [text] [extra]>` (`shared/info-tip/`) is a name that explains itself on hover, keyboard focus or tap (CDK overlay; the screen-reader text is a `hidden` element behind `aria-describedby`). Use it for new explanations. It is on the attribute names (creation's Attributes step, the sheet's Core Attributes tab) and on Health, Magicka and Fatigue in the sheet's Resources. The texts are the Basic Rules' wording in `skills.json` (`attributes[].description`, `derivedAttributes`); the "Skills: ..." line comes from each skill's `attributes` (`attributeTips` in `rules/attribute-tips.ts`).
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
- `npm run art`: rebuilds `public/images/` from `design/images/` with the `-art` colours of `_tokens.scss`
- `npm test` (`ng test`): runs Vitest in jsdom via `@angular/build:unit-test`
- `npm run test:rules`: the Firestore rules tests (`firestore-tests/`, Vitest in Node), run by
  `firebase emulators:exec` against the Firestore emulator (port 8180, project `demo-morrowind-<worker>`,
  5 test files side by side, each worker with its own project,
  so it never reaches the real project; needs Java). Automated only: nobody uses the emulator by
  hand, and the app never talks to it. **Run them before every rules deploy** (the firestore
  `predeploy` hook in `firebase.json` does it too).
  - They write through the app's real `CharacterBackend` (`src/app/core/firebase.ts` is swapped
    for the emulator with `vi.mock`, signed in with `mockUserToken`) and build the data with the
    app's own pure code, so a mismatch between what the app writes and what the rules accept fails
    a test: creation (`buildCharacter`, drafts), `levelUpResult` / `levelDownResult` +
    `levelWrite`, the action results (`logic/armory-actions.ts`, `alchemy-actions.ts`,
    `enchanting.ts`) + `inventoryWrite`, `learnSpell` + `learnWrite`. The store and the Spellbook
    use those same `*Write` helpers (`logic/level-write.ts`, `logic/inventory-write.ts`,
    `spellbook/logic/spell-actions.ts`, `journalWrite` in `log.model.ts`), so keep new Firestore
    writes in that shape and add a test with them.
  - Covered: creating and finishing every class, the dashboard list, play-state autosave,
    deleting, levelling (every class 1 -> 20 in one write and 20 -> 1 -> 20, one level at a time,
    the reported Wizard case), the Spellbook (Buy, Add), the Armory and Inventory (buy, add, drink,
    drop, equip, charges and long rest, soul gems, recharge, scrolls, Strikes), enchanting and
    scrolls, alchemy (brew, failed brew, eat, rename) and poisons (coat, replace, wipe, sheathe,
    a hit), features (`features.test.ts`: a toggle on and off, a long rest clearing toggles and
    temporary Health, damage through temporary Health, Meditation's short rest + item use in one
    batch), death saves (`death-saves.test.ts`: damage, ticks, rolls, the healing, inventory and
    level writes that clear them, 1 -> 20 from an older document without the newer fields),
    durability (`durability.test.ts`: damage, breaking, repairing, the last tool use, a smith), summons and companions (`creatures.test.ts`: a player's own entries only, long names, every colour, controlled creatures, the Collapsed mark, spent magicka and fatigue, the DM's moves, leaving, removing, deleting), ammunition (`ammunition.test.ts`: shooting, enchanted hits, picking up, selling meanwhile, nothing out of nothing), diseases (`diseases.test.ts`: caught, a long rest, cured by a potion, a spell and by hand, the 50 effects limit, `trade~` markers untouched), campaigns (`campaigns.test.ts` with `campaign-fixtures.ts`: creating, settings, new codes, requests and every refusal, accepting, declining, removing, leaving, deleting, what the DM and others may read), party sheets (`party.test.ts`: the DM reads the character, inventory and log and writes none of them; other users, an unverified DM, another member and a DM of another campaign read nothing; a removed or departed member's former DM loses access; the DM's log lists for Player rolls, filtered or not), initiative (`initiative.test.ts`, through `InitiativeBackend` with the app's builders: starting and ending, who reads the order, hidden enemy details DM-only, the DM's adds, reveals, renames, re-rolls, moves, sorts, removes, a player's own entry only and only during an encounter, `dmSet` blocking the player, leaving, removing, deleting a character and the campaign), enemies in play (`enemies.test.ts`: Health, damage and two damage writes in a row, 0-Health states, conditions hidden / revealed, older enemies, refusals, recent rolls, magicka and fatigue: payments that add up, only the Collapsed mark public), the party Journal (`journal.test.ts`: written entries, "Only me" unreadable alone and in lists, every event through the app's backends, false events, quiet and older offers, outsiders, deleting the campaign), trades (`trades.test.ts`: every kind of item both ways, 3 + 3, splits, two tabs, both at once, changes meanwhile, stale writes, leaving and deleting, the last step with parts left out or changed), prepared encounters (`prepared.test.ts`, through `PreparedBackend` and `runLoad`: the DM's campaign lists and the owner's library, nobody else reading or writing them, shapes and sizes, a 'deleting' campaign, copies, deleting the campaign and the library, loading fresh / Replace / Add through the initiative writes, what players see), plus refusals (other users, unverified email, bad shapes, 21 toggles, temporary
    Health outside 0-1000), a damage option's use in a Strikes batch, a power attack's fatigue.
  - `firestore-tests/level-drafts.ts` fills level pages like a player (`fillDrafts`).
- Run a single spec file: `ng test --include src/app/app.spec.ts`
- Format: `npx prettier --write <files>` (100 chars, single quotes, Angular parser for `.html`; no linter is set up). Pass only the files you changed: older files aren't Prettier-formatted.
- Deploy: `ng build`, then `firebase deploy` (or `--only hosting` / `--only firestore:rules`); a rules deploy runs `npm run test:rules` first

## Architecture

- **Bootstrap.** `src/main.ts` bootstraps `App` with `appConfig` (`src/app/app.config.ts`). App-wide providers go there and routes go in `app.routes.ts`. `App` is the shell (background layer, header with account links, `<main>` with the router outlet, footer). Components use SCSS and the `app` selector prefix; `src/styles` is on the SCSS include path, so components write `@use 'tokens' as *;` and `@use 'mixins' as *;`.
- **Bundle size.** The initial bundle is about 454 kB against the 500 kB warning budget. Pages are lazy-loaded, and Firestore is loaded with dynamic `import()` (see `firebase.ts`, `AuthBackend.ensureProfile`), never imported statically from code in the initial bundle (`core/`, `app.ts`). Lazy pages may import it statically.
  - Watch out: the builder puts library code that lazy pages share with the first download into the first download. A module file the initial code already uses comes in whole: `rxResource` (same file as `toSignal`) and `DatePipe` (with all of `@angular/common`'s pipes) each added kB, so lazy pages use `resource()` + `firstValueFrom` and `Intl.DateTimeFormat` instead. Some rxjs operators used by the CDK also landed there (about 24 kB, accepted). After adding a library to a lazy page, compare the `main` size from `ng build`.
- **Environments.** `src/environments/environment.ts` holds the Firebase web config (`environment.firebaseConfig`). The development build swaps in `environment.development.ts` through `fileReplacements` in `angular.json`. Always import `environment.ts`, never the development file.
- **Rules data files.** `public/data/` is served at `/data/*.json`, not bundled: `rules`, `skills`, `races`, `birthsigns`, `classes`, `spells`, `weapons`, `armor`, `items` (loaded only for the Armory), `creatures`. Each is an object with a `source` field naming the rulebook it came from, plus domain collections (e.g. `classes.json` has `classes`, `casterTracks`, `shouts`; `creatures.json` has `creatures`, `npcTemplates`, `namedNpcs`). Don't import them into the bundle: `creatures.json` alone is about 440 KB, against a 500 kB initial-bundle warning budget.
- **Firestore.** `firestore.rules` (with an "Assumed Data Model" header; keep it in step with the models) allows only a user's own users/{uid} (create with exactly `displayName` (1-60 chars) and `createdAt == request.time`; update only `displayName`) and the owner's own characters/{id} (verified email; read covers the `ownerId == uid` list query; create only as a draft with `ownerId == uid`; `ownerId` never changes; draft → draft, draft → active (`createdAt == request.time`) and active → active (`createdAt` unchanged), never back to draft; strict field lists per status, `updatedAt == request.time` on every write, `campaignId` null for drafts and new characters, then changed only as in Data, Campaigns), the owner's delete of their users/{uid} and characters, and read + delete of characters/{id}/inventory items for the character's owner (checked with `get()` on the parent, which is why inventory is deleted before the character); the campaign's DM reads the character, its inventory and its log (`isPartyDm`), never writes them. The update rule branches on the old and new `status` first, and active → active checks only the play-state keys that changed (`affectedKeys`), so writes stay far under Firestore's 1000-expression limit (finishing a character used to hit it). Active characters also take the play state (`knownSpells` <= 200, `effects` <= 50, `attributeDamage` ints 0-30, `conditions` <= 13, `powerUses` <= 40 keys, `notes` <= 10000 chars, `learnedIngredientEffects` map <= 100 keys, `weaponPoisons` map <= 20 keys, `activeFeatures` map <= 20 keys, `tempHealth` int 0-1000, `addedDefenses` list <= 20, `deathSaves` exactly `{ successes, failures }` ints 0-3 and `massive` bool; new characters may hold these six only empty (`{}` / 0 / `[]` / no saves), or not at all). New characters are level 1 with `levelHistory` / `rememberedLevels` `{}` (or, from older app tabs, the four old level fields empty). A level change (`level`, `levelHistory`, `rememberedLevels`; the four old fields may only be removed) needs `levelHistory.size() == level - 1`, keys '2'-'20', every entry with exactly its five fields (`isValidLevelEntry`: `e.keys() == ['asi', 'choices', 'health', 'subclassId', 'tale']`; `keys()` is sorted), and `rememberedLevels` at most 20 - level entries, checked the same way; rules can't loop, so each key '2'-'20' is written out. **An entry's contents (health roll 1-12, ASI attributes, specialty, tale, choices) are checked by the app only** (`rules/levels.ts`): a level change may write 19 entries at once (1 -> 20, or 20 -> 1 into `rememberedLevels`), and the 1000-expression limit is per document write and mostly used by the request diff and `isValidPlay` already; measured with the emulator, a full entry check broke at 3 entries (the "Couldn't change the level ... permission denied" bug) and only about one comparison per entry fits for 19. Map comparisons (`==` on entries) are expensive too, and `let` doesn't save anything. The worst cases are in `firestore-tests/levels.test.ts`: any check added to `isValidPlay` or the level entries must keep them passing; active → deleting may change only `status` and `updatedAt`. The owner creates inventory items while the character is active (exactly `catalogId` (1-80 chars), `quantity` 1-999, `equipped == false`, `acquiredBy` 'bought' with an int `pricePaid` or 'added' with `null`, `usesSpent == 0`, `soul` null or an int 1-1000 (a gem split off a stack), `addedAt == request.time`) and `charge == null`, and a `customName` (1-40) goes with exactly one of `customEnchantment` (strict map, 1-2 spells) and `brew` (strict map: quality, poison, 1-8 effects with the first checked; only with `catalogId == 'brewed-potion'`); `brew` is optional, so older clients writing 11 fields still pass; an optional `fades == true` only on an added item with a 'scroll' `customEnchantment`; an optional `durability` int 0-10000 only with a `customEnchantment`) and updates only `equipped`, `quantity` (lower only), `usesSpent`, `charge` (null or 0-100000), `soul`, `durability` (missing or an int 0-10000; at 0 the item can't be equipped), `shot` (see Data, Arrows, bolts and thrown weapons), and `customName` of a brewed potion (never the enchantment or the brew). `characters/{id}/log/{entryId}`: the owner (and the campaign's DM: read only) reads; the owner creates (`authorId == uid`, `createdAt == request.time`, strict keys, `kind` one of the `LogKind`s incl. 'spell' and 'level', parent active), never updates, and deletes only while the parent is 'deleting'. It denies everything else, so every new Firestore feature needs matching rules.
  - Campaign rules (part 1): `campaigns`, `joinCodes`, `joinRequests`, the DM's read and
    `campaignId` branch on characters and the owner's leave check in `isValidPlay` (see Data,
    Campaigns). The DM branch comes after the owner's, so the owner's level writes cost nothing
    extra; `levels.test.ts` also levels every class 1 -> 20 -> 1 while in a campaign.
  - Initiative rules (part 3): `campaigns/{id}/encounter/{encounterId}`, `.../initiative/{entryId}`
    and `.../enemies/{entryId}` (see Data, Campaigns, part 3); `firestore-tests/initiative.test.ts`; creature entries: `creatures.test.ts`.
  - Prepared encounter rules (part 4): `campaigns/{id}/prepared/{eid}`, `users/{uid}/encounters/{eid}`
    (`isPreparedEncounter`: exact keys, name 1-60, notes <= 5000, enemies <= 50 with the first
    one's shape checked, server timestamps, `createdAt` unchanged on edits) and
    `campaigns/{id}/encounterDm/current` (see Data, Campaigns, part 4);
    `firestore-tests/prepared.test.ts`.
  - Enemy rules (part 5): the optional Health block on `enemies/{eid}` (`isEnemyHealth`,
    `maxHealth` unchanged once set) and its public mirror on the enemy entry (`isEnemyPublic`,
    `enemyMirrors` against `getAfter`), `encounterDm/current.rolls` (`isDmRoll`, <= 30, only while
    the encounter exists); `firestore-tests/enemies.test.ts`.
  - Item rules (part 6): `campaigns/{id}/offers/{offerId}`, `users/{uid}/customItems/{id}` and
    `isAllowedCustom` on inventory creates (see Data, Campaigns, part 6);
    `firestore-tests/offers.test.ts`.
  - Trade rules: `campaigns/{id}/trades/{pair}` and the trade branches on inventory and log (see Data,
    Campaigns, Trades between players); `firestore-tests/trades.test.ts`.
  - Journal rules (part 6): `campaigns/{id}/journal/{entryId}` (`isJournalAuthor`,
    `isJournalEdit`, `isJournalEvent`); `firestore-tests/journal.test.ts`.
  - Draft rules are deliberately looser than the app (e.g. a draft may hold a typed score, or a manual Warwyrd of `null` or 5, that the app still flags; the active rule keeps 1-4): a draft rule stricter than the UI would make autosave fail forever. Lists can only be size-checked in rules. Before deploying rules: `npm run test:rules` (also the predeploy hook), and `firebase deploy --only firestore:rules --dry-run` to compile them against the real project. Rules for characters and campaigns must also require `request.auth.token.email_verified == true` (see Data). The database location is `eur3`.
  - **Known limit: the live connection can go silent right after a page loads** (measured 2026-12-30
    on the real project; left as it is on purpose: rare, clears by itself, nothing wrong is saved).
    For about 25 seconds (22-28 s until the screen was right) no listener on that page gets anything.
    Why isn't known; it looks like Firestore's side. The DM's page and a player's sheet are hit
    separately.
    - What it looks like: an enemy's row keeps its old Health after Damage or Heal although the form
      shows the new number (3 of 30), or a player's sheet shows an old order (1 of 15). A second DM
      tab can stay on "Encounter running" after End in the first. The server is already right, and
      the rules still refuse players adding themselves after End.
    - Why transactions show late: `runTransaction` doesn't touch the local cache, so the screen waits
      for the listener. Batches and single writes show at once, also during the silence. Tested: damage,
      healing. Magicka and fatigue show their own result at once (part 5). Probably late too, not tested:
      conditions, reveal, removing an enemy, recent rolls, offers, trades.
    - **End is fixed on the DM's own screen** (it stayed on "Encounter running" in 5 of 40 tries):
      `EncounterStore.end()` sets `encounter` to null once `endEncounter` (still a transaction) has
      succeeded, only if the signal still holds the encounter that was ended, so one another tab
      started meanwhile stays. The listener is in charge again after that. During the silence it only
      reports this tab's own batches (Start, adding enemies). Known gap: if the server refuses a Start
      right after End (the campaign is being deleted), the SDK shows the old encounter until the
      connection is back.
    - The fix for the rest, if it is ever needed (not built or tested; no rules change expected):
      - Never add a `deleteDoc` after End's transaction: it could delete a new encounter that
        another tab has just started.
      - Enemy changes stay transactions (quick clicks and two tabs must add up); `EncounterStore` shows
        the returned result until the listener delivers a newer version of that enemy.
      - None of this helps a page whose own connection is silent with someone else's changes (players, a
        second DM tab). Firestore's long-polling setting is the one idea, untested.
- **Hosting.** `firebase.json` serves the build output with a rewrite to `index.html` for client-side routing, except `.js`/`.css`/`.mjs`/`.map`/`.pdf` paths, so a missing chunk or rulebook is a real 404 instead of HTML. Caching: `.js`/`.css` (all hashed in production) get `max-age=31536000, immutable`; everything else (index.html, data, fonts, icons, backgrounds) `no-cache` (revalidated each time).
  - Stale tabs after a deploy: `core/stale-chunk.ts` (`isChunkLoadError`, `StaleChunkRecovery`). A failed lazy chunk (router: `withNavigationErrorHandler` in `app.config.ts`; anything else, e.g. the dynamic Firestore import: `AppErrorHandler`) reloads the page once (at the target URL for navigations); a second failure within 60 s (`CHUNK_RELOAD_KEY` in sessionStorage), or no sessionStorage, shows the shell's "A new version of the app is available" banner with Reload instead, so it never loops.

## Agent skills

`.claude/skills/` (mirrored in `.agents/skills/`, tracked by `skills-lock.json`) holds installed Firebase skills (Firestore, Auth, Hosting, security rules and others). Use them for Firebase work instead of relying on memory.
