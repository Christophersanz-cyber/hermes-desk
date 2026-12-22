# Mail filing helpers (laptop)

These are tests and a read-only report for the Outlook filing script that lives on the laptop at
C:\Users\chris\Scripts\hermes-mail\outlook-file.ps1 (it is not part of the Elevate OS app).

- outlook-file.tests.ps1 -Script <path>: 16 checks. My Florida Windows / SFWD mail (sender, subject, invites) goes to
  Elevation HFC Pending unread; duplicate detection; and a second live pass exits with ALREADY_RUNNING.
- pending-report.ps1: read-only count of Elevation HFC Pending and groups of messages that look like duplicates.
  It moves, deletes and edits nothing.
