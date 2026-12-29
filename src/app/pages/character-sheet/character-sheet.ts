import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  linkedSignal,
  PendingTasks,
  signal,
  untracked,
} from '@angular/core';
import { Location } from '@angular/common';
import { RouterLink } from '@angular/router';
import { CampaignMembership } from './campaign-membership';
import { CharacterOffers } from './character-offers';
import { ControlActions } from './control-actions';
import { CreatureActions, CreatureRoller } from './creature-actions';
import { CharacterTrades } from './character-trades';
import { CanLeave } from '../../core/unsaved-changes.guard';
import { POOLS } from '../../rules/resources';
import { resourceIcon } from '../../shared/art/art';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { Panel } from '../../shared/panel/panel';
import { ResourceBar } from '../../shared/resource-bar/resource-bar';
import { POOL_LABEL } from './logic/actions';
import { AttributesPanel } from './parts/attributes-panel';
import { AfflictionStrip } from './parts/affliction-strip';
import { ControlDialogService } from './parts/control-dialog';
import { ControlQuestions } from './parts/control-questions';
import { CreatureDialogService } from './parts/creature-dialog';
import { DeathSavesPanel } from './parts/death-saves-panel';
import { DiceRoller } from './parts/dice-roller-dialog';
import { ActionsBlock } from './parts/actions-block';
import { FeaturesTab, NotesTab } from './parts/features-notes';
import { FeatureRunner } from './feature-runner';
import { InventoryActions } from './inventory-actions';
import { ArmoryTab } from './parts/armory-tab';
import { InventoryTab } from './parts/inventory-tab';
import { ResourcesPanel } from './parts/resources-panel';
import { SkillsPanel } from './parts/saves-skills';
import { ProficienciesPanel } from './parts/proficiencies-panel';
import { SheetDrawers } from './parts/sheet-drawers';
import { SheetHeader } from './parts/sheet-header';
import { SpellsTab } from './parts/spells-tab';
import { panelId, TabDef, tabId, TabList } from './parts/tab-list';
import { rememberedTab, storeTab, tabMemoryKey } from './parts/tab-memory';
import { SheetRoller } from './roller';
import { SheetStore } from './sheet-store';
import { SheetUi } from './sheet-ui';
import { SpellCaster } from './spell-caster';
import { SummonPlaces } from './summon-places';
import { DrawerState } from './drawer-state';

export type SheetLayout = 'phone' | 'tablet' | 'desktop';

/** Same values as $breakpoint-tablet and $breakpoint-desktop in _tokens.scss. */
const TABLET_QUERY = '(min-width: 48rem)';
const DESKTOP_QUERY = '(min-width: 75rem)';

/** How long leaving waits for a pending save before asking. */
const LEAVE_FLUSH_MS = 3000;

const BOOK_TABS: TabDef[] = [
  { id: 'spells', label: 'Spells' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'armory', label: 'Armory' },
  { id: 'features', label: 'Features' },
  { id: 'notes', label: 'Notes' },
];

const PHONE_TABS: TabDef[] = [
  { id: 'stats', label: 'Stats' },
  { id: 'combat', label: 'Combat' },
  { id: 'spells', label: 'Spells' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'armory', label: 'Armory' },
  { id: 'features', label: 'Features' },
];

/**
 * The character sheet at /characters/:id: the header bar (with the AC), then three columns on desktop
 * (stats; resources and the Actions block; the Menu block with spells, inventory, armory,
 * features and notes as tabs), two on
 * tablets, and section tabs with the resource bars pinned at the top on phones. The combat
 * log and initiative drawers sit at the right edge (bottom on phones).
 *
 * No background image: the sheet stays plain (see app.routes.ts).
 */
@Component({
  selector: 'app-character-sheet',
  imports: [
    RouterLink,
    NgTemplateOutlet,
    Panel,
    ResourceBar,
    TabList,
    SheetHeader,
    AttributesPanel,
    SkillsPanel,
    ProficienciesPanel,
    ResourcesPanel,
    ActionsBlock,
    AfflictionStrip,
    ControlQuestions,
    DeathSavesPanel,
    SpellsTab,
    InventoryTab,
    ArmoryTab,
    FeaturesTab,
    NotesTab,
    SheetDrawers,
  ],
  providers: [
    SheetStore,
    CampaignMembership,
    CharacterOffers,
    CharacterTrades,
    SheetRoller,
    SheetUi,
    InventoryActions,
    DrawerState,
    FeatureRunner,
    SpellCaster,
    DiceRoller,
    CreatureActions,
    CreatureRoller,
    CreatureDialogService,
    SummonPlaces,
    ControlActions,
    ControlDialogService,
  ],
  templateUrl: './character-sheet.html',
  styleUrl: './character-sheet.scss',
  host: { '(window:beforeunload)': 'onBeforeUnload($event)' },
})
export class CharacterSheetPage implements CanLeave {
  protected readonly store = inject(SheetStore);
  protected readonly membership = inject(CampaignMembership);
  protected readonly offers = inject(CharacterOffers);
  protected readonly trades = inject(CharacterTrades);
  protected readonly ui = inject(SheetUi);
  /** Started with the page: it keeps summons and companions in the initiative order. */
  private readonly creatures = inject(CreatureActions);
  private readonly location = inject(Location);
  private readonly confirm = inject(ConfirmService);
  /** Loading counts as pending work, so whenStable() (tests) waits for it. */
  private readonly pendingTasks = inject(PendingTasks);

