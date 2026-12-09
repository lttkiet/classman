# Classman Product Requirements Specification

Status: Draft 0.1
Date: 10 December 2026
Companion document: [classman-product-plan.md](./classman-product-plan.md)

## 1. Overview

### 1.1 Purpose

This document defines the product requirements for the first release of Classman. It covers users, operating modes, workflows, screens, business rules, data needs, and acceptance criteria. It is detailed enough to guide design, implementation, and testing.

### 1.2 Product summary

Classman helps teachers run their classes and helps teaching centre managers coordinate teaching, communication, and fees. It supports group classes and individual tutoring equally. A student can learn different subjects with different teachers.

### 1.3 Goals

- Let a teacher run a lesson from one screen: roster, attendance, materials, homework, notes, and progress.
- Let a teacher create a study session with any students in the workspace.
- Let managers see what needs attention today across the centre.
- Keep attendance, tuition, and parent communication connected.
- Work for a solo teacher, a group of independent teachers sharing a centre, and a fully managed centre.
- Keep private teaching records private while allowing useful summaries to be shared.

### 1.4 Non-goals for the first release

- Parent login or parent portal.
- Online payment collection or payment provider integration.
- SMS, Zalo, WhatsApp, or other direct messaging integrations. Staff copy prepared messages into their existing chat apps.
- Family or sibling billing. All balances are per student.
- Payroll, staff attendance, or room inventory.
- Multiple branches under one workspace. One workspace represents one centre or one solo practice.
- Native mobile apps. The web app must work well on phones and computers.
- Automatic parent messages. All sends are prepared and confirmed by staff.

### 1.5 Users

| User | Description |
|---|---|
| Solo teacher | Runs their own teaching practice. Manages classes, students, fees, and communication without a manager. |
| Teacher | Teaches classes in a centre. Manages their own classes and students. Can create sessions with any student in the centre. |
| Manager | Oversees teaching, staff, students, fees, and communication across the centre. |

## 2. Operating modes

The product uses one workspace model. The roles present in the workspace decide which screens and actions appear.

| Mode | Composition | Behaviour |
|---|---|---|
| Solo teacher | One teacher, no manager | The teacher has full control of classes, students, fees, and messages. Manager-only screens are hidden. |
| Multi-teacher centre | Two or more teachers, no manager | Each teacher manages their own classes and fees. No centre-wide operations screen. Teachers can invite other teachers. |
| Managed centre | One or more teachers and one or more managers | Managers can view and act on all classes, students, fees, and staff. Manager operations screen is available. |

Rules:

- **WS-001** A new user can create a workspace and becomes its first teacher.
- **WS-002** A new user can join an existing workspace through an invitation.
- **WS-003** A workspace records its name, timezone, currency, and default locale.
- **WS-004** The role mix in the workspace decides which navigation items and actions are available. No separate product edition is required.
- **WS-005** A solo workspace can invite more teachers and becomes a multi-teacher centre.
- **WS-006** A workspace without a manager can invite a manager. The manager screens become available when the invitation is accepted.
- **WS-007** A workspace can have more than one manager.
- **WS-008** Existing classes, students, sessions, and fees remain when the role mix changes.
- **WS-009** If the last manager leaves or is removed, manager-only screens are hidden. Data is not deleted.

## 3. Glossary

| Term | Meaning |
|---|---|
| Workspace | The shared account for one centre or one solo practice. |
| Student | A person receiving teaching. The existing database calls this a learner. |
| Parent contact | A person who receives updates about a student. May be a parent, guardian, or other authorised adult. |
| Class | A group of students taught together, with a subject, optional level, and one main teacher. |
| Enrolment | The link between a student and a class or one-to-one tutoring arrangement, including subject, level, dates, and tuition. |
| Session | Any scheduled teaching event. Includes class lessons and teacher-created study sessions. |
| Lesson | A session generated from a class schedule. |
| Study session | A session created directly by a teacher with selected students. It may or may not belong to a class. |
| Main teacher | The teacher who owns a class and has full management of it. |
| Substitute | A teacher granted access to one session without owning the class. |
| Fee controller | The main teacher of the class or the teacher of a one-to-one enrolment. Managers can act as fee controller for any student. |
| Charge | Money a student owes for a period, package, or adjustment. |
| Payment | Money received from a student, recorded by staff. |
| Credit | Prepaid lesson credit or money credit held on a student's account. |
| Make-up lesson | A replacement session linked to a missed session. |

## 4. Roles and permissions

### 4.1 Role definitions

- **Solo teacher:** a teacher who is the only member of the workspace. Has all teacher permissions and all administrative permissions for that workspace.
- **Teacher:** manages their own classes, enrolments, sessions, attendance, teaching records, and fees. Can create sessions with any student in the workspace.
- **Manager:** can view and act on every class, student, session, fee, and staff member in the workspace.

### 4.2 Permission matrix

