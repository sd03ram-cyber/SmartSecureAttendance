"""
Attendance Management System - Flask Application
Main entry point for the backend server.

For local dev:   python app.py
For production:  gunicorn "app:create_app()"
"""

from flask import Flask, jsonify, send_from_directory, session, redirect
from flask_cors import CORS
from database import db
from config import Config
from routes.auth import auth_bp
from routes.student import student_bp
from routes.teacher import teacher_bp
from routes.attendance import attendance_bp
from routes.admin import admin_bp
from routes.notifications import notifications_bp
from routes.reports import reports_bp
from routes.timetable import timetable_bp
from routes.proof_requests import proof_requests_bp
import os


def create_app():
    """Application factory — used by both direct run and gunicorn."""
    base_dir = os.path.abspath(os.path.dirname(__file__))
    frontend_dir = os.path.abspath(os.path.join(base_dir, '..', 'frontend'))
    app = Flask(__name__, static_folder=frontend_dir, static_url_path='/static')

    # Load configurations from Config class
    app.config.from_object(Config)

    # Ensure database directory exists if it's SQLite
    db_uri = app.config['SQLALCHEMY_DATABASE_URI']
    if db_uri.startswith('sqlite:///'):
        db_path = db_uri.replace('sqlite:///', '')
        db_dir = os.path.dirname(db_path)
        if db_dir:
            os.makedirs(db_dir, exist_ok=True)

    # Ensure upload folder exists
    os.makedirs(app.config['UPLOAD_FOLDER'], mode=0o755, exist_ok=True)

    # ── CORS ──────────────────────────────────────────────────────
    allowed_origins = os.environ.get('ALLOWED_ORIGINS', '*')
    CORS(app, origins=allowed_origins)

    # ── Initialize Extensions ─────────────────────────────────────
    db.init_app(app)

    # ── Register Blueprints ───────────────────────────────────────
    app.register_blueprint(auth_bp,             url_prefix='/api/auth')
    app.register_blueprint(student_bp,          url_prefix='/api/students')
    app.register_blueprint(teacher_bp,          url_prefix='/api/teachers')
    app.register_blueprint(attendance_bp,       url_prefix='/api/attendance')
    app.register_blueprint(admin_bp,            url_prefix='/api/admin')
    app.register_blueprint(notifications_bp,     url_prefix='/api/notifications')
    app.register_blueprint(reports_bp,           url_prefix='/api/reports')
    app.register_blueprint(timetable_bp,         url_prefix='/api/timetable')
    app.register_blueprint(proof_requests_bp,    url_prefix='/api/proof-requests')

    # ── Serve Uploaded Files ──────────────────────────────────────
    @app.route('/uploads/<filename>')
    def uploaded_file(filename):
        from flask import request, jsonify
        from routes.auth import verify_token
        from models import Attendance, Student, Teacher, get_allowed_subject_types

        token = request.args.get('token')
        if not token:
            auth_header = request.headers.get('Authorization', '')
            if auth_header.startswith('Bearer '):
                token = auth_header.split(' ', 1)[1]
                
        if not token:
            return jsonify({'error': 'Unauthorized, token required'}), 401
            
        user_id, role = verify_token(token)
        if not user_id:
            return jsonify({'error': 'Unauthorized, invalid or expired token'}), 401
            
        # Secure Access Check
        if role != 'admin':
            from models import SubjectResource
            file_url_path = '/uploads/' + filename
            
            # Check if this is an academic resource
            is_academic = False
            if SubjectResource.query.filter_by(file_path=file_url_path).first():
                is_academic = True
                
            if not is_academic:
                # Check attendance record linked to this proof
                attendance = Attendance.query.filter_by(proof_file=file_url_path).first()
                if not attendance:
                    return jsonify({'error': 'File not found or unauthorized'}), 404
                    
                if role == 'student':
                    student = Student.query.filter_by(user_id=user_id).first()
                    if not student or attendance.student_id != student.id:
                        return jsonify({'error': 'Unauthorized to view this proof'}), 403
                elif role == 'teacher':
                    teacher = Teacher.query.filter_by(user_id=user_id).first()
                    if not teacher:
                        return jsonify({'error': 'Unauthorized'}), 403
                    
                    # Check if teacher is assigned to the subject type of this attendance
                    allowed_types = get_allowed_subject_types(teacher.user.email)
                    is_authorized = attendance.subject.subject_type in allowed_types
                    if not is_authorized:
                        return jsonify({'error': 'Unauthorized to view this proof'}), 403

        # Explicitly set correct MIME types for supported proofs and resources
        ext = filename.rsplit('.', 1)[-1].lower() if '.' in filename else ''
        mime_map = {
            'pdf': 'application/pdf',
            'jpg': 'image/jpeg',
            'jpeg': 'image/jpeg',
            'png': 'image/png',
            'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'doc': 'application/msword',
            'pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            'ppt': 'application/vnd.ms-powerpoint',
            'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'xls': 'application/vnd.ms-excel',
            'zip': 'application/zip'
        }
        mime_type = mime_map.get(ext, 'application/octet-stream')
        return send_from_directory(app.config['UPLOAD_FOLDER'], filename, mimetype=mime_type)

    # ── Serve Frontend (SPA catch-all) ────────────────────────────
    @app.route('/')
    def serve_frontend_index():
        return send_from_directory(os.path.join(app.static_folder, 'html'), 'login.html')

    @app.route('/<path:path>')
    def serve_frontend_static(path):
        dashboards = {
            'student_dashboard.html': 'student',
            'teacher_dashboard.html': 'teacher',
            'admin_dashboard.html': 'admin',
            'login.html': None,
            'forgot_password.html': None,
            'reset_password.html': None
        }
        
        if path in dashboards:
            role = dashboards[path]
            if role:
                if 'user_role' not in session or session['user_role'] != role:
                    return redirect('/')
            return send_from_directory(os.path.join(app.static_folder, 'html'), path)

        if path.endswith('.html') and os.path.exists(os.path.join(app.static_folder, 'html', path)):
            return send_from_directory(os.path.join(app.static_folder, 'html'), path)

        full_path = os.path.join(app.static_folder, path)
        if os.path.exists(full_path) and os.path.isfile(full_path):
            return send_from_directory(app.static_folder, path)
        return send_from_directory(os.path.join(app.static_folder, 'html'), 'login.html')

    # ── Global Error Handlers (always return JSON) ────────────────
    @app.errorhandler(404)
    def not_found(e):
        return jsonify({'error': 'Route not found'}), 404

    @app.errorhandler(500)
    def server_error(e):
        return jsonify({'error': 'Internal server error'}), 500

    # ── Database Setup ────────────────────────────────────────────
    with app.app_context():
        db.create_all()
        _migrate_db()
        seed_demo_data()

    return app


