const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../calendar.html'), 'utf8');

function setup() {
  const fields = {};
  const context = vm.createContext({
    document: {
      getElementById: id => fields[id] ||= { value: '', checked: false, style: {}, dataset: {}, reportValidity: () => true },
      querySelectorAll: () => []
    },
    events: [], currentEventId: null, originalEditingEvent: null,
    closeModal() {}, saveEvents() {}, closeRecurringConfirm() {},
    openRecurringConfirm(config) { context.pendingRecurringAction = config; }
  });
  for (const name of ['formatDateYMD', 'getRepeatUntilDate', 'setReminderModeUI', 'onReminderModeChange', 'readAlarmSettings',
    'saveModal', 'duplicateModal', 'duplicateEvent', 'confirmRecurringChoice']) {
    const start = html.indexOf(`      function ${name}(`);
    const end = html.indexOf('\n      }', start) + '\n      }'.length;
    vm.runInContext(html.slice(start, end), context);
  }
  const values = {
    'ev-title': 'Meeting', 'ev-note': 'First\nSecond', 'ev-color': '#0a84ff',
    'ev-date': '2026-12-07', 'ev-end-date': '2026-12-07',
    'ev-start': '09:00', 'ev-end': '10:00'
  };
  for (const [id, value] of Object.entries(values)) context.document.getElementById(id).value = value;
  context.setReminderModeUI('NOTIFICATION', 3);
  return context;
}

test('Linux calendar modal does not expose Phone alarm toggle', () => {
  assert.equal(html.includes('id="ev-alarm-enabled"'), false);
  assert.equal(html.includes('id="ev-reminder-notification"'), true);
  assert.equal(html.includes('id="ev-reminder-none"'), true);
  assert.equal(html.includes('id="ev-notification-count"'), true);
});

test('create, edit, disable and duplicate notification settings through the modal', () => {
  const c = setup();
  c.saveModal();
  const event = c.events[0];
  assert.equal(event.reminderType, 'NOTIFICATION');
  assert.equal(event.notificationEnabled, true);
  assert.equal(event.notificationCount, 3);
  assert.equal(event.note, 'First\nSecond');
  c.currentEventId = event.id;
  c.originalEditingEvent = { ...event };
  c.duplicateModal();
  assert.equal(c.events[1].notificationEnabled, true);
  assert.equal(c.events[1].notificationCount, 3);
  c.setReminderModeUI('NONE', 1);
  c.saveModal();
  assert.equal(event.notificationEnabled, false);
  assert.equal(event.reminderType, 'NONE');
});

test('editing event on Linux preserves Android alarm fields', () => {
  const c = setup();
  const androidEvent = {
    id: 'android-1', title: 'Wake up', start: '2026-12-07T07:00:00', end: '2026-12-07T08:00:00',
    alarmEnabled: true, alarmLeadMinutes: 15, reminderType: 'ALARM', repeatDays: []
  };
  c.events.push(androidEvent);
  c.currentEventId = 'android-1';
  c.originalEditingEvent = { ...androidEvent };
  c.setReminderModeUI('NONE', 1);
  c.saveModal();
  assert.equal(androidEvent.alarmEnabled, true);
  assert.equal(androidEvent.alarmLeadMinutes, 15);
  assert.equal(androidEvent.reminderType, 'ALARM');
});

for (const action of ['edit', 'duplicate', 'drag', 'resize']) {
  for (const mode of [1, 2, 3]) {
    test(`${action} recurring event, scope ${mode}, retains alarm & notification fields`, () => {
      const c = setup();
      const event = { id: 'original', title: 'Meeting', start: '2026-12-01T09:00:00',
        end: '2026-12-01T10:00:00', repeatDays: [1], alarmEnabled: true, alarmLeadMinutes: 0,
        notificationEnabled: true, notificationCount: 2, reminderType: 'NOTIFICATION' };
      c.events.push(event);
      c.pendingRecurringAction = {
        action, ev: event, occurrenceDate: '2026-12-07', targetDate: '2026-12-08',
        newStartStr: '2026-12-08T09:00:00', newEndStr: '2026-12-08T10:00:00',
        newStartTime: '09:00', newDurationMs: 7200000,
        newValues: { ...event, dateStr: '2026-12-07', startTime: '09:00', endTime: '10:00' }
      };
      c.confirmRecurringChoice(mode);
      for (const result of c.events) {
        assert.equal(result.alarmEnabled, true);
        assert.equal(result.alarmLeadMinutes, 0);
      }
    });
  }
}

test('quick duplicate preserves alarm and notification fields', () => {
  const c = setup();
  c.duplicateEvent({ id: 'original', title: 'Meeting', start: '2026-12-07T09:00:00',
    end: '2026-12-07T10:00:00', alarmEnabled: true, alarmLeadMinutes: 5,
    notificationEnabled: true, notificationCount: 4, reminderType: 'NOTIFICATION' });
  assert.equal(c.events[0].alarmEnabled, true);
  assert.equal(c.events[0].alarmLeadMinutes, 5);
  assert.equal(c.events[0].notificationEnabled, true);
  assert.equal(c.events[0].notificationCount, 4);
});