| Action | Solo teacher | Teacher | Manager |
|---|---|---|---|
| Create workspace | Yes | No | Yes |
| Invite teacher | Yes | Yes, only when no manager exists | Yes |
| Invite manager | Yes, when no manager exists | Yes, only when no manager exists | Yes |
| Remove or change staff roles | Yes | No | Yes |
| Create class | Yes | Yes | Yes |
| Edit class details | Yes | Own classes | Any class |
| Manage class roster and enrolments | Yes | Own classes | Any class |
| Set class schedule and recurring pattern | Yes | Own classes | Any class |
| Assign cover to a session | Yes | Own classes | Any class |
| Delete or archive class | Yes | Own classes | Any class |
| Create study session | Yes | Yes | Yes, for any teacher |
| Select any student for a session | Yes | Yes | Yes |
| Mark attendance | Yes | Sessions they teach or cover | Any session |
| Create materials, homework, notes, progress | Yes | Own classes and sessions they teach | Any |
| View student overview | Yes | Students they teach | All |
| View other teachers' private notes | No | No | Yes |
| Share a summary with other teachers | Yes | Own records | Any |
| View and manage fees | Yes | Own classes and students | All |
| Set tuition prices | Yes | Own classes and students | All |
| Record payments | Yes | Own students | All |
| Send learning updates | Yes | Own students | All |
| Send fee notices | Yes | Own students | All |
| Send centre-wide announcements | Yes | No | Yes |
| Transfer class ownership | Yes | Request only | Direct transfer |
| View audit log | Yes | Own records | All |

## 5. Domain model

### 5.1 Core entities

| Entity | Purpose |
|---|---|
| Workspace | Owns all centre data, settings, and memberships. |
| User | A person who signs in. |
| Membership | Connects a user to a workspace with a role. |
| Student | Profile, status, and parent contacts. |
| Parent contact | A person who receives updates about a student. |
| Class | Group teaching unit with subject, optional level, and main teacher. |
| Enrolment | Connects a student to a class or one-to-one teacher, with dates and tuition. |
| Schedule pattern | Recurring weekdays and times that generate lessons for a class. |
| Session | A dated teaching event with a teacher and student roster. |
| Session participant | A student in a session, with attendance and fee state. |
| Session cover | A substitute teacher granted access to one session. |
| Material | A document or link attached to a class or session. |
| Assignment | Homework for one or more students. |
| Assignment target | Per-student completion state for an assignment. |
| Note | A teaching note about a student, optionally tied to a session. |
| Progress record | A dated score or observation about a student. |
| Tuition plan | Fixed-period or package pricing attached to an enrolment. |
| Charge | Money owed by a student. |
| Payment | Money received from a student. |
| Payment allocation | Links all or part of a payment to a charge. |
| Credit entry | Tracks lesson credits or money credits. |
| Message | A parent update, fee notice, or announcement with recipients and delivery status. |
| Transfer request | A request to move a class or enrolment to another teacher. |

### 5.2 Key constraints

- Every class has exactly one main teacher.
- A student can have multiple active enrolments and teachers.
- A session belongs to one workspace and has one responsible teacher.
- A session can contain students from more than one class.
- Attendance is stored per student per session.
- Assignment completion is stored per student.
- Payments and charges are per student. No family balance exists.
- A parent contact belongs to one student. The same adult can be added separately to siblings.
- Private notes are visible to their author and managers only.
- A former teacher keeps records they authored but loses access to the current student profile.

## 6. Functional requirements

### 6.1 Workspace and onboarding

- **WS-010** On first sign-in, the user can choose to create a workspace or join one with an invitation.
- **WS-011** Creating a workspace records the workspace name and makes the creator its first teacher.
- **WS-012** The workspace owner or any manager can edit the workspace name, timezone, currency, and locale.
- **WS-013** The workspace timezone controls displayed dates, times, and schedule generation.
- **WS-014** The workspace currency controls money formatting and defaults to VND.
- **WS-015** A workspace with no manager shows an invitation option for adding a manager.
- **WS-016** A user with no membership in the current workspace cannot read or change its data.

### 6.2 Staff, roles, and invitations

- **STF-001** Managers can invite a person as a teacher or manager.
- **STF-002** In a workspace without a manager, teachers can invite teachers and managers.
- **STF-003** In a workspace with a manager, only managers can invite staff.
- **STF-004** An invitation records the email, role, inviter, sent time, expiry time, and status.
- **STF-005** Invitations expire after seven days by default.
- **STF-006** The staff screen lists pending, accepted, expired, and revoked invitations.
- **STF-007** A manager can resend or revoke a pending invitation.
- **STF-008** Accepting a valid invitation creates a membership with the invited role.
- **STF-009** An expired or revoked invitation cannot be accepted.
- **STF-010** A manager can change a member's role between teacher and manager.
- **STF-011** The last manager cannot be demoted unless another manager exists.
- **STF-012** A manager can deactivate a staff member. Authored records remain.
- **STF-013** The staff list shows name, email, role, status, and join date.

### 6.3 Students and parent contacts

- **STU-001** A teacher or manager can create a student with name, optional date of birth, optional notes, and status.
- **STU-002** A student belongs to exactly one workspace.
- **STU-003** A student can have multiple parent contacts. Each contact has name, relationship, email, phone, and a primary flag.
- **STU-004** Exactly one parent contact can be primary. The first contact added becomes primary by default.
- **STU-005** Each contact records whether they should receive updates.
- **STU-006** A student list supports search by name and filter by class, teacher, and status.
- **STU-007** The student page shows the shared overview, enrolments, sessions, attendance, homework, progress, fees, and messages.
- **STU-008** The shared overview includes name, level, classes, primary contact name and relationship, and summaries other teachers choose to share.
- **STU-009** Contact email and phone are visible to the teachers of the student's enrolments and to managers. A teacher who only shares a study session sees name and class only.
- **STU-010** Teachers can mark a note or progress summary as shareable with other teachers. Detailed notes stay private by default.
- **STU-011** A teacher who no longer teaches a student keeps sessions, notes, attendance, and progress they authored.
- **STU-012** A former teacher cannot see the student's current contacts, goals, new sessions, new notes, or new progress.
- **STU-013** Managers can view the full student record, including private notes.
- **STU-014** Archiving a student hides them from active lists but keeps history.

