import React from 'react';
import { TouchableOpacity, View } from 'react-native';
import { differenceInDays, parseISO } from 'date-fns';
import Section from '../../components/rats-interactable-section';
import { RatsText } from '../../components/rats-text';
import { Officer, OfficerRole } from '../../entities/oxford/Officer';
import { termEnded } from '../../services/oxford/officerSeats';
import { color, normalize, fontSize } from '../../styles/theme';

/**
 * The seat's status after the holder's name: "Term ended: reassign or renew"
 * once termEndsAt has passed (D27: the rules stop the seat then), or a
 * warning in the last 30 days of the term.
 */
export function seatStatus(officer: Officer): string | null {
  if (termEnded(officer)) {
    return 'Term ended: reassign or renew';
  }
  if (!officer.termEndDate) {
    return null;
  }
  const daysLeft = differenceInDays(parseISO(officer.termEndDate), new Date());
  return daysLeft <= 30 && daysLeft >= 0 ? `Expires in ${daysLeft} days` : null;
}

interface Props {
  role: OfficerRole;
  label: string;
  icon: string;
  iconColor: string;
  officer: Officer | undefined;
  holderName: string;
  /** Owners and managers assign, renew and remove seats (D27). */
  mayManage: boolean;
  onAssign: () => void;
  onRemove: (officer: Officer) => void;
  onRenew: (officer: Officer) => void;
}

const actionStyle = {
  marginTop: -8,
  marginBottom: 8,
  marginLeft: normalize(12),
  padding: normalize(4),
};

const OfficerSeatRow: React.FC<Props> = ({
  role,
  label,
  icon,
  iconColor,
  officer,
  holderName,
  mayManage,
  onAssign,
  onRemove,
  onRenew,
}) => {
  const status = officer ? seatStatus(officer) : null;
  const description = status ? `${holderName} · ⚠ ${status}` : holderName;

  return (
    <>
      <Section
        name={label}
        description={description}
        boxedIconName={icon}
        iconBackgroundColor={iconColor}
        onPress={mayManage ? onAssign : undefined}
        iconName={mayManage ? 'chevron-right' : undefined}
      />
      {mayManage && officer && (
        <View
          style={{ flexDirection: 'row', justifyContent: 'flex-end', marginRight: normalize(16) }}
        >
          {officer.userId ? (
            <TouchableOpacity
              testID={`renew-officer-${role}`}
              onPress={() => onRenew(officer)}
              style={actionStyle}
            >
              <RatsText
                translate={false}
                text="Renew term"
                style={{ color: color.baby_blue, fontSize: fontSize.small }}
              />
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            testID={`remove-officer-${role}`}
            onPress={() => onRemove(officer)}
            style={actionStyle}
          >
            <RatsText
              translate={false}
              text="Remove"
              style={{ color: color.red, fontSize: fontSize.small }}
            />
          </TouchableOpacity>
        </View>
      )}
    </>
  );
};

export default OfficerSeatRow;