def _migrate_db():
    """Run any one-off schema migrations safely."""
    try:
        from sqlalchemy import text
        with db.engine.connect() as conn:
            result = conn.execute(text('PRAGMA table_info(attendance)'))
            columns = [row[1] for row in result]
            if 'proof_status' not in columns:
                conn.execute(text('ALTER TABLE attendance ADD COLUMN proof_status VARCHAR(10)'))
                conn.commit()
                print('[OK] Migrated: added proof_status column')
            if 'student_notif_seen' not in columns:
                conn.execute(text('ALTER TABLE attendance ADD COLUMN student_notif_seen BOOLEAN DEFAULT 0'))
                conn.commit()
                print('[OK] Migrated: added student_notif_seen column')
            if 'rejection_comment' not in columns:
                conn.execute(text('ALTER TABLE attendance ADD COLUMN rejection_comment VARCHAR(500)'))
                conn.execute(text('ALTER TABLE attendance ADD COLUMN rejected_by INTEGER REFERENCES users(id)'))
                conn.execute(text('ALTER TABLE attendance ADD COLUMN rejected_at DATETIME'))
                conn.commit()
                print('[OK] Migrated: added rejection fields')
            if 'proof_uploaded_at' not in columns:
                conn.execute(text('ALTER TABLE attendance ADD COLUMN proof_uploaded_at DATETIME'))
                print('[OK] Migrated: added proof_uploaded_at column')

            # ── Students: add semester, section, parent_email, and mentor_email columns ──────────────
            result = conn.execute(text('PRAGMA table_info(students)'))
            student_cols = [row[1] for row in result]
            if 'semester' not in student_cols:
                conn.execute(text("ALTER TABLE students ADD COLUMN semester VARCHAR(20) DEFAULT ''"))
                conn.commit()
                print('[OK] Migrated: added semester column to students')
            if 'section' not in student_cols:
                conn.execute(text("ALTER TABLE students ADD COLUMN section VARCHAR(20) DEFAULT ''"))
                conn.commit()
                print('[OK] Migrated: added section column to students')
            if 'parent_email' not in student_cols:
                conn.execute(text("ALTER TABLE students ADD COLUMN parent_email VARCHAR(120) NULL"))
                conn.commit()
                print('[OK] Migrated: added parent_email column to students')
            if 'mentor_email' not in student_cols:
                conn.execute(text("ALTER TABLE students ADD COLUMN mentor_email VARCHAR(120) NULL"))
                conn.commit()
                print('[OK] Migrated: added mentor_email column to students')

            # ── Subjects: add subject_type and semester columns ─────────
            result = conn.execute(text('PRAGMA table_info(subjects)'))
            subject_cols = [row[1] for row in result]
            if 'subject_type' not in subject_cols:
                conn.execute(text("ALTER TABLE subjects ADD COLUMN subject_type VARCHAR(20) DEFAULT 'Theory'"))
                conn.commit()
                print('[OK] Migrated: added subject_type column to subjects')
            if 'semester' not in subject_cols:
                conn.execute(text("ALTER TABLE subjects ADD COLUMN semester VARCHAR(20) DEFAULT ''"))
                conn.commit()
                print('[OK] Migrated: added semester column to subjects')

            # Check teacher_shortage_warnings table
            result = conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='teacher_shortage_warnings'"))
            if result.fetchone():
                result = conn.execute(text('PRAGMA table_info(teacher_shortage_warnings)'))
                columns = [row[1] for row in result]
                if 'last_viewed_at' not in columns:
                    conn.execute(text('ALTER TABLE teacher_shortage_warnings ADD COLUMN last_viewed_at DATETIME'))
                    conn.commit()
                    print('[OK] Migrated: added last_viewed_at column')

            # Check attendance_change_requests table for teacher_comment
            result = conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='attendance_change_requests'"))
            if result.fetchone():
                result = conn.execute(text('PRAGMA table_info(attendance_change_requests)'))
                columns = [row[1] for row in result]
                if 'teacher_comment' not in columns:
                    conn.execute(text('ALTER TABLE attendance_change_requests ADD COLUMN teacher_comment VARCHAR(500)'))
                    conn.commit()
                    print('[OK] Migrated: added teacher_comment column to attendance_change_requests')

        # ── Back-fill: set proof_status = 'pending' for rows with proof_file but NULL proof_status ──
        from models import Attendance
        fixed = Attendance.query.filter(
            Attendance.proof_file.isnot(None),
            Attendance.proof_status.is_(None)
        ).all()
        if fixed:
            for rec in fixed:
                rec.proof_status = 'pending'
            db.session.commit()
            print(f'[OK] Back-filled proof_status=pending on {len(fixed)} record(s)')
    except Exception as e:
        print(f'[INFO] Migration check skipped: {e}')


