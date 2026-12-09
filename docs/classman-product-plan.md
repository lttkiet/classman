# Classman product plan

Status: draft. Decisions recorded from the Codex planning session on 9 December 2026 and the follow-up plan session.

Detailed requirements: [classman-prs.md](./classman-prs.md).

## Goal

Plan how Classman helps teachers run their classes and teaching centre managers coordinate teaching. Define daily usage, core functions, and the product design.

## Users

- Teachers
- Teaching centre managers

## Operating modes

Classman works in three settings without separate editions:

| Mode | Who uses it | What changes |
|---|---|---|
| Solo teacher | One teacher, no manager | The teacher owns all classes, students, and fees. Manager screens stay hidden. |
| Multi-teacher centre | Several teachers, no manager | Each teacher manages their own classes and fees. There is no centre-wide oversight screen. |
| Managed centre | Teachers and one or more managers | Managers oversee classes, staff, fees, and operations across the centre. |

- A workspace's role mix decides which screens and actions appear.
- A solo workspace can add teachers and later add a manager without moving data.
- Every teacher belongs to a workspace; a solo teacher's workspace simply has one member.
- Manager-only actions become available when the first manager is added.

## Teaching model

- Group classes and individual tutoring are equally supported.
- A student can study different subjects with different teachers at the same time.
- Each teacher works from the classes and subjects they teach.
- Managers can review the full student record.

## Scope of the first release

- Teaching operations: enrolment, schedules, attendance, materials, homework, progress, staff coordination.
- Parent communication: staff send updates; parents do not need an account.
- Fees: fixed-period fees and prepaid lesson packages; staff record payments.

## Core model

| Concept | What it holds |
|---|---|
| Student | Profile, contacts, shared overview, separate teaching records per subject |
| Enrolment | Student + class or tutoring arrangement + subject + level + teacher + schedule + tuition |
| Class | Subject, optional level label, one main teacher, roster |
| Lesson | A dated record generated from a recurring pattern; cover is assigned per lesson |
| Attendance | Recorded per student per lesson |
| Assignment | Completion tracked per student |
| Charges and payments | Per student, with credits and linked make-up lessons |

## Daily usage

### Teacher

1. Open today's lessons.
2. Open a lesson workspace.
3. Mark attendance for each student and see the fee effect before saving.
4. Add lesson materials, homework, notes, and progress.
5. Optionally prepare and send a parent update.

### Manager

1. Open today's operations.
2. Handle cover gaps, absences to review, overdue fees, and pending invitations.
3. Manage the timetable, enrolments, fees, and payments.
4. Send fee notices and centre-wide announcements.

## Functions

### Staff and access

- Invite staff by email.
- Show pending invitations with expiry, resend, and revoke controls.
- Centre-scoped roles: teacher and manager.
- A solo teacher needs no invitation and starts with full control of the workspace.
- In a centre without a manager, teachers can invite other teachers.
- One main teacher per class.
- A class's main teacher has full management of that class: details, roster and enrolment, schedule, cover, materials, homework, and tuition.
- Managers oversee every class and can act on any of them.
- A substitute gets access to a specific lesson's roster and materials, not the whole class.
- Former teachers keep their own past sessions, notes, and progress, but lose the student's current profile and new records.

### Class ownership

- A main teacher can create a class, edit its details, manage its roster and enrolments, set its schedule, assign cover for individual lessons, manage its materials and homework, and control its tuition.
- Managers can open and change any class.
- Only the main teacher or a manager can change class settings or grant lesson cover.

### Scheduling

- Recurring weekly patterns generate lessons.
- The main teacher or a manager can move, cancel, or add one-off lessons.
- Individual tutoring lessons can be booked one at a time.
- Every lesson is a real record so attendance, cover, make-up lessons, and fee effects attach to it.

### Study sessions

- A teacher can create a study session and choose its students directly.
- The student picker opens on the teacher's classes and lists their students first.
- The teacher can move to any other class in the centre and add students from it.
- This works in every operating mode: any teacher can pick any student in the centre.
- Other teachers' students show a name and class; detailed records stay with the teaching teacher.
- A session can mix students from different classes.
- Selecting a student for a session does not change their class enrolment or main teacher.
- Attendance, notes, and progress are recorded per student in the session.
- Fee effects follow each student's existing enrolment.

### Lessons and teaching records

