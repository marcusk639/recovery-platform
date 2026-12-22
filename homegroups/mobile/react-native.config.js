module.exports = {
  project: {
    ios: {
      sourceDir: './ios',
    },
    android: {},
  },
  // The @react-native-vector-icons 14 family packages autolink their own fonts (Android
  // assets, iOS pod resources); the v10-era dependency split and react-native-asset font
  // linking are gone (RN 0.88 upgrade, Task 4).
};
