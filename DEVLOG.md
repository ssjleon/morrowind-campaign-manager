# Devlog

## Introduction
These are notes about my decisions and workflow throught this project. I had initially forgotten to add this file when I started but I was still keeping track of what I had done in a different notes file, only the first few days are revised from previous work, everything from 2026-12-08 onward is written here when it was developed. All of my commits on the repo coincide with this log.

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
    - Attributes now show Score, Mod and Check.
    core improvements, subclass grants and weapon/armor skill proficiencies now apply.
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

## 2026-12-09 (evening): Compact sheet and Spellbook
 
**Worked on**
- Made the sheet more compact:
  - AC shield, Initiative, hit dice and rests moved into the header.
  - Attributes/Saving Throws and the skill groups became tabs.
  - The fatigue band now sits next to Fortify.
- Combat log and Initiative buttons moved into the header.
- Spellbook page (public, with search and filters), with Buy/Add from a character, logged.
- Spell rows coloured by school, using the same colours as my Spellbook.
 
**Decisions**
- All spells can always be bought or added. The DM decides at the table when that's allowed, and sees every purchase in the log.
- Kept my class rule: caster track level and proficient schools decide what you can learn.
- Bard's Learned: first I said its extra schools cast with proficiency, then changed my mind. They're for learning only, with no proficiency bonus when casting.
 
**AI**
- It got wrong: the AC number kept sitting too low in the shield. It was only fixed for good once the number was drawn inside the shield's SVG instead of positioned with CSS.
- It found a gap in my data: subclasses that grant a school had no caster track stored.
- The drawer buttons covered the tabs at tablet width; it spotted this in its own screenshots.
 
## 2026-12-10: Enchanting, alchemy and poisons
 
**Worked on**
- Spell list search and pages, and a Proficiencies block showing where each proficiency comes from.
- Enchanting your own items and scrolls with a soul gem, plus a Blank Parchment item (5 gold).
- Alchemy:
  - Ingredient effects stay hidden ("???") until you know them.
  - Eating an ingredient teaches its first effect.
  - Brewing potions.
- Poisons on melee weapons, and Strikes enchantments spending charge automatically on a hit.
- Inventory category tabs with search, scroll descriptions, and armor points shown next to the AC.
 
**Decisions**
- New rule: an enchantment can be scaled down from a spell you know (fewer or smaller dice, shorter duration), never above it, and then costs less charge. My Armory book needs this added.
- An item's enchanting limit for weapons follows the material's damage bonus, which is the pattern my own table already uses.
- A brewed potion is saved the moment it's made, so closing the tab can't be used to reroll a bad brew.
- The Scroll of Hellfire stays an NPC ability, not an item.
 
**AI**
- It got wrong: recharging restored the soul's value as uses (600 uses from one gem) instead of charge. I noticed while testing.
- It got wrong: the first capacity mapping used armor ratings for weapons. I corrected it to damage bonus.
- It got wrong: my data export mislabelled two potions ("Fire Frost Shield"). Claude Code found it while planning.
- The first plan had no way to put poison on a weapon, even though my Armory has rules for it. I pointed to the rule and it was added.
 
**Stuck**
- My books are now behind the app: the scaling rule, the parchment price and the extra materials in the capacity table need adding.
 
## 2026-12-10 to 12-11: Problems on the live site
 
**Stuck**
- Signing in on the live site said "Something went wrong". The cause was Brave Shields blocking the sign-in, the same problem as the ad blocker on localhost. The app now says when a browser is blocking it.
- The console was full of "AbortError" messages. Claude Code couldn't reproduce them and thinks one of my browser extensions causes them.
- After deploying, my open tab broke, because it tried to load code files that no longer existed. Fixed with proper caching rules and an automatic reload when a new version is out.
 
**AI**
- Claude Code can't sign in to my account, so it can't test the live site. I have to click through everything myself after each change.

## 2026-12-11: Journal, scrolls and levelling up

