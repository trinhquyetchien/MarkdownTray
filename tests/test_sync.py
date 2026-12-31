import importlib.util
import os
import sys
import tempfile
import types
import unittest

# Stub GTK/WebKit modules so pure sync helpers can be tested without a display server
def _install_stubs():
    gi = types.ModuleType("gi")
    gi.require_version = lambda *a, **k: None
    repo = types.ModuleType("gi.repository")
    for name in ("Gtk", "Gio", "WebKit2", "GLib", "AyatanaAppIndicator3", "Pango"):
        setattr(repo, name, types.SimpleNamespace())
    repo.Gtk.Dialog = type("Dialog", (), {})
    sys.modules.setdefault("gi", gi)
    sys.modules.setdefault("gi.repository", repo)
    md = types.ModuleType("markdown_it")
    md.MarkdownIt = lambda *a, **k: None
    sys.modules.setdefault("markdown_it", md)

_install_stubs()
APP_PATH = os.path.join(os.path.dirname(__file__), "..", "md_tray_app.py")
spec = importlib.util.spec_from_file_location("md_tray_app", APP_PATH)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


class TestMarkdownCalendarSync(unittest.TestCase):
    def test_untimed_tasks_get_sequential_slots_from_midnight_skipping_explicit(self):
        md_text = "\n".join([
            "- [ ] Explicit morning ⏰ 01:00-02:00",
            "- [ ] First untimed",
            "- [ ] Second untimed",
            "- [ ] Third untimed",
        ])
        tasks = mod.parse_daily_markdown_text("2027-01-01", md_text)
        self.assertEqual(len(tasks), 4)
        self.assertEqual((tasks[0]["start_time"], tasks[0]["end_time"]), ("01:00", "02:00"))
        self.assertEqual((tasks[1]["start_time"], tasks[1]["end_time"]), ("00:00", "01:00"))
        self.assertEqual((tasks[2]["start_time"], tasks[2]["end_time"]), ("02:00", "03:00"))
        self.assertEqual((tasks[3]["start_time"], tasks[3]["end_time"]), ("03:00", "04:00"))

    def test_recurring_tasks_stay_in_json_and_do_not_duplicate(self):
        with tempfile.TemporaryDirectory() as tmp:
            md_path = os.path.join(tmp, "2027-01-01.md")  # Friday -> JS weekday 5
            with open(md_path, "w", encoding="utf-8") as f:
                f.write("- [ ] Standup ⏰ 09:00-09:30\n- [ ] Unique task\n")
            existing = [
                {
                    "id": "rec-1",
                    "title": "Standup",
                    "start": "2027-01-01T09:00:00",
                    "end": "2027-01-01T09:30:00",
                    "repeatDays": [5],
                    "alarmEnabled": True,
                    "alarmLeadMinutes": 10,
                }
            ]
            updated, changed = mod.sync_daily_dir_into_events(tmp, existing)
            self.assertTrue(changed)
            self.assertEqual(len(updated), 2)  # rec-1 + Unique task (no duplicate Standup)
            self.assertEqual(updated[0]["id"], "rec-1")
            self.assertEqual(updated[0]["alarmEnabled"], True)
            # Ensure no future .md files were auto-created
            self.assertEqual(os.listdir(tmp), ["2027-01-01.md"])

    def test_calendar_edit_and_delete_sync_back_to_markdown(self):
        with tempfile.TemporaryDirectory() as tmp:
            md_path = os.path.join(tmp, "2027-01-01.md")
            with open(md_path, "w", encoding="utf-8") as f:
                f.write("# 2027-01-01\n\n- [ ] Buy milk ⏰ 08:00-09:00\n")

            old_ev = {
                "id": "daily:2027-01-01:2",
                "title": "Buy milk",
                "start": "2027-01-01T08:00:00",
                "end": "2027-01-01T09:00:00",
                "repeatDays": [],
                "source": "markdown",
            }
            new_ev = dict(old_ev, title="Buy oat milk", start="2027-01-01T10:00:00", end="2027-01-01T11:00:00")
            mod.sync_event_to_daily_markdown(tmp, old_ev, new_ev)
            with open(md_path, "r", encoding="utf-8") as f:
                content = f.read()
            self.assertIn("- [ ] Buy oat milk ⏰ 10:00-11:00", content)

            # Move to 2027-01-02
            moved_ev = dict(new_ev, start="2027-01-02T14:00:00", end="2027-01-02T15:00:00")
            mod.sync_event_to_daily_markdown(tmp, new_ev, moved_ev)
            with open(md_path, "r", encoding="utf-8") as f:
                self.assertNotIn("Buy oat milk", f.read())
            with open(os.path.join(tmp, "2027-01-02.md"), "r", encoding="utf-8") as f:
                self.assertIn("- [ ] Buy oat milk ⏰ 14:00-15:00", f.read())

    def test_recurring_event_does_not_create_markdown_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            rec_ev = {
                "id": "rec-99",
                "title": "Weekly review",
                "start": "2027-01-01T18:00:00",
                "end": "2027-01-01T19:00:00",
                "repeatDays": [5],
            }
            mod.sync_event_to_daily_markdown(tmp, None, rec_ev)
            self.assertEqual(os.listdir(tmp), [])

    def test_notification_eligibility_linux(self):
        self.assertFalse(mod.is_notification_enabled({"reminderType": "NONE"}))
        self.assertFalse(mod.is_notification_enabled({"reminderType": "ALARM", "alarmEnabled": True}))
        self.assertTrue(mod.is_notification_enabled({"reminderType": "NOTIFICATION"}))
        self.assertTrue(mod.is_notification_enabled({"notificationEnabled": True}))


if __name__ == "__main__":
    unittest.main()
