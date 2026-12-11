/**
 * services/firebase/config's import-time Firestore settings: importing it
 * applies ignoreUndefinedProperties and the unlimited cache size, once, to the
 * default Firestore instance (auth.ts imports it for this side effect).
 *
 * Characterization for the modular RNFirebase move (plan Task 7d-2), written
 * on the namespaced code (`FirebaseFirestore().settings(...)`). The package
 * mock carries CACHE_SIZE_UNLIMITED (-1, as RNFB 25.1.0's
 * FirestoreStatics.CACHE_SIZE_UNLIMITED and modular CACHE_SIZE_UNLIMITED) on
 * both API shapes, and initializeFirestore from namespaced-packages.js, which
 * applies the settings to the same instance.
 */
const mockSettings = jest.fn(() => Promise.resolve());
const mockDb = {settings: mockSettings};

jest.mock('@react-native-firebase/firestore', () =>
  require('../../../../__mocks__/firebase-modular/namespaced-packages').firestorePackage(
    Object.assign(() => mockDb, {CACHE_SIZE_UNLIMITED: -1}),
  ),
);

beforeEach(() => {
  mockSettings.mockClear();
});

const importConfig = () =>
  jest.isolateModules(() => {
    require('../config');
  });

describe('Firestore settings on import', () => {
  it('applies ignoreUndefinedProperties and the unlimited cache size', () => {
    importConfig();

    expect(mockSettings).toHaveBeenCalledTimes(1);
    expect(mockSettings).toHaveBeenCalledWith({
      ignoreUndefinedProperties: true,
      cacheSizeBytes: -1,
    });
  });

  it('applies them once per module load, not per import', () => {
    jest.isolateModules(() => {
      require('../config');
      require('../config');
    });

    expect(mockSettings).toHaveBeenCalledTimes(1);
  });

  it('applies them when auth.ts is imported', () => {
    jest.isolateModules(() => {
      require('../auth');
    });

    expect(mockSettings).toHaveBeenCalledTimes(1);
    expect(mockSettings).toHaveBeenCalledWith({
      ignoreUndefinedProperties: true,
      cacheSizeBytes: -1,
    });
  });
});
