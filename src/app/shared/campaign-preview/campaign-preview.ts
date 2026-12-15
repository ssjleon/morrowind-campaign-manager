import { Component, computed, input } from '@angular/core';
import { levelNote, playerCountText } from '../../campaigns/join';
import { CampaignSettings } from '../../models';

/** What players see of a campaign (from its preview or the campaign itself). */
export type CampaignInfo = CampaignSettings & { dmName: string; playerCount: number };

/**
 * A campaign as players see it: name, DM, description, starting level (with a note when the
 * character's level differs), the player count and the table rules. Used on the join page,
 * in the sheet's campaign dialog and on the DM's page header.
 */
@Component({
  selector: 'app-campaign-preview',
  template: `
    @let c = campaign();
    @if (showName()) {
      <p class="name">{{ c.name }}</p>
    }
    <dl class="facts">
      <div>
        <dt>DM</dt>
        <dd>{{ c.dmName }}</dd>
      </div>
      <div>
        <dt>Starting level</dt>
        <dd>{{ c.startingLevel }}</dd>
      </div>
      <div>
        <dt>Players</dt>
        <dd>{{ players() }}</dd>
      </div>
    </dl>
    @if (note(); as n) {
      <p class="note">{{ n }}</p>
    }
    @if (c.description) {
      <p class="text">{{ c.description }}</p>
    }
    @if (showRules()) {
      <h3 class="rules-heading">Table rules</h3>
      @if (c.tableRules) {
        <p class="text">{{ c.tableRules }}</p>
      } @else {
        <p class="muted">The DM hasn't written any table rules.</p>
      }
    }
  `,
  styles: `
    @use 'tokens' as *;
    :host {
      display: block;
    }
    .name {
      margin: 0 0 $space-2;
      font-family: $font-heading;
      font-size: $font-size-h2;
      color: $color-heading;
      overflow-wrap: anywhere;
    }
    .facts {
      display: flex;
      flex-wrap: wrap;
      gap: $space-1 $space-6;
      margin: 0 0 $space-3;
    }
    .facts div {
      display: flex;
      gap: $space-2;
    }
    dt {
      color: $color-text-muted;
    }
    dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .text {
      white-space: pre-line; // the DM's line breaks
      overflow-wrap: anywhere;
    }
    .note,
    .muted {
      font-size: $font-size-small;
      color: $color-text-muted;
    }
    .note {
      font-style: italic;
    }
    .rules-heading {
      margin: $space-4 0 $space-2;
    }
  `,
})
export class CampaignPreview {
  readonly campaign = input.required<CampaignInfo>();
  /** The character's level, for the note when it isn't the starting level. */
  readonly characterLevel = input<number | null>(null);
  readonly showName = input(true);
  readonly showRules = input(true);

  protected readonly players = computed(() =>
    playerCountText(this.campaign().playerCount, this.campaign().maxPlayers),
  );
  protected readonly note = computed(() => {
    const level = this.characterLevel();
    return level === null ? null : levelNote(this.campaign().startingLevel, level);
  });
}