### 6.4 Classes and enrolments

- **CLS-001** A teacher or manager can create a class with name, subject, optional level, optional description, and status.
- **CLS-002** The class creator becomes the main teacher unless a manager assigns another teacher.
- **CLS-003** Subject is required. School grade is optional and is replaced by a free-text level label where needed.
- **CLS-004** The main teacher or a manager can edit class details.
- **CLS-005** The main teacher or a manager can add, remove, or archive students on the class roster.
- **CLS-006** Removing a student from a class ends the enrolment as of a chosen date and keeps history.
- **CLS-007** The class page shows the roster, schedule, main teacher, cover assignments, sessions, and materials.
- **CLS-008** A class can be archived. Archived classes keep their history and cannot receive new lessons.
- **ENR-001** An enrolment records the student, class or one-to-one teacher, subject, level, start date, optional end date, status, and tuition plan.
- **ENR-002** A student can have multiple active enrolments in different classes or subjects.
- **ENR-003** A one-to-one tutoring enrolment can exist without a group class. It records the teacher and subject directly.
- **ENR-004** Enrolment changes record who made the change and when.
- **ENR-005** A mid-period enrolment records its start date. The fee controller chooses the first charge: full period, prorated, or custom with a note.
- **ENR-006** A student who leaves and returns receives a new enrolment record.
- **ENR-007** The class roster is derived from active enrolments.

### 6.5 Scheduling and study sessions

#### Class schedules

- **SCH-001** A class can have a recurring weekly pattern with one or more weekdays, a start time, an end time, and an effective date range.
- **SCH-002** The system generates lesson records from the pattern for a rolling horizon. The default horizon is eight weeks.
- **SCH-003** Staff can mark specific dates as skipped, such as holidays or centre closures.
- **SCH-004** The main teacher or a manager can move or cancel an individual lesson without changing the pattern.
- **SCH-005** The main teacher or a manager can change future lessons in bulk from a chosen date.
- **SCH-006** The system blocks a session that overlaps another session for the same teacher.
- **SCH-007** The timetable shows day and week views and can filter by teacher and class.
- **SCH-008** On phones, the timetable defaults to a day agenda.
- **SCH-009** Sessions have statuses: scheduled, completed, and cancelled.
- **SCH-010** A cancelled session records who cancelled it, when, and why.

#### Study sessions

- **SES-001** A teacher can create a study session with selected students.
- **SES-002** A manager can create a study session and assign any teacher.
- **SES-003** A study session records title, date, start time, end time, optional location, and optional class.
- **SES-004** The student picker opens with the teacher's classes and their students.
- **SES-005** The teacher can switch to any other class in the workspace and select its students.
- **SES-006** The picker supports search by student name and shows each student's class.
- **SES-007** The teacher can select multiple students from multiple classes in one session.
- **SES-008** Any student in the workspace can be selected in every operating mode.
- **SES-009** For students outside the teacher's classes, the picker shows name and class only.
- **SES-010** Selecting a student for a session does not change their enrolment, class, or main teacher.
- **SES-011** The session roster can be edited until the first attendance is saved.
- **SES-012** After attendance is saved, adding or removing a student requires confirmation and is recorded in the audit log.
- **SES-013** The session page shows the selected students and their attendance.
- **SES-014** A session can be linked to a class or created without a class.
- **SES-015** A study session can include students with different fee arrangements. Fee effects follow each student's own enrolment.

#### Cover

- **SES-020** The main teacher or a manager can assign a substitute to a specific session.
- **SES-021** The substitute can open the session, see its roster and materials, and mark attendance.
- **SES-022** The substitute cannot change class settings, roster, schedule, or fees.
- **SES-023** Cover applies to one session only. It does not grant access to other sessions or the class.
- **SES-024** The session shows the main teacher and the substitute.

### 6.6 Lesson workspace

- **LES-001** A teacher opens a session in a lesson workspace.
- **LES-002** The workspace header shows the class or title, date, time, location, responsible teacher, and status.
- **LES-003** The workspace shows the session roster with attendance controls for each student.
- **LES-004** The workspace contains sections for attendance, materials, homework, notes, and progress.
- **LES-005** Attendance is saved explicitly. Before saving, the screen shows the fee effect for each student.
- **LES-006** Unsaved changes trigger a warning before leaving.
- **LES-007** On phones, sections stack vertically with touch targets of at least 44 pixels.
- **LES-008** The responsible teacher, a substitute for that session, and managers can open the workspace.
- **LES-009** A completed session is read-only except for corrections, which require a reason.
- **LES-010** Attendance and teaching records can be saved independently.

### 6.7 Attendance

