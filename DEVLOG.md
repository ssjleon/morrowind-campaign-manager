# Devlog

## Introduction
These are notes about myy decisions and workflow throught this project. I had initially forgotten to add this file when I started but I was still keeping track of what i had done in a different notes file, only the first few days are revised from previous work, everything from 2026-12-08 onward is written here when it was developed. All of my commits on the repo coincide with this log.

## 2026-12-05: Setup

**Worked on**
- Installed the tools, created the Angular project, and set up GitHub and Firebase (Auth, Firestore, Hosting).
- Turned my five rulebooks into JSON data files for the app, and wrote `CLAUDE.md` with the project rules for Claude Code.

**Decisions**
- No server-side rendering. Almost everything is behind a login, so it would add cost and complexity for nothing.
- Plain Firebase SDK instead of AngularFire.

**AI**
- AI helped me with the setup steps and with exporting the book data to JSON.
- It got wrong: the setup guide said to use `ng add @angular/fire`, which installed an empty 0.0.0 package because AngularFire doesn't support my Angular version yet. I noticed when nothing got configured, removed it, and used the plain SDK.
- It got wrong: it pointed me to a "Build → Authentication" menu that doesn't exist in the current Firebase console. I found the pages by their direct links.

**Stuck**
- `git push` gave error 403. Windows had saved my other GitHub account. Fixed by removing it in Credential Manager and putting my username in the remote URL.
- GitHub flagged my Firebase API key as a leaked secret. I learned that Firebase web keys are public by design, closed the alert, and restricted the key to my domains.
- `npm audit` suggested `--force`, which would have downgraded Firebase to a 2022 version. I didn't run it. The warnings are only for Node servers, not browsers.

## 2026-12-07: Rules engine and login

**Worked on**
- Data models, and the rules as pure functions with unit tests: health, magicka, fatigue, encumbrance, armor class.
- Home page, login, dashboard, and the Morrowind-style look.

**Decisions**
- One account type instead of separate Player and DM accounts (my proposal's version). You're the DM of campaigns you create, so one person can do both.
- Inventory goes in its own Firestore subcollection so the DM can edit items. I rejected moving gold there too: the player manages their own gold, like at my real table.
- A score increase counts from the level it's taken. I rejected the retroactive option because magicka adds the whole Intelligence score each level, so it would give huge jumps.

**AI**
- Claude Code wrote the rule functions and tests from my books' examples, e.g. High Elf + Mage = 60 magicka.
- It got wrong: it committed to a feature branch instead of `main` without telling me. I saw it in its final message, merged on GitHub, and added the branch workflow to `CLAUDE.md`.
- It read "Intelligence mod (minimum 1)" differently from what I meant. I caught it in its summary and had to decide the rule myself.
- It asked about rules my books don't cover (rounding, racial armor bonuses with mixed armor, Overloaded penalties). I had to decide each one. My books need small fixes for these.

## 2026-12-08: Character creation

**Worked on**
- Email verification and password reset, random backgrounds from my own Morrowind screenshots, the fan-project footer, illustrations and the app icon.
- Step-by-step character creation with auto-saved drafts.

**Decisions**
- No official game art anywhere; backgrounds are my own screenshots, and the illustrations and icon are original.
- The site rolls attributes by default, but players can type in their own physical dice rolls.

**AI**
- It got wrong: The Warrior birthsign's "Enter my own roll" option had no input field, so you couldn't continue. I found it by clicking through the creator myself.
- It got wrong: the dice on rolled attributes were unlabelled and squeezed onto the card border, so they looked like random numbers. I sent screenshots so it could fix them.

**Stuck**
- Fake keyboard-mash emails could create accounts. That's why I added email verification.

## 2026-12-08 (evening): Character sheet

**Worked on**

- The character sheet:
- Clickable rolls with a full breakdown.
- Health, Magicka and Fatigue with Damage/Restore, plus fortify effects and    rests.
- An AC shield, spells with a Cast button, and drawers for the combat log and initiative.

**Decisions**

- Players manage their own Health, Fatigue and attributes, but every change goes to the combat log so the DM can see it. Attributes can't go below 0 or above the character's own score.
- Dice are rolled in the browser, which can't be made fully cheat-proof without a server. Instead, the log is append-only, and players can only add themselves to initiative or leave it.

**AI**

- Claude Code reported that all tests passed but hadn't opened the sheet in a browser. Testing it myself found the real problems.
- It deployed the new database rules before the new site, so the live site couldn't save characters until I deployed hosting too.
- I thought it calculated magicka wrong (99 instead of my 165). It was me: my own rule adds the percentage bonuses together instead of multiplying them. I kept adding, because multiplying made stacked builds far too strong.

**Stuck**

- Testing with the Firebase emulator:
- Verification emails only show up in the terminal.
- My ad blocker blocked the database requests (ERR_BLOCKED_BY_CLIENT).
- The emulator hung overnight.
- Finishing a character kept failing.

## 2026-12-09: Armory, fixing saves, sheet corrections

**Worked on**

- Removed the emulator and the dev-only "add test item" button.
- Found why saving failed: my Firestore rules were so long that they hit Firebase's limit of 1,000 checks per request. Also, profiles were never created on sign-in, and the app hid the real errors.
- Armory tab: all 1,225 items from my books, searchable and filterable, with - Buy (costs gold) or Add (free). Every one is logged. It includes 201 scrolls, one per spell.
- Sheet fixes:
Attributes now show Score, Mod and Check.
Score improvements, subclass grants and weapon/armor skill proficiencies now apply.
Classes can't equip gear they aren't trained in.
Added Passive Perception and Bargaining, skill groups, and a Conditions panel.

**Decisions**

- Gave up on the emulator. It cost more time than it saved, so I test on the live site with my own account.
- Players add their own items from the Armory, instead of only the DM. That's how my table already works, and the log keeps it honest.
- Gear a class can't use can still be bought and carried, but not equipped.

**AI**

- It got wrong: its plan refilled all enchantment uses on a long rest, and fully recharged items from empty soul gems. My Armory book says 1 use back per rest (2 with Enchant), and recharging needs a filled gem and a DC 10 check. I corrected both.
- It got wrong: buying took the item and the gold in two separate saves, so a failure could give a free item. I asked for one combined save.
- It found real calculation bugs that today's level 1 characters couldn't show, e.g. score improvements were never added.
- I reported the Speed modifier as wrong, but the number was right: the button showed the check bonus (mod + fatigue band). The fix was clearer labels.

**Stuck**

My Classes book and Basic Rules disagree on using weapons you aren't proficient with. I decided to fix the Classes book because it has the wrong rule.