**Worked on**
- Scroll results now show in the roll result. Added a Journal page with every logged change, poison damage on hits, and searching ingredients by effect.
- Level-up done step by step:
  - Health: roll, type your own number, or take the average.
  - Then new features, attribute increases and spells.
- Going down a level and back up reuses the earlier choices as defaults.
- A Damage/Fortify tab for attributes.

**Decisions**
- Spells you can't use after a level change stay on the sheet, marked unusable, instead of being deleted.
- Health and magicka for each level use that level's scores, not today's. Current Drain, Damage and Fortify still shift them.

**AI**
- It got wrong: its first version recalculated every past level with my current modifiers, so raising Endurance raised all my old levels too. This was caught when checking the plan.
- I didn't understand one of its questions about Spell Mastery and had to get it explained before I could answer.

## 2026-12-11 to 12-12: Magicka rebalance and "permission denied"

**Worked on**
- New magicka rule: level 1 is Int + Int mod, and each later level adds half Int + Int mod (at least 1).
- Automated Firestore rules tests that run before every rules deploy.

**Decisions**
- The old rule was far too strong: a High Elf born under The Mage went from 75 to 150 magicka at level 2. Out of the options I picked the half-Int one, because it keeps Intelligence important without doubling every level.
- The emulator is only used for these automated tests, not for testing by hand.

**AI**
- It got wrong: a hand-made table I checked against said 189 magicka for a level 5 Wizard while the app said 219. The app was right; the table forgot Arcane Devotion.

**Stuck**
- Levelling up on the live site failed with "permission denied". It was the same cause as the emulator problem earlier: Firestore rules have a 1000-expression limit and mine went over it. The rules now only check the shape of the data and the app checks the values.

## 2026-12-12: Class features that do something

**Worked on**
- Many class features were only text. They now work as powers, toggles and reactions:
  - Uses reset on short or long rests.
  - Bonuses apply to the sheet's numbers.
  - Temporary Health.
- Examples: Battle Fury, Meditation, shouts, racial toggles, Scroll Hoard.
- Enchanter's Overcharge on Used and Strikes items.

**Decisions**
- I answered 13 questions from the plan. Several became new rules my books need:
  - Temporary Health.
  - Unarmed damage is 1 + the higher of Strength or Speed mod.
  - Battle Fury in heavy armor needs Iron Hide.
  - Overcharge and critical hits stack.
- Features like summons that are run at the table only show their text.
- The app never tracks rounds or turns. Initiative only shows the order, and durations are text that the player ends by hand. I rejected a round counter because running combat is the DM's job at the table, not the app's.

**AI**
- It got wrong: it had built durations that counted down by rounds. I had it remove them.
- It got wrong: a Used item had no overcharge option. I found it while testing.

## 2026-12-12 (evening): Afflictions, selling and shouts

**Worked on**
- An Effects & Afflictions panel. You can add:
  - conditions;
  - weaknesses, resistances and immunities;
  - an optional source and duration on each.
- They show as badges under the header.
- A quantity picker for drop, drink and eat, so a stack isn't used one at a time or all at once.
- Selling items. Players need more ways to earn gold.
- Every block on the sheet folds by clicking its title, and the browser remembers it.
- A three-word shout now locks "Voice ready" until a short rest, like my book says.

**Decisions**
- Combining defenses, based on my Trollkin rule:
  - Each resistance cancels one weakness.
  - One leftover weakness doubles damage; two or more triple it.
  - Immunity always wins.
- Rejected for combining defenses:
  - Any resistance cancels every weakness (what the code did before).
  - A ×1.5 result.
- A Resist spell or potion on someone already resistant makes them immune, because my Spellbook says so.
- Sell prices: half the list price, a quarter for harmful potions. Homemade enchanted items sell at half their base item's price, because the book's charge × 10 would make every soul gem worth thousands.
- The folded or open state is kept in the browser, not saved to the database.

**AI**
- Its plan found two things I'd assumed were there: selling, and Silenced blocking features that cast a free spell.