def _seed_multi_teachers():
    """Seed multi-teacher accounts safely and non-destructively."""
    from models import User, Teacher
    teachers_to_seed = [
        {
            'name': 'Teacher One (Theory)',
            'email': 'teacher1@school.com',
            'subject': 'Theory'
        },
        {
            'name': 'Teacher Two (Lab)',
            'email': 'teacher2@school.com',
            'subject': 'Lab'
        },
        {
            'name': 'Teacher Three (Lab + Theory)',
            'email': 'teacher3@school.com',
            'subject': 'Lab + Theory'
        }
    ]
    for t_info in teachers_to_seed:
        u = User.query.filter_by(email=t_info['email']).first()
        if not u:
            u = User(name=t_info['name'], email=t_info['email'], role='teacher')
            u.set_password('teacher123')
            db.session.add(u)
            db.session.flush()
            
            t = Teacher(user_id=u.id, subject=t_info['subject'])
            db.session.add(t)
            print(f"[OK] Seeded teacher: {t_info['email']}")
        else:
            # Check if Teacher profile exists for this user
            t = Teacher.query.filter_by(user_id=u.id).first()
            if not t:
                t = Teacher(user_id=u.id, subject=t_info['subject'])
                db.session.add(t)
                print(f"[OK] Restored missing teacher profile for: {t_info['email']}")
    db.session.commit()