- **ATT-001** Attendance is recorded per student with these states: not marked, present, late, absent with notice, absent without notice, and centre cancelled.
- **ATT-002** "Absent with notice" means the family gave notice before the lesson start time. Staff record this when marking attendance.
- **ATT-003** Attendance is saved per student, not once per session.
- **ATT-004** Before saving, the screen shows the fee or credit effect for each student.
- **ATT-005** Saving attendance applies the fee or credit effect in the same transaction.
- **ATT-006** Correcting attendance reverses the previous effect and records the correction.
- **ATT-007** The fee controller can override the standard effect with a recorded reason.
- **ATT-008** Marking a session as centre cancelled applies to every student in the session.
- **ATT-009** The session shows counts of present, late, absent, and unmarked students.
- **ATT-010** Unmarked sessions and unmarked students appear in the teacher's and manager's attention list.
- **ATT-011** Attendance history is visible on the student page.
- **ATT-012** A former teacher keeps the attendance records they authored.

### 6.8 Materials, homework, notes, and progress

#### Materials

- **MAT-001** A teacher can attach library documents or external links to a class or session.
- **MAT-002** Materials are visible to staff who can access the class or session.
- **MAT-003** Materials can be included in a parent update.
- **MAT-004** Deleting a material does not remove it from messages already sent.

#### Homework

- **HW-001** A teacher can create homework for one or more students, or for a whole class.
- **HW-002** Homework records title, description, optional attachment, due date, and assigned students.
- **HW-003** Completion is tracked per student.
- **HW-004** Teachers can create and edit homework for their own classes and sessions.
- **HW-005** Managers can create and edit homework for any class or student.
- **HW-006** The student page lists homework with status, due date, and completion date.
- **HW-007** Overdue homework appears in the attention list.
- **HW-008** Completing homework for one student does not complete it for others.

#### Notes

- **NOTE-001** A teacher can add a note about a student, optionally tied to a session.
- **NOTE-002** Notes are private to the author and managers by default.
- **NOTE-003** The author can share a summary with other teachers who teach the student.
- **NOTE-004** Shared summaries appear in the student's shared overview.
- **NOTE-005** A former teacher keeps notes they authored but cannot see new notes.

#### Progress

- **PRG-001** A teacher can record progress with a metric or subject, score, comment, and date.
- **PRG-002** Score is optional. A missing score is shown as "No score recorded", never replaced with a made-up value.
- **PRG-003** Progress records can be tied to a session.
- **PRG-004** Progress is visible to the author and managers. The author can share a summary.
- **PRG-005** The student page shows progress history in date order.
- **PRG-006** Shared progress appears in the student's shared overview.

### 6.9 Parent communication

- **COM-001** Staff can prepare an update for one or more students.
- **COM-002** Update types are learning update, attendance notice, homework update, progress update, fee notice, and centre announcement.
- **COM-003** The composer shows the selected students and their eligible parent contacts.
- **COM-004** The primary contact is selected by default. Staff can select additional contacts.
- **COM-005** Staff can start from a template with student, class, session, and amount variables.
- **COM-006** Staff can preview the final subject and body before sending.
- **COM-007** Staff can send by email using the workspace's configured email service.
- **COM-008** Staff can copy the prepared message for a chat app.
- **COM-009** The message history records type, author, recipients, students, subject, body, channel, sent time, and delivery status.
- **COM-010** A failed email can be retried without creating a duplicate message record.
- **COM-011** Teachers can send learning updates and fee notices for their own students.
- **COM-012** Managers can send any message and centre-wide announcements.
- **COM-013** Private notes are never included in a parent update unless the author explicitly adds the text.
- **COM-014** Parents do not sign in and have no portal.
- **COM-015** Message history can be filtered by student, type, author, and date.
- **COM-016** Deleting a draft does not affect sent messages.

### 6.10 Fees and payments

#### Tuition plans

- **FEE-001** Each enrolment has one tuition plan: fixed period or prepaid lesson package.
- **FEE-002** A fixed-period plan records amount, period length (month or term), period start and end, and due date.
- **FEE-003** A package plan records number of credits, price, purchase date, and optional expiry date.
- **FEE-004** Fixed-period plans generate a charge for each period.
- **FEE-005** Buying a package creates a charge and the matching lesson credits.
- **FEE-006** The fee controller sets the price and plan for an enrolment.
- **FEE-007** A mid-period start lets the fee controller choose full period, prorated, or custom first charge.
- **FEE-008** A custom or prorated charge requires a note.
- **FEE-009** Changing a plan affects future charges, not charges already issued.
- **FEE-010** The student fee view shows charges, payments, credits, and the outstanding balance.

#### Charges and credits

- **FEE-020** A charge records student, enrolment, description, amount, due date, status, and source.
- **FEE-021** A charge can be adjusted or cancelled with a reason. The original charge remains in history.
- **FEE-022** A money credit can be applied to a charge.
- **FEE-023** A lesson credit records its source, remaining count, and expiry.
- **FEE-024** Lesson credits decrease when a package session is consumed.
- **FEE-025** Lesson credits increase when a preserved credit is restored or a package is purchased.
- **FEE-026** The student fee view explains why each credit changed.

#### Payments

- **PAY-001** A teacher or manager can record a payment with amount, date, method, reference, and note.
- **PAY-002** Payment methods are cash, bank transfer, and other.
- **PAY-003** A payment can be allocated to one or more charges for the same student.
- **PAY-004** Partial payments are supported.
- **PAY-005** An unallocated remainder becomes a money credit on the student's account.
- **PAY-006** Teachers can record payments for their own students. Managers can record payments for any student.
- **PAY-007** Every payment records who entered it and when.
- **PAY-008** A payment cannot be edited after saving. It can be reversed with a reason, creating a reversing entry.
- **PAY-009** A receipt is generated for each payment and can be emailed or copied.
- **PAY-010** Balances are per student. There are no family accounts.
- **PAY-011** The fee view shows payment history in date order.

