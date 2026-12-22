import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, vi } from 'vitest';

vi.mock('@mobile/components/phase-advancement-banner/PhaseAdvancementBanner', () => ({
  default: () => null,
}));
vi.mock('@mobile/screens/Profile/DischargeGuestModal', () => ({
  default: ({ visible }: { visible: boolean }) => (visible ? <p>discharge dialog</p> : null),
}));
vi.mock('@mobile/state/queries/guestQueries', () => ({
  guestKeys: { list: (id: string) => ['guests', id], detail: (id: string) => ['guest', id] },
}));
// Mobile's services/peerLeaderDischarge.ts, as it defines the rule (its file
// imports RN Firebase, which can't load here).
vi.mock('@mobile/services/peerLeaderDischarge', () => ({
  mayDischargeResidents: (a: {
    isStaff: boolean;
    isOwnerOrManager: boolean;
    house?: { peerLeadersCanDischarge?: unknown };
  }) => a.isStaff && (a.isOwnerOrManager || a.house?.peerLeadersCanDischarge === true),
}));
vi.mock('../src/app/residents/ComplianceExport', () => ({ ComplianceExport: () => null }));
const access = vi.hoisted(() => ({ roles: {} as Record<string, string>, view: 'full' as string }));
vi.mock('../src/app/useRoles', () => ({ useRoles: () => access.roles }));
vi.mock('../src/app/useHouseAccess', () => ({ useHouseAccess: () => ({ view: access.view }) }));

import { RecordActions } from '../src/app/residents/RecordActions';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);
const guest = { id: 'g1', firstName: 'Ann', lastName: 'Lee', status: 'active' };
const show = (house: object, g: object = guest) =>
  render(<RecordActions guest={g} house={{ id: 'h1', ...house }} />, { wrapper });
const dischargeButton = () => screen.queryByRole('button', { name: 'Discharge' });

beforeEach(() => {
  access.roles = { h1: 'admin' };
  access.view = 'full';
});

describe('Discharge follows peerLeadersCanDischarge (OD-5)', () => {
  test('an owner or manager may always discharge', () => {
    show({});
    fireEvent.click(dischargeButton()!);
    expect(screen.getByText('discharge dialog')).toBeTruthy();
  });

  test('a peer leader may not, while the house setting is off or absent', () => {
    access.view = 'limited';
    show({});
    expect(dischargeButton()).toBeNull();
    show({ peerLeadersCanDischarge: false });
    expect(dischargeButton()).toBeNull();
    expect(screen.queryByText('discharge dialog')).toBeNull();
  });

  test('a peer leader may, where the house allows it', () => {
    access.view = 'limited';
    show({ peerLeadersCanDischarge: true });
    expect(dischargeButton()).toBeTruthy();
  });

  test('nobody is offered it while the role is still being checked', () => {
    access.view = 'checking';
    show({ peerLeadersCanDischarge: true });
    expect(dischargeButton()).toBeNull();
  });

  test('someone with no staff role in this house is not offered it', () => {
    access.roles = { h1: 'guest' };
    show({ peerLeadersCanDischarge: true });
    expect(dischargeButton()).toBeNull();
  });

  test('a discharged resident has no Discharge', () => {
    show({}, { ...guest, status: 'discharged' });
    expect(dischargeButton()).toBeNull();
  });
});
