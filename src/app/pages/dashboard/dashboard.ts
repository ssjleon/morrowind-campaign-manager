import { reportWriteError } from '../../core/firestore-errors';
import { Component, computed, inject, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { CharacterDoc, CREATION_STEPS, WithId } from '../../models';
import { CharacterBackend } from '../../services/character-backend';
import { RulesDataService } from '../../services/rules-data.service';
import { portraitAlt, racePortrait } from '../../shared/art/art';
import { classColor } from '../../shared/class-color';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { Panel } from '../../shared/panel/panel';
import { STEP_LABELS } from '../character-creation/logic/steps';

/**
 * The signed-in user's overview: their characters (drafts included) and, later, the
 * campaigns they run. Characters are loaded only for verified accounts, because the
 * Firestore rules refuse everyone else anyway.
 */
@Component({
  selector: 'app-dashboard',
  imports: [RouterLink, Panel],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
})
export class DashboardPage {
  protected readonly auth = inject(AuthService);
  private readonly backend = inject(CharacterBackend);
  private readonly rulesData = inject(RulesDataService);
  private readonly confirm = inject(ConfirmService);

  protected readonly verified = computed(() => !!this.auth.user()?.emailVerified);

  /** The user's characters, most recently edited first. */
  protected readonly characters = resource({
    params: () => {
      const user = this.auth.user();
      return user?.emailVerified ? { uid: user.uid } : undefined;
    },
    loader: async ({ params }) => {
      const list = await this.backend.listMine(params.uid);
      return list.sort((a, b) => (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0));
    },
  });

  /** Race and class names for the rows. If these fail to load, the rows just leave them out. */
  private readonly names = resource({
    loader: async () => {
      const [races, classes] = await Promise.all([
        firstValueFrom(this.rulesData.load('races')),
        firstValueFrom(this.rulesData.load('classes')),
      ]);
      return new Map([...races.races, ...classes.classes].map((x) => [x.id, x.name]));
    },
  });

  protected readonly deleting = signal<string | null>(null);
  protected readonly deleteError = signal<string | null>(null);

  protected readonly classColor = classColor;

  /** "Level 3 High Elf" and the class name, which is shown in the class's colour. */
  protected description(c: WithId<CharacterDoc>): { text: string; className: string } {
    const names = this.names.value();
    const name = (id: string | null) => (id ? (names?.get(id) ?? '') : '');
    const level = c.status === 'active' ? `Level ${c.level}` : '';
    return {
      text: [level, name(c.raceId)].filter(Boolean).join(' '),
      className: name(c.classId),
    };
  }

  /** The portrait for the race and sex; null while a draft hasn't picked both. */
  protected portrait(c: WithId<CharacterDoc>): { src: string; alt: string } | null {
    if (!c.raceId || !c.sex) return null;
    const raceName = this.names.value()?.get(c.raceId) ?? 'Portrait';
    return { src: racePortrait(c.raceId, c.sex), alt: portraitAlt(raceName, c.sex) };
  }

  /**
   * "8 Dec 2026, 14:05" in the reader's locale. Intl instead of Angular's DatePipe: the pipe
   * would pull @angular/common's pipe code into the first download (shared-chunk effect).
   */
  protected readonly formatDate = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format;

  protected stepText(c: WithId<CharacterDoc>): string {
    if (c.status !== 'draft') return '';
    const index = CREATION_STEPS.indexOf(c.furthestStep);
    return `Step ${index + 1} of ${CREATION_STEPS.length}: ${STEP_LABELS[c.furthestStep]}`;
  }

  /**
   * Deletes a character with its inventory and log, after asking. A draft needs one click;
   * a finished character needs its name typed, because a lot of play may be lost. A
   * character whose deletion stopped halfway ('deleting') is finished without asking again.
   */
  protected async remove(c: WithId<CharacterDoc>): Promise<void> {
    const ok =
      c.status === 'deleting' ||
      (await this.confirm.ask(
        c.status === 'draft'
          ? {
              title: 'Delete this draft?',
              message: `"${c.name || 'Unnamed character'}" and all its choices will be deleted. This can't be undone.`,
              confirmLabel: 'Delete draft',
              cancelLabel: 'Keep it',
            }
          : {
              title: `Delete ${c.name}?`,
              message: `${c.name}, their inventory and everything about them will be deleted for good. This can't be undone.`,
              confirmLabel: 'Delete character',
              cancelLabel: 'Keep them',
              requireText: { label: `Type "${c.name}" to confirm`, value: c.name },
            },
      ));
    if (!ok) return;
    this.deleting.set(c.id);
    this.deleteError.set(null);
    try {
      await this.backend.deleteCharacter(c);
      this.characters.update((list) => list?.filter((x) => x.id !== c.id));
    } catch (error) {
      const reason = reportWriteError('Deleting a character', error);
      this.deleteError.set(`Couldn't delete ${c.name || 'the draft'}: ${reason}`);
    } finally {
      this.deleting.set(null);
    }
  }
}
