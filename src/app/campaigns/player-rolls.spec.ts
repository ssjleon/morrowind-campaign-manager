import { LogEntry, WithId } from '../models';
import { mergeLogs } from './player-rolls';

const entry = (id: string, minute: number | null) =>
  ({
    id,
    createdAt: minute === null ? null : new Date(2026, 11, 1, 20, minute),
  }) as WithId<LogEntry>;
const ids = (list: { id: string }[]) => list.map((e) => e.id);

describe('mergeLogs', () => {
  it('puts every Journal in one list, newest first; an unsaved time counts as now', () => {
    const merged = mergeLogs(
      [[entry('a', 5), entry('b', 1)], [entry('c', 3)], [entry('d', null)]],
      20,
    );
    expect(ids(merged.entries)).toEqual(['d', 'a', 'c', 'b']);
    expect(merged.hasMore).toBe(false);
  });

  it('shows one page and says when there are older entries', () => {
    const merged = mergeLogs([[entry('a', 5), entry('b', 4), entry('c', 3)], []], 2);
    expect(ids(merged.entries)).toEqual(['a', 'b']);
    expect(merged.hasMore).toBe(true);
    expect(mergeLogs([], 2)).toEqual({ entries: [], hasMore: false });
  });
});
