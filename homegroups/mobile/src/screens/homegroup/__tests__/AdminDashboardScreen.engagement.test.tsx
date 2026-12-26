import {StyleSheet} from 'react-native';
import {ReactTestInstance} from 'react-test-renderer';
import {
  engagementFixture,
  render,
  resetState,
  sectionOf,
  setUp,
  texts,
} from '../../../__tests__/adminDashboardHarness';

// Characterization tests: the Member Engagement section. Counts are fake.
setUp();

const SUBTEXT = "Based on app activity. Tap 'Group Health' for trend charts.";

async function section(overrides: Parameters<typeof resetState>[0] = {}) {
  resetState(overrides);
  const root = (await render()).root;
  return sectionOf(root, 'Member Engagement');
}
/** The width of each progress fill, in render order. */
const fillWidths = (node: ReactTestInstance) =>
  node
    .findAll(
      n =>
        n.type === 'View' &&
        StyleSheet.flatten(n.props.style)?.backgroundColor === '#E91E63',
    )
    .map(n => StyleSheet.flatten(n.props.style).width);

describe('AdminDashboardScreen — member engagement', () => {
  it('shows one bar per window with its label and fraction', async () => {
    expect(texts(await section())).toEqual([
      'Member Engagement',
      'Last 30 days',
      '3 / 10 members (30%)',
      'Last 60 days',
      '5 / 10 members (50%)',
      'Last 90 days',
      '12 / 10 members (120%)',
      SUBTEXT,
    ]);
  });

  it('caps the bar width at 100% but not the printed percentage', async () => {
    expect(fillWidths(await section())).toEqual(['30%', '50%', '100%']);
  });

  it('renders a 0% window with an empty bar', async () => {
    const s = await section({
      engagementMetrics: engagementFixture({
        windows: [
          {windowDays: 30, activeCount: 0, totalMembers: 0, percentage: 0},
        ],
      }),
    });
    expect(texts(s)).toContain('0 / 0 members (0%)');
    expect(fillWidths(s)).toEqual(['0%']);
  });

  it('passes a negative percentage through to the width', async () => {
    const s = await section({
      engagementMetrics: engagementFixture({
        windows: [
          {windowDays: 60, activeCount: 1, totalMembers: 4, percentage: -5},
        ],
      }),
    });
    expect(fillWidths(s)).toEqual(['-5%']);
  });

  it('shows only the subtext when there are no windows', async () => {
    const s = await section({
      engagementMetrics: engagementFixture({windows: []}),
    });
    expect(texts(s)).toEqual(['Member Engagement', SUBTEXT]);
  });

  it('shows the availability note after the subtext', async () => {
    const s = await section({
      engagementMetrics: engagementFixture({
        dataAvailabilityNote: 'Fake availability note',
      }),
    });
    expect(texts(s).slice(-2)).toEqual([SUBTEXT, 'Fake availability note']);
    const note = s.findAll(
      n => n.type === 'Text' && n.props.children === 'Fake availability note',
    )[0];
    expect(StyleSheet.flatten(note.props.style).fontStyle).toBe('italic');
  });

  it('shows no note for an empty note string', async () => {
    const s = await section({
      engagementMetrics: engagementFixture({dataAvailabilityNote: ''}),
    });
    expect(texts(s)[texts(s).length - 1]).toBe(SUBTEXT);
  });

  it('shows a spinner instead of the bars while loading', async () => {
    const s = await section({engagementLoading: true});
    expect(texts(s)).toEqual(['Member Engagement']);
    const spinner = s.findAll(n => n.type === 'ActivityIndicator')[0];
    expect(spinner.props).toMatchObject({size: 'small', color: '#E91E63'});
  });

  it('prefers the spinner over stale data while loading', async () => {
    const s = await section({engagementLoading: true});
    expect(texts(s)).not.toContain('Last 30 days');
  });

  it('says data is unavailable when there is none', async () => {
    const s = await section({engagementMetrics: null});
    expect(texts(s)).toEqual([
      'Member Engagement',
      'Engagement data unavailable',
    ]);
    expect(s.findAll(n => n.type === 'ActivityIndicator')).toHaveLength(0);
  });

  it('is not shown at all without dashboard metrics', async () => {
    resetState({metrics: null});
    const root = (await render()).root;
    expect(texts(root)).not.toContain('Member Engagement');
    expect(texts(root)).not.toContain('Last 30 days');
  });
});
