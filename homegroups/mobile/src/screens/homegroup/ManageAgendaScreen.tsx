import React from 'react';
import {View, Text, FlatList, TouchableOpacity} from 'react-native';
import {RouteProp, useRoute} from '@react-navigation/native';
import Icon from '@react-native-vector-icons/material-design-icons/static';

import {GroupStackParamList} from '../../types/navigation';
import {useAppSelector} from '../../store';
import {selectAgendaItems} from '../../store/slices/businessMeetingsSlice';
import {selectMembersByGroupId} from '../../store/slices/membersSlice';
import {AgendaItem} from '../../types/domain/business-meeting';
import {AgendaItemCard} from './manageAgenda/AgendaItemCard';
import {AgendaItemFormModal} from './manageAgenda/AgendaItemFormModal';
import {memberName} from './manageAgenda/manageAgendaRules';
import {PresenterPickerModal} from './manageAgenda/PresenterPickerModal';
import {styles} from './manageAgenda/styles';
import {useAgendaForm} from './manageAgenda/useAgendaForm';
import {useAgendaItemActions} from './manageAgenda/useAgendaItemActions';

type ManageAgendaScreenRouteProp = RouteProp<
  GroupStackParamList,
  'ManageAgenda'
>;

const ManageAgendaScreen: React.FC = () => {
  const route = useRoute<ManageAgendaScreenRouteProp>();
  const {groupId, meetingId} = route.params;

  // Get data from Redux store
  const agendaItems = useAppSelector(state =>
    selectAgendaItems(state, meetingId),
  );
  const members = useAppSelector(state =>
    selectMembersByGroupId(state, groupId),
  );

  const form = useAgendaForm(meetingId, agendaItems);
  const {handleDelete, handleMoveUp, handleMoveDown} = useAgendaItemActions(
    meetingId,
    agendaItems,
  );

  const getMemberName = (userId: string): string => memberName(members, userId);

  const renderAgendaItem = ({
    item,
    index,
  }: {
    item: AgendaItem;
    index: number;
  }) => (
    <AgendaItemCard
      item={item}
      index={index}
      count={agendaItems.length}
      presenterName={getMemberName(item.presenter)}
      onMoveUp={handleMoveUp}
      onMoveDown={handleMoveDown}
      onEdit={form.openEditModal}
      onDelete={handleDelete}
    />
  );

  return (
    <View style={styles.container}>
      <FlatList
        data={agendaItems}
        keyExtractor={item => item.id}
        renderItem={renderAgendaItem}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Icon name="clipboard-text-outline" size={64} color="#BDBDBD" />
            <Text style={styles.emptyTitle}>No Agenda Items</Text>
            <Text style={styles.emptyText}>
              Tap the button below to add items to the agenda.
            </Text>
          </View>
        }
      />

      <TouchableOpacity style={styles.fab} onPress={form.openAddModal}>
        <Icon name="plus" size={24} color="#FFFFFF" />
      </TouchableOpacity>

      {/* Add/Edit Modal */}
      <AgendaItemFormModal form={form} getMemberName={getMemberName} />

      {/* Presenter Picker Modal */}
      <PresenterPickerModal
        visible={form.showPresenterPicker}
        members={members}
        presenter={form.presenter}
        onSelect={form.setPresenter}
        onClose={() => form.setShowPresenterPicker(false)}
      />
    </View>
  );
};

export default ManageAgendaScreen;