### 6.11 Attendance-to-fee rules and make-up lessons

- **MKP-001** One standard attendance policy applies across the workspace.
- **MKP-002** Present or late consumes one package credit.
- **MKP-003** Absent with notice before the lesson preserves the package credit.
- **MKP-004** Absent without notice consumes one package credit.
- **MKP-005** A centre-cancelled session preserves the package credit.
- **MKP-006** For fixed-period fees, student absence does not change the period charge.
- **MKP-007** A centre cancellation can be rescheduled or credited by the fee controller.
- **MKP-008** A make-up session is linked to the missed session.
- **MKP-009** A linked make-up session uses the preserved credit when delivered.
- **MKP-010** A make-up session cannot charge the student twice for the same credit.
- **MKP-011** The fee controller can override any attendance effect with a reason.
- **MKP-012** Correcting attendance reverses the prior credit or charge effect.
- **MKP-013** Every fee effect and reversal appears in the student's fee history with a plain-language explanation.
- **MKP-014** A linked make-up for a fixed-period absence creates no additional charge.

### 6.12 Transfers and access changes

- **TRF-001** A class or enrolment can be transferred to another teacher.
- **TRF-002** A teacher can request a transfer. The receiving teacher accepts or declines.
- **TRF-003** A manager can transfer a class or enrolment directly.
- **TRF-004** A student can remain enrolled with other teachers after one enrolment is transferred.
- **TRF-005** Transferring one class does not move the student's other enrolments.
- **TRF-006** On transfer, the former teacher loses the current student profile, contacts, and new records.
- **TRF-007** The former teacher keeps sessions, attendance, notes, and progress they authored.
- **TRF-008** Only one pending transfer can exist for the same class or enrolment. The check must be atomic.
- **TRF-009** Accepting a stale transfer fails without changing the current assignment.
- **TRF-010** Transfer history records requester, receiver, decision, time, and message.

### 6.13 Navigation, dashboards, and search

- **UI-001** Main navigation contains Today, Timetable, Classes, Students, Fees, Messages, and Settings.
- **UI-002** A solo teacher's home shows today's sessions and their own attention items: unmarked attendance, overdue homework, overdue fees, and invitations.
- **UI-003** A teacher's home shows today's sessions and their own attention items, with no centre-wide overview.
- **UI-004** A manager's home shows centre operations: today's sessions, missing cover, absences to review, overdue fees, and pending invitations.
- **UI-005** Every session displays its date alongside its time.
- **UI-006** Dashboards show real scores or "No score recorded". They never invent percentages.
- **UI-007** Each home screen provides shortcuts to create a session, add a student, and record a payment.
- **UI-008** Empty states explain what to do next and include the relevant action.
- **UI-009** Lists support search and relevant filters.
- **UI-010** The interface works at phone widths from 360 pixels and on desktop.
- **UI-011** All dates and times use the workspace timezone.
- **UI-012** Loading, empty, and error states appear for every data screen.

### 6.14 Audit and history

- **AUD-001** Attendance changes record actor, time, previous value, new value, and reason when required.
- **AUD-002** Fee changes record actor, time, amount, reason, and related charge or credit.
- **AUD-003** Payment entries and reversals are recorded.
- **AUD-004** Transfers and cover grants are recorded.
- **AUD-005** Staff invites, role changes, and deactivations are recorded.
- **AUD-006** Message sends record actor, recipients, time, and status.
- **AUD-007** Managers can view audit history for their workspace.
- **AUD-008** Teachers can view the history of records they authored.

## 7. Key workflows

### 7.1 Set up a solo workspace

1. The user creates a workspace and enters its name, timezone, and currency.
2. The user becomes the first teacher.
3. The home screen shows today's sessions and setup shortcuts.
4. The user can add a student, create a class, or invite a colleague.

### 7.2 Create a class and enrol students

1. The teacher opens Classes and chooses Create class.
2. The teacher enters name, subject, optional level, and description.
3. The teacher saves the class and becomes its main teacher.
4. The teacher adds students from the existing student list or creates a new student.
5. For each student, the teacher sets the start date and tuition plan.
6. The class schedule is set as a recurring weekly pattern.
7. Lessons are generated for the next eight weeks.

### 7.3 Create a study session with students from several classes

1. The teacher opens Create session.
2. The teacher sets the date, start time, end time, title, and optional location.
3. The student picker opens on the teacher's classes.
4. The teacher selects students from those classes.
5. The teacher switches to another class and adds more students.
6. The teacher searches by name if needed.
7. The teacher reviews the selected students and saves.
8. The session appears on the timetable with all selected students.
9. No student's enrolment or main teacher changes.

### 7.4 Run a lesson

1. The teacher opens today's session.
2. The lesson workspace shows the roster.
3. The teacher marks each student present, late, absent with notice, or absent without notice.
4. The screen previews the fee effect for each student.
5. The teacher saves attendance.
6. The teacher adds materials, homework, notes, and progress.
7. The teacher optionally prepares a parent update.
8. The session is marked completed when the teacher finishes.

### 7.5 Handle an excused absence and make-up

