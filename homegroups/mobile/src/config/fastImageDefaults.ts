import FastImage from 'react-native-fast-image';

/**
 * FastImage 10 fades images in on Android by default (300 ms); before the RN
 * 0.88 upgrade they appeared at once. Called once from App.tsx at module load.
 */
export function configureFastImage(): void {
  FastImage.setDefaults({transition: false});
}
