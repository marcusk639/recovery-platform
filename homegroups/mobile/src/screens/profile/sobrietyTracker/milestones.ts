export interface MilestoneConfig {
  days: number;
  key: string;
  label: string;
  color: string;
  description: string;
}

/** The medallions, in the order they are earned. */
export const MILESTONES: MilestoneConfig[] = [
  {
    days: 1,
    key: '1day',
    label: '24 Hours',
    color: '#CD7F32',
    description: 'The journey of a thousand miles begins with a single step.',
  },
  {
    days: 30,
    key: '30days',
    label: '30 Days',
    color: '#CD7F32',
    description: 'The beginning of a new life. One month at a time.',
  },
  {
    days: 60,
    key: '60days',
    label: '60 Days',
    color: '#C0C0C0',
    description: 'Two months of dedication and growing stronger each day.',
  },
  {
    days: 90,
    key: '90days',
    label: '90 Days',
    color: '#C0C0C0',
    description:
      'A crucial milestone! 90 days of sobriety and new habits forming.',
  },
  {
    days: 180,
    key: '6months',
    label: '6 Months',
    color: '#FFD700',
    description: 'Half a year of transformation and renewed purpose.',
  },
  {
    days: 365,
    key: '1year',
    label: '1 Year',
    color: '#FFD700',
    description:
      'A full year of sobriety! An incredible achievement to celebrate.',
  },
  {
    days: 545,
    key: '18months',
    label: '18 Months',
    color: '#FFD700',
    description: 'Eighteen months of strength, resilience, and growth.',
  },
  {
    days: 730,
    key: '2years',
    label: '2 Years',
    color: '#B9F2FF',
    description: 'Two years of reclaiming your life and inspiring others.',
  },
  {
    days: 1095,
    key: '3years',
    label: '3 Years',
    color: '#B9F2FF',
    description: 'Three years of sobriety and countless moments of clarity.',
  },
  {
    days: 1460,
    key: '4years',
    label: '4 Years',
    color: '#E5E4E2',
    description: 'Four years of building a new life, one day at a time.',
  },
  {
    days: 1825,
    key: '5years',
    label: '5 Years',
    color: '#50C878',
    description: 'Five years of transformation - a remarkable journey.',
  },
];
