"""
Attendance Management System - Database Models
Defines all SQLAlchemy ORM models for the application.

Tables: Users, Students, Teachers, Subjects, Attendance, Classes
"""

from database import db
from sqlalchemy.orm import synonym
from werkzeug.security import generate_password_hash, check_password_hash
from datetime import datetime, date


# ═══════════════════════════════════════════════════════════════════
# 1. Users Table
# ═══════════════════════════════════════════════════════════════════
class User(db.Model):
    """
    Base user table for authentication.
    Both students and teachers have a row here.
    The 'role' column decides which profile table to look at.
    """
    __tablename__ = 'users'

    id            = db.Column(db.Integer, primary_key=True)
    name          = db.Column(db.String(100), nullable=False)
    email         = db.Column(db.String(120), unique=True, nullable=False)
    password_hash = db.Column(db.String(256), nullable=False)
    role          = db.Column(db.String(20), nullable=False, default='student')  # 'student' or 'teacher'
    created_at    = db.Column(db.DateTime, default=datetime.utcnow)

    # ── Relationships to profile tables ───────────────────────────
    student_profile = db.relationship('Student', backref='user', uselist=False, cascade='all, delete-orphan')
    teacher_profile = db.relationship('Teacher', backref='user', uselist=False, cascade='all, delete-orphan')

    # ── Password helpers ──────────────────────────────────────────
    def set_password(self, password):
        """Hash and store the password."""
        self.password_hash = generate_password_hash(password)

    def check_password(self, password):
        """Verify the password against the stored hash."""
        return check_password_hash(self.password_hash, password)

    def to_dict(self):
        """Convert the user object to a dictionary."""
        data = {
            'id': self.id,
            'name': self.name,
            'email': self.email,
            'role': self.role,
            'created_at': self.created_at.isoformat() if self.created_at else None
        }
        # Attach profile-specific fields
        if self.role == 'student' and self.student_profile:
            data['student_id'] = self.student_profile.usn
            data['usn'] = self.student_profile.usn
        elif self.role == 'teacher' and self.teacher_profile:
            data['teacher_id'] = self.teacher_profile.id
            data['subject'] = self.teacher_profile.subject
        return data


# ═══════════════════════════════════════════════════════════════════
# 2. Students Table
# ═══════════════════════════════════════════════════════════════════
class Student(db.Model):
    """
    Student profile linked to a User.
    Stores the University Seat Number (USN) as primary key.
    """
    __tablename__ = 'students'

    usn              = db.Column(db.String(20), primary_key=True)
    user_id          = db.Column(db.Integer, db.ForeignKey('users.id'), unique=True, nullable=False)
    mobile_no        = db.Column(db.String(15), nullable=True)
    parent_mobile_no = db.Column(db.String(15), nullable=True)
    parent_email     = db.Column(db.String(120), nullable=True)
    mentor_email     = db.Column(db.String(120), nullable=True)
    semester         = db.Column(db.String(20), nullable=True, default='')
    section          = db.Column(db.String(20), nullable=True, default='')

    # ── Relationships ─────────────────────────────────────────────
    attendances = db.relationship('Attendance', backref='student', lazy='dynamic', cascade='all, delete-orphan')

    @property
    def id(self):
        return self.usn

    def to_dict(self):
        return {
            'id': self.usn, # For frontend compatibility where ID was expected
            'usn': self.usn,
            'user_id': self.user_id,
            'name': self.user.name if self.user else None,
            'email': self.user.email if self.user else None,
            'mobile_no': self.mobile_no,
            'parent_mobile_no': self.parent_mobile_no,
            'parent_email': self.parent_email,
            'mentor_email': self.mentor_email,
            'semester': self.semester,
            'section': self.section
        }


# ═══════════════════════════════════════════════════════════════════
# 3. Teachers Table
# ═══════════════════════════════════════════════════════════════════
class Teacher(db.Model):
    """
    Teacher profile linked to a User.
    Stores the subject the teacher handles.
    """
    __tablename__ = 'teachers'

    id      = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id'), unique=True, nullable=False)
    subject = db.Column(db.String(100), nullable=False)

    def to_dict(self):
        return {
            'id': self.id,
            'user_id': self.user_id,
            'subject': self.subject,
            'name': self.user.name if self.user else None,
            'email': self.user.email if self.user else None
        }


