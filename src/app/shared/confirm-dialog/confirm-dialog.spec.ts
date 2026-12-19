import { TestBed } from '@angular/core/testing';
import { ConfirmService, matchesRequiredText } from './confirm-dialog';

describe('matchesRequiredText', () => {
  it('ignores spaces around the text but not upper and lower case', () => {
    expect(matchesRequiredText('  DELETE ', 'DELETE')).toBe(true);
    expect(matchesRequiredText('delete', 'DELETE')).toBe(false);
    expect(matchesRequiredText('Fargoth', 'Fargoth')).toBe(true);
    expect(matchesRequiredText('Fargot', 'Fargoth')).toBe(false);
  });
});

describe('ConfirmService', () => {
  let service: ConfirmService;

  beforeEach(() => {
    service = TestBed.inject(ConfirmService);
  });

  afterEach(() => {
    document.querySelectorAll('.cdk-overlay-container').forEach((c) => (c.innerHTML = ''));
  });

  /** Lets the CDK render the dialog. */
  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
  }
  const confirmButton = () =>
    document.querySelector<HTMLButtonElement>('app-confirm-dialog button[type=submit]')!;
  function type(text: string): void {
    const input = document.querySelector<HTMLInputElement>('app-confirm-dialog .confirm-input')!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    TestBed.tick();
  }

  it('confirms straight away when no text is required', async () => {
    const answer = service.ask({
      title: 'Delete draft?',
      message: 'Gone.',
      confirmLabel: 'Delete',
    });
    await settle();
    expect(document.querySelector('app-confirm-dialog .confirm-input')).toBeNull();
    expect(confirmButton().disabled).toBe(false);
    confirmButton().click();
    expect(await answer).toBe(true);
  });

  it('keeps Confirm disabled until the required text is typed exactly', async () => {
    const answer = service.ask({
      title: 'Delete Fargoth?',
      message: 'This cannot be undone.',
      confirmLabel: 'Delete',
      requireText: { label: 'Type the character’s name to confirm', value: 'Fargoth' },
    });
    await settle();
    const label = document.querySelector('app-confirm-dialog label');
    expect(label?.textContent).toContain('Type the character’s name to confirm');
    expect(label?.getAttribute('for')).toBe(
      document.querySelector('app-confirm-dialog .confirm-input')!.id,
    );
    expect(confirmButton().disabled).toBe(true);

    type('fargoth');
    expect(confirmButton().disabled).toBe(true);
    type('Fargoth');
    expect(confirmButton().disabled).toBe(false);

    confirmButton().click();
    expect(await answer).toBe(true);
  });

  it('answers false on Cancel', async () => {
    const answer = service.ask({
      title: 'Delete?',
      message: '',
      confirmLabel: 'Delete',
      requireText: { label: 'Type DELETE', value: 'DELETE' },
    });
    await settle();
    document.querySelector<HTMLButtonElement>('app-confirm-dialog .confirm-cancel')!.click();
    expect(await answer).toBe(false);
  });

  describe('choose', () => {
    const options = {
      title: 'An encounter is running',
      message: 'Replace it or add these enemies?',
      choices: [
        { id: 'replace', label: 'Replace', style: 'danger' as const },
        { id: 'add', label: 'Add', style: 'primary' as const },
      ],
    };
    const buttons = () => [
      ...document.querySelectorAll<HTMLButtonElement>('app-choice-dialog button'),
    ];

    it('offers Cancel first, then the choices, and answers with the chosen id', async () => {
      const answer = service.choose(options);
      await settle();
      expect(buttons().map((b) => b.textContent!.trim())).toEqual(['Cancel', 'Replace', 'Add']);
      expect(buttons()[1].className).toBe('button-danger');
      buttons()[2].click();
      expect(await answer).toBe('add');
    });

    it('answers null on Cancel', async () => {
      const answer = service.choose(options);
      await settle();
      buttons()[0].click();
      expect(await answer).toBeNull();
    });
  });
});
