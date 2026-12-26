import {useEffect, useRef} from 'react';
import {Dimensions} from 'react-native';
import type {ScrollViewInstance} from 'react-native';
import {medallionOffset} from './sobrietyTrackerRules';

const WINDOW_WIDTH = Dimensions.get('window').width;
/** Time for the medallion row to render before scrolling it. */
const SCROLL_DELAY_MS = 300;

/**
 * The medallion row's ScrollView ref: scrolls to the current milestone once
 * loading ends (and whenever it changes), and to a medallion when pressed.
 */
export function useMedallionScroll(
  currentMilestoneIndex: number,
  loading: boolean,
) {
  const scrollViewRef = useRef<ScrollViewInstance>(null);

  useEffect(() => {
    if (!loading && scrollViewRef.current) {
      setTimeout(() => {
        scrollViewRef.current?.scrollTo({
          x: medallionOffset(currentMilestoneIndex, WINDOW_WIDTH),
          animated: true,
        });
      }, SCROLL_DELAY_MS);
    }
  }, [currentMilestoneIndex, loading]);

  const onMilestonePress = (index: number) => {
    if (scrollViewRef.current) {
      scrollViewRef.current.scrollTo({
        x: medallionOffset(index, WINDOW_WIDTH),
        animated: true,
      });
    }
  };

  return {scrollViewRef, onMilestonePress};
}
