/**
 * index.js registers the FCM background message handler at module load,
 * outside any component and before AppRegistry.registerComponent.
 *
 * Characterization for the modular RNFirebase move (plan Task 7d), written on
 * the namespaced code, against the jest.setup.js messaging mock.
 */
const path = require('path');

it('sets the background handler once, before registering the app', () => {
  jest.isolateModules(() => {
    // The real App is not loaded: index.js only hands it to AppRegistry.
    jest.doMock(path.resolve(__dirname, '../App'), () => () => null);
    jest.doMock('react-native-gesture-handler', () => ({}));
    const {AppRegistry} = require('react-native');
    const register = jest
      .spyOn(AppRegistry, 'registerComponent')
      .mockImplementation(() => 'homegroups');
    jest.spyOn(console, 'log').mockImplementation(() => {});
    const mockMessaging = require('@react-native-firebase/messaging')();
    mockMessaging.setBackgroundMessageHandler.mockClear();

    require('../index');

    const setHandler = mockMessaging.setBackgroundMessageHandler;
    expect(setHandler).toHaveBeenCalledTimes(1);
    expect(setHandler.mock.calls[0]).toHaveLength(1);
    expect(typeof setHandler.mock.calls[0][0]).toBe('function');
    expect(register).toHaveBeenCalledTimes(1);
    expect(register.mock.calls[0][0]).toBe(require('../app.json').name);
    expect(setHandler.mock.invocationCallOrder[0]).toBeLessThan(
      register.mock.invocationCallOrder[0],
    );
  });
});

it('the handler resolves without touching the message', async () => {
  let handler;
  jest.isolateModules(() => {
    jest.doMock(path.resolve(__dirname, '../App'), () => () => null);
    jest.doMock('react-native-gesture-handler', () => ({}));
    const {AppRegistry} = require('react-native');
    jest.spyOn(AppRegistry, 'registerComponent').mockImplementation(() => '');
    const mockMessaging = require('@react-native-firebase/messaging')();
    mockMessaging.setBackgroundMessageHandler.mockClear();
    require('../index');
    handler = mockMessaging.setBackgroundMessageHandler.mock.calls[0][0];
  });

  await expect(
    handler({data: {type: 'announcement'}}),
  ).resolves.toBeUndefined();
});
