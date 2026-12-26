import {useState} from 'react';
import {Alert} from 'react-native';

import {useAppDispatch} from '../../../store';
import {
  addAgendaItem,
  updateAgendaItem,
} from '../../../store/slices/businessMeetingsSlice';
import type {AgendaItem} from '../../../types/domain/business-meeting';
import {formFields, type AgendaItemType} from './manageAgendaRules';

/**
 * The add/edit modal's form: its fields, opening it blank or from an item,
 * closing it (which resets it), and saving it as a new or updated item.
 */
export function useAgendaForm(meetingId: string, agendaItems: AgendaItem[]) {
  const dispatch = useAppDispatch();

  // Modal state
  const [modalVisible, setModalVisible] = useState(false);
  const [editingItem, setEditingItem] = useState<AgendaItem | null>(null);

  // Form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState<AgendaItemType>('new_business');
  const [presenter, setPresenter] = useState('');
  const [timeAllotted, setTimeAllotted] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Presenter picker
  const [showPresenterPicker, setShowPresenterPicker] = useState(false);

  const resetForm = () => {
    setTitle('');
    setDescription('');
    setType('new_business');
    setPresenter('');
    setTimeAllotted('');
    setEditingItem(null);
  };

  const openAddModal = () => {
    resetForm();
    setModalVisible(true);
  };

  const openEditModal = (item: AgendaItem) => {
    setEditingItem(item);
    setTitle(item.title);
    setDescription(item.description || '');
    setType(item.type);
    setPresenter(item.presenter);
    setTimeAllotted(item.timeAllotted?.toString() || '');
    setModalVisible(true);
  };

  const closeModal = () => {
    setModalVisible(false);
    resetForm();
  };

  const handleSubmit = async () => {
    if (!title.trim()) {
      Alert.alert(
        'Validation Error',
        'Please enter a title for the agenda item.',
      );
      return;
    }
    if (!presenter) {
      Alert.alert('Validation Error', 'Please select a presenter.');
      return;
    }

    const fields = formFields({
      title,
      description,
      type,
      presenter,
      timeAllotted,
    });
    setSubmitting(true);
    try {
      if (editingItem) {
        await dispatch(
          updateAgendaItem({
            meetingId,
            itemId: editingItem.id,
            updates: fields,
          }),
        ).unwrap();
        Alert.alert('Success', 'Agenda item updated.');
      } else {
        const order = agendaItems.length;
        await dispatch(
          addAgendaItem({
            meetingId,
            item: {...fields, order, status: 'pending'},
          }),
        ).unwrap();
        Alert.alert('Success', 'Agenda item added.');
      }
      setModalVisible(false);
      resetForm();
    } catch (error: any) {
      Alert.alert('Error', error.message || 'Failed to save agenda item.');
    } finally {
      setSubmitting(false);
    }
  };

  return {
    modalVisible,
    editingItem,
    title,
    setTitle,
    description,
    setDescription,
    type,
    setType,
    presenter,
    setPresenter,
    timeAllotted,
    setTimeAllotted,
    submitting,
    showPresenterPicker,
    setShowPresenterPicker,
    openAddModal,
    openEditModal,
    closeModal,
    handleSubmit,
  };
}

export type AgendaForm = ReturnType<typeof useAgendaForm>;