1. The teacher marks a student absent with notice before the lesson.
2. The preview shows that the package credit is preserved.
3. The teacher saves attendance.
4. The teacher or fee controller creates a make-up session linked to the missed session.
5. The student attends the make-up session.
6. The linked make-up consumes the preserved credit.
7. The fee history shows the missed lesson, the preserved credit, and the make-up.

### 7.6 Record a payment and send a fee notice

1. The fee controller opens the student's Fees tab.
2. The controller chooses Record payment.
3. The controller enters amount, date, method, reference, and note.
4. The controller allocates the payment to one or more charges.
5. The system updates the balance and generates a receipt.
6. The controller sends the receipt or a fee notice by email or copies it for a chat app.

### 7.7 Send a learning update

1. The teacher opens Messages and chooses New update.
2. The teacher selects the student and update type.
3. The teacher selects the parent contacts.
4. The teacher chooses a template or writes a message.
5. The teacher previews the message.
6. The teacher sends by email or copies it for a chat app.
7. The message appears in history with its delivery status.

### 7.8 Transfer a class

1. The main teacher opens the class and chooses Transfer.
2. The teacher selects the receiving teacher and adds a message.
3. The receiving teacher accepts or declines.
4. On acceptance, the class and its active enrolments move to the new main teacher.
5. The new main teacher gains full management.
6. The former teacher keeps authored history and loses the current student profile.

### 7.9 Add a manager to a centre

1. In a workspace without a manager, a teacher opens Settings and Staff.
2. The teacher invites a manager by email.
3. The manager accepts the invitation.
4. Manager navigation and the centre operations screen become available to that user.
5. Teachers keep control of their own classes and fees.

## 8. Screen requirements

| Screen | Purpose | Key elements | Primary actions |
|---|---|---|---|
| Onboarding | Create or join a workspace | Workspace name, timezone, currency, invite code | Create workspace, accept invite |
| Home (solo teacher) | Start the day | Today's sessions, attention items, quick actions | Open session, create session, record payment |
| Home (teacher) | Start the day | Today's sessions, own attention items | Open session, create session |
| Home (manager) | Run the centre | Today's sessions, cover gaps, absences to review, overdue fees, pending invitations | Open item, assign cover, send notice |
| Timetable | See and change the schedule | Day and week views, filters, session cards | Open, move, cancel, create |
| Create session | Build a session | Date, time, title, location, class selector, student picker | Select students, save |
| Lesson workspace | Run one session | Header, roster, attendance, fee preview, materials, homework, notes, progress | Save attendance, add records |
| Class page | Manage a class | Roster, schedule, main teacher, cover, sessions, materials | Enrol, edit, schedule, transfer |
| Student page | Understand one student | Overview, enrolments, attendance, homework, progress, fees, messages | Add note, record progress, record payment, send update |
| Fees | Manage money | Charges, payments, credits, balance, receipts | Record payment, adjust, send notice |
| Messages | Communicate with parents | Composer, templates, recipients, preview, history | Send email, copy message |
| Invitations | Manage staff onboarding | Pending, accepted, expired, revoked lists | Resend, revoke |
| Settings | Configure the workspace | Name, timezone, currency, staff, policy notes | Edit, invite, change roles |

### 8.1 Lesson workspace layout

Phone:

- Fixed header with class name, time, and status.
- Student cards stacked vertically.
- Each student card shows name and an attendance control large enough to tap.
- Fee effect appears under the attendance choice after selection.
- Tabs or accordions for materials, homework, notes, and progress.
- A sticky Save attendance button.

Desktop:

- Header across the top.
- Roster on the left.
- Record sections on the right.
- Fee preview column beside the roster.
- Save and complete actions at the top right.

### 8.2 Student picker

- Opens on the teacher's classes with those students listed first.
- Shows class sections that can be switched without leaving the session form.
- Includes a search field that matches student names across the workspace.
- Shows selected students as removable chips.
- Shows name and class for every student outside the teacher's classes.
- Keeps the selection when the teacher changes class sections.
- Shows a count of selected students before saving.

### 8.3 Manager operations screen

Cards in priority order:

1. Sessions today.
2. Sessions without a teacher or substitute.
3. Absences needing review.
4. Overdue fees.
5. Pending invitations.

Each card shows the count, the most urgent items, and a link to the full list. The screen does not invent metrics or show placeholder percentages.

## 9. Business rules

- **BR-001** One workspace represents one centre or one solo practice.
- **BR-002** Every class has one main teacher. Additional teachers can only cover individual sessions.
- **BR-003** The main teacher has full management of the class, including tuition, unless a manager acts.
- **BR-004** A substitute sees only the session they cover.
- **BR-005** Any teacher can select any student in the workspace for a study session.
- **BR-006** Selecting a student for a session does not change enrolment, class, or main teacher.
- **BR-007** A session can mix students from different classes and fee arrangements.
- **BR-008** Class schedules generate lessons for a rolling eight-week horizon by default.
- **BR-009** A teacher cannot be scheduled in two overlapping sessions.
- **BR-010** Attendance is per student. A session with ten students has ten attendance records.
- **BR-011** "Absent with notice" requires notice before the lesson start time.
- **BR-012** One standard attendance policy applies. The fee controller can override with a reason.
- **BR-013** Present, late, and unexcused absence consume a package credit. Excused absence and centre cancellation preserve it.
- **BR-014** Fixed-period fees do not change for student absence.
- **BR-015** A make-up session is linked to the missed session and uses the preserved credit.
- **BR-016** The first charge for a mid-period enrolment is chosen by the fee controller: full, prorated, or custom with a note.
- **BR-017** Payments are allocated to charges. Unallocated money becomes a student credit.
- **BR-018** Payments cannot be edited. They are reversed with a reason.
- **BR-019** All balances are per student.
- **BR-020** The fee controller for a class is its main teacher. For one-to-one tutoring, it is the assigned teacher. Managers can act for any student.
- **BR-021** Teachers send updates and fee notices for their own students. Managers can send for any student.
- **BR-022** Private notes are visible to the author and managers only.
- **BR-023** Shared summaries are visible to teachers who teach the student.
- **BR-024** A former teacher keeps authored history but loses the current profile and contacts.
- **BR-025** Only one pending transfer can exist per class or enrolment. The check must be atomic.
- **BR-026** Parents do not have accounts in the first release.
- **BR-027** Parent messages are never sent automatically.
- **BR-028** Every attendance correction, fee change, payment, transfer, cover grant, and message send is audited.

