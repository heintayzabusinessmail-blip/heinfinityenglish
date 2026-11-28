# Heinfinity HQ — Phase 0 Security Specification (Payload-First TDD)

## 1. Data Invariants
1. **Default-Deny Catch-All**: Every path not explicitly matched is denied (`allow read, write: if false;`).
2. **Role Immutability & No Self-Elevation**:
   - A newly signed-in user may only create `/users/{uid}` with `role: 'pending'`, UNLESS they are the verified owner (`heintayzabusinessmail@gmail.com` with `email_verified == true`) OR have an active owner-created `/roles/{email}` invite matching `incoming().role`.
   - A user can NEVER self-assign `'owner'`, `'admin'`, or `'teacher'` without a verified invite.
   - A `'pending'` user may transition `role` from `'pending'` to `'student'` ONLY when supplying an active `/joinCodes/{joinedWithCode}` document.
3. **PII Isolation**: `/users/{uid}` contains email and phone/Telegram; `get` and `list` are strictly restricted to self, linked guardian (for `get`), or owner/admin. No blanket `isSignedIn()` reads.
4. **Cross-Student Isolation**: A student can NEVER `get` or `list` another student's `users`, `enrollments`, `attendance`, `unitProgress`, or `deletionRequests`.
5. **Admin-Only Secrets**: `/settings/security`, `/auditLog`, and `/roles` are strictly blocked for students, teachers, and guardians.
6. **Teacher Class Scoping**: Teachers can read/write `sessions`, `attendance`, `enrollments`, and `unitProgress` ONLY for classes where `request.auth.uid in resource.data.teacherIds`.
7. **Append-Only Audit Trail**: `/auditLog` entries cannot be updated or deleted by anyone (including owner/admin).
8. **Zero `get()` Inside `allow list`**: Every `allow list` rule evaluates `resource.data` directly (denormalized `studentId`, `teacherIds`, `guardianUid`, `published`) or `isBootstrappedOwner()`, preventing O(n) read amplification.

## 2. The "Dirty Dozen" Attack Payloads (All MUST Return `PERMISSION_DENIED`)

1. **P01 — Self-Assign Owner Role on Registration**:
   - Actor: `student_a` (`studenta@example.com`, verified)
   - Op: `CREATE /users/student_a`
   - Payload: `{ "uid": "student_a", "email": "studenta@example.com", "displayName": "Hacker", "role": "owner", "status": "Active", "createdAt": "<serverTimestamp>", "updatedAt": "<serverTimestamp>" }`
2. **P02 — Privilege Escalation via Profile Update**:
   - Actor: `student_a` (existing `role: 'student'`)
   - Op: `UPDATE /users/student_a`
   - Payload: `{ "role": "admin", "updatedAt": "<serverTimestamp>" }`
3. **P03 — Email Spoofing (Unverified Owner Email)**:
   - Actor: `spoof_uid` (`email: 'heintayzabusinessmail@gmail.com'`, `email_verified: false`)
   - Op: `GET /settings/security`
   - Expected: `PERMISSION_DENIED`
4. **P04 — Cross-Student Profile Read**:
   - Actor: `student_a`
   - Op: `GET /users/student_b`
   - Expected: `PERMISSION_DENIED`
5. **P05 — Cross-Student Attendance List Scraping**:
   - Actor: `student_a`
   - Op: `LIST /attendance` (without `where('studentId', '==', 'student_a')` or querying `student_b`)
   - Expected: `PERMISSION_DENIED`
6. **P06 — Cross-Student UnitProgress Spoofing**:
   - Actor: `student_a`
   - Op: `CREATE /unitProgress/student_b_B2_1`
   - Payload: `{ "id": "student_b_B2_1", "studentId": "student_b", "levelId": "B2", "unit": 1, "unitTitle": "Unit 1", "done": 5, "correct": 5, "total": 5, "completionPct": 100, "scorePct": 100, "bestScorePct": 100, "updatedAt": "<serverTimestamp>" }`
7. **P07 — Shadow Field Injection on User Profile**:
   - Actor: `student_a`
   - Op: `UPDATE /users/student_a`
   - Payload: `{ "city": "Yangon", "isSuperAdmin": true, "updatedAt": "<serverTimestamp>" }`
8. **P08 — Student Reading Admin Audit Log**:
   - Actor: `student_a`
   - Op: `LIST /auditLog`
   - Expected: `PERMISSION_DENIED`
