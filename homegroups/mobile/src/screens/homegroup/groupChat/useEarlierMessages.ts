import {useState} from 'react';
import type {ChatMessage} from '../../../models/ChatModel';
import {useAppDispatch} from '../../../store';
import {fetchEarlierMessages} from '../../../store/slices/chatSlice';
import {logger} from '../../../utils/logger';

/** Loads the page of messages before the oldest one shown. */
export function useEarlierMessages(groupId: string, messages: ChatMessage[]) {
  const dispatch = useAppDispatch();
  const [loadingEarlier, setLoadingEarlier] = useState(false);

  const loadEarlierMessages = async () => {
    if (loadingEarlier || messages.length === 0) {
      return;
    }
    try {
      setLoadingEarlier(true);
      await dispatch(
        fetchEarlierMessages({groupId, beforeMessageId: messages[0].id}),
      ).unwrap();
    } catch (error) {
      logger.error('Loading earlier chat messages', error);
    } finally {
      setLoadingEarlier(false);
    }
  };

  return {loadingEarlier, loadEarlierMessages};
}
