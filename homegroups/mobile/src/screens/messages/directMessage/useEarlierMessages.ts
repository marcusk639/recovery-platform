import {useState} from 'react';
import {useAppDispatch} from '../../../store';
import {fetchEarlierMessages} from '../../../store/slices/directMessagesSlice';
import type {DirectMessage} from '../../../types';
import {logger} from '../../../utils/logger';

/** Fetches the page before the oldest loaded message, one fetch at a time. */
export function useEarlierMessages(
  threadId: string,
  messages: DirectMessage[],
) {
  const dispatch = useAppDispatch();
  const [loadingEarlier, setLoadingEarlier] = useState(false);

  // Load earlier messages
  const loadEarlierMessages = async () => {
    if (loadingEarlier || messages.length === 0) return;

    try {
      setLoadingEarlier(true);
      const oldestMessage = messages[0];

      if (!threadId) return;

      await dispatch(
        fetchEarlierMessages({
          threadId,
          beforeMessageId: oldestMessage.id,
        }),
      ).unwrap();
    } catch (error) {
      logger.error('Error loading earlier messages', error);
    } finally {
      setLoadingEarlier(false);
    }
  };

  return {loadingEarlier, loadEarlierMessages};
}
