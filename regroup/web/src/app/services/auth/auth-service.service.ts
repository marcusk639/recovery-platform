import { Injectable } from '@angular/core';
import { AngularFirestore } from '@angular/fire/firestore';
import { AngularFireAuth } from '@angular/fire/auth';
import { User, createSuperAdmin } from 'src/app/entities/User';
import OperatorSubscription from 'src/app/entities/OperatorSubscription';
import BaseFirestoreService from '../base-service';
import _ from 'lodash';
import {
  getFirebaseUserFromUserCredential,
  hasUpperCase,
  hasLowerCase,
  hasNumber,
} from 'src/app/util/user-util';
import { FormBuilder, FormControl, Validators, ValidatorFn } from '@angular/forms';
import { CloudFunctionService } from '../functions/cloud-function.service';
import { PaymentMethod } from 'ngx-stripe/lib/interfaces/payment-intent';
import { LocalStorageService } from '../local-storage.service';
import firebase from 'firebase/app';
import { BillingInterval, HouseType } from 'src/app/entities/TierCatalog';
import {
  CardAuthenticationFailure,
  CardAuthenticator,
  cardAuthenticationStep,
  isCardAuthenticationFailure,
} from '../stripe/card-authentication';
import { AccountKeptFailure, refusedBeforeSubscription } from './checkout-outcome';

@Injectable({
  providedIn: 'root',
})
export class AuthService extends BaseFirestoreService<User> {
  cachedDetails: { email?: string } = {};
  authSubscription: firebase.Unsubscribe;

  constructor(
    protected firestore: AngularFirestore,
    private auth: AngularFireAuth,
    protected formBuilder: FormBuilder,
    protected functions: CloudFunctionService,
  ) {
    super(firestore, 'users');
  }

  async login(email: string, password: string) {
    const _user = await this.signInWithEmail(email, password);
    if (_user) {
      this.user = await this.getUser(_user.user.uid);
    }
  }

  async autoLogin(): Promise<firebase.User> {
    return new Promise((resolve, reject) => {
      const unsub: any = this.auth.onAuthStateChanged((user) => {
        if (typeof unsub === 'function') unsub();
        if (user) {
          resolve(user);
        } else {
          reject();
        }
      });
    });
  }

  clearCachedDetails() {
    //@ts-ignore
    this.cachedDetails = {};
  }

  async doAutoLogin() {
    await this.setPersistence();
    try {
      const user = await this.autoLogin();
      this.user = await this.getUser(user.uid);
    } catch (error) {
      console.error('Failed to log in', error && (error as any).code ? (error as any).code : '');
    }
    return this.user;
  }

  retrieveCredential() {
    // return this.localStorage.get<firebase.auth.AuthCredential>('credential');
  }

  loginWithCredential(credential: firebase.auth.AuthCredential) {
    return this.auth.signInWithCredential(credential);
  }

  /**
   * Creates a new user with email and password
   * @param {*} email
   * @param {*} password
   */
  createUserWithEmail(email, password): Promise<firebase.User> {
    return this.auth.createUserWithEmailAndPassword(email, password).then((user) => user.user);
  }

  anonymouslyLogin() {
    return this.auth.signInAnonymously();
  }

  /**
   * Logs in an existing user with email and password
   * @param {*} email
   * @param {*} password
   */
  signInWithEmail(email: string, password: string): Promise<firebase.auth.UserCredential> {
    return this.auth.signInWithEmailAndPassword(email, password);
  }

  async convertAnonymousUser(email: string, password: string) {
    // Await currentUser first: AngularFire 6.1 lazy-loads firebase/auth, so firebase.auth
    // is only defined once the AngularFireAuth instance has resolved.
    const currentUser = await this.auth.currentUser;
    const credential = firebase.auth.EmailAuthProvider.credential(email, password);
    await currentUser.linkWithCredential(credential);
    return this.signInWithEmail(email, password).then((user) => user.user);
  }

  signOut() {
    return this.auth.signOut();
  }

  sendForgotPasswordEmail(email: string): Promise<void> {
    return this.auth.sendPasswordResetEmail(email);
  }

  async getUser(userId: string, email?: string): Promise<User> {
    if (email) {
      const result = await this.getByAttribute('email', '==', email);
      return result && result.length ? result[0] : null;
    }
    return this.get(userId);
  }

  userWithEmailExists(email: string): Promise<boolean> {
    return this.auth.fetchSignInMethodsForEmail(email).then((results) => {
      return results && results.length ? true : false;
    });
  }

  createAnonUser(id: string, anonUser: User) {
    return this.create(anonUser, id);
  }

  async createUser(_user: User): Promise<User> {
    const user = _.cloneDeep(_user);
    let userCredential = user.isAnonymous
      ? await this.convertAnonymousUser(user.email, user.password)
      : await this.createUserWithEmail(user.email, user.password);
    const newUser = this.convertFirebaseUserToRatsUser(user, userCredential);
    try {
      await this.create(JSON.parse(JSON.stringify(newUser)), newUser.uid);
    } catch (writeError) {
      if (!user.isAnonymous) {
        await this.removeFreshAuthUser(userCredential);
      }
      throw writeError;
    }
    this.user = newUser;
    return this.user;
  }

