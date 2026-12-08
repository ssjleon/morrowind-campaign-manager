import { InjectionToken, Type } from '@angular/core';
import { DEV_TOOLS } from './dev-tools';

/**
 * The dev tools component the inventory tab shows, or null (always null in production
 * builds). A token so tests can check both cases.
 */
export const DEV_TOOLS_COMPONENT = new InjectionToken<Type<unknown> | null>('DEV_TOOLS_COMPONENT', {
  providedIn: 'root',
  factory: () => DEV_TOOLS,
});
