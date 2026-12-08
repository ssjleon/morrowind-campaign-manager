import { InjectionToken } from '@angular/core';
import { RandomSource } from '../rules/dice';

/** The dice roller's random source (Math.random). Tests provide a fixed sequence. */
export const DICE_RANDOM = new InjectionToken<RandomSource>('DICE_RANDOM', {
  providedIn: 'root',
  factory: () => Math.random,
});