# ═══════════════════════════════════════════════════════════════════
# 4. Subjects Table
# ═══════════════════════════════════════════════════════════════════
class Subject(db.Model):
    """Represents a course / subject."""
    __tablename__ = 'subjects'

    id   = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), unique=True, nullable=False)
    subject_type = db.Column(db.String(20), nullable=True, default='Theory')
    semester = db.Column(db.String(20), nullable=True, default='')

    # ── Relationships ─────────────────────────────────────────────
    attendances = db.relationship('Attendance', backref='subject', lazy='dynamic')
    classes     = db.relationship('Class', backref='subject', uselist=False, cascade='all, delete-orphan')

    def to_dict(self):
        return {
            'id': self.id,
            'name': self.name,
            'subject_type': self.subject_type,
            'semester': self.semester,
            'total_classes': self.classes.total_classes if self.classes else 0
        }


# ═══════════════════════════════════════════════════════════════════
# 5. Attendance Table
# ═══════════════════════════════════════════════════════════════════
class Attendance(db.Model):
    """
    Records attendance for a student in a subject on a given date.
    Optionally stores a file path for proof (e.g. uploaded image).
    """
    __tablename__ = 'attendance'

    id           = db.Column(db.Integer, primary_key=True)
    student_usn  = db.Column(db.String(20), db.ForeignKey('students.usn', ondelete='CASCADE'), nullable=False)
    student_id   = synonym('student_usn')
    subject_id   = db.Column(db.Integer, db.ForeignKey('subjects.id'), nullable=False)
    date         = db.Column(db.Date, nullable=False, default=date.today)
    status       = db.Column(db.String(10), nullable=False, default='absent')  # 'present' or 'absent'
    proof_file   = db.Column(db.String(255), nullable=True)  # Optional file path for proof
    proof_status = db.Column(db.String(10), nullable=True)   # 'pending', 'approved', or 'rejected'
    student_notif_seen = db.Column(db.Boolean, default=False)
    created_at   = db.Column(db.DateTime, default=datetime.utcnow)
    
    # Rejection Details
    rejection_comment = db.Column(db.String(500), nullable=True)
    rejected_by       = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=True)
    rejected_at       = db.Column(db.DateTime, nullable=True)

    # Proof Tracking
    proof_uploaded_at = db.Column(db.DateTime, nullable=True)
    approved_by       = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=True)
    approved_at       = db.Column(db.DateTime, nullable=True)

    def to_dict(self):
        # Default proof_status to 'pending' when a file exists but status was never set
        effective_proof_status = self.proof_status
        if self.proof_file and not effective_proof_status:
            effective_proof_status = 'pending'

        # Fetch the latest correction request status
        from models import AttendanceChangeRequest
        latest_req = AttendanceChangeRequest.query.filter_by(attendance_id=self.id).order_by(AttendanceChangeRequest.created_at.desc()).first()
        correction_status = latest_req.status if latest_req else None

        return {
            'id': self.id,
            'student_id': self.student_usn,
            'student_name': self.student.user.name if self.student and self.student.user else None,
            'student_usn': self.student_usn,
            'subject_id': self.subject_id,
            'subject_name': self.subject.name if self.subject else None,
            'date': self.date.isoformat() if self.date else None,
            'status': self.status,
            'proof_file': self.proof_file,
            'proof_status': effective_proof_status,
            'proof_uploaded_at': self.proof_uploaded_at.isoformat() if self.proof_uploaded_at else None,
            'approved_at': self.approved_at.isoformat() if self.approved_at else None,
            'approved_by': self.approved_by,
            'rejection_comment': self.rejection_comment,
            'rejected_at': self.rejected_at.isoformat() if self.rejected_at else None,
            'rejected_by': self.rejected_by,
            'created_at': self.created_at.isoformat() if self.created_at else None,
            'correction_status': correction_status
        }


# ═══════════════════════════════════════════════════════════════════
# 6. Classes Table
# ═══════════════════════════════════════════════════════════════════
class Class(db.Model):
    """Tracks total number of classes conducted per subject."""
    __tablename__ = 'classes'

    id            = db.Column(db.Integer, primary_key=True)
    subject_id    = db.Column(db.Integer, db.ForeignKey('subjects.id'), unique=True, nullable=False)
    total_classes = db.Column(db.Integer, nullable=False, default=0)

    def to_dict(self):
        return {
            'id': self.id,
            'subject_id': self.subject_id,
            'subject_name': self.subject.name if self.subject else None,
            'total_classes': self.total_classes
        }


