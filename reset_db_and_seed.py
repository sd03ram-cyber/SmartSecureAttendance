import sys
import os

# Add backend directory to the path so we can import from it
base_dir = os.path.dirname(os.path.abspath(__file__))
backend_dir = os.path.join(base_dir, 'backend')
sys.path.append(backend_dir)

from app import create_app, _seed_academic_structure
from models import db, User, Student, Attendance, StudentNotifRead, TeacherShortageWarning, AttendanceChangeRequest, AttendanceAuditLog

app = create_app()
with app.app_context():
    print("[*] Starting database reset for students...")
    
    try:
        # Delete dependencies first
        print("  - Deleting StudentNotifRead records...")
        deleted = StudentNotifRead.query.delete()
        print(f"    Done. Deleted {deleted} records.")

        print("  - Deleting TeacherShortageWarning records...")
        deleted = TeacherShortageWarning.query.delete()
        print(f"    Done. Deleted {deleted} records.")

        print("  - Deleting AttendanceChangeRequest records...")
        deleted = AttendanceChangeRequest.query.delete()
        print(f"    Done. Deleted {deleted} records.")

        print("  - Deleting AttendanceAuditLog records...")
        deleted = AttendanceAuditLog.query.delete()
        print(f"    Done. Deleted {deleted} records.")

        print("  - Deleting Attendance records...")
        deleted = Attendance.query.delete()
        print(f"    Done. Deleted {deleted} records.")

        print("  - Deleting Student profile records...")
        deleted = Student.query.delete()
        print(f"    Done. Deleted {deleted} records.")

        print("  - Deleting Student User records...")
        deleted = User.query.filter_by(role='student').delete()
        print(f"    Done. Deleted {deleted} records.")
        
        # Commit deletion changes
        db.session.commit()
        print("[OK] Database student-related records deleted successfully.")
        
    except Exception as e:
        db.session.rollback()
        print(f"[!] Error deleting database records: {e}")
        sys.exit(1)

    print("[*] Re-seeding academic structure with new unique students...")
    try:
        # We also need to set any_changes = True, which _seed_academic_structure does automatically
        # when it creates subjects or student records.
        _seed_academic_structure()
        print("[OK] Seeding complete! Database is freshly populated with 240 unique student accounts.")
    except Exception as e:
        db.session.rollback()
        print(f"[!] Error seeding new students: {e}")
        sys.exit(1)
