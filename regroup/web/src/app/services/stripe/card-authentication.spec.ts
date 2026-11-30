import { StripeService } from 'ngx-stripe';
import {
  cardAuthenticationStep,
  NOT_CONFIRMED_MESSAGE,
  stripeCardAuthenticator,
} from './card-authentication';

// S4: the browser half of 3-D Secure at checkout and Reactivate.
describe('card-authentication', () => {
  const serviceWith = (instance: unknown) => ({ getInstance: () => instance }) as unknown as StripeService;

  describe('cardAuthenticationStep', () => {
    it('reads the step from a checkout refusal', () => {
      const error = {
        details: { reason: 'card-authentication-required', setupIntentId: 'seti_1', clientSecret: 's' },
      };
      expect(cardAuthenticationStep(error)).toEqual({ setupIntentId: 'seti_1', clientSecret: 's' });
    });

    it('ignores any other refusal', () => {
      expect(cardAuthenticationStep({ details: { reason: 'plan-exists' } })).toBeNull();
      expect(cardAuthenticationStep(new Error('declined'))).toBeNull();
      expect(cardAuthenticationStep(null)).toBeNull();
    });
  });

  describe('stripeCardAuthenticator', () => {
    it('resolves when the bank confirms', async () => {
      const handleNextAction = jasmine
        .createSpy('handleNextAction')
        .and.resolveTo({ setupIntent: { status: 'succeeded' } });
      await stripeCardAuthenticator(serviceWith({ handleNextAction }))('seti_1_secret_x');
      expect(handleNextAction).toHaveBeenCalledWith({ clientSecret: 'seti_1_secret_x' });
    });

    it("rejects with Stripe's message when the bank refuses", async () => {
      const handleNextAction = jasmine
        .createSpy('handleNextAction')
        .and.resolveTo({ error: { message: 'We are unable to authenticate.' } });
      await expectAsync(stripeCardAuthenticator(serviceWith({ handleNextAction }))('s')).toBeRejectedWith({
        message: 'We are unable to authenticate.',
      });
    });

    it('keeps the message when Stripe.js throws an Error', async () => {
      const handleNextAction = jasmine
        .createSpy('handleNextAction')
        .and.rejectWith(new Error('This PaymentIntent is not in a state to handle a next action.'));
      await expectAsync(stripeCardAuthenticator(serviceWith({ handleNextAction }))('s')).toBeRejectedWith({
        message: 'This PaymentIntent is not in a state to handle a next action.',
      });
    });

    it('rejects when the intent did not succeed', async () => {
      const handleNextAction = jasmine
        .createSpy('handleNextAction')
        .and.resolveTo({ paymentIntent: { status: 'requires_payment_method' } });
      await expectAsync(stripeCardAuthenticator(serviceWith({ handleNextAction }))('s')).toBeRejectedWith({
        message: NOT_CONFIRMED_MESSAGE,
      });
    });

    it('rejects with a message when Stripe.js has no handleNextAction', async () => {
      await expectAsync(stripeCardAuthenticator(serviceWith(undefined))('s')).toBeRejectedWith(
        jasmine.objectContaining({ message: jasmine.any(String) }),
      );
    });
  });
});