# ═══════════════════════════════════════════════════════════════════
# 7. Teacher Shortage Warnings
# ═══════════════════════════════════════════════════════════════════
class TeacherShortageWarning(db.Model):
    """Tracks which teachers have seen which student's attendance shortage warning."""
    __tablename__ = 'teacher_shortage_warnings'

    id = db.Column(db.Integer, primary_key=True)
    teacher_id = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    student_usn = db.Column(db.String(20), db.ForeignKey('students.usn', ondelete='CASCADE'), nullable=False)
    student_id = synonym('student_usn')
    is_viewed = db.Column(db.Boolean, default=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    last_viewed_at = db.Column(db.DateTime, nullable=True)


# ═══════════════════════════════════════════════════════════════════
# 8. Teacher Notification Read Receipts (proof / approved / rejected)
# ═══════════════════════════════════════════════════════════════════
class TeacherNotifRead(db.Model):
    """Tracks which proof-type notifications a teacher has marked as read."""
    __tablename__ = 'teacher_notif_reads'

    id = db.Column(db.Integer, primary_key=True)
    teacher_id   = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    # The attendance record this notification references
    attendance_id = db.Column(db.Integer, db.ForeignKey('attendance.id'), nullable=False)
    notif_type   = db.Column(db.String(20), nullable=False)  # 'proof' | 'approved' | 'rejected'
    read_at      = db.Column(db.DateTime, default=datetime.utcnow)

    __table_args__ = (
        db.UniqueConstraint('teacher_id', 'attendance_id', 'notif_type', name='uq_teacher_notif_read'),
    )


# ═══════════════════════════════════════════════════════════════════
# 8b. Student Academic Notification Read Receipts
# ═══════════════════════════════════════════════════════════════════
class StudentNotifRead(db.Model):
    """Tracks which resource/assignment notifications a student has marked as read."""
    __tablename__ = 'student_notif_reads'

    id         = db.Column(db.Integer, primary_key=True)
    student_id = db.Column(db.String(20), db.ForeignKey('students.usn', ondelete='CASCADE'), nullable=False)
    notif_type = db.Column(db.String(20), nullable=False)  # 'resource'
    ref_id     = db.Column(db.Integer, nullable=False)
    read_at    = db.Column(db.DateTime, default=datetime.utcnow)

    __table_args__ = (
        db.UniqueConstraint('student_id', 'notif_type', 'ref_id', name='uq_student_notif_read'),
    )

    def to_dict(self):
        return {
            'id': self.id,
            'student_id': self.student_id,
            'notif_type': self.notif_type,
            'ref_id': self.ref_id,
            'read_at': self.read_at.isoformat() if self.read_at else None
        }


# ═══════════════════════════════════════════════════════════════════
# 9. Teacher Allocations Mapping Table
# ═══════════════════════════════════════════════════════════════════
class TeacherAllocation(db.Model):
    """Represents a mapping of subjects and labs to classes/semesters for teachers."""
    __tablename__ = 'teacher_allocations'

    id         = db.Column(db.Integer, primary_key=True)
    teacher_id = db.Column(db.Integer, db.ForeignKey('teachers.id', ondelete='CASCADE'), nullable=False)
    subject_id = db.Column(db.Integer, db.ForeignKey('subjects.id', ondelete='CASCADE'), nullable=False)
    class_name = db.Column(db.String(100), nullable=False) # Represents the semester/class name (e.g. '4th Sem CSE(ICB)')

    teacher = db.relationship('Teacher', backref=db.backref('allocations', lazy=True, cascade='all, delete-orphan'))
    subject = db.relationship('Subject', backref=db.backref('allocations', lazy=True))

    def to_dict(self):
        return {
            'id': self.id,
            'teacher_id': self.teacher_id,
            'subject_id': self.subject_id,
            'subject_name': self.subject.name if self.subject else None,
            'subject_type': self.subject.subject_type if self.subject else None,
            'class_name': self.class_name
        }


# ═══════════════════════════════════════════════════════════════════
# Helper: Teacher Assignment Subject-Type Mapping
# ═══════════════════════════════════════════════════════════════════
def get_allowed_subject_types(email):
    """Return the subject types a teacher is allowed to manage based on their email."""
    if email == 'teacher1@school.com':
        return ['Theory']
    elif email == 'teacher2@school.com':
        return ['Lab']
    elif email == 'teacher3@school.com':
        return ['Lab + Theory']
    return ['Theory', 'Lab', 'Lab + Theory']


class AttendanceAuditLog(db.Model):
    __tablename__ = 'attendance_audit_logs'

    id          = db.Column(db.Integer, primary_key=True)
    teacher_id  = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    student_usn = db.Column(db.String(20), db.ForeignKey('students.usn', ondelete='CASCADE'), nullable=False)
    subject_id  = db.Column(db.Integer, db.ForeignKey('subjects.id'), nullable=False)
    old_status  = db.Column(db.String(10), nullable=False)
    new_status  = db.Column(db.String(10), nullable=False)
    timestamp   = db.Column(db.DateTime, default=datetime.utcnow)

    # Relationships
    teacher = db.relationship('User', foreign_keys=[teacher_id])
    student = db.relationship('Student', foreign_keys=[student_usn])
    subject = db.relationship('Subject', foreign_keys=[subject_id])

    def to_dict(self):
        return {
            'id': self.id,
            'teacher_name': self.teacher.name if self.teacher else 'Unknown',
            'student_name': self.student.user.name if self.student and self.student.user else 'Unknown',
            'student_usn': self.student_usn,
            'subject_name': self.subject.name if self.subject else 'Unknown',
            'old_status': self.old_status,
            'new_status': self.new_status,
            'timestamp': self.timestamp.isoformat() if self.timestamp else None
        }


class AttendanceChangeRequest(db.Model):
    __tablename__ = 'attendance_change_requests'

    id            = db.Column(db.Integer, primary_key=True)
    attendance_id = db.Column(db.Integer, db.ForeignKey('attendance.id', ondelete='CASCADE'), nullable=True)
    requested_by  = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    student_usn   = db.Column(db.String(20), db.ForeignKey('students.usn', ondelete='CASCADE'), nullable=False)
    subject_id    = db.Column(db.Integer, db.ForeignKey('subjects.id'), nullable=False)
    date          = db.Column(db.Date, nullable=False)
    old_status    = db.Column(db.String(10), nullable=True)
    new_status    = db.Column(db.String(10), nullable=False)
    status          = db.Column(db.String(20), default='pending')
    reason          = db.Column(db.String(255), nullable=True)
    teacher_comment = db.Column(db.String(500), nullable=True)
    created_at      = db.Column(db.DateTime, default=datetime.utcnow)
    reviewed_by     = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=True)
    reviewed_at     = db.Column(db.DateTime, nullable=True)
    student_notif_seen = db.Column(db.Boolean, default=False)

    teacher = db.relationship('User', foreign_keys=[requested_by])
    reviewer = db.relationship('User', foreign_keys=[reviewed_by])
    student = db.relationship('Student', foreign_keys=[student_usn])
    subject = db.relationship('Subject', foreign_keys=[subject_id])
    attendance = db.relationship('Attendance', foreign_keys=[attendance_id])

    def to_dict(self):
        return {
            'id': self.id,
            'attendance_id': self.attendance_id,
            'requested_by_name': self.teacher.name if self.teacher else 'Unknown',
            'student_name': self.student.user.name if self.student and self.student.user else 'Unknown',
            'student_usn': self.student_usn,
            'semester': self.student.semester if self.student else 'Unknown',
            'subject_name': self.subject.name if self.subject else 'Unknown',
            'date': self.date.isoformat() if self.date else None,
            'old_status': self.old_status,
            'new_status': self.new_status,
            'status': self.status,
            'reason': self.reason,
            'teacher_comment': self.teacher_comment,
            'created_at': self.created_at.isoformat() if self.created_at else None,
            'reviewed_by_name': self.reviewer.name if self.reviewer else 'Unknown',
            'reviewed_at': self.reviewed_at.isoformat() if self.reviewed_at else None,
            'student_notif_seen': self.student_notif_seen,
            'proof_file': self.attendance.proof_file if self.attendance else None,
            'proof_attached': bool(self.attendance.proof_file) if self.attendance else False
        }


