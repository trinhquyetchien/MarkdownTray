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
      getElementById: id => fields[id] ||= { value: '', style: {}, dataset: {}, reportValidity: () => true },
      querySelectorAll: () => []
    },
    events: [], currentEventId: null, originalEditingEvent: null,
    closeModal() {}, saveEvents() {}, closeRecurringConfirm() {},
    openRecurringConfirm(config) { context.pendingRecurringAction = config; }
  });
  for (const name of ['formatDateYMD', 'getRepeatUntilDate', 'readAlarmSettings',
    'saveModal', 'duplicateModal', 'duplicateEvent', 'confirmRecurringChoice']) {
    const start = html.indexOf(`      function ${name}(`);
    const end = html.indexOf('\n      }', start) + '\n      }'.length;
    vm.runInContext(html.slice(start, end), context);
  }
  const values = {
    'ev-title': 'Meeting', 'ev-note': 'First\nSecond', 'ev-color': '#0a84ff',
    'ev-date': '2026-12-07', 'ev-end-date': '2026-12-07',
    'ev-start': '09:00', 'ev-end': '10:00', 'ev-alarm-lead': '15'
  };
  for (const [id, value] of Object.entries(values)) context.document.getElementById(id).value = value;
  context.document.getElementById('ev-alarm-enabled').checked = true;
  return context;
}

test('create, edit, disable and duplicate phone alarms through the modal', () => {
  const c = setup();
  c.saveModal();
  const event = c.events[0];
  assert.equal(event.alarmEnabled, true);
  assert.equal(event.alarmLeadMinutes, 15);
  assert.equal(event.note, 'First\nSecond');
  c.currentEventId = event.id;
  c.duplicateModal();
  assert.equal(c.events[1].alarmLeadMinutes, 15);
  c.document.getElementById('ev-alarm-enabled').checked = false;
  c.saveModal();
  assert.equal(event.alarmEnabled, false);
});

for (const action of ['edit', 'duplicate', 'drag', 'resize']) {
  for (const mode of [1, 2, 3]) {
    test(`${action} recurring event, scope ${mode}, retains alarm`, () => {
      const c = setup();
      const event = { id: 'original', title: 'Meeting', start: '2026-12-01T09:00:00',
        end: '2026-12-01T10:00:00', repeatDays: [1], alarmEnabled: true, alarmLeadMinutes: 15 };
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
        assert.equal(result.alarmLeadMinutes, 15);
      }
    });
  }
}

test('quick duplicate preserves alarm fields', () => {
  const c = setup();
  c.duplicateEvent({ id: 'original', title: 'Meeting', start: '2026-12-07T09:00:00',
    end: '2026-12-07T10:00:00', alarmEnabled: true, alarmLeadMinutes: 5 });
  assert.equal(c.events[0].alarmEnabled, true);
  assert.equal(c.events[0].alarmLeadMinutes, 5);
});

test('invalid lead time prevents saving', () => {
  const c = setup();
  c.document.getElementById('ev-alarm-lead').reportValidity = () => false;
  c.saveModal();
  assert.equal(c.events.length, 0);
});
