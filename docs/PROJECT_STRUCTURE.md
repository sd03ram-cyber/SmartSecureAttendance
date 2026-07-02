# Project Directory Structure

Here is the modular folder hierarchy of **SmartSecureAttendance**:

```
SmartSecureAttendance/
│
├── backend/
│   ├── app.py             # Main Flask server entry factory
│   ├── config.py          # Central app config loading env vars
│   ├── database.py        # Decoupled SQLAlchemy instantiator
│   ├── models.py          # SQLAlchemy models
│   ├── requirements.txt   # Backend dependency definitions
│   │
│   ├── routes/            # Route Blueprints
│   │   ├── auth.py
│   │   ├── admin.py
│   │   ├── teacher.py
│   │   ├── student.py
│   │   ├── attendance.py
│   │   ├── notifications.py
│   │   ├── reports.py
│   │   ├── timetable.py
│   │   └── proof_requests.py
│   │
│   ├── services/          # Business logic helpers
│   │   ├── attendance_service.py
│   │   ├── email_service.py
│   │   ├── notification_service.py
│   │   ├── report_service.py
│   │   └── timetable_service.py
│   │
│   ├── utils/             # Helper libraries
│   │   ├── helpers.py
│   │   ├── validators.py
│   │   └── constants.py
│   │
│   ├── uploads/           # Uploaded proofs storage
│   └── database/          # SQLite database folder
│
├── frontend/
│   ├── html/              # Page views
│   │   ├── login.html
│   │   ├── student_dashboard.html
│   │   ├── teacher_dashboard.html
│   │   ├── admin_dashboard.html
│   │   ├── forgot_password.html
│   │   └── reset_password.html
│   │
│   ├── css/               # Modular styling sheets
│   │   ├── styles.css
│   │   ├── dashboard.css
│   │   ├── login.css
│   │   ├── timetable.css
│   │   ├── notifications.css
│   │   ├── charts.css
│   │   └── responsive.css
│   │
│   ├── js/                # Modular client-side scripts
│   │   ├── auth.js
│   │   ├── student.js
│   │   ├── teacher.js
│   │   ├── admin.js
│   │   ├── attendance.js
│   │   ├── timetable.js
│   │   ├── notifications.js
│   │   ├── charts.js
│   │   ├── api.js
│   │   └── utils.js
│   │
│   └── assets/            # Fonts, branding logos, icons, and background layers
│
├── tests/                 # Test suites
├── docs/                  # Markdown system documentation
├── archive/
```