## 10. Data requirements

### 10.1 Existing models to change

| Model | Change |
|---|---|
| `TeachingGroup` | Add main teacher reference, subject, and level label. Make grade optional. |
| `GroupLearner` | Replace with or back it with an enrolment model that records dates and tuition. |
| `TeachingSession` | Add class reference independent of student, status, recurrence source, and cover. Remove the single learner or group target requirement. |
| `Assignment` | Add per-student targets and completion records. Keep class targeting for bulk assignment. |
| `LessonNote` | Add visibility: private or shared summary. |
| `ProgressUpdate` | Add visibility and optional session link. |
| `TransferRequest` | Scope to a class or enrolment rather than the whole student. |
| `Learner` | Keep the student profile. Treat `assignedTeacherId` as legacy after enrolments exist. |

### 10.2 New models

| Model | Key fields |
|---|---|
| Enrolment | id, workspaceId, studentId, classId nullable, teacherId nullable, subject, level, startDate, endDate, status, tuitionPlanId |
| SchedulePattern | id, classId, weekdays, startTime, endTime, effectiveFrom, effectiveTo, timezone |
| ScheduleException | id, patternId, date, reason |
| SessionParticipant | id, sessionId, studentId, attendanceStatus, noticeGiven, feeEffect, overrideReason, markedBy, markedAt |
| SessionCover | id, sessionId, substituteTeacherId, grantedBy, grantedAt |
| AssignmentTarget | id, assignmentId, studentId, status, completedAt |
| ParentContact | id, studentId, name, relationship, email, phone, isPrimary, receivesUpdates |
| TuitionPlan | id, enrolmentId, type, amount, periodType, credits, purchasedAt, expiresAt |
| Charge | id, studentId, enrolmentId, description, amount, dueDate, status, source, note |
| Payment | id, studentId, amount, method, reference, note, recordedBy, recordedAt, reversedAt |
| PaymentAllocation | id, paymentId, chargeId, amount |
| CreditEntry | id, studentId, type, quantity, reason, sourceSessionId, expiresAt, remaining |
| Message | id, workspaceId, type, authorId, subject, body, channel, status, sentAt |
| MessageRecipient | id, messageId, studentId, parentContactId, deliveryStatus |
| AuditEvent | id, workspaceId, actorId, entityType, entityId, action, before, after, reason, createdAt |
| WorkspaceSettings | id, workspaceId, timezone, currency, locale |

### 10.3 Data rules

- All records include the workspace identifier and are filtered by it.
- Student, class, session, and fee identifiers are never trusted from the client without a workspace check.
- Monetary amounts are stored as integers in the smallest currency unit.
- Dates are stored in UTC and displayed in the workspace timezone.
- Session participants are unique per session and student.
- Assignment targets are unique per assignment and student.
- Parent contacts allow at most one primary contact per student.
- A pending transfer is unique per class or enrolment.
- Payment allocations cannot exceed the payment amount or the charge balance.
- Credit entries keep a remaining quantity for lesson credits.
- Audit records are append-only.

### 10.4 Migration

- Create an enrolment for each existing active student-teacher assignment.
- Convert group memberships into enrolments with the group's class.
- Convert existing sessions into sessions with participant records.
- Where a group session has a single attendance value, apply it to the student linked to the session and flag group sessions for manual review.
- Convert class assignments into assignments with targets for the current roster.
- Convert the required grade into the optional level label where possible.
- Keep the old learner assignment field until migration is verified.

## 11. Non-functional requirements

- **NFR-001 Security:** Every read and write is authorised on the server against workspace membership and role.
- **NFR-002 Privacy:** A teacher cannot read another teacher's private notes, fee records, or contact details.
- **NFR-003 Performance:** Session, student, and fee pages load within two seconds at the 95th percentile with 5,000 students and 50,000 sessions.
- **NFR-004 Scalability:** Timetable and attendance queries use indexed workspace, teacher, class, student, and date fields.
- **NFR-005 Accessibility:** The interface meets WCAG 2.1 AA for contrast, keyboard use, labels, and focus.
- **NFR-006 Responsiveness:** All workflows work at 360-pixel width and on desktop without horizontal scrolling.
- **NFR-007 Reliability:** Attendance and fee effects are written in one database transaction.
- **NFR-008 Email:** Failed sends are recorded and can be retried without duplicate delivery.
- **NFR-009 Audit:** Security-sensitive actions are logged and retained for at least two years.
- **NFR-010 Backup:** The database is backed up daily and restores are tested.
- **NFR-011 Internationalisation:** User-facing text supports the existing locale system.
- **NFR-012 Observability:** Errors and slow requests are logged with request identifiers, without logging message bodies or private notes.
- **NFR-013 Browser support:** The latest two versions of Chrome, Safari, Firefox, and Edge.
- **NFR-014 Data export:** Managers can export student, attendance, and fee data for their workspace.

