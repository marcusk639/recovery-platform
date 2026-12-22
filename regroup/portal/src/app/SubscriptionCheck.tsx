import { useEffect, type ReactNode } from 'react';
import { differenceInCalendarDays } from 'date-fns';
import GracePeriodBanner from '@mobile/components/subscription/GracePeriodBanner';
import { canReachMoneyScreens, useSubscriptionGate } from '@mobile/hooks/useSubscriptionGate';
import { Routes } from '@mobile/navigation/types';
import { ACCOUNT_URL } from './accountUrl';
import { HouseLink } from './HouseLink';
import { Notice, noticeStyle } from './Notice';
import { link } from './ui';
import { sectionPath } from './urls';
import { useHouseAccess } from './useHouseAccess';

// Owner decision OD-3: a lapsed house's owner or manager may still refund and
// answer payment disputes, on the Payment Dashboard and nowhere else. The phone's
// paywall opens it with { lapsed: true }, which hides recording payments and the
// balance details; the portal sets that param itself, so a URL can't leave it off.
const MONEY_ROUTE: string = Routes.PaymentDashboard;
const LAPSED_PARAMS = (houseId: string) => ({ houseId, lapsed: true });

function LapsedPaymentsLink({ houseId }: { houseId: string }) {
  return (
    <HouseLink
      id="lapsed-payments-link"
      href={sectionPath(houseId, 'payments')}
      route={MONEY_ROUTE}
      params={LAPSED_PARAMS(houseId)}
      style={link}
    >
      Refunds and payment disputes
    </HouseLink>
  );
}

function LapsedBanner() {
  return (
    <p
      data-testid="lapsed-payments-banner"
      style={{
        margin: 0,
        padding: '8px 16px',
        background: '#fff4d6',
        font: '14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      }}
    >
      This house's subscription has ended. You can still refund payments and answer payment disputes
      here.{' '}
      <a href={ACCOUNT_URL} target="_blank" rel="noreferrer">
        Manage subscription
      </a>
    </p>
  );
}

// The grace period seen by an owner, co-owner or manager: the payment failed and
// they can fix it, so they get the billing link, not the residents' "contact your
// house manager".
function OperatorGraceBanner({ endsAt }: { endsAt: Date }) {
  const days = Math.max(0, differenceInCalendarDays(endsAt, new Date()));
  return (
    <p
      data-testid="operator-grace-banner"
      style={{
        margin: 0,
        padding: '8px 16px',
        background: '#fff4d6',
        font: '14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      }}
    >
      This house's subscription payment didn't go through. Update your billing within {days}{' '}
      {days === 1 ? 'day' : 'days'} to keep the house open for its residents.{' '}
      <a href={ACCOUNT_URL} target="_blank" rel="noreferrer">
        Manage subscription
      </a>
    </p>
  );
}

// Uses the phone's gate logic rather than its SubscriptionGate component, because
// that screen's Sign out button runs the phone's logout, which signs in anonymously.
// It sits below HouseGate, so it checks the house in the URL, and the sidebar stays.
export function SubscriptionCheck(props: {
  houseId: string;
  routeName: string;
  routeParams?: { lapsed?: unknown };
  navigation?: { setParams?: (params: object) => void };
  // What a lapsed money-staff operator sees on the Payment Dashboard: no tabs,
  // since every other section stays behind the paywall.
  lapsedView?: ReactNode;
  children: ReactNode;
}) {
  const { houseId, routeName, routeParams, navigation, lapsedView, children } = props;
  const result = useSubscriptionGate();
  // Owners, co-owners and managers (claims, plus myHouseTiers for an admin
  // claim): the same "full view" the rest of the portal uses.
  const { view } = useHouseAccess(houseId);
  const moneyStaff = canReachMoneyScreens(result);
  const setParams = navigation?.setParams;
  // Without a way to set lapsed mode the dashboard can't open safely, so the
  // paywall shows instead, with its link.
  const onMoneyPage = moneyStaff && routeName === MONEY_ROUTE && typeof setParams === 'function';
  const lapsedParam = routeParams?.lapsed === true;
  // A house that subscribes again gets its whole dashboard back without a reload.
  const staleLapsed = result.status === 'allowed' && lapsedParam;

  useEffect(() => {
    if (onMoneyPage && !lapsedParam) setParams?.({ lapsed: true });
    else if (staleLapsed) setParams?.({ lapsed: undefined });
  }, [onMoneyPage, lapsedParam, staleLapsed, setParams]);

  if (result.status === 'loading')
    return (
      <p role="status" style={noticeStyle}>
        Loading...
      </p>
    );
  if (onMoneyPage) {
    if (!lapsedParam)
      return (
        <p role="status" style={noticeStyle}>
          Loading...
        </p>
      );
    return (
      <>
        <LapsedBanner />
        {lapsedView ?? children}
      </>
    );
  }
  if (result.status === 'subscription_required' || result.status === 'grace_expired') {
    return (
      <Notice title="This house's subscription has ended" testId="subscription-required-screen">
        <p>To continue managing this house, renew your subscription on the Regroup website.</p>
        <p style={{ display: 'flex', gap: 8 }}>
          <a href={ACCOUNT_URL} target="_blank" rel="noreferrer">
            Manage subscription
          </a>
          <button type="button" onClick={() => location.reload()}>
            I've subscribed
          </button>
        </p>
        {moneyStaff && (
          <p>
            You can still refund payments and answer payment disputes:{' '}
            <LapsedPaymentsLink houseId={houseId} />
          </p>
        )}
      </Notice>
    );
  }
  if (result.status === 'grace_period') {
    return (
      <>
        {view === 'full' && <OperatorGraceBanner endsAt={result.endsAt} />}
        {view === 'limited' && <GracePeriodBanner endsAt={result.endsAt} />}
        {children}
      </>
    );
  }
  return <>{children}</>;
}
