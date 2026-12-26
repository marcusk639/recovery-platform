import {useCallback, useEffect, useState} from 'react';
import {useAppDispatch} from '../../../store';
import {saveStepNote} from '../../../store/slices/stepWorkSlice';
import type {StepNoteDocument} from '../../../types/schema';

/**
 * The note field for the current step: mirrors the store note (empty and
 * private when there is none) and saves the typed text on blur.
 */
export function useStepNoteEditor(
  currentStep: number,
  currentStepNote: StepNoteDocument | undefined,
  isReadOnly: boolean,
) {
  const dispatch = useAppDispatch();
  const [noteContent, setNoteContent] = useState('');
  const [isNotePrivate, setIsNotePrivate] = useState(true);

  // Sync local note content with store
  useEffect(() => {
    if (currentStepNote) {
      setNoteContent(currentStepNote.content);
      setIsNotePrivate(currentStepNote.isPrivate);
    } else {
      setNoteContent('');
      setIsNotePrivate(true);
    }
  }, [currentStepNote]);

  const handleSaveNote = useCallback(() => {
    if (isReadOnly) {
      return;
    }
    dispatch(
      saveStepNote({
        step: currentStep,
        content: noteContent,
        isPrivate: isNotePrivate,
      }),
    );
  }, [dispatch, currentStep, noteContent, isNotePrivate, isReadOnly]);

  return {noteContent, setNoteContent, isNotePrivate, handleSaveNote};
}