**Stuck**
- I sent the wrong answer into one of Claude Code's plan questions and had to send a correction before approving.
- I thought Scroll Hoard was missing on a level 17 Sorcerer. It was at the top with the usable powers. Claude Code's tests found no bug.
- My books are behind the app again. The defense rules, sell prices, magicka rule and the new class feature rules all need adding.
- I thought that something was wrong with the Master Artificer feature, but it turns out it works perfectly fine after testing it a bit more.

## 2026-12-13 (night): Advantage, disadvantage and updating the rulebooks

**Worked on**
- Every d20 roll now asks for Normal, Advantage or Disadvantage first:
  - It shows both dice and keeps the higher or lower one.
  - Costs are paid only once, even with two dice.
  - There's an "Enter my own dice" option for physical dice.
- Updated my five rulebooks with everything the app changed. I used tracked changes in Word so I could accept or reject each edit.

**Decisions**
- Advantages that always apply are pre-selected (Battle Fury, Prone, Invisible). Situational ones only show as one-click hints, because the app can't know if you're "saving against a spell".
- Ties on saving throws succeed ("meets or beats").
- Weapons: you can only use your class's weapon skills. The Classes book said otherwise and I fixed it.

**AI**
- It got wrong (partly my prompt): the first version pre-selected every advantage, including situational ones. An Archer started every attack on Advantage.
- The rulebook edits were done straight in the Word files. I still had to go through them myself, because a few of the clarifications were the AI's wording.

