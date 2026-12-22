/**
 * Paths of useMeetingsEditor the screen cannot reach: step 2 always opens
 * with a meeting, and Remove is hidden while only one is left.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import type {Meeting} from '../../../../types';
import {useMeetingsEditor, type MeetingsEditor} from '../useMeetingsEditor';

let editor!: MeetingsEditor;
const Probe: React.FC<{initial?: Meeting}> = ({initial}) => {
  editor = useMeetingsEditor(initial);
  return null;
};

beforeEach(() => {
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

const mount = (initial?: Meeting) => {
  act(() => {
    renderer.create(<Probe initial={initial} />);
  });
};

describe('useMeetingsEditor', () => {
  it('starts empty, and adds a blank AA meeting named after the group', () => {
    mount();
    expect(editor.meetings).toEqual([]);
    expect(editor.currentMeeting).toBeUndefined();
    act(() => editor.addMeeting('Serenity'));
    expect(editor.meetings).toHaveLength(1);
    expect(editor.meetings[0]).toMatchObject({
      name: 'Serenity',
      day: '',
      type: 'AA',
    });
    expect(editor.currentMeetingIndex).toBe(0);
  });

  it('refuses to remove the last meeting', () => {
    mount({id: 'm1', name: 'Noon', type: 'NA', day: 'monday', time: ''});
    act(() => editor.removeMeeting(0));
    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'You must have at least one meeting',
    );
    expect(editor.meetings.map(m => m.id)).toEqual(['m1']);
  });

  it('adds a default meeting only when there is none', () => {
    mount();
    act(() => editor.ensureMeeting('Serenity', 'NA'));
    expect(editor.meetings).toHaveLength(1);
    expect(editor.meetings[0]).toMatchObject({name: 'Serenity', type: 'NA'});
    act(() => editor.ensureMeeting('Other', 'AA'));
    expect(editor.meetings).toHaveLength(1);
  });
});
