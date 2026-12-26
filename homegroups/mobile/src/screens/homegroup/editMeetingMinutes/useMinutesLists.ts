/**
 * The agenda items and decisions of the minutes being edited, with the add,
 * update and remove handlers the sections call.
 */
import {useState} from 'react';
import type {
  MinutesAgendaEntry,
  MinutesDecisionEntry,
} from '../../../types/schema';
import {newAgendaItem, newDecision} from './editMeetingMinutesRules';

export function useMinutesLists() {
  const [agendaItems, setAgendaItems] = useState<MinutesAgendaEntry[]>([]);
  const [decisions, setDecisions] = useState<MinutesDecisionEntry[]>([]);

  const addAgendaItem = () => {
    setAgendaItems([...agendaItems, newAgendaItem(Date.now())]);
  };

  const updateAgendaItem = (
    idx: number,
    field: keyof MinutesAgendaEntry,
    value: any,
  ) => {
    const updated = [...agendaItems];
    (updated[idx] as any)[field] = value;
    setAgendaItems(updated);
  };

  const removeAgendaItem = (idx: number) => {
    setAgendaItems(agendaItems.filter((_, i) => i !== idx));
  };

  const addDecision = () => {
    setDecisions([...decisions, newDecision()]);
  };

  const updateDecision = (
    idx: number,
    field: keyof MinutesDecisionEntry,
    value: any,
  ) => {
    const updated = [...decisions];
    (updated[idx] as any)[field] = value;
    setDecisions(updated);
  };

  const removeDecision = (idx: number) => {
    setDecisions(decisions.filter((_, i) => i !== idx));
  };

  return {
    agendaItems,
    setAgendaItems,
    addAgendaItem,
    updateAgendaItem,
    removeAgendaItem,
    decisions,
    setDecisions,
    addDecision,
    updateDecision,
    removeDecision,
  };
}

export type MinutesLists = ReturnType<typeof useMinutesLists>;