**Stuck**
- I thought Master Artificer was broken. It works; I was using it from the wrong place (it's in the Enchant dialog on a soul gem).

## 2026-12-13 (morning): Icons, race portraits and a cover

**Worked on**
- New icons in one flat style:
  - 8 attributes and Health, Magicka and Fatigue;
  - 13 birthsigns as star discs.
- Bordered dark versions of the attribute and resource icons for the app.
- 20 race portraits, male and female.
- A cover image for the rulebooks.

**Decisions**
- The style is a flat one-colour glyph with the details cut out, in a side profile without clothes or armour. I picked it from a reference image I found.
- Colours come from my books' headings. The attribute bronze was too dark on the black tiles, so the attributes are magenta.
- Dark Elves get red eyes.

**AI**
- It got wrong: Claude's own attempts at portraits looked bad (badly proportioned, goofy). It said itself that hand-drawn vector shapes can't do painted portraits.
- It got wrong: its attempts to build the missing races by editing my Gemini images also didn't work. I threw them away.
- What worked: I made the portraits and the cover with Gemini (Nano Banana) using prompts Claude wrote. Claude then turned the JPEGs into clean SVGs and PNGs in the exact colours.

**Stuck**
- I ran out of free Gemini uses halfway through the races and had to finish the next day.
- I also redid the male Dark Elf because the first one looked too generic.

## 2026-12-13 (afternoon): Downloads, tooltips, art and class colours

**Worked on**
- A Rulebooks menu in the header to download the five PDFs.
- Hovering or tapping an attribute (and Health, Magicka, Fatigue) explains it with the book's wording.
- The new portraits and icons in the app:
  - portraits on the sheet header, the dashboard cards and the creator's race step;
  - icons on the attributes, the resources and the birthsigns.
- Every class has its book colour on its name, features and headings.

**Decisions**
- The PDFs are served straight from the folder Claude Code reads the rules from, so there's only one copy.
- My original art lives in design/images/. A script makes the app's copies, lightening colours that are too dark on the black background. Redguard, Breton, Dark Elf, Imperial and the birthsign teal were lightened, and all the class colours too.
- Class colours go only on names and headings, never on rules text.
- In the creator, both portraits of a race show at all times, under Male and Female.

**AI**
- Claude Code pointed out that the Thief's grey looked like disabled text, and that the Warrior and Dragon Shouts blues are almost the same. I fixed the Thief.

## 2026-12-13 (evening): Dice roller, death saves and durability

**Worked on**
- A dice roller next to the hit dice for custom rolls (like 1d4 for a duration). It changes nothing on the sheet and only writes to the Journal.
- Death saves: a panel with checkboxes and a Roll button that only appears at 0 Health, following my Basic Rules.
- Weapon and armour durability:
  - damage from Armor Eater, Weapon Eater and Disintegrate;
  - broken items unequip;
  - repairs with hammers (an Armorer check) or by paying a smith.

**Decisions**
- Death saves are part of the sheet now, not the DM phase, because only the player needs them.
- Instant death from massive damage isn't automatic; the app warns and the DM decides.
- Durability only shows when an item is damaged.
- Artifacts can't be damaged.
- Enchanting a damaged item keeps the damage, so it isn't a free repair.

**AI**
- Claude Code said instant death was "left out, as decided", but I had never decided that. I made it add a warning instead.
- I forgot durability completely until today. The rules were already in my books; the app just never used them.

**Stuck**
- My books are behind the app again. These all need adding:
  - the death save edge cases;
  - which items can break, and Stronghold Smith and shields;
  - repair prongs counting as hammers;
  - the smith's cost not using Trader's Eye.

  The character sheet is pretty much complete, I will tweak and adjust things as I go on. Next thing to do is the DM screens.

## 2026-12-15: Menu and Actions blocks on the sheet (Minor Change)

**Worked on**
- The Spells / Inventory / Armory / Features / Notes block had its own fold button inside every tab. Now there is one "Menu" title bar that folds the whole block, like every other block on the sheet.
- The Powers, Attacks, Exertions, Fortify & toggles, and Effects & Afflictions blocks are now one "Actions" block with tabs, also foldable.
- Both blocks remember the last tab per character.

**Decisions**
- Actions has five tabs, not six. Effects and Afflictions were already one block, so they stay one tab.
- Tabs show a small number when something is active (powers with uses left, toggles on, afflictions). Nothing gets hidden behind a tab without a hint.
- The afflictions strip under the header stays, so conditions are visible even when Actions is folded.
- Phones keep their own section tabs. The Combat tab is now Resources plus the Actions block instead of five stacked blocks.

**AI**
- Claude Code's plan left out remembering the Menu tab ("not asked for"), while the Actions tab was remembered. I asked for both to work the same.

## 2026-12-15 (evening): Campaigns, creating and joining

**Worked on**
- Any user can now create a campaign and be its DM.
- Players join with a code or an invite link. The join button is on the character sheet next to Level, and shows the campaign's name once you're in.
- The DM accepts or declines each request on the campaign page.

**Decisions**
- Joining is per character, not per account. My characters can be in different campaigns, but each one only in one at a time.
- Only the DM's accept puts a character into a campaign. A code alone isn't enough.
- There are no separate DM and player accounts. The same person can run one campaign and play in another.

## 2026-12-18 to 12-19 (night): Backgrounds, the party and initiative

**Worked on**
- Every page has a background image now, except the full-screen work pages (the character sheet and the DM's screens). Text at the top of a page sits on a dark plate so it stays readable.
- The DM can see the party: an overview with portrait, race, class, level, resource bars, AC, passives, conditions and death saves. The DM can also open each full sheet and its Journal.
- A new full-screen DM screen with the initiative order. Players roll from their sheet or the DM types the number in, and enemies come from the Bestiary.

**Decisions**
- The DM can read a player's sheet but never edit it. Players stay in charge of their own characters.
- Initiative is only an order. There's no round counter, no "current turn" and no Next button, because the app never tracks rounds.
- Players see hidden enemies as "Enemy 1", "Enemy 2". The real names are stored in documents only the DM can read, so they can't be found in the browser either.

**AI**
- It got wrong: the DM's read-only sheet used texts written for the player who owns the character. I had them changed to neutral ones.
- It got wrong: enemy numbers were reused after an enemy was removed, so a new enemy could get a dead one's number. Now a number is never used twice in one encounter.

## 2026-12-19: Prepared encounters

**Worked on**
- The DM can prepare as many encounters as they want and load one when it's needed. Each has a name, DM notes, enemies with optional custom names, and a hidden or shown setting per enemy.
- Encounters are kept per campaign, and there's also a personal library that works across campaigns.

**Decisions**
- Loading while another encounter is running asks whether to replace it or add the enemies as reinforcements.
- Initiative is rolled on load, not saved, so the same encounter can be run again.
- Copies between the library and a campaign are independent. Editing one doesn't change the other.

**Stuck**
- This wasn't in my first design. With the initiative screen finished, I noticed the DM would have to build every encounter at the table, at the moment it happens, every single time.

## 2026-12-20 to 12-21: The Bestiary in play

**Worked on**
- Enemies have Health now. The DM can damage and heal them, add conditions, open their full stat block and roll their attacks, spells, checks and saves.
- Damage follows the Bestiary: resistances, weaknesses, immunities, and the "normal weapons" rule for silver and enchanted weapons.
- The enemy search can filter by creature type, NPC class, level and expansion.
- Stat blocks, search results, the initiative order and prepared encounters use the colours from my Bestiary.

**Decisions**
- Players see a red Health bar for each enemy, but no numbers. They see its name, colour and conditions only after the DM reveals it.
- At 0 Health the app asks the DM: remove it, keep it as dead, or keep it as unconscious.
- The DM's rolls stay on the DM's screen and never change a player's sheet. The DM says what hit, and the player applies it.

**AI**
- I had Claude review Claude Code's plan before I approved it. It noticed that two quick clicks on Damage, or two open tabs, could overwrite each other and lose damage. Each change now runs as a Firestore transaction (it re-reads the current Health before writing).
- It got wrong: Claude Code left the colours out of the prepared encounter lists, although I had asked for them, to avoid loading the whole Bestiary there. The fix was to save each enemy's colour with the encounter.

**Stuck**
- Firestore rules can only check 1000 expressions per write. This is per write, not per site, so many players levelling up at once is fine. But one level up in a campaign is already close to the limit, so I have to be careful when adding new checks to it.

## 2026-12-22: Items from the DM and the party Journal

**Worked on**
- The DM can offer items to a player, who accepts or declines them on the character sheet.
- The DM can make custom items: pick a category (weapon, armor, potion, scroll, quest item and so on) and fill in everything that category has. They're saved in a personal library and can be used in any campaign.
- "Give loot" on an enemy shows what my Bestiary says it carries or drops.
- Each campaign has a party Journal. The DM and the players can write in it, and it logs events by itself (joined or left, reached a level, accepted an item, encounter started or ended, enemy defeated).

**Decisions**
- The DM never writes to a player's inventory. An item is only added when the player accepts it.
- An offer holds a full copy of the item, so editing it in the library later doesn't change what a player already has.
- Gold isn't included. The DM tells the players how much to add, as before.
- Magical effects on custom items come from my Spellbook or from an existing Armory item. Anything else is written in the description and handled at the table.
- The DM can keep their own Journal entries private and show them later. An item can also be given without announcing it to the party.
- The DM can delete a player's entry but not edit it.

**AI**
- I had Claude check Claude Code's plan against my Armory before approving it. It found three problems:
  - ordinary loot like a wolf pelt would have counted as a quest item, so players couldn't sell it;
  - throwing knives and darts would have come as separate offers instead of one stack;
  - some Armory items have no quality or soul limit, and the form had no "none" option for that.
- The app only matches loot when the name is exactly the same as in the Armory. About a third of the entries (137 of 396) don't match, so the DM searches for the item or makes a custom one. I preferred that to the app guessing wrong.

**Stuck**
- The level up check is still close to the limit of 1000 expressions per write, so the "reached a level" event is saved separately, after the level up. If it fails, the level up still counts.
- The Firebase emulator doesn't check indexes, so the Journal's filters could only be tested properly on the live site.

## 2026-12-22 (evening): Fixes from testing

**Worked on**
- The DM screen no longer scrolls past the disclaimer at the bottom.
- Feather and Burden work. They change the carrying capacity or the load, and the encumbrance updates with them.
- Bound weapons, armor and shields equip themselves when the spell is cast, with no weight and their bonuses. "End spell" removes them and puts the old equipment back.
- Constant items apply their effects while they're worn, and stop when they're taken off.
- Sprint, Leap and the other exertions now follow the encumbrance table in my Basic Rules.

**Decisions**
- Bound items are never saved in the inventory. Only the active spell is saved, and the sheet works out the rest, so ending a spell can't lose or duplicate an item.
- Bound weapons still need the right weapon skill. Bound armor and shields can be used by anyone, as my Spellbook says.
- Putting on an item that raises a maximum doesn't heal. Otherwise you could take it off and on to get free Health or magicka.
- Effects that happen every turn stay as text, because the app never tracks turns.
- Shield, Fortify and Resist spells still have to be added by hand. Automating them was too big a change this close to the deadline.

**AI**
- The scrolling bug came from hidden text for screen readers inside the enemy search list. Claude found it by reading the styles and reproducing it in a small test page.
- It got wrong: Claude Code's plan would have blocked the whole sheet while the equipment was loading. Now only actions that change equipment, Health, magicka or fatigue have to wait.
- It got wrong: Claude Code mixed up the encumbrance tiers and said Heavy makes Sprint cost 3. In my rules that's Burdened, and Heavy allows no sprinting at all.

## 2026-12-24: More fixes, and testing with two accounts

**Worked on**
- The Features tab is split into sub-tabs (powers, toggles, reactions, features and traits, shouts). The Actions block has a Shouts tab for the Tongue and the Graybeard.
- The DM has a "Player rolls" tab in the party Journal that shows everything the players' own Journals log.
- Free casts like Grand Working now really cast the spell. Before, they only wrote a line in the Journal.
- Save DCs show wherever an ability needs one, with the calculation on hover or tap.
- Later features now change the numbers of earlier ones. For example, Rending Claws goes from 1d4 to 1d6 with Thousand Cuts.
- Made two test accounts so Claude Code could finally test the live site signed in, as a DM and a player at the same time. It found 13 bugs, all fixed the same day.

**Decisions**
- High Elves and the Apprentice are not weak to poison. The line in my book means spells that are not fire, frost, shock or poison.
- Only Nords can pick the Tongue or the Graybeard. Characters who already have one keep it and see a notice.
- A character's name can't be changed after creation, so I corrected the hint that said it could.
- The test account passwords are in a local file that git ignores, so they never end up in the repo.

**AI**
- It got wrong: it read my High Elf line as a weakness to poison.
- It got wrong: several features were only text and never changed the numbers on the sheet. The unit tests didn't catch it.
- The first test signed in found things the unit tests had missed, like the DM having to reload the page after accepting a player.
- Claude Code compared all 257 class, specialty and tale texts with my Classes book. 14 of them left out a rule.
- The test account passwords are in a local file that git ignores, so they never end up in the repo.

## 2026-12-25: Trading and diseases

**Worked on**
- Players in the same campaign can trade items. One player offers up to 3 items, and the other can decline, accept them as a gift, or add items in return. Then the first player confirms.
- Diseases from my Bestiary work on the sheet: common diseases, blights, Corprus and Sanies Lupinus. Symptoms start after the next long rest, and the drain shows which disease it comes from.
- The spells and potions that cure diseases now really cure them.
- Fixed an old bug: selling the same item from two tabs could pay twice.
- Argonians and Khajiit can't wear boots, shoes or closed helmets anymore. The rule was in my book, but the app only showed it as text.
- Block shows in the Reactions tab for anyone who can use the shield they have equipped.
- Updated all five rulebooks with the rulings I made while building the app, and put the new PDFs on the site.
- Dragon Shouts are ice blue now. The old color was almost the same as the Warrior's.

**Decisions**
- Nothing moves in a trade until the last player agrees. Then everything moves in one write, or nothing does.
- Players only see the items that are offered, never each other's whole inventory. The DM can read the details in both Journals, and the party Journal only says that a trade happened.
- No gold in trades, the same as with the DM's offers.
- My Bestiary doesn't say which attributes each blight drains, so the player picks them.
- Corprus can't be cured with spells or potions, only marked as cured after a quest.
- I used UESP to decide which helmets are open. The three that don't exist in Morrowind count as open.
- Fence's Eye said thieves always know an item's true price, but everyone sees prices in the app. Now they can tell when an item is fake, stolen or overpriced.

**AI**
- It got wrong: Claude Code's plan for trading would have stopped players from splitting a stack they had received in a trade. Claude found it when it checked the plan, before anything was built.
- It got wrong: the plan for diseases let a drain take an attribute down to 0, but my Basic Rules say scores go from 1 to 30. It also needed a reminder that the racial bonuses are only for common diseases.
- Claude Code tested trading on the live site by cutting the connection during the last step. Every item still existed exactly once.

**Stuck**
- Firestore rules can only read 20 documents per write, and a trade has to check every item on both sides. That's why there's a limit of 3 items per player.
- These were the last new features. What's left is updating the books, the README and a demo campaign.

## 2026-12-25 (evening): Summons, ammunition and the last additions

**Worked on**
- Compared all five books with the app one last time, looking for rules it didn't cover yet.
- Summons and companions show on the sheet with their stat block, Health and rolls. They're named after their owner, like "Scamp (Manami)", and stand right after them in the initiative order.
- Arrows, bolts and thrown weapons are used up when you attack, and you can pick some of them up afterwards.
- Lockpicks and probes can be used, with a DC for the lock or trap.
- A "Regain" button for fatigue, with the number from my Basic Rules.
- Longswords can be used with two hands for the bigger damage die.
- NPCs that say "any race" can now be given a race and sex. The whole stat block changes with it: attributes, Health, magicka, AC, attacks, resistances and racial traits.

**Decisions**
- One-handed weapons always start in one hand. The player chooses when to use two.
- Summons appear by themselves when the spell is cast. A Beastmaster picks the beast they tamed.
- The player controls their creature's Health, not the DM, the same as with their own character.
- Everyone sees a creature's Health bar, but without numbers.
- Most potions and buff spells are still applied by hand. I decided the app doesn't need to do that.
- An NPC with a race gets its real movement from its Speed. My templates all say 30 ft, so a fast NPC like the Thief moves much further once it has a race.
- When the Bestiary's race table and the Basic Rules differ, the app follows the Basic Rules.

**AI**
- Claude checked the plan against my books before I approved it. It pointed out that long creature and character names together wouldn't fit the name limit.
- Claude Code found a bug in its own live test before release: moving someone in the initiative order could separate another player from their creature.
- I had Claude work out three NPCs separately from Claude Code before approving the plan. Both got the same numbers.

**Stuck**
- In some of the live tests, the DM's screen took a while to show that an encounter had ended (26 seconds in one case). It corrected itself. It could be the internet connection, because a big download was running at the time.

## 2026-12-26: Magicka balance

**Worked on**
- Halved the magicka percentages from races and birthsigns: Breton and The Mage from 50% to 25%, High Elf and The Apprentice from 150% to 75%, and The Atronach from 200% to 100%.
- Updated the Basic Rules and the Bestiary with the new numbers and put the new PDFs in the app.
- Replaced Angular's default README with a real one.

**Decisions**
- My level 20 Breton Necromancer with The Atronach had 1120 magicka, and with the spell cost reductions he could basically never run out. Now he has 720.
- I kept the magicka per level the same. Lowering it would also have made casters without any bonuses weaker, and they weren't the problem.
- NPCs with a race use the same percentages as the players.
- I changed this one day before the deadline because it was only a few numbers and the tests cover all of them.

**AI**
- Claude compared a few ways to lower the magicka and suggested halving the percentages. It also noticed that the Bestiary has the same percentages as the Basic Rules, so both books had to change.
- Claude Code found that characters made before the change could still save their old magicka, which was now above their maximum. The sheet now lowers it when it opens.