- Teachers open a lesson to see its roster.
- Attendance is per student: present, late, absent with notice, absent without notice, or centre cancelled.
- Teachers can add materials and create homework and lesson plans.
- Homework completion is per student.
- Notes and progress are recorded against the lesson and student.
- The shared student overview shows basic details and summaries other teachers choose to share; detailed notes stay in each teaching record.

### Parent communication

- Multiple parent contacts per student, with one primary contact.
- Staff prepare updates manually, preview recipients and content, then send by email or copy for a chat app.
- Message history records recipients, author, time, content, and delivery result.
- Teachers send learning updates and fee notices for their own students.
- Managers can send any fee notice and centre-wide announcements.
- No parent portal in the first release.

### Fees

- Tuition models: fixed period (month or term) and prepaid lesson packages.
- Each enrolment chooses its tuition model and price.
- Charges, adjustments, credits, and payments are kept per student.
- The class's main teacher sets prices, makes adjustments, and manages charges and credits for their own students.
- Managers can act on fees for any student and keep centre-wide oversight.
- Teachers record payments and send fee notices for their own students; managers can do so for any student. Every payment records who entered it.
- The first charge for a mid-period join is set by the class's main teacher or a manager: full period, prorated, or custom, with a note.
- The student fee view shows money owed and package credits remaining.

### Attendance and fee rules

One centre standard policy applies automatically, with manager exceptions recorded by reason.

| Outcome | Lesson package | Fixed-period fee |
|---|---|---|
| Present or late | Uses one lesson credit | Fee unchanged |
| Absent with notice before the lesson | Credit preserved | Teacher or manager may arrange a make-up |
| Absent without notice | Uses one lesson credit | Fee unchanged |
| Centre cancels | Credit preserved | Reschedule, or the teacher or manager issues a credit |

- A replacement lesson is linked to the missed lesson.
- The linked make-up lesson uses the preserved credit when delivered.
- Correcting attendance reverses the previous fee effect and records the correction in history.

## Design

- Both teachers and managers use phones and computers.
- Solo teacher home: today's lessons plus their own admin alerts, such as overdue fees, absences to review, and invitations.
- Multi-teacher home: today's lessons and the teacher's own admin alerts, with no centre-wide overview.
- Manager home: today's operations across the centre.
- Main navigation: Today, Timetable, Classes, Students, Fees, Messages, Settings.
- Create session flow: pick date and time, then choose students. The picker starts with the teacher's classes and lets them switch to other classes to add students.
- Lesson workspace: class and time header, teacher or cover, selected students with attendance controls, materials, homework, notes, progress.
- Student page: shared overview, enrolments, attendance, homework, progress, fees, and messages.
- Class page: roster, schedule, main teacher, and cover assignments, editable by the main teacher or a manager.
- Manager operations list: today's lessons, missing cover, absences to review, overdue fees, pending invitations.
- Session times always appear with dates.
- Progress shows a real score or "No score recorded"; no invented percentages.
- Invitations can be listed, resent, and revoked after sending.

## Changes required in the existing app

- Add a teacher assignment to classes.
- Let a session hold multiple selected students, optionally linked to a class.
- Add a student picker that defaults to the teacher's classes and can switch to other classes.
- Remove the rule that a session must target exactly one student or one class.
- Replace single-session attendance with per-student attendance.
- Replace single assignment completion with per-student completion.
- Allow teachers to create homework and lesson plans.
- Add recurring schedules and generate lesson records.
- Make the school grade optional and add a level label.
- Replace the separate notes, assignments, and progress pages with the lesson workspace.
- Restrict learner details returned with historical records after a transfer.
- Make the pending transfer check atomic and enforce one pending transfer per student.

## Open items

- Default fee periods and due dates.
- Where lesson materials come from: library, uploads, or links.
- Whether parent contacts need verification before receiving updates.
- How fees apply when a study session includes a student with no enrolment for that class or subject.
- Who creates the workspace and invites the first teachers in each operating mode.
- Migrating existing classes, sessions, and attendance into enrolments.
- Message templates for attendance, homework, progress, and fees.
- Exact definition of the first release boundary for parent updates.

## Known issues from the earlier review

- Development setup validates `.env` values but keeps an already-exported `DATABASE_URL`, so a remote database can pass the safety check.
- Historical records include the full learner profile, exposing contact details and notes after a transfer.
- The pending transfer check is not atomic and has no database constraint, so concurrent requests can create duplicates.
- Dashboard session times lack dates.
- Dashboard progress bars invent a score when none exists.
- Invitations cannot be managed after sending.
