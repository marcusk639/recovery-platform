/**
 * Sobriety time across device zones. The screen parses the stored
 * `YYYY-MM-DD` as UTC midnight (`new Date(date)`) and measures to now, so the
 * anniversary rolls over at UTC midnight on every device: the evening before
 * in Chicago, 09:00 in Tokyo. Each zone is pinned with useZone because Jest
 * ignores process.env.TZ set inside a spec.
 */
import {
  cardOf,
  member,
  mockState,
  pinNow,
  render,
  setUp,
  texts,
  useZone,
} from '../../../__tests__/groupSponsorsHarness';

setUp();

const NAME = 'Test Sponsor a';

async function sobrietyAt(now: number, sobrietyDate: string) {
  pinNow(now);
  mockState.members = [member('a', {sobrietyDate})];
  const tree = await render();
  return texts(cardOf(tree.root, NAME)).filter(t => t.startsWith('Sober for'));
}

describe.each(['UTC', 'Asia/Tokyo', 'America/Chicago'])(
  'GroupSponsorsScreen sobriety time in %s',
  zone => {
    beforeEach(() => {
      useZone(zone);
    });

    it('runs local-time calls in the pinned zone', () => {
      const instant = new Date(Date.UTC(2026, 5, 20, 3, 0, 0));
      const expected = {
        UTC: [20, 3, -0],
        'Asia/Tokyo': [20, 12, -540],
        'America/Chicago': [19, 22, 300],
      }[zone]!;
      expect([
        instant.getDate(),
        instant.getHours(),
        instant.getTimezoneOffset(),
      ]).toEqual(expected);
    });

    it('builds local-time dates in the pinned zone; date-only ISO stays UTC', () => {
      const localMidnight = {
        UTC: Date.UTC(2026, 5, 20, 0),
        'Asia/Tokyo': Date.UTC(2026, 5, 19, 15),
        'America/Chicago': Date.UTC(2026, 5, 20, 5),
      }[zone]!;
      expect(new Date(2026, 5, 20).getTime()).toBe(localMidnight);
      expect(new Date('2026-06-20T00:00').getTime()).toBe(localMidnight);
      expect(new Date('2026-06-20').getTime()).toBe(Date.UTC(2026, 5, 20));
      expect(new Date('2026-06-20') instanceof Date).toBe(true);
    });

    it('rolls the first year over at UTC midnight, the evening before in Chicago', async () => {
      // 02:00 UTC on the anniversary: 21:00 the day before in Chicago.
      expect(
        await sobrietyAt(Date.UTC(2026, 5, 20, 2, 0, 0), '2025-06-20'),
      ).toEqual(['Sober for about 1 year']);
    });

    it('still shows 12 months just after local midnight in Tokyo', async () => {
      // 15:30 UTC the day before: 00:30 on the anniversary in Tokyo.
      expect(
        await sobrietyAt(Date.UTC(2026, 5, 19, 15, 30, 0), '2025-06-20'),
      ).toEqual(['Sober for 12 months']);
    });

    it('shows whole years with the over/almost wording', async () => {
      const now = Date.UTC(2026, 5, 20, 12, 0, 0);
      expect(await sobrietyAt(now, '2020-03-10')).toEqual([
        'Sober for over 6 years',
      ]);
    });

    it('shows almost N years from nine months past the anniversary', async () => {
      const now = Date.UTC(2026, 5, 20, 12, 0, 0);
      expect(await sobrietyAt(now, '2023-09-10')).toEqual([
        'Sober for almost 3 years',
      ]);
    });

    it('shows days for a date earlier this month', async () => {
      const now = Date.UTC(2026, 5, 20, 12, 0, 0);
      expect(await sobrietyAt(now, '2026-06-18')).toEqual([
        'Sober for 3 days',
      ]);
    });
  },
);
