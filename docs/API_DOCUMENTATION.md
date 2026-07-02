# API Route Documentation

SmartSecureAttendance routes are modularly grouped by category blueprints under the `/api` prefix.

## 1. Authentication (`/api/auth`)
- `POST /login`: Log in with email or USN and password.
- `POST /register`: Register a new user.
- `GET /me`: Get details of the currently authenticated session.
- `POST /forgot-password`: Request a password reset OTP.
- `POST /reset-password-otp`: Submit the OTP to reset the password.
- `POST /logout`: Destroy session.

## 2. Students (`/api/students`)
- `GET /`: Get a list of all students.
- `GET /<student_id>`: Fetch a student's profile detail.
- `GET /<student_id>/attendance`: Get detail records of student attendance.
- `GET /<student_id>/summary`: Fetch attendance percentage summaries.
- `GET /<student_id>/analytics`: Retrieve monthly attendance trends.
- `GET /resources`: Retrieve notes or manuals uploaded by teachers.

## 3. Teachers (`/api/teachers`)
- `GET /`: Get a list of all teachers.
- `GET /subjects`: Get subjects assigned to the logged-in teacher.
- `GET /classes`: Get count of conducted classes.
- `POST /resources`: Upload course notes/materials.

## 4. Notifications (`/api/notifications`)
- `GET /teacher`: Retrieve pending proof/correction reviews and shortage alerts.
- `POST /teacher/seen`: Mark shortage warning as viewed.
- `POST /teacher/read`: Mark proof notifications as read.
- `GET /student/<student_id>`: Fetch student shortage warnings, approved/rejected proofs.
- `POST /student/seen/<attendance_id>`: Mark notification as read.
- `GET /admin`: Aggregate all global administrative alerts for HOD.

## 5. Reports (`/api/reports`)
- `GET /download-report/<student_id>/<subject_id>`: Download PDF report for a student.
- `GET /export-class-report`: Download class attendance overview PDF.
- `GET /export-attendance`: Export detailed spreadsheet of all attendance (.xlsx).
- `GET /export-students`: Export Excel template of students list for attendance logging.

## 6. Proof Requests (`/api/proof-requests`)
- `POST /request-correction`: Request an absent status correction.
- `GET /correction-requests`: List pending requests.
- `POST /correction-requests/<req_id>/review`: Approve or reject correction.
