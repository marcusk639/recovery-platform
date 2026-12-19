import { Injectable } from '@angular/core';
import { AngularFireFunctions } from '@angular/fire/functions';
import { EmailConfirmationPayload } from 'src/app/entities/Email';
import { User } from 'src/app/entities/User';
import { PaymentMethod } from 'ngx-stripe/lib/interfaces/payment-intent';
import { BillingInterval, HouseType, TierCatalog } from 'src/app/entities/TierCatalog';

@Injectable({
  providedIn: 'root',
})
export class CloudFunctionService {
  constructor(protected functions: AngularFireFunctions) {}

  sendConfirmationEmail(payload: EmailConfirmationPayload): Promise<any> {
    // return auth.currentUser.sendEmailVerification();
    return this.functions.httpsCallable('sendConfirmationEmail')(payload).toPromise();
  }

  confirmEmail(userId: string) {
    return this.functions.httpsCallable('verifyUserEmail')({ userId }).toPromise();
  }

  initializeSubscription(
    user: User,
    paymentMethod: string,
    houseType: HouseType,
    tier: string,
    billingInterval?: BillingInterval,
    // The SetupIntent the browser authenticated (3-D Secure): the second call.
    setupIntentId?: string,
  ) {
    // Forward only the identifiers the callable requires — never the full
    // User PII object. The createOperatorSubscription callable validates
    // user.{ id, email, subscriptionMetadata }, the payment method id, and
    // the houseType/tier/billingInterval selected on the pricing page.
    const userIdentifiers = {
      id: user.id,
      email: user.email,
      subscriptionMetadata: user.subscriptionMetadata,
    };
    return this.functions
      .httpsCallable('createOperatorSubscription')({
        user: userIdentifiers,
        paymentMethod,
        houseType,
        tier,
        billingInterval,
        ...(setupIntentId ? { setupIntentId } : {}),
      })
      .toPromise();
  }

  /** Deletes the signed-in user's account server-side, cancelling any subscription it holds. */
  deleteAccount(): Promise<{ deleted: true }> {
    return this.functions.httpsCallable('deleteAccount')({}).toPromise();
  }

  getTierCatalog(): Promise<TierCatalog> {
    return this.functions.httpsCallable('getTierCatalog')({}).toPromise();
  }

  getPaymentMethod(user: User) {
    if (user.subscriptionMetadata && user.subscriptionMetadata.customerId) {
      return this.functions
        .httpsCallable('getPaymentMethod')({ customerId: user.subscriptionMetadata.customerId })
        .toPromise();
    }
    console.error('Customer not found');
  }

  updatePaymentInfo(user: User, paymentMethod: string) {
    return this.functions.httpsCallable('updatePaymentInfo')({ user, paymentMethod }).toPromise();
  }
  // export const cancelUserSubscription = functions.https.onCall(async (data: { user: User; subscriptionId: string }) => {
  cancelSubscription(user: User, subscriptionId: string) {
    return this.functions
      .httpsCallable('cancelUserSubscription')({ user, subscriptionId })
      .toPromise();
  }

  reactivateOperatorSubscription(user: User) {
    return this.functions.httpsCallable('reactivateOperatorSubscription')({ user }).toPromise();
  }

  createBillingPortalSession(returnUrl: string): Promise<{ url: string }> {
    return this.functions.httpsCallable('createBillingPortalSession')({ returnUrl }).toPromise();
  }

  /**
   * Newsletter signup (OD-11), regroup/functions `subscribeToNewsletter`: the
   * server stores the email (the rules refuse every client write to
   * `subscriptions`). `{ ok: true }` for a new or repeat signup; fails with
   * `invalid-argument` (bad email) or `resource-exhausted` (rate limited).
   */
  subscribeToNewsletter(email: string): Promise<{ ok: true }> {
    return this.functions.httpsCallable('subscribeToNewsletter')({ email }).toPromise();
  }
}
