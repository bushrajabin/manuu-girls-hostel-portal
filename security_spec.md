# Security Specification & Payload-First TDD — MANUU Girls Hostel Portal

## 1. Data Invariants
1. **Default-Deny Catch-All**: All Firestore paths not explicitly matched are denied.
2. **Verified Authentication Gate**: Every write and private read requires `request.auth != null` and `request.auth.token.email_verified == true`.
3. **No Self-Assigned Admin/Warden Role**: On `users/{uid}` creation, `role` MUST equal `'student'`; only an existing Warden (`isAdmin()`) may modify `role` or write to `admins/{uid}`.
4. **Inside-Hostel-Only Complaints**: Every `complaints/{complaintId}` create MUST have `geoVerified == true`, a valid `geofenceToken` (`size >= 16 && size <= 512`), `verifiedDistanceMeters >= 0 && verifiedDistanceMeters <= 1000`, `studentUid == request.auth.uid`, and `status == 'open'`.
5. **Terminal Complaint Locking**: Once a complaint reaches `status == 'resolved'`, students cannot modify it; only Wardens (`isAdmin()`) can transition `status` or edit `wardenNote`.
6. **PII & Query Isolation**: `users/{uid}` and `students/{rollNumber}` and `attendance/{recordId}` and `complaints/{complaintId}` `allow list` rules explicitly evaluate `resource.data.studentUid == request.auth.uid` (or `isAdmin()`) so non-admin users cannot scrape other students' records.
7. **Server-Side Temporal Integrity**: All `createdAt` and `updatedAt` timestamps on create/update must strictly equal `request.time`.
8. **Immutable Ownership & Identifiers**: `studentUid`, `rollNumber`, `complaintId`, `recordId`, and `createdAt` cannot be mutated on update.

## 2. The "Dirty Dozen" Attack Payloads
1. **Unauthenticated Complaint Create**: Missing `request.auth` -> `PERMISSION_DENIED`.
2. **Unverified Email Admin Spoof**: `email == 'bushrabintjabin@gmail.com'` with `email_verified == false` -> `PERMISSION_DENIED`.
3. **Self-Promotion to Warden**: User creates `users/{uid}` with `role: 'warden'` -> `PERMISSION_DENIED`.
4. **Role Escalation via Update**: Student updates `users/{uid}` changing `role` from `'student'` to `'warden'` -> `PERMISSION_DENIED`.
5. **Out-of-Hostel Complaint Bypass**: Student creates complaint with `geoVerified: false` or `verifiedDistanceMeters: 2500` -> `PERMISSION_DENIED`.
6. **Missing Geofence Token**: Student creates complaint with `geoVerified: true` but empty `geofenceToken: ""` -> `PERMISSION_DENIED`.
7. **Shadow Ghost Field Injection**: Student creates complaint with extra `isUrgentOverride: true` field -> `PERMISSION_DENIED`.
8. **Identity Spoofing on Complaint**: Student A creates complaint with `studentUid: "victim_uid"` -> `PERMISSION_DENIED`.
9. **Warden-Only Attendance & Timestamp Integrity**: Only Wardens (`isAdmin()`) may create or update `attendance/{recordId}` (with `markedBy == 'warden'` and `createdAt == request.time`); students have read-only access to their own attendance records.
10. **Path Poisoning (Oversized ID)**: Request targeting `/complaints/` with a 300-char ID or invalid characters (`../bad`) -> `PERMISSION_DENIED`.
11. **Non-Owner Scraping Complaints List**: Student issues unfiltered `list` on `/complaints` -> `PERMISSION_DENIED`.
12. **Student Updating Complaint Status**: Student tries to mark their own complaint `status: 'resolved'` or edit `wardenNote` -> `PERMISSION_DENIED`.