def _remove_legacy_teacher():
    """Safely and cleanly removes teacher@school.com and all referencing records."""
    from models import User, Teacher, TeacherShortageWarning, TeacherNotifRead, Attendance
    
    user = User.query.filter_by(email='teacher@school.com').first()
    if user:
        user_id = user.id
        print(f"[CLEANUP] Found legacy teacher user_id: {user_id}. Cleaning references...")
        
        # 1. Nullify foreign key references in attendance
        attendance_rejected = Attendance.query.filter_by(rejected_by=user_id).all()
        for a in attendance_rejected:
            a.rejected_by = None
            
        attendance_approved = Attendance.query.filter_by(approved_by=user_id).all()
        for a in attendance_approved:
            a.approved_by = None
            
        # 2. Delete entries in teacher_shortage_warnings
        TeacherShortageWarning.query.filter_by(teacher_id=user_id).delete()
        
        # 3. Delete entries in teacher_notif_reads
        TeacherNotifRead.query.filter_by(teacher_id=user_id).delete()
        
        # 4. Delete the Teacher profile
        Teacher.query.filter_by(user_id=user_id).delete()
        
        # 5. Delete the User record
        db.session.delete(user)
        
        db.session.commit()
        print("[CLEANUP] Legacy teacher account and all referencing records removed successfully!")
    else:
        print("[CLEANUP] Legacy teacher account not found, nothing to remove.")


def seed_demo_data():
    """Insert demo data safely and non-destructively."""
    from models import User

    # 1. CLEAN SEED STRUCTURE: Single, valid Python conditional structure for base admin seeding
    admin_exists = User.query.filter_by(email='admin@school.com').first() is not None
    if not admin_exists:
        # ── Base accounts ────────────────────────────────────────────────
        admin_user = User(name='System Admin', email='admin@school.com', role='admin')
        admin_user.set_password('admin123')
        db.session.add(admin_user)
        db.session.commit()
        print('[OK] Base admin account seeded.')

    # 2. SAFE CLEANUP LOGIC: Safely remove the legacy teacher if present
    try:
        _remove_legacy_teacher()
    except Exception as e:
        print(f'[WARN] Legacy teacher removal skipped (non-critical): {e}')

    # 3. FINAL VALID TEACHER STRUCTURE ONLY: Seed the multi-teachers safely and non-destructively
    try:
        _seed_multi_teachers()
    except Exception as e:
        print(f'[WARN] Multi-teacher seed skipped (non-critical): {e}')

    # 4. Seed academic structure
    try:
        _seed_academic_structure()
    except Exception as e:
        print(f'[WARN] Academic structure seed skipped (non-critical): {e}')

    # 5. Seed teacher schedules
    try:
        _seed_teacher_schedules()
    except Exception as e:
        print(f'[WARN] Teacher schedules seed skipped (non-critical): {e}')



