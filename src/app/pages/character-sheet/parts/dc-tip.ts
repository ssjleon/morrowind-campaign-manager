import { Component, computed, input } from '@angular/core';
import { dcBreakdown } from '../../../rules/roll-parts';
import { InfoTip } from '../../../shared/info-tip/info-tip';
import { FeatureDCView } from '../logic/derive';

/**
 * A save DC with its breakdown on hover, focus or tap: "Strength save (pushed): DC 14" explains
 * itself with "8 + Prof 3 + Agi 3 = 14". `short` leaves the label out ("DC 14").
 */
@Component({
  selector: 'app-dc-tip',
  imports: [InfoTip],
  template: `<app-info-tip [label]="label()" [text]="text()" />`,
})
export class DcTip {
  readonly dc = input.required<FeatureDCView>();
  readonly short = input(false);

  protected readonly label = computed(() => {
    const dc = this.dc();
    return this.short() ? `DC ${dc.value}` : `${dc.label}: DC ${dc.value}`;
  });
  protected readonly text = computed(() => {
    const { label, parts } = this.dc();
    return this.short() ? `${label}: ${dcBreakdown(parts)}` : dcBreakdown(parts);
  });
}
