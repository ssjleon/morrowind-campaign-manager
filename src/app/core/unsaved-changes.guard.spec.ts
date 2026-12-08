import { ActivatedRouteSnapshot, RouterStateSnapshot } from '@angular/router';
import { CanLeave, unsavedChangesGuard } from './unsaved-changes.guard';

const run = (component: CanLeave | null) =>
  unsavedChangesGuard(
    component as CanLeave,
    {} as ActivatedRouteSnapshot,
    {} as RouterStateSnapshot,
    {} as RouterStateSnapshot,
  );

describe('unsavedChangesGuard', () => {
  it('lets the page decide', async () => {
    expect(run({ canLeave: () => true })).toBe(true);
    expect(run({ canLeave: () => false })).toBe(false);
    await expect(run({ canLeave: async () => false })).resolves.toBe(false);
  });

  it('allows leaving pages without canLeave', () => {
    expect(run({} as CanLeave)).toBe(true);
    expect(run(null)).toBe(true);
  });
});
