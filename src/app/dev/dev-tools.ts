import { Type } from '@angular/core';
import { DevItemPicker } from './dev-item-picker';

/**
 * DEV ONLY: the "Add test item" picker on the character sheet's inventory tab.
 * Production builds replace this file with dev-tools.prod.ts (DEV_TOOLS = null).
 */
export const DEV_TOOLS: Type<unknown> | null = DevItemPicker;
