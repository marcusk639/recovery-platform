import crashlytics from '@react-native-firebase/crashlytics';
import {logger} from '../logger';

const crash = crashlytics() as unknown as {
  log: jest.Mock;
  recordError: jest.Mock;
};

const setDev = (value: boolean) => {
  (global as {__DEV__?: boolean}).__DEV__ = value;
};

describe('logger', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => {
    setDev(true);
    jest.restoreAllMocks();
  });

  describe('in development', () => {
    beforeEach(() => setDev(true));

    it('prints errors to the console and skips Crashlytics', () => {
      const err = new Error('boom');
      logger.error('Loading group', err);
      expect(console.error).toHaveBeenCalledWith('Loading group', err);
      expect(crash.recordError).not.toHaveBeenCalled();
    });

    it('prints debug output', () => {
      logger.debug('cache hit');
      expect(console.log).toHaveBeenCalledWith('cache hit');
    });
  });

  describe('in production', () => {
    beforeEach(() => setDev(false));

    it('records errors in Crashlytics under the static context only', () => {
      logger.error('Loading group', new Error('boom'));
      expect(crash.log).toHaveBeenCalledWith('Loading group');
      const recorded = crash.recordError.mock.calls[0][0] as Error;
      expect(recorded.message).toBe('Loading group');
      expect(console.error).not.toHaveBeenCalled();
    });

    it("drops an Error's message, which can carry server-side PII", () => {
      // An unexpected code, so it is recorded (expected codes only warn).
      const err = Object.assign(
        new Error('Group "Tuesday Night" owner jane@x.com not found'),
        {name: 'FirebaseError', code: 'functions/internal'},
      );
      logger.error('Setting up Stripe Connect', err);
      const recorded = crash.recordError.mock.calls[0][0] as Error;
      expect(recorded.message).toBe(
        'Setting up Stripe Connect (functions/internal)',
      );
      expect(recorded.name).toBe('FirebaseError');
      const sent = JSON.stringify([recorded.message, recorded.stack]);
      expect(sent).not.toContain('jane@x.com');
      expect(sent).not.toContain('Tuesday Night');
    });

    it('keeps the original stack frames so reports stay debuggable', () => {
      const err = new Error('secret detail');
      err.stack = 'Error: secret detail\n    at load (GroupModel.ts:10:5)';
      logger.error('Loading group', err);
      const recorded = crash.recordError.mock.calls[0][0] as Error;
      expect(recorded.stack).toBe(
        'Error: Loading group\n    at load (GroupModel.ts:10:5)',
      );
    });

    it('drops later lines of a multi-line message (Hermes/V8 header)', () => {
      const err = new Error(
        'Group not found\nowner: jane@x.com\n  at Jane home',
      );
      err.stack = `Error: ${err.message}\n    at load (GroupModel.ts:10:5)`;
      logger.error('Loading group', err);
      const recorded = crash.recordError.mock.calls[0][0] as Error;
      expect(recorded.stack).toBe(
        'Error: Loading group\n    at load (GroupModel.ts:10:5)',
      );
      expect(JSON.stringify(recorded.stack)).not.toContain('jane@x.com');
      expect(JSON.stringify(recorded.stack)).not.toContain('Jane home');
    });

    it('drops message lines even when the header does not match the message', () => {
      const err = new Error('changed later');
      err.stack = [
        'Error: original line',
        'jane@x.com was not found',
        '    at load (GroupModel.ts:10:5)',
      ].join('\n');
      logger.error('Loading group', err);
      const recorded = crash.recordError.mock.calls[0][0] as Error;
      expect(recorded.stack).toBe(
        'Error: Loading group\n    at load (GroupModel.ts:10:5)',
      );
    });

    it('keeps every frame of a JSC stack, which has no message header', () => {
      const err = new Error('secret detail');
      err.stack = [
        'load@/app/GroupModel.js:10:5',
        'run@[native code]',
        '@/app/index.js:1:1',
      ].join('\n');
      logger.error('Loading group', err);
      const recorded = crash.recordError.mock.calls[0][0] as Error;
      expect(recorded.stack).toBe(
        [
          'Error: Loading group',
          'load@/app/GroupModel.js:10:5',
          'run@[native code]',
          '@/app/index.js:1:1',
        ].join('\n'),
      );
    });

    it('ignores a code that is not a short machine code', () => {
      const err = Object.assign(new Error('x'), {code: 'Jane Doe not allowed'});
      logger.error('Joining group', err);
      const recorded = crash.recordError.mock.calls[0][0] as Error;
      expect(recorded.message).toBe('Joining group');
    });

    it('wraps a non-Error value without sending its contents', () => {
      logger.error('Joining group', {name: 'Jane Doe', code: 'x'});
      const recorded = crash.recordError.mock.calls[0][0] as Error;
      expect(recorded).toBeInstanceOf(Error);
      expect(recorded.message).toBe('Joining group');
      expect(JSON.stringify(crash.log.mock.calls)).not.toContain('Jane');
    });

    it('leaves a warning breadcrumb without the detail', () => {
      logger.warn('Retrying fetch', {email: 'a@b.c'});
      expect(crash.log).toHaveBeenCalledWith('WARN Retrying fetch');
      expect(JSON.stringify(crash.log.mock.calls)).not.toContain('a@b.c');
      expect(console.warn).not.toHaveBeenCalled();
    });

    it('drops debug output entirely', () => {
      logger.debug('cache hit', {id: 1});
      expect(console.log).not.toHaveBeenCalled();
      expect(crash.log).not.toHaveBeenCalled();
    });

    it('never throws when Crashlytics fails', () => {
      crash.recordError.mockImplementationOnce(() => {
        throw new Error('native gone');
      });
      expect(() => logger.error('x', new Error('y'))).not.toThrow();
    });
  });
});