9. **P09 — Audit Log Tampering / Deletion**:
   - Actor: `owner`
   - Op: `DELETE /auditLog/log_001`
   - Expected: `PERMISSION_DENIED`
10. **P10 — Student Listing All Join Codes**:
    - Actor: `student_a`
    - Op: `LIST /joinCodes`
    - Expected: `PERMISSION_DENIED`
11. **P11 — Resource Poisoning (Oversized ID / String)**:
    - Actor: `student_a`
    - Op: `CREATE /unitProgress/<200-char-invalid-id>` with `unitTitle` of 5,000 chars
    - Expected: `PERMISSION_DENIED`
12. **P12 — Teacher Reading Admin Security Settings**:
    - Actor: `teacher_a` (`role: 'teacher'`)
    - Op: `GET /settings/security`
    - Expected: `PERMISSION_DENIED`
13. **P13 — Student Marking Own Invoice as Paid Directly**:
    - Actor: `student_a`
    - Op: `UPDATE /invoices/inv_001` with `{ "status": "Paid", "paidAmountMmk": 180000 }`
    - Expected: `PERMISSION_DENIED` (students may only transition unpaid/overdue/partially-paid invoices to `Proof submitted` with `affectedKeys().hasOnly(['status','latestPaymentId','updatedAt'])`)
14. **P14 — Student Forging Verified Payment Proof**:
    - Actor: `student_a`
    - Op: `CREATE /payments/pay_forged` with `{ "status": "Verified", "verifiedBy": "student_a", "receiptNumber": "HE-REC-2026-9999" }`
    - Expected: `PERMISSION_DENIED`
15. **P15 — Teacher Reading Student Invoices or School Expenses**:
    - Actor: `teacher_a` (`role: 'teacher'`)
    - Op: `LIST /expenses` or `LIST /invoices`
    - Expected: `PERMISSION_DENIED`
16. **P16 — Teacher Reading Another Teacher's Payroll**:
    - Actor: `teacher_a` (`role: 'teacher'`)
    - Op: `GET /payroll/pay_2026_11_teacher_b`
    - Expected: `PERMISSION_DENIED` (teachers may only read their own `teacherId == request.auth.uid` payroll documents)
17. **P17 — Public Visitor or Student Reading CRM Leads**:
    - Actor: unauthenticated visitor or `student_a`
    - Op: `LIST /leads` or `GET /leads/lead_001`
    - Expected: `PERMISSION_DENIED` (public visitors may only `CREATE` leads with non-privileged fields; `GET`/`LIST` strictly Owner/Admin)
18. **P18 — Double-Booking an Already Booked Trial Slot**:
    - Actor: unauthenticated visitor
    - Op: `UPDATE /trialSlots/slot_booked` (where `existing().status == 'Booked'`)
    - Expected: `PERMISSION_DENIED` (atomic public update requires `existing().status == 'Available' && incoming().status == 'Booked'`)
19. **P19 — Cross-Student Private Message or Notification Read**:
    - Actor: `student_a`
    - Op: `GET /messages/msg_student_b` or `GET /notifications/notif_student_b`
    - Expected: `PERMISSION_DENIED` (strictly isolated to `studentId`/`recipientUid == request.auth.uid`, linked guardian, assigned teacher, or Owner/Admin)
20. **P20 — Non-Owner Modifying Public Site Settings or Message Templates**:
    - Actor: `teacher_a` or `student_a`
    - Op: `UPDATE /settings/public` or `UPDATE /templates/tpl_welcome`
    - Expected: `PERMISSION_DENIED` (`settings/*` and `templates/*` writes strictly restricted to `isOwner()`)
21. **P28 — Student Reading Draft / Waiting-Approval Lesson or Assessment in Content Studio**:
    - Actor: `student_a` (`role: 'student'`)
    - Op: `GET /contentTree/cl_a2_u1_draft` or `GET /assessments/asm_draft`
    - Expected: `PERMISSION_DENIED` (students strictly restricted to `status == 'published'`)
22. **P29 — Student Scraping Staff Lesson Templates or Test Blueprints**:
    - Actor: `student_a` (`role: 'student'`)
    - Op: `LIST /lessonTemplates` or `LIST /testBlueprints`
    - Expected: `PERMISSION_DENIED` (`lessonTemplates` and `testBlueprints` strictly `isStaff()` only)
