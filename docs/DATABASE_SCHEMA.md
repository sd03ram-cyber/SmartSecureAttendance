# Database Schema Specification

SmartSecureAttendance uses an SQLite database with the following tables:

## 1. `users`
Base table for user accounts.
- `id` (INTEGER, Primary Key)
- `name` (VARCHAR)
- `email` (VARCHAR, Unique)
- `password_hash` (VARCHAR)
- `role` (VARCHAR: 'student', 'teacher', 'admin')
- `created_at` (DATETIME)

## 2. `students`
Student profile profile details.
- `usn` (VARCHAR, Primary Key)
- `user_id` (INTEGER, ForeignKey('users.id'))
- `mobile_no` (VARCHAR)
- `parent_mobile_no` (VARCHAR)
- `parent_email` (VARCHAR)
- `mentor_email` (VARCHAR)
- `semester` (VARCHAR)
- `section` (VARCHAR)

## 3. `teachers`
Teacher profile details.
- `id` (INTEGER, Primary Key)
- `user_id` (INTEGER, ForeignKey('users.id'))
- `subject` (VARCHAR)

## 4. `subjects`
Subjects taught.
- `id` (INTEGER, Primary Key)
- `name` (VARCHAR, Unique)
- `subject_type` (VARCHAR: 'Theory', 'Lab', 'Lab + Theory')
- `semester` (VARCHAR)

## 5. `attendance`
Attendance record entries.
- `id` (INTEGER, Primary Key)
- `student_usn` (VARCHAR, ForeignKey('students.usn'))
- `subject_id` (INTEGER, ForeignKey('subjects.id'))
- `date` (DATE)
- `status` (VARCHAR: 'present', 'absent')
- `proof_file` (VARCHAR)
- `proof_status` (VARCHAR: 'pending', 'approved', 'rejected')
- `rejection_comment` (VARCHAR)

## 6. `classes`
Keeps a count of total classes conducted.
- `id` (INTEGER, Primary Key)
- `subject_id` (INTEGER, ForeignKey('subjects.id'))
- `total_classes` (INTEGER)

## 7. `attendance_change_requests`
Maintains correction requests.
- `id` (INTEGER, Primary Key)
- `attendance_id` (INTEGER, ForeignKey('attendance.id'))
- `requested_by` (INTEGER, ForeignKey('users.id'))
- `student_usn` (VARCHAR, ForeignKey('students.usn'))
- `status` (VARCHAR: 'pending', 'approved', 'rejected')
- `reason` (VARCHAR)