class PasswordOTP(db.Model):
    __tablename__ = 'password_otps'

    id         = db.Column(db.Integer, primary_key=True)
    email      = db.Column(db.String(120), nullable=False)
    otp_code   = db.Column(db.String(10), nullable=False)
    expires_at = db.Column(db.DateTime, nullable=False)
    is_used    = db.Column(db.Boolean, default=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


class SubjectResource(db.Model):
    __tablename__ = 'subject_resources'

    id            = db.Column(db.Integer, primary_key=True)
    subject_id    = db.Column(db.Integer, db.ForeignKey('subjects.id', ondelete='CASCADE'), nullable=False)
    title         = db.Column(db.String(255), nullable=False)
    resource_type = db.Column(db.String(50), nullable=False) # 'Notes' | 'PPT' | 'PYQ' | 'Lab Manual' | 'Reference'
    file_path     = db.Column(db.String(255), nullable=False)
    uploaded_at   = db.Column(db.DateTime, default=datetime.utcnow)

    subject = db.relationship('Subject', backref=db.backref('resources', lazy=True, cascade='all, delete-orphan'))

    def to_dict(self):
        return {
            'id': self.id,
            'subject_id': self.subject_id,
            'subject_name': self.subject.name if self.subject else None,
            'title': self.title,
            'resource_type': self.resource_type,
            'file_path': self.file_path,
            'uploaded_at': self.uploaded_at.isoformat() if self.uploaded_at else None
        }




# ═══════════════════════════════════════════════════════════════════
# System Settings (key-value store for configurable thresholds/email)
# ═══════════════════════════════════════════════════════════════════
class SystemSettings(db.Model):
    """
    Key-value configuration store.
    Keys: shortage_threshold, warning_threshold, mail_enabled, etc.
    """
    __tablename__ = 'system_settings'

    id         = db.Column(db.Integer, primary_key=True)
    key        = db.Column(db.String(100), unique=True, nullable=False)
    value      = db.Column(db.String(500), nullable=False)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    @staticmethod
    def get(key, default=None):
        """Fetch a setting value by key; returns default if not found."""
        row = SystemSettings.query.filter_by(key=key).first()
        return row.value if row else default

    @staticmethod
    def set(key, value):
        """Upsert a setting."""
        row = SystemSettings.query.filter_by(key=key).first()
        if row:
            row.value = str(value)
            row.updated_at = datetime.utcnow()
        else:
            row = SystemSettings(key=key, value=str(value))
            db.session.add(row)
        db.session.commit()

    def to_dict(self):
        return {'key': self.key, 'value': self.value}


# ═══════════════════════════════════════════════════════════════════
# Email Log (tracks sent emails to avoid duplicates)
# ═══════════════════════════════════════════════════════════════════
class EmailLog(db.Model):
    """Records every email attempt so we don't spam duplicates."""
    __tablename__ = 'email_logs'

    id          = db.Column(db.Integer, primary_key=True)
    to_email    = db.Column(db.String(120), nullable=False)
    subject     = db.Column(db.String(255), nullable=False)
    email_type  = db.Column(db.String(50), nullable=False)  # 'shortage'|'proof_approved'|'proof_rejected'|'monthly_report'
    reference   = db.Column(db.String(100), nullable=True)  # e.g. "{student_usn}_{subject_id}_{date}"
    status      = db.Column(db.String(20), default='sent')  # 'sent'|'failed'|'skipped'
    sent_at     = db.Column(db.DateTime, default=datetime.utcnow)

    def to_dict(self):
        return {
            'id': self.id,
            'to_email': self.to_email,
            'subject': self.subject,
            'email_type': self.email_type,
            'reference': self.reference,
            'status': self.status,
            'sent_at': self.sent_at.isoformat() if self.sent_at else None
        }

# ═══════════════════════════════════════════════════════════════════
# 10. Teacher Timetable Schedule Table
# ═══════════════════════════════════════════════════════════════════
class TeacherSchedule(db.Model):
    """Represents a scheduled class slot for a teacher and subject."""
    __tablename__ = 'teacher_schedules'

    id          = db.Column(db.Integer, primary_key=True)
    teacher_id  = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    subject_id  = db.Column(db.Integer, db.ForeignKey('subjects.id', ondelete='CASCADE'), nullable=False)
    class_name  = db.Column(db.String(100), nullable=False)
    day_of_week = db.Column(db.String(20), nullable=False)  # 'Monday', 'Tuesday', etc.
    start_time  = db.Column(db.String(20), nullable=False)   # e.g., '08:45 AM'
    end_time    = db.Column(db.String(20), nullable=False)   # e.g., '09:45 AM'
    room        = db.Column(db.String(50), nullable=True)    # e.g., 'Room A-201'

    teacher = db.relationship('User', foreign_keys=[teacher_id])
    subject = db.relationship('Subject', foreign_keys=[subject_id])

    def to_dict(self):
        return {
            'id': self.id,
            'teacher_id': self.teacher_id,
            'teacher_name': self.teacher.name if self.teacher else 'Unknown',
            'teacher_email': self.teacher.email if self.teacher else 'Unknown',
            'subject_id': self.subject_id,
            'subject_name': self.subject.name if self.subject else 'Unknown',
            'class_name': self.class_name,
            'day_of_week': self.day_of_week,
            'start_time': self.start_time,
            'end_time': self.end_time,
            'room': self.room
        }


# ═══════════════════════════════════════════════════════════════════
# Helper: Initialize / Reset Database
# ═══════════════════════════════════════════════════════════════════
def init_db(app):
    """Create all tables. Call this from app.py inside an app context."""
    with app.app_context():
        db.create_all()
        print("[OK] Database tables created successfully!")