## 12. Acceptance criteria

### AC-1 Solo workspace

**Given** a new user with no invitation
**When** they create a workspace
**Then** they become its first teacher and see no manager-only screens.

### AC-2 Add a manager

**Given** a workspace with no manager
**When** a teacher invites a manager and the invitation is accepted
**Then** the manager can see all classes, students, fees, and staff, and teachers keep control of their own classes.

### AC-3 Cross-class study session

**Given** a teacher with one class
**When** they create a session and open the student picker
**Then** their class is shown first, other classes are reachable, and they can select students from several classes in one session.

### AC-4 Session selection preserves enrolment

**Given** a student enrolled in another teacher's class
**When** a teacher adds that student to a study session
**Then** the student's class, main teacher, and enrolment do not change.

### AC-5 Per-student attendance

**Given** a session with three students
**When** the teacher marks one present, one late, and one absent with notice
**Then** three separate attendance records are saved and the session summary shows each state.

### AC-6 Fee preview

**Given** a student on a prepaid package with six credits
**When** the teacher marks an excused absence
**Then** the preview shows the credit preserved, and saving keeps the balance at six.

### AC-7 Make-up lesson

**Given** an excused absence with a preserved credit
**When** the teacher creates a linked make-up session and marks the student present
**Then** the preserved credit is consumed once and no second charge is created.

### AC-8 Payment

**Given** a student with two unpaid charges
**When** a teacher records one payment and allocates it across both charges
**Then** both balances reduce, the student balance updates, and a receipt is available.

### AC-9 Payment reversal

**Given** a recorded payment
**When** the fee controller reverses it with a reason
**Then** a reversing entry is created, the balance returns, and the original payment remains in history.

### AC-10 Former teacher access

**Given** a student transferred from Teacher A to Teacher B
**When** Teacher A opens the student page
**Then** Teacher A sees only their authored sessions, attendance, notes, and progress, and not the current contacts or new records.

### AC-11 Fee notice

**Given** an overdue fee
**When** the fee controller sends a fee notice
**Then** the message is recorded with recipients, content, and delivery status, and the parent receives no portal link.

### AC-12 Manager operations

**Given** a managed centre with a session missing cover and an overdue fee
**When** a manager opens the home screen
**Then** both items appear in the operations list with counts and links.

### AC-13 Transfer uniqueness

**Given** a class with no pending transfer
**When** two transfer requests are submitted at the same time
**Then** only one pending request is created and the other request fails with a clear message.

## 13. Delivery phases

The first release includes all three areas. The phases describe the order of delivery within the release.

### Phase 1: Foundation

- Workspace modes and roles.
- Staff invitations.
- Students, contacts, classes, and enrolments.
- Schedule patterns and generated lessons.
- Study sessions and the cross-class student picker.
- Per-student attendance and the lesson workspace.

### Phase 2: Fees

- Tuition plans, charges, payments, allocations, and credits.
- Attendance-to-fee effects.
- Make-up sessions.
- Fee notices and receipts.

### Phase 3: Communication and oversight

- Parent updates, templates, preview, email, and copy.
- Message history.
- Teacher and manager home screens.
- Invitation management.
- Audit views.

### Phase 4: Migration and polish

- Data migration from the current model.
- Empty states, accessibility, performance, and responsive polish.
- Exports and reporting.

## 14. Open questions

| Question | Proposed default |
|---|---|
| What are the default fee period lengths and due dates? | Monthly periods starting on the enrolment date, due at period start. Confirm with the centre. |
| Where do lesson materials come from? | Existing library documents plus external links. |
| Do parent contacts need email verification? | No verification in the first release. Staff-entered addresses are trusted. |
| How should group attendance be migrated? | Apply the existing value to the linked student and flag group sessions for review. |
| What message templates are required? | One starter template per update type. |
| How are fees handled for a session student with no enrolment? | Record the session without a charge and show a prompt to create an enrolment. |
| Who creates a workspace in each mode? | Solo teacher or manager creates it. Teachers join by invitation. |
| Can a teacher invite a manager in a managed centre? | No. Only managers invite staff once a manager exists. |
| Should lesson credits expire? | Optional expiry date on package purchase. No expiry by default. |
| Should the standard attendance policy be configurable? | Fixed in the first release, with fee-controller overrides. Revisit after launch. |

## 15. Known gaps in the current application

- Classes have no teacher assignment. Access follows the student's assigned teacher.
- Attendance is recorded once per session, not per student.
- Class homework has one completion state.
- Teachers cannot create homework or lesson plans.
- Scheduling has no recurrence. Each lesson is created manually.
- Class setup requires a school grade.
- Navigation separates the teaching workflow into unrelated pages.
- Historical records include the full learner profile after a transfer.
- Pending transfer creation is not atomic.
- Dashboard session times lack dates.
- Dashboard progress bars invent scores.
- Invitations cannot be managed after sending.
- The development setup can validate local values while a remote `DATABASE_URL` is already exported.
