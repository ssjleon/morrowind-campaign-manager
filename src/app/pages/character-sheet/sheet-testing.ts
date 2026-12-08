/**
 * Spec-only fakes for the character sheet: a Firestore stand-in for CharacterBackend,
 * in-memory log and initiative channels, and the rules data served without HTTP.
 */
import { Provider, signal } from '@angular/core';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth.service';
import { CharacterDoc, InventoryItem, LogEntry, NewLogEntry, WithId } from '../../models';
import { CharacterBackend, PlayStateToSave } from '../../services/character-backend';
import { RulesDataService } from '../../services/rules-data.service';
import {
  ChannelState,
  CombatLog,
  NoInitiative,
  SessionChannelsFactory,
} from '../../services/session-channels';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { sheetData } from './logic/testing';

export class FakeSheetBackend {
  readonly docs = new Map<string, WithId<CharacterDoc>>();
  items: WithId<InventoryItem>[] = [];
  /** When set, the next get() fails with this error. */
  failGet: unknown = null;
  /** How many of the next savePlayState calls fail. */
  failSaves = 0;
  private itemListener: ((items: WithId<InventoryItem>[]) => void) | null = null;

  readonly get = vi.fn(async (id: string) => {
    if (this.failGet) throw this.failGet;
    return this.docs.get(id) ?? null;
  });
  readonly savePlayState = vi.fn(async (_id: string, _state: PlayStateToSave) => {
    if (this.failSaves > 0) {
      this.failSaves--;
      throw new Error('offline');
    }
  });
  readonly watchInventory = vi.fn(
    (_id: string, next: (items: WithId<InventoryItem>[]) => void, _error: () => void) => {
      this.itemListener = next;
      next(this.items);
      return () => (this.itemListener = null);
    },
  );
  readonly setEquipped = vi.fn(async (_c: string, itemId: string, equipped: boolean) => {
    this.setItems(this.items.map((i) => (i.id === itemId ? ({ ...i, equipped } as typeof i) : i)));
  });
  readonly dropItem = vi.fn(async (_c: string, itemId: string, remaining: number) => {
    this.setItems(
      remaining > 0
        ? this.items.map((i) => (i.id === itemId ? ({ ...i, quantity: remaining } as typeof i) : i))
        : this.items.filter((i) => i.id !== itemId),
    );
  });

  setItems(items: WithId<InventoryItem>[]): void {
    this.items = items;
    this.itemListener?.(items);
  }
}

/** A combat log kept in memory, newest first. */
export class FakeCombatLog implements CombatLog {
  private readonly list = signal<WithId<LogEntry>[]>([]);
  readonly entries = this.list.asReadonly();
  readonly state = signal<ChannelState>('ready').asReadonly();
  private ids = 0;
  readonly append = vi.fn(async (entry: NewLogEntry) => {
    this.list.update((all) => [
      { ...entry, id: `log-${++this.ids}`, createdAt: new Date() },
      ...all,
    ]);
  });
  close(): void {}
}

/** The providers a sheet spec needs; returns the fakes to inspect. */
export function sheetProviders() {
  const backend = new FakeSheetBackend();
  const log = new FakeCombatLog();
  const confirm = { ask: vi.fn(async () => true) };
  const files: Record<string, unknown> = {
    ...sheetData,
    races: { races: sheetData.races },
    classes: { classes: sheetData.classes },
    birthsigns: { birthsigns: sheetData.birthsigns },
  };
  const providers: Provider[] = [
    { provide: CharacterBackend, useValue: backend },
    { provide: AuthService, useValue: { user: signal({ uid: 'alice' }) } },
    { provide: RulesDataService, useValue: { load: (file: string) => of(files[file]) } },
    {
      provide: SessionChannelsFactory,
      useValue: { open: () => ({ log, initiative: new NoInitiative() }) },
    },
    { provide: ConfirmService, useValue: confirm },
  ];
  return { backend, log, confirm, providers };
}