  /** From the route's :id, via withComponentInputBinding() in app.config.ts. */
  readonly id = input.required<string>();
  /**
   * ?join=<code>: open the campaign dialog with this code once the sheet is ready (an
   * invite followed by creating the character, when the automatic request was refused).
   */
  readonly join = input<string>();
  /**
   * The route's :campaignId on /campaigns/:campaignId/party/:id: the campaign's DM viewing a
   * party member's sheet, live and strictly read-only (SheetStore DM mode).
   */
  readonly campaignId = input<string>();

  /** "Only Nords can be a Tongue...": dismissed for this visit. */
  protected readonly specialtyNoticeClosed = signal(false);
  protected readonly layout = signal<SheetLayout>('desktop');
  protected readonly bookTabs = BOOK_TABS;
  protected readonly phoneTabs = PHONE_TABS;
  /** The Menu tab: the last one picked on this character (this browser), else Spells. */
  protected readonly bookTab = linkedSignal(() =>
    rememberedTab(
      tabMemoryKey(this.id(), 'menu'),
      BOOK_TABS.map((t) => t.id),
      'spells',
    ),
  );
  protected readonly phoneTab = signal('stats');
  protected readonly pools = POOLS;
  protected readonly resourceIcon = resourceIcon;
  protected readonly poolLabel = POOL_LABEL;
  protected readonly tabId = tabId;
  protected readonly panelId = panelId;

  constructor() {
    effect(() => {
      const id = this.id();
      const campaignId = this.campaignId();
      untracked(() => void this.pendingTasks.run(() => this.store.load(id, campaignId)));
    });
    effect(() => storeTab(tabMemoryKey(this.id(), 'menu'), this.bookTab()));
    let joinOpened = false;
    effect(() => {
      const code = this.join();
      if (!code || joinOpened || this.store.status() !== 'ready' || this.campaignId()) return;
      joinOpened = true;
      untracked(() => {
        // Drop ?join from the address, so a reload doesn't open it again.
        this.location.replaceState(`/characters/${this.id()}`);
        this.ui.openCampaign(code);
      });
    });
    this.watchLayout();
  }

  /** Follows the screen width with matchMedia (jsdom in tests has none: desktop). */
  private watchLayout(): void {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const tablet = window.matchMedia(TABLET_QUERY);
    const desktop = window.matchMedia(DESKTOP_QUERY);
    const update = () =>
      this.layout.set(desktop.matches ? 'desktop' : tablet.matches ? 'tablet' : 'phone');
    update();
    tablet.addEventListener('change', update);
    desktop.addEventListener('change', update);
    inject(DestroyRef).onDestroy(() => {
      tablet.removeEventListener('change', update);
      desktop.removeEventListener('change', update);
    });
  }

  protected reload(): void {
    void this.pendingTasks.run(() => this.store.load(this.id(), this.campaignId()));
  }

  canLeave(): boolean | Promise<boolean> {
    return this.store.hasUnsavedChanges() ? this.confirmLeave() : true;
  }

  private async confirmLeave(): Promise<boolean> {
    // Give a pending save a moment to finish, so leaving right after a change is quiet.
    const wait = new Promise((resolve) => setTimeout(resolve, LEAVE_FLUSH_MS));
    await Promise.race([this.store.flush().catch(() => {}), wait]);
    if (!this.store.hasUnsavedChanges()) return true;
    return this.confirm.ask({
      title: 'Leave the character sheet?',
      message: "Your latest changes haven't been saved yet. If you leave now, they will be lost.",
      confirmLabel: 'Leave',
      cancelLabel: 'Stay',
    });
  }

  /** Closing or reloading the tab: the browser shows its own "Leave site?" prompt. */
  protected onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.store.hasUnsavedChanges()) event.preventDefault();
  }
}