  /**
   * Undoes a signup whose users/{uid} write failed: the Auth user was created
   * a moment ago (so deleting it needs no re-auth), nothing was charged yet,
   * and without this the email is stuck (in use, but no account record).
   */
  private async removeFreshAuthUser(authUser: firebase.User): Promise<void> {
    try {
      await authUser.delete();
    } catch (deleteError) {
      const code = (deleteError as { code?: unknown })?.code;
      console.error('Failed signup: could not remove the new Auth user', code);
    }
    await this.auth.signOut().catch(() => undefined);
  }

  async updateUser(id: string, values: Partial<User>) {
    await this.update(id, values);
    this.user = { ...this.user, ...values };
  }

  getAuthUser(forceRefresh: boolean = false) {
    return this.auth.currentUser.then((currentUser) => currentUser.getIdTokenResult(forceRefresh));
  }

  refreshClaims() {
    return this.auth.currentUser.then((currentUser) => currentUser.getIdToken(true));
  }

  convertFirebaseUserToRatsUser(user: Partial<User>, userCredential: firebase.User) {
    user.password = null;
    //@ts-ignore
    const newUser: User = {
      ...user,
      uid: userCredential.uid,
      id: userCredential.uid,
      emailVerified: user.emailVerified || userCredential.emailVerified,
      phoneNumber: user.phoneNumber,
      isAdmin: false,
      houseAccountVerified: false,
      houseCode: null,
      isAnonymous: false,
      billingEmail: user.email,
      billingPhoneNumber: user.phoneNumber,
    };
    return newUser;
  }

  buildAuthForm = (user: User = new User(), fullName: boolean = true) => {
    if (user) {
      const name = user.firstName && user.lastName ? user.firstName + ' ' + user.lastName : '';
      return this.formBuilder.group({
        fullName: fullName ? new FormControl(name, [Validators.required]) : undefined,
        email: new FormControl(user.email, [Validators.required, Validators.email]),
        password: new FormControl(user.password, [Validators.required, this.validatePassword]),
      });
    } else {
      return this.formBuilder.group({
        email: new FormControl(user.email, [Validators.required, Validators.email]),
        password: new FormControl(user.password, [Validators.required, this.validatePassword]),
      });
    }
  };

  validatePassword: ValidatorFn = (password: FormControl) => {
    const errors: any = {};
    if (!password.value) {
      errors.characters = 'Password must have 8 characters.';
      return;
    }
    if (password.value.length < 8) errors.characters = 'Password must have 8 characters.';
    if (!hasUpperCase(password.value))
      errors.uppercase = 'Password must contain at least one uppercase letter.';
    if (!hasLowerCase(password.value))
      errors.lowercase = 'Password must contain at least one lowercase letter.';
    if (!hasNumber(password.value)) errors.number = 'Password must contain at least one number.';
    return errors;
  };

  async updatePaymentInfo(user: User, paymentMethod: string) {
    return this.functions.updatePaymentInfo(user, paymentMethod);
  }

  async subscribeOperator(
    _user: User,
    paymentMethod: string,
    houseType: HouseType,
    tier: string,
    billingInterval?: BillingInterval,
    authenticateCard?: CardAuthenticator,
  ) {
    let user: User;
    try {
      user = await this.createUser({
        ...createSuperAdmin(_user),
        password: _user.password,
      });
    } catch (error) {
      // abort: createUser removed any Auth user it made, nothing to clean up
      throw error;
    }
    try {
      await this.checkout(user, paymentMethod, houseType, tier, billingInterval, authenticateCard);
    } catch (error) {
      if (isCardAuthenticationFailure(error)) {
        // The server handed the browser the 3-D Secure step. Whether the bank's
        // step failed or the second call did, the account is kept, signed in:
        // the operator retries at once as an existing account (billing-info),
        // and nothing is deleted. A long step can leave a sign-in too old for
        // deleteAccount (300 s), and a second call that failed ambiguously (a
        // dropped response after the create) may leave a subscription the
        // record doesn't name yet, which deleting the account would not cancel;
        // the retry is refused as unrecorded-subscription instead.
        const kept: CardAuthenticationFailure = { ...error, accountKept: true };
        throw kept;
      }
      if (!refusedBeforeSubscription(error)) {
        // Ambiguous (a Stripe timeout or 5xx after the create, unwritten
        // records, a dropped response): a subscription may exist that the
        // record doesn't name, which deleteAccount wouldn't cancel. Keep the
        // account, signed in, as above; the retry checks it out as an existing
        // account, and the server refuses it while that subscription is live.
        const e = error as { code?: string; message?: string; details?: unknown } | null;
        const kept: AccountKeptFailure = {
          code: e?.code,
          message: e?.message,
          details: e?.details,
          accountKept: true,
        };
        throw kept;
      }
      // The Auth user + Firestore doc were already created above. A checkout
      // refused before any subscription (a declined card, backend validation)
      // must not leave an orphaned account behind: deleteAccount removes both,
      // so the same email can be retried.
      await this.cleanupOrphanedAccount();
      throw error;
    }
    return user;
  }

