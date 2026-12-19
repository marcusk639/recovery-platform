/**
 * Dual-shape @react-native-firebase/storage mock. Storage calls are not part
 * of the Firestore operation log (log.js); they go to their own log, read with
 * getStorageLog() and cleared with resetStorageLog():
 *   { op: 'putFile', path, file, metadata? } | { op: 'getDownloadURL', path } | { op: 'delete', path }
 * (metadata appears only when the caller passed it).
 * putFile returns a Task-like promise with `on(event, next)`, as RNFirebase's
 * Task is awaitable and takes state_changed observers.
 */
const calls = [];

function uploadTask(path) {
  const snapshot = {
    state: 'success',
    bytesTransferred: 1,
    totalBytes: 1,
    metadata: {fullPath: path},
  };
  const task = Promise.resolve(snapshot);
  task.on = (_event, next) => {
    if (typeof next === 'function') {
      next(snapshot);
    }
    return () => {};
  };
  return task;
}

function storageRef(path) {
  return {
    fullPath: path,
    putFile: (file, metadata) => {
      // metadata is logged only when passed, so logs without it are unchanged.
      calls.push(
        metadata === undefined
          ? {op: 'putFile', path, file}
          : {op: 'putFile', path, file, metadata},
      );
      return uploadTask(path);
    },
    putString: async () => ({state: 'success', metadata: {fullPath: path}}),
    getDownloadURL: async () => {
      calls.push({op: 'getDownloadURL', path});
      return `https://mock-storage/${path}`;
    },
    delete: async () => {
      calls.push({op: 'delete', path});
    },
  };
}

const instance = {ref: path => storageRef(path), useEmulator: () => {}};

function storage() {
  return instance;
}

function getStorageLog() {
  return calls.map(c => ({...c}));
}

function resetStorageLog() {
  calls.length = 0;
}

module.exports = {
  __esModule: true,
  default: storage,
  instance,
  getStorageLog,
  resetStorageLog,
  getStorage: () => instance,
  connectStorageEmulator: jest.fn(),
  ref: (_storage, path) => storageRef(path),
  putFile: (ref, file, metadata) => ref.putFile(file, metadata),
  getDownloadURL: ref => ref.getDownloadURL(),
  deleteObject: ref => ref.delete(),
  FirebaseStorageTypes: {},
};
