import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import PhaseAdvancementBanner from '@mobile/components/phase-advancement-banner/PhaseAdvancementBanner';
import DischargeGuestModal from '@mobile/screens/Profile/DischargeGuestModal';
import { mayDischargeResidents } from '@mobile/services/peerLeaderDischarge';
import { guestKeys } from '@mobile/state/queries/guestQueries';
import { canAccessHouse } from '../access';
import { useHouseAccess } from '../useHouseAccess';
import { useRoles } from '../useRoles';
import { ComplianceExport } from './ComplianceExport';
import { fullName } from './rows';

const button = {
  padding: '6px 12px',
  border: '1px solid #b9c6cf',
  borderRadius: 6,
  background: '#fff',
  color: '#9a2a1f',
  font: 'inherit',
  cursor: 'pointer',
};

// The phone's own discharge and phase advancement, on the record. Every portal
// user is staff, so the banner gets isAdmin. Discharge follows the house's
// peerLeadersCanDischarge (owner decision OD-5): owners and managers always,
// peer leaders only where the house allows it, and nobody while the role is
// still being checked. The rules refuse the rest.
export function RecordActions({ guest, house }: { guest: any; house: any }) {
  const queryClient = useQueryClient();
  const [discharging, setDischarging] = useState(false);
  const { view } = useHouseAccess(house.id);
  const isStaff = canAccessHouse(useRoles(), house.id);
  const mayDischarge =
    view !== 'checking' && mayDischargeResidents({ isStaff, isOwnerOrManager: view === 'full', house });
  const discharged = guest.status === 'discharged';
  return (
    <div style={{ margin: '0 0 16px' }}>
      {!discharged && <PhaseAdvancementBanner guest={guest} house={house} isAdmin />}
      <p style={{ margin: '8px 0 0', display: 'flex', gap: 8 }}>
        {!discharged && mayDischarge && (
          <button type="button" style={button} data-testid="discharge-resident" onClick={() => setDischarging(true)}>
            Discharge
          </button>
        )}
        <ComplianceExport guest={guest} house={house} />
      </p>
      <DischargeGuestModal
        visible={discharging && mayDischarge}
        guestId={guest.id}
        guestName={fullName(guest)}
        onClose={() => setDischarging(false)}
        onSuccess={() => {
          setDischarging(false);
          queryClient.invalidateQueries({ queryKey: guestKeys.list(house.id) });
          queryClient.invalidateQueries({ queryKey: guestKeys.detail(guest.id) });
        }}
      />
    </div>
  );
}