  /**
   * The signed-in, non-anonymous account with its stored record, or null.
   * Waits for Firebase's first auth state, so a page load with a stored
   * session finds it. The id and email come from the Auth user.
   */
  async signedInAccount(): Promise<User | null> {
    const authUser = await this.autoLogin().catch((): null => null);
    if (!authUser || authUser.isAnonymous) {
      return null;
    }
    const stored = await this.getUser(authUser.uid).catch((): null => null);
    return {
      ...(stored || new User()),
      id: authUser.uid,
      uid: authUser.uid,
      email: (stored && stored.email) || authUser.email,
      // The callable's schema needs a status string; an older doc may lack one.
      // The server reads the stored record, not this, to decide.
      subscriptionMetadata: {
        ...new OperatorSubscription(),
        ...((stored && stored.subscriptionMetadata) || {}),
        status: (stored && stored.subscriptionMetadata && stored.subscriptionMetadata.status) || '',
      },
    } as User;
  }

  /**
   * Checkout for an account that already exists (signed in on /signup, launch
   * item M9). Never creates an account and NEVER deletes one: a failure here
   * leaves the account as it was. The server decides from the stored record
   * whether this account may start a plan, and refuses (failed-precondition,
   * `details.reason`) one that has a plan or whose plan ended.
   */
  subscribeExistingOperator(
    user: User,
    paymentMethod: string,
    houseType: HouseType,
    tier: string,
    billingInterval?: BillingInterval,
    authenticateCard?: CardAuthenticator,
  ): Promise<User> {
    return this.checkout(user, paymentMethod, houseType, tier, billingInterval, authenticateCard);
  }

  /**
   * createOperatorSubscription, with the 3-D Secure round trip: when the bank
   * asks to confirm the card, the server stops before any subscription and
   * hands back the step; the browser shows it (authenticateCard), then calls
   * checkout again with the authenticated SetupIntent. The server re-checks the
   * account and takes the checkout lock again on that call. A refused or
   * abandoned step rejects with its message and `cardAuthenticationFailed`, and
   * no second call is made (nothing is charged). A failed second call rejects
   * with its code, message and details and `secondCallFailed`.
   */
  private async checkout(
    user: User,
    paymentMethod: string,
    houseType: HouseType,
    tier: string,
    billingInterval?: BillingInterval,
    authenticateCard?: CardAuthenticator,
  ): Promise<User> {
    try {
      return await this.functions.initializeSubscription(
        user,
        paymentMethod,
        houseType,
        tier,
        billingInterval,
      );
    } catch (error) {
      const step = cardAuthenticationStep(error);
      if (!step || !authenticateCard) {
        throw error;
      }
      await authenticateCard(step.clientSecret).catch((failure: unknown) => {
        // `message` read explicitly: an Error's isn't an own property, so a
        // spread alone would drop it.
        const message = (failure as { message?: string } | null)?.message;
        const failed: CardAuthenticationFailure = {
          ...(failure as object),
          message,
          cardAuthenticationFailed: true,
        };
        throw failed;
      });
      try {
        return await this.functions.initializeSubscription(
          user,
          paymentMethod,
          houseType,
          tier,
          billingInterval,
          step.setupIntentId,
        );
      } catch (secondError) {
        const e = secondError as { code?: string; message?: string; details?: unknown } | null;
        const failed: CardAuthenticationFailure = {
          code: e?.code,
          message: e?.message,
          details: e?.details,
          secondCallFailed: true,
        };
        throw failed;
      }
    }
  }

  /**
   * Removes the account created for a signup whose subscription failed to
   * initialize. Best-effort: cleanup failures are logged but never mask the
   * original subscription error.
   *
   * The server does it, never the client. A checkout error doesn't prove no
   * subscription exists (a timeout or dropped response can follow a
   * successful checkout), and deleteAccount cancels any subscription the
   * account records before removing it. If deleteAccount fails, the account
   * is kept and the user signed out: deleting the user doc here would remove
   * the only record of a subscription that may still be live.
   */
  private async cleanupOrphanedAccount(): Promise<void> {
    try {
      await this.functions.deleteAccount();
    } catch (serverError) {
      const code = (serverError as { code?: unknown })?.code;
      console.error('Failed signup kept: the server could not remove the account', code);
    }
    await this.auth.signOut().catch(() => undefined);
  }

  async setPersistence() {
    try {
      // The string value of firebase.auth.Auth.Persistence.LOCAL. The namespace constant can be
      // undefined here because AngularFire 6.1 lazy-loads firebase/auth.
      await this.auth.setPersistence('local');
    } catch (error) {
      console.error('Failed to persist auth');
    }
  }

  async logout() {
    await this.auth.signOut();
  }
}
