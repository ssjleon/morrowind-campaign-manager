import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { Panel } from '../../shared/panel/panel';

/**
 * The signed-in user's overview. For now both lists are always empty: loading
 * characters (ownerId == uid) and campaigns (dmId == uid) comes with those features.
 */
@Component({
  selector: 'app-dashboard',
  imports: [RouterLink, Panel],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
})
export class DashboardPage {
  protected readonly auth = inject(AuthService);
}