def _seed_academic_structure():
    """Seed 8 semesters with exactly 30 demo students each + 3 subjects each. Safe to call multiple times."""
    from models import User, Student, Subject, Class
    from sqlalchemy import text

    FIRST_NAMES = [
        'Aditya', 'Bhavana', 'Chetan', 'Deepika', 'Eshan',
        'Farida', 'Ganesh', 'Harini', 'Ishaan', 'Jyothi',
        'Kiran', 'Lakshmi', 'Manoj', 'Nandini', 'Om',
        'Priyanka', 'Qasim', 'Rohit', 'Shruti', 'Tarun',
        'Uma', 'Vani', 'Wasim', 'Xena', 'Yash',
        'Zara', 'Aryan', 'Bhoomika', 'Chirag', 'Diya'
    ]
    SURNAMES = [
        'Kumar', 'Reddy', 'Patil', 'Sharma', 'Verma',
        'Begum', 'Nair', 'Pillai', 'Gupta', 'Rao'
    ]
    student_list = []

    # ── Semester/subject definitions ─────────────────────────────────
    SEMESTERS = [
        {
            'label': '1st Sem CSE(ICB)',
            'prefix': '1S',
            'usn_prefix': '1AB25CS',
            'start_usn': 1,
            'subjects': [
                ('Physics',             'Theory'),
                ('C Programming',       'Lab + Theory'),
                ('Basic Electronics',   'Lab'),
            ],
            'students': student_list,
        },
        {
            'label': '2nd Sem CSE(ICB)',
            'prefix': '2S',
            'usn_prefix': '1AB24CS',
            'start_usn': 1,
            'subjects': [
                ('Chemistry',           'Theory'),
                ('Data Structures',     'Lab + Theory'),
                ('Python Lab',          'Lab'),
            ],
            'students': student_list,
        },
        {
            'label': '3rd Sem CSE(ICB)',
            'prefix': '3S',
            'usn_prefix': '1AB23CS',
            'start_usn': 1,
            'subjects': [
                ('Analog Circuits',     'Theory'),
                ('Digital Logic Lab',   'Lab'),
                ('Algorithms',          'Lab + Theory'),
            ],
            'students': student_list,
        },
        {
            'label': '4th Sem CSE(ICB)',
            'prefix': '4S',
            'usn_prefix': '1AB22CS',
            'start_usn': 1,
            'subjects': [
                ('DBMS',              'Theory'),
                ('Java Lab',          'Lab'),
                ('Operating Systems', 'Lab + Theory'),
            ],
            'students': student_list,
        },
        {
            'label': '5th Sem CSE(ICB)',
            'prefix': '5S',
            'usn_prefix': '1AB21CS',
            'start_usn': 1,
            'subjects': [
                ('Computer Networks', 'Theory'),
                ('Microcontrollers',  'Lab'),
                ('Machine Learning',  'Lab + Theory'),
            ],
            'students': student_list,
        },
        {
            'label': '6th Sem CSE(ICB)',
            'prefix': '6S',
            'usn_prefix': '1AB20CS',
            'start_usn': 1,
            'subjects': [
                ('Cloud Computing',      'Theory'),
                ('CN Lab',               'Lab'),
                ('Artificial Intelligence', 'Lab + Theory'),
            ],
            'students': student_list,
        },
        {
            'label': '7th Sem CSE(ICB)',
            'prefix': '7S',
            'usn_prefix': '1AB19CS',
            'start_usn': 1,
            'subjects': [
                ('Cyber Security',      'Theory'),
                ('Project Phase 1',     'Lab'),
                ('Web Tech Lab',        'Lab'),
            ],
            'students': student_list,
        },
        {
            'label': '8th Sem CSE(ICB)',
            'prefix': '8S',
            'usn_prefix': '1AB18CS',
            'start_usn': 1,
            'subjects': [
                ('DevOps',              'Theory'),
                ('Project Lab',         'Lab'),
                ('Seminar',             'Theory'),
            ],
            'students': student_list,
        },
    ]

    any_changes = False

    for sem_idx, sem in enumerate(SEMESTERS):
        semester_label = sem['label']

        # ── Subjects for this semester ───────────────────────────────
        for (subj_name, subj_type) in sem['subjects']:
            existing = Subject.query.filter_by(name=subj_name).first()
            if not existing:
                new_subj = Subject(name=subj_name, subject_type=subj_type, semester=semester_label)
                db.session.add(new_subj)
                db.session.flush()
                db.session.add(Class(subject_id=new_subj.id, total_classes=0))
                any_changes = True
            else:
                # Patch semester/subject_type safely
                if existing.subject_type != subj_type or existing.semester != semester_label:
                    existing.subject_type = subj_type
                    existing.semester = semester_label
                    any_changes = True

        # ── Students for this semester ───────────────────────────────
        existing_usns = {s.usn for s in Student.query.all()}
        usn_counter = sem['start_usn']

        student_names = []
        for i in range(30):
            k = sem_idx * 30 + i
            first = FIRST_NAMES[k // 10]
            last = SURNAMES[k % 10]
            student_names.append(f"{first} {last}")

        for i, student_name in enumerate(student_names):
            usn = f"{sem['usn_prefix']}{str(usn_counter + i).zfill(3)}"
            
            # Use unique email logic based on USN to avoid collisions across resets
            safe_email_name = student_name.lower().replace(' ', '.')
            email = f"{sem['prefix'].lower()}.{safe_email_name}@college.edu"

            if usn in existing_usns:
                # Patch semester/section
                stud = Student.query.filter_by(usn=usn).first()
                if stud and (stud.semester != semester_label or stud.section != 'ICB'):
                    stud.semester = semester_label
                    stud.section = 'ICB'
                    any_changes = True
                continue

            # Ensure unique email across the DB
            suffix = 0
            base_email = email
            while User.query.filter_by(email=email).first():
                suffix += 1
                email = base_email.replace('@', f'{suffix}@')

            u = User(name=student_name, email=email, role='student')
            u.set_password('student123')
            db.session.add(u)
            db.session.flush()

            db.session.add(Student(user_id=u.id, usn=usn, semester=semester_label, section='ICB'))
            any_changes = True

    if any_changes:
        db.session.commit()
        print('[OK] Academic structure seeded (6 semesters, students & subjects).')
    else:
        print('[INFO] Academic structure already present, patching metadata only.')


def _seed_teacher_schedules():
    """Seed schedule slots for each weekday for demo purposes."""
    from models import User, Subject, TeacherSchedule

    # Define the schedule templates
    schedule_data = [
        # Monday
        ('Monday', 'teacher1@school.com', 'Physics', '08:45 AM', '09:45 AM', 'Room A-101', '1st Sem CSE(ICB)'),
        ('Monday', 'teacher2@school.com', 'C Programming', '09:45 AM', '10:45 AM', 'Room A-102', '1st Sem CSE(ICB)'),
        ('Monday', 'teacher3@school.com', 'Basic Electronics', '01:45 PM', '02:45 PM', 'Lab 1', '1st Sem CSE(ICB)'),
        # Tuesday
        ('Tuesday', 'teacher1@school.com', 'Chemistry', '08:45 AM', '09:45 AM', 'Room A-201', '2nd Sem CSE(ICB)'),
        ('Tuesday', 'teacher2@school.com', 'Data Structures', '09:45 AM', '10:45 AM', 'Room A-202', '2nd Sem CSE(ICB)'),
        ('Tuesday', 'teacher3@school.com', 'Python Lab', '01:45 PM', '02:45 PM', 'Lab 2', '2nd Sem CSE(ICB)'),
        # Wednesday
        ('Wednesday', 'teacher1@school.com', 'DBMS', '08:45 AM', '09:45 AM', 'Room A-301', '4th Sem CSE(ICB)'),
        ('Wednesday', 'teacher2@school.com', 'Java Lab', '09:45 AM', '10:45 AM', 'Lab 3', '4th Sem CSE(ICB)'),
        ('Wednesday', 'teacher3@school.com', 'Operating Systems', '01:45 PM', '02:45 PM', 'Room A-302', '4th Sem CSE(ICB)'),
        # Thursday
        ('Thursday', 'teacher1@school.com', 'Computer Networks', '08:45 AM', '09:45 AM', 'Room A-401', '5th Sem CSE(ICB)'),
        ('Thursday', 'teacher2@school.com', 'Microcontrollers', '09:45 AM', '10:45 AM', 'Lab 4', '5th Sem CSE(ICB)'),
        ('Thursday', 'teacher3@school.com', 'Machine Learning', '01:45 PM', '02:45 PM', 'Room A-402', '5th Sem CSE(ICB)'),
        # Friday
        ('Friday', 'teacher1@school.com', 'Cloud Computing', '08:45 AM', '09:45 AM', 'Room A-501', '6th Sem CSE(ICB)'),
        ('Friday', 'teacher2@school.com', 'CN Lab', '09:45 AM', '10:45 AM', 'Lab 5', '6th Sem CSE(ICB)'),
        ('Friday', 'teacher3@school.com', 'Artificial Intelligence', '01:45 PM', '02:45 PM', 'Room A-502', '6th Sem CSE(ICB)'),
        # Saturday
        ('Saturday', 'teacher1@school.com', 'Cyber Security', '09:00 AM', '10:00 AM', 'Room A-601', '7th Sem CSE(ICB)'),
        ('Saturday', 'teacher2@school.com', 'Project Phase 1', '10:00 AM', '11:00 AM', 'Lab 6', '7th Sem CSE(ICB)'),
        # Sunday
        ('Sunday', 'teacher3@school.com', 'DevOps', '10:00 AM', '11:00 AM', 'Room A-701', '8th Sem CSE(ICB)')
    ]

    any_changes = False
    for day, t_email, subj_name, start, end, room, class_name in schedule_data:
        teacher_user = User.query.filter_by(email=t_email).first()
        subj = Subject.query.filter_by(name=subj_name).first()
        if teacher_user and subj:
            existing = TeacherSchedule.query.filter_by(
                teacher_id=teacher_user.id,
                subject_id=subj.id,
                day_of_week=day,
                start_time=start
            ).first()
            if not existing:
                slot = TeacherSchedule(
                    teacher_id=teacher_user.id,
                    subject_id=subj.id,
                    class_name=class_name,
                    day_of_week=day,
                    start_time=start,
                    end_time=end,
                    room=room
                )
                db.session.add(slot)
                any_changes = True

    if any_changes:
        db.session.commit()
        print('[OK] Teacher schedules seeded.')
    else:
        print('[INFO] Teacher schedules already seeded.')


# ── Local dev entry point ────────────────────────────────────────
if __name__ == '__main__':
    app = create_app()
    port = int(os.environ.get('PORT', 5000))
    print(f'[*] Attendance System running at http://127.0.0.1:{port}')
    app.run(debug=False, use_reloader=False, host='0.0.0.0', port=port)
