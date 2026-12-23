/**
 * iOS purpose strings across the RN 0.88 upgrade (plan Task 9).
 *
 * App Store Connect refuses an iOS binary that references a privacy-sensitive
 * API without the matching Info.plist purpose string (ITMS-90683). Every
 * react-native-permissions handler the Podfile links (setup_permissions) puts
 * its API in the binary, so each linked handler needs its keys in
 * ios/RecoveryConnect/Info.plist. Adapted from Regroup's
 * regroup/mobile/scripts/ios-purpose-strings.test.js.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

// react-native-permissions 5 handler name → the Info.plist keys it needs.
const HANDLER_KEYS = {
  AppTrackingTransparency: ['NSUserTrackingUsageDescription'],
  Bluetooth: ['NSBluetoothAlwaysUsageDescription'],
  Calendars: ['NSCalendarsFullAccessUsageDescription'],
  CalendarsWriteOnly: ['NSCalendarsWriteOnlyAccessUsageDescription'],
  Camera: ['NSCameraUsageDescription'],
  Contacts: ['NSContactsUsageDescription'],
  FaceID: ['NSFaceIDUsageDescription'],
  LocationAccuracy: ['NSLocationTemporaryUsageDescriptionDictionary'],
  LocationAlways: ['NSLocationAlwaysAndWhenInUseUsageDescription'],
  LocationWhenInUse: ['NSLocationWhenInUseUsageDescription'],
  MediaLibrary: ['NSAppleMusicUsageDescription'],
  Microphone: ['NSMicrophoneUsageDescription'],
  Motion: ['NSMotionUsageDescription'],
  Notifications: [],
  PhotoLibrary: ['NSPhotoLibraryUsageDescription'],
  PhotoLibraryAddOnly: ['NSPhotoLibraryAddUsageDescription'],
  Reminders: ['NSRemindersFullAccessUsageDescription'],
  Siri: ['NSSiriUsageDescription'],
  SpeechRecognition: ['NSSpeechRecognitionUsageDescription'],
  StoreKit: [],
};

const plist = read('ios/RecoveryConnect/Info.plist');

// The key's purpose text: a non-empty <string>, or, for a dictionary key
// (NSLocationTemporaryUsageDescriptionDictionary), its entries' strings joined.
// null when the key is missing or holds no text.
const purposeString = key => {
  const string = plist.match(
    new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`),
  );
  if (string) return string[1].trim() || null;
  const dict = plist.match(
    new RegExp(`<key>${key}</key>\\s*<dict>([\\s\\S]*?)</dict>`),
  );
  if (!dict) return null;
  const values = [...dict[1].matchAll(/<string>([^<]*)<\/string>/g)]
    .map(m => m[1].trim())
    .filter(Boolean);
  return values.length > 0 ? values.join(' | ') : null;
};

const linkedHandlers = () => {
  const calls = [
    ...read('ios/Podfile').matchAll(/^setup_permissions\(\[([\s\S]*?)\]\)/gm),
  ];
  if (calls.length !== 1) {
    throw new Error(
      `ios/Podfile needs exactly one setup_permissions([...]) call, found ${calls.length}`,
    );
  }
  // Skip commented-out entries ("# 'Camera',").
  return calls[0][1]
    .split('\n')
    .map(line => line.replace(/#.*$/, ''))
    .flatMap(line => [...line.matchAll(/['"]([A-Za-z]+)['"]/g)].map(m => m[1]));
};

describe('iOS purpose strings', () => {
  // Deliberately exact: linking another handler means editing this list too,
  // and the next test then checks that handler's purpose strings.
  it('the Podfile links the three location handlers, as before the upgrade', () => {
    expect(linkedHandlers()).toEqual([
      'LocationAccuracy',
      'LocationAlways',
      'LocationWhenInUse',
    ]);
  });

  // react-native-image-picker links UIImageWriteToSavedPhotosAlbum into the
  // binary whether or not the app saves a photo, so upload needs this key too.
  it('has the photo-library add purpose string image-picker needs', () => {
    expect(purposeString('NSPhotoLibraryAddUsageDescription')).toMatch(/\S/);
  });

  it.each(linkedHandlers())(
    'linked handler %s has its purpose strings',
    handler => {
      expect(Object.keys(HANDLER_KEYS)).toContain(handler);
      for (const key of HANDLER_KEYS[handler]) {
        expect({key, value: purposeString(key)}).toEqual({
          key,
          value: expect.stringMatching(/\S/),
        });
      }
    },
  );
});
