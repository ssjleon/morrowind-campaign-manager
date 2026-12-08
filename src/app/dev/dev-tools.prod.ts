import { Type } from '@angular/core';

/**
 * Production twin of dev-tools.ts, swapped in by `fileReplacements` in angular.json:
 * no dev tools, so their code never reaches the live site (`npm run check:dev-tools`).
 */
export const DEV_TOOLS: Type<unknown> | null = null;