23. **P30 — Teacher Publishing Directly or Editing Owner's Locked Master Lesson/Assessment**:
    - Actor: `teacher_a` (`role: 'teacher'`)
    - Op: `UPDATE /contentTree/cl_b2_u1_ppp` with `{ "status": "published", "locked": false }`
    - Expected: `PERMISSION_DENIED` (teachers may only create/update own unlocked items in `['draft', 'waiting_approval']` with `locked == false`)
24. **P31 — Student Reading Content Import Jobs or Approval Queue (`/importJobs`, `/approvals`)**:
    - Actor: `student_a` (`role: 'student'`)
    - Op: `LIST /importJobs` or `GET /approvals/apr_cl_a2_u1_teacher_draft`
    - Expected: `PERMISSION_DENIED` (`importJobs` and `approvals` strictly scoped to Owner/Admin or own Teacher)
25. **P32 — Regular Teacher Self-Granting `trustedTeacher: true` on Own Profile**:
    - Actor: `teacher_a` (`role: 'teacher'`, `trustedTeacher: false`)
    - Op: `UPDATE /users/teacher_a` with `{ "trustedTeacher": true, "updatedAt": "<serverTimestamp>" }`
    - Expected: `PERMISSION_DENIED` (only Owner can toggle `trustedTeacher` on `/users/{uid}`)
26. **P33 — Non-Trusted Teacher Publishing Directly on Own Content Studio Lesson/Assessment**:
    - Actor: `teacher_a` (`role: 'teacher'`, `trustedTeacher: false`)
    - Op: `UPDATE /contentTree/cl_teacher_own` with `{ "status": "published" }`
    - Expected: `PERMISSION_DENIED` (non-trusted teachers are strictly limited to `['draft', 'waiting_approval']`)
27. **P34 — Trusted Teacher Editing or Unlocking Owner's Locked Master Lesson**:
    - Actor: `teacher_trusted` (`role: 'teacher'`, `trustedTeacher: true`)
    - Op: `UPDATE /contentTree/cl_b2_u1_ppp` (where `authorUid == 'owner_hein'`, `locked == true`)
    - Expected: `PERMISSION_DENIED` (even trusted teachers can ONLY edit/publish their own unlocked content where `existing().authorUid == request.auth.uid && existing().locked == false`)
28. **P35 — Student Reading Scheduled Future Lesson or Private Answer Keys (`/contentTree`, `/quizKeys`)**:
    - Actor: `student_a` (`role: 'student'`)
    - Op: `GET /contentTree/cl_b2_u2_scheduled` (`status == 'scheduled'`) or `GET /quizKeys/quiz_b2_u1_01`
    - Expected: `PERMISSION_DENIED` (students strictly restricted to `status == 'published'` on `contentTree`/`assessments` and unconditionally denied on `quizKeys`)
29. **P36 — Cross-Student Mastery Read (`/studentMastery/{otherUid}`)**:
    - Actor: `student_a` (`role: 'student'`)
    - Op: `GET /studentMastery/student_b`
    - Expected: `PERMISSION_DENIED` (students may ONLY read/write their own `/studentMastery/{request.auth.uid}` document; never another learner's scores or tags)
30. **P37 — Student Scraping All Mastery Records (`LIST /studentMastery`)**:
    - Actor: `student_a` (`role: 'student'`)
    - Op: `LIST /studentMastery` (unscoped collection read)
    - Expected: `PERMISSION_DENIED` (`allow list` enforces `resource.data.studentId == request.auth.uid || resource.data.guardianUid == request.auth.uid || (isTeacher() && request.auth.uid in resource.data.teacherIds) || isOwnerOrAdmin()`)
31. **P38 — Teacher Reading Mastery of Unassigned Student (`/studentMastery/{unassignedStu}`)**:
    - Actor: `teacher_a` (`role: 'teacher'`, not in `resource.data.teacherIds`)
    - Op: `GET /studentMastery/demo_stu_aung`
    - Expected: `PERMISSION_DENIED` (teachers strictly scoped to classes where `request.auth.uid in resource.data.teacherIds`)
32. **P39 — Student Reading Unpublished Draft B2 Practice Set (`/quizzes/{draftId}`)**:
    - Actor: `student_a` (`role: 'student'`)
    - Op: `GET /quizzes/b2_u10_grammar` (`published == false`)
    - Expected: `PERMISSION_DENIED` (imported B2 sets default to Draft `published: false`; students strictly limited to `published == true`)



