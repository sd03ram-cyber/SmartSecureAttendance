"""
Attendance Routes
Handles marking and retrieving attendance records.
"""

from flask import Blueprint, request, jsonify, g, current_app
from models import db, Student, Teacher, Attendance, Subject, Class
from routes.auth import token_required, require_role
from datetime import date, datetime
import os
import uuid
import sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import email_service
from werkzeug.utils import secure_filename

attendance_bp = Blueprint('attendance', __name__)

# Valid status values
VALID_STATUSES = ('present', 'absent')


# ═════════════════════════════════════════════════════════════════
# POST /mark-attendance  (protected — teacher only)
# ═════════════════════════════════════════════════════════════════

@attendance_bp.route('/mark-attendance', methods=['POST'])
@token_required
@require_role('teacher')
def mark_attendance():
    """
    Mark attendance for a list of students in a subject on a given date.
    Only teachers can access this endpoint.

    Request JSON:
        {
            "subject_id": 1,
            "date": "2026-04-25",
            "students": [
                {"student_id": 1, "status": "present"},
                {"student_id": 2, "status": "absent"},
                {"student_id": 3, "status": "present"}
            ]
        }

    Response JSON (201):
        {
            "message": "Attendance marked successfully",
            "subject": "Mathematics",
            "date": "2026-04-25",
            "total_classes": 5,
            "summary": {"present": 2, "absent": 1, "total": 3},
            "records": [...]
        }

    Errors:
        400 - Missing/invalid fields
        401 - Not authenticated
        403 - Not a teacher
        404 - Subject or student not found
        409 - Attendance already marked for this subject+date
    """
    user = g.current_user

    data = request.get_json()
    if not data:
        return jsonify({'error': 'Request body must be JSON'}), 400

    # ── Step 2: Validate required fields ──────────────────────────
    subject_id = data.get('subject_id')
    date_str = data.get('date')
    students_list = data.get('students')

    if subject_id is None:
        return jsonify({'error': 'Missing field: subject_id'}), 400
    if date_str is None:
        return jsonify({'error': 'Missing field: date'}), 400
    if not students_list or not isinstance(students_list, list):
        return jsonify({'error': 'Missing or invalid field: students (must be a non-empty list)'}), 400

    # ── Step 3: Parse and validate the date ───────────────────────
    try:
        attendance_date = datetime.strptime(date_str, '%Y-%m-%d').date()
    except (ValueError, TypeError):
        return jsonify({'error': 'Invalid date format. Use YYYY-MM-DD'}), 400

    # Don't allow marking attendance for future dates
    if attendance_date > date.today():
        return jsonify({'error': 'Cannot mark attendance for a future date'}), 400

    # ── Step 4: Verify subject exists ─────────────────────────────
    subject = Subject.query.get(subject_id)
    if not subject:
        return jsonify({'error': f'Subject with id {subject_id} not found'}), 404

    # ── Step 5: Check for duplicate — has attendance already been
    #            marked for this subject on this date? ─────────────
    existing_records = Attendance.query.filter_by(
        subject_id=subject_id,
        date=attendance_date
    ).first()

    is_update = existing_records is not None  # True if we are updating, not creating

    # ── Step 6: Validate each student entry ───────────────────────
    errors = []
    validated_entries = []

    for i, entry in enumerate(students_list):
        # Check student_id is present
        sid = entry.get('student_id')
        if sid is None:
            errors.append(f'Entry {i + 1}: missing student_id')
            continue

        # Check status is valid
        status = entry.get('status', '').strip().lower()
        if status not in VALID_STATUSES:
            errors.append(f'Entry {i + 1} (student_id={sid}): status must be "present" or "absent"')
            continue

        # Verify student exists in the database
        student = Student.query.get(sid)
        if not student:
            errors.append(f'Entry {i + 1}: student_id={sid} not found')
            continue

        validated_entries.append({
            'student_id': sid,
            'status': status,
            'proof_file': entry.get('proof_file', None)
        })

    # If there were validation errors, return them all at once
    if errors:
        return jsonify({
            'error': 'Validation failed for some entries',
            'details': errors
        }), 400

    if len(validated_entries) == 0:
        return jsonify({'error': 'No valid student entries to process'}), 400

    # ── Step 7: Save attendance records ───────────────────────────
    saved_records = []
    present_count = 0
    absent_count = 0

    for entry in validated_entries:
        # Check if this specific student already has a record for this date+subject
        existing = Attendance.query.filter_by(
            student_id=entry['student_id'],
            subject_id=subject_id,
            date=attendance_date
        ).first()

        if existing:
            # Update the existing record (prevents duplicates)
            existing.status = entry['status']
            if entry['proof_file']:
                existing.proof_file = entry['proof_file']
            saved_records.append(existing)
        else:
            # Create a new attendance record
            record = Attendance(
                student_id=entry['student_id'],
                subject_id=subject_id,
                date=attendance_date,
                status=entry['status'],
                proof_file=entry['proof_file']
            )
            db.session.add(record)
            saved_records.append(record)

        # Count present/absent
        if entry['status'] == 'present':
            present_count += 1
        else:
            absent_count += 1

    # ── Step 8: Update total classes (only for new dates) ─────────
    class_entry = Class.query.filter_by(subject_id=subject_id).first()

    if not is_update:
        # This is a fresh date — increment total classes
        if class_entry:
            class_entry.total_classes += 1
        else:
            class_entry = Class(subject_id=subject_id, total_classes=1)
            db.session.add(class_entry)

    # ── Step 9: Commit everything to the database ─────────────────
    db.session.commit()

    # ── Step 10: Build response ───────────────────────────────────
    return jsonify({
        'message': 'Attendance updated successfully' if is_update else 'Attendance marked successfully',
        'subject': subject.name,
        'date': attendance_date.isoformat(),
        'total_classes': class_entry.total_classes if class_entry else 1,
        'summary': {
            'present': present_count,
            'absent': absent_count,
            'total': len(saved_records)
        },
        'records': [r.to_dict() for r in saved_records]
    }), 201


# ═════════════════════════════════════════════════════════════════
# Legacy endpoint — kept for backward compatibility with frontend
# ═════════════════════════════════════════════════════════════════

@attendance_bp.route('/mark', methods=['POST'])
@token_required
@require_role('teacher')
def mark_attendance_legacy():
    """
    Legacy endpoint: POST /api/attendance/mark
    Accepts the old format and internally calls the same logic.
    """
    user = g.current_user

    data = request.get_json()
    if not data:
        return jsonify({'error': 'Request body must be JSON'}), 400

    # Map old field names → new field names
    new_data = {
        'subject_id': data.get('subject_id'),
        'date': data.get('date', date.today().isoformat()),
        'students': data.get('records', [])  # old format used "records"
    }

    # Inject the remapped data back into the request context
    # and reuse the same validation logic
    return _process_mark_attendance(user, new_data)


def _process_mark_attendance(user, data):
    """Shared logic used by both /mark-attendance and /mark endpoints."""
    subject_id = data.get('subject_id')
    date_str = data.get('date')
    students_list = data.get('students')

    if subject_id is None:
        return jsonify({'error': 'Missing field: subject_id'}), 400
    if not students_list or not isinstance(students_list, list):
        return jsonify({'error': 'Missing or invalid field: students'}), 400

    # Parse date
    try:
        attendance_date = datetime.strptime(date_str, '%Y-%m-%d').date() if date_str else date.today()
    except (ValueError, TypeError):
        return jsonify({'error': 'Invalid date format. Use YYYY-MM-DD'}), 400

    if attendance_date > date.today():
        return jsonify({'error': 'Cannot mark attendance for a future date'}), 400

    subject = Subject.query.get(subject_id)
    if not subject:
        return jsonify({'error': f'Subject with id {subject_id} not found'}), 404

    # Check if this is an update (records exist for this date+subject)
    is_update = Attendance.query.filter_by(subject_id=subject_id, date=attendance_date).first() is not None

    saved_records = []
    present_count = 0
    absent_count = 0

    for entry in students_list:
        sid = entry.get('student_id')
        status = entry.get('status', 'absent').strip().lower()

        if sid is None or status not in VALID_STATUSES:
            continue

        student = Student.query.get(sid)
        if not student:
            continue

        existing = Attendance.query.filter_by(
            student_id=sid, subject_id=subject_id, date=attendance_date
        ).first()

        if existing:
            if existing.status != status:
                # Attendance change detected
                days_diff = (date.today() - attendance_date).days
                if days_diff > 7 and user.role != 'admin':
                    return jsonify({'error': f'Attendance for {attendance_date} is frozen. Edits older than 7 days must be requested through HOD.'}), 403
                
                if user.role == 'admin':
                    # HOD/Admin edits directly; write to audit log
                    from models import AttendanceAuditLog
                    audit = AttendanceAuditLog(
                        teacher_id=user.id,
                        student_usn=sid,
                        subject_id=subject_id,
                        old_status=existing.status,
                        new_status=status
                    )
                    db.session.add(audit)
                    existing.status = status
                    if entry.get('proof_file'):
                        existing.proof_file = entry['proof_file']
                    saved_records.append(existing)
                else:
                    # Teacher edit: create request for HOD approval; do not update status directly
                    from models import AttendanceChangeRequest
                    req = AttendanceChangeRequest(
                        attendance_id=existing.id,
                        requested_by=user.id,
                        student_usn=sid,
                        subject_id=subject_id,
                        date=attendance_date,
                        old_status=existing.status,
                        new_status=status,
                        status='pending',
                        reason='Teacher attendance edit request'
                    )
                    db.session.add(req)
            else:
                if entry.get('proof_file'):
                    existing.proof_file = entry['proof_file']
                saved_records.append(existing)
        else:
            # Initial marking: no approval needed
            record = Attendance(
                student_id=sid, subject_id=subject_id,
                date=attendance_date, status=status,
                proof_file=entry.get('proof_file')
            )
            db.session.add(record)
            saved_records.append(record)

        if status == 'present':
            present_count += 1
        else:
            absent_count += 1

    # Update total classes only for new dates
    if not is_update:
        class_entry = Class.query.filter_by(subject_id=subject_id).first()
        if class_entry:
            class_entry.total_classes += 1
        else:
            db.session.add(Class(subject_id=subject_id, total_classes=1))

    db.session.commit()

    return jsonify({
        'message': 'Attendance marked successfully',
        'records': [r.to_dict() for r in saved_records]
    }), 201


# ═════════════════════════════════════════════════════════════════
# GET /subject/<id>  — View attendance by subject
# ═════════════════════════════════════════════════════════════════

@attendance_bp.route('/subject/<int:subject_id>', methods=['GET'])
def get_attendance_by_subject(subject_id):
    """Get all attendance records for a subject, optionally filtered by date."""
    subject = Subject.query.get(subject_id)
    if not subject:
        return jsonify({'error': 'Subject not found'}), 404

    query = Attendance.query.filter_by(subject_id=subject_id)

    # Optional date range filter
    start_date_str = request.args.get('start_date')
    end_date_str = request.args.get('end_date')

    if start_date_str:
        try:
            start_date = datetime.strptime(start_date_str, '%Y-%m-%d').date()
            query = query.filter(Attendance.date >= start_date)
        except ValueError:
            pass

    if end_date_str:
        try:
            end_date = datetime.strptime(end_date_str, '%Y-%m-%d').date()
            query = query.filter(Attendance.date <= end_date)
        except ValueError:
            pass

    # Legacy support if just "date" is passed
    date_str = request.args.get('date')
    if date_str and not start_date_str and not end_date_str:
        try:
            filter_date = datetime.strptime(date_str, '%Y-%m-%d').date()
            query = query.filter_by(date=filter_date)
        except ValueError:
            pass

    records = query.order_by(Attendance.date.desc()).all()

    return jsonify({
        'subject': subject.to_dict(),
        'attendance': [r.to_dict() for r in records]
    }), 200


# ═════════════════════════════════════════════════════════════════
# GET /today  — View today's attendance
# ═════════════════════════════════════════════════════════════════

@attendance_bp.route('/today', methods=['GET'])
def get_today_attendance():
    """Get all attendance records for today."""
    today = date.today()
    records = Attendance.query.filter_by(date=today).all()
    return jsonify({
        'date': today.isoformat(),
        'records': [r.to_dict() for r in records]
    }), 200


# ═════════════════════════════════════════════════════════════════
# GET /attendance-percentage/<student_id>/<subject_id>
# ═════════════════════════════════════════════════════════════════

@attendance_bp.route('/attendance-percentage/<string:student_id>/<int:subject_id>', methods=['GET'])
def get_attendance_percentage(student_id, subject_id):
    """
    Calculate the attendance percentage for a specific student in a specific subject.
    Returns a warning if the percentage is below 80%.
    """
    student = Student.query.get(student_id)
    if not student:
        return jsonify({'error': 'Student not found'}), 404

    subject = Subject.query.get(subject_id)
    if not subject:
        return jsonify({'error': 'Subject not found'}), 404

    # Get total classes conducted for this subject
    class_entry = Class.query.filter_by(subject_id=subject_id).first()
    total_classes = class_entry.total_classes if class_entry else 0

    # Get total classes attended by the student for this subject
    # Count genuinely present + approved absences as effective present
    attended_direct = Attendance.query.filter_by(
        student_id=student_id,
        subject_id=subject_id,
        status='present'
    ).count()
    attended_approved = Attendance.query.filter_by(
        student_id=student_id,
        subject_id=subject_id,
        status='absent',
        proof_status='approved'
    ).count()
    attended_classes = attended_direct + attended_approved

    # Calculate percentage
    if total_classes == 0:
        percentage = 0.0
    else:
        percentage = round((attended_classes / total_classes) * 100, 2)

    response = {
        'student_id': student_id,
        'subject_id': subject_id,
        'total_classes': total_classes,
        'attended_classes': attended_classes,
        'percentage': percentage
    }

    if percentage < 80.0:
        response['warning'] = 'Attendance is below 80%'

    return jsonify(response), 200


# ═════════════════════════════════════════════════════════════════
# GET /absent-days/<student_id>/<subject_id>
# ═════════════════════════════════════════════════════════════════

@attendance_bp.route('/absent-days/<string:student_id>/<int:subject_id>', methods=['GET'])
def get_absent_days(student_id, subject_id):
    """
    Get a list of dates where a student was absent for a specific subject.
    Dates are sorted from most recent to oldest.
    Both teachers and students can access this.
    """
    student = Student.query.get(student_id)
    if not student:
        return jsonify({'error': 'Student not found'}), 404

    subject = Subject.query.get(subject_id)
    if not subject:
        return jsonify({'error': 'Subject not found'}), 404

    # Query for absent records, sorted by date descending (most recent first)
    absent_records = Attendance.query.filter_by(
        student_id=student_id,
        subject_id=subject_id,
        status='absent'
    ).order_by(Attendance.date.desc()).all()

    # Extract just the dates
    absent_dates = [record.date.isoformat() for record in absent_records]

    return jsonify({
        'student_id': student_id,
        'subject_id': subject_id,
        'absent_count': len(absent_dates),
        'absent_dates': absent_dates
    }), 200


# ═════════════════════════════════════════════════════════════════
# POST /upload-proof (Student only)
# ═════════════════════════════════════════════════════════════════

ALLOWED_EXTENSIONS = {'png', 'jpg', 'jpeg', 'pdf'}

def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS

@attendance_bp.route('/upload-proof', methods=['POST'])
@token_required
@require_role('student')
def upload_proof():
    """
    Upload a medical certificate or proof for an absent day.
    """
    user = g.current_user

    if 'file' not in request.files:
        return jsonify({'error': 'No file part in the request'}), 400
        
    file = request.files.get('file')
    if not file or file.filename == '':
        return jsonify({'error': 'No file uploaded'}), 400

    subject_id = request.form.get('subject_id')
    date_str = request.form.get('date')

    if not subject_id or not date_str:
        return jsonify({'error': 'Missing subject_id or date in form data'}), 400

    try:
        attendance_date = datetime.strptime(date_str, '%Y-%m-%d').date()
    except ValueError:
        return jsonify({'error': 'Invalid date format'}), 400

    if not allowed_file(file.filename):
        return jsonify({'error': 'Only JPG, PNG images or PDF files are allowed'}), 400
        
    # File size validation (Max 10MB)
    file_content = file.read()
    file_size = len(file_content)
    file.seek(0) # Reset file pointer after reading

    if file_size > 10 * 1024 * 1024:
        return jsonify({'error': 'File size must be less than 10MB'}), 400

    student = user.student_profile
    
    # Check if attendance record exists
    record = Attendance.query.filter_by(
        student_id=student.id,
        subject_id=subject_id,
        date=attendance_date
    ).first()

    if not record:
        # If no record exists, create one as absent by default
        record = Attendance(
            student_id=student.id,
            subject_id=subject_id,
            date=attendance_date,
            status='absent'
        )
        db.session.add(record)

    # Prevent overwriting an already approved "present" attendance
    if record.status == 'present':
        return jsonify({'error': 'Cannot upload proof for a day you are marked present'}), 400

    secure_name = secure_filename(file.filename)
    unique_name = str(uuid.uuid4()) + "_" + secure_name
    
    filepath = os.path.join(current_app.config['UPLOAD_FOLDER'], unique_name)
    file.save(filepath)
    os.chmod(filepath, 0o644)  # Secure read permissions for static serving

    record.proof_file = f"/uploads/{unique_name}"
    record.proof_status = 'pending'
    record.proof_uploaded_at = datetime.utcnow()
    db.session.commit()

    return jsonify({
        'message': 'Proof uploaded successfully',
        'proof_file': record.proof_file,
        'proof_status': record.proof_status
    }), 200


# ═════════════════════════════════════════════════════════════════
# POST /update-attendance (Teacher only)
# ═════════════════════════════════════════════════════════════════

VALID_ACTIONS = ('approved', 'rejected')

@attendance_bp.route('/update-attendance', methods=['POST'])
@token_required
@require_role('teacher')
def update_attendance():
    """
    Teacher can approve or reject a student's proof.

    Request JSON:
        {"attendance_id": 1, "action": "approved"}
        or
        {"attendance_id": 1, "action": "rejected"}

    On "approved":
        - status → "present"
        - proof_status → "approved"

    On "rejected":
        - status stays "absent"
        - proof_status → "rejected"
    """

    data = request.get_json()
    attendance_id = data.get('attendance_id')
    action = data.get('action', '').strip().lower()

    if not attendance_id:
        return jsonify({'error': 'Missing attendance_id'}), 400

    if action not in VALID_ACTIONS:
        return jsonify({'error': 'Invalid action. Must be "approved" or "rejected"'}), 400

    record = Attendance.query.get(attendance_id)
    if not record:
        return jsonify({'error': 'Attendance record not found'}), 404

    if action == 'approved':
        record.status = 'present'
        record.proof_status = 'approved'
        record.approved_at = datetime.utcnow()
        record.approved_by = g.current_user.id
        record.student_notif_seen = False
        # Clear rejection fields just in case it was rejected before
        record.rejection_comment = None
        record.rejected_by = None
        record.rejected_at = None
        message = 'Proof approved — record marked as present'
    else:
        reason = data.get('reason', '').strip()
        if not reason:
            return jsonify({'error': 'Reason for rejection is required'}), 400
            
        record.status = 'absent'
        record.proof_status = 'rejected'
        record.rejection_comment = reason
        record.rejected_by = g.current_user.id
        record.rejected_at = datetime.utcnow()
        record.student_notif_seen = False
        message = 'Proof rejected — attendance remains absent'

    db.session.commit()

    # ── Trigger proof decision email to student ──────────────────
    try:
        student = Student.query.get(record.student_id)
        subject = Subject.query.get(record.subject_id)
        if student and subject:
            remarks = record.rejection_comment if action == 'rejected' else None
            email_service.send_proof_decision(
                student=student,
                subject_name=subject.name,
                absence_date=record.date,
                status=action,
                remarks=remarks
            )
    except Exception as email_err:
        print(f"[Email] Non-fatal: could not send proof decision email: {email_err}")


    return jsonify({
        'message': message,
        'record': record.to_dict()
    }), 200

# ═════════════════════════════════════════════════════════════════
# GET /<int:attendance_id>  (protected — authenticated only)
# ═════════════════════════════════════════════════════════════════

@attendance_bp.route('/<int:attendance_id>', methods=['GET'])
@token_required
def get_attendance_by_id(attendance_id):
    """Get a single attendance record by ID."""
    record = Attendance.query.get_or_404(attendance_id)
    # Check permissions: Students can view their own proofs, teachers and admins can view any.
    if g.current_user.role == 'student':
        student = Student.query.filter_by(user_id=g.current_user.id).first()
        if not student or student.usn != record.student_usn:
            return jsonify({'error': 'Unauthorized'}), 403
    return jsonify(record.to_dict()), 200

# ═════════════════════════════════════════════════════════════════

# GET /global-stats  (protected — teacher/admin only)
# ═════════════════════════════════════════════════════════════════

@attendance_bp.route('/global-stats', methods=['GET'])
@token_required
def get_global_stats():
    """
    Get top-level analytics for the dashboard:
    Total Students, Present Today, Absent Today, Average Attendance, Highest %, Lowest %
    """
    user = g.current_user
    if user.role not in ['teacher', 'admin']:
        return jsonify({'error': 'Unauthorized'}), 403

    total_students = Student.query.count()
    
    today = date.today()
    present_today = Attendance.query.filter_by(date=today, status='present').count()
    absent_today = Attendance.query.filter_by(date=today, status='absent').count()
    
    # Calculate percentages per student to find average, highest, and lowest
    students = Student.query.all()
    percentages = []
    
    for student in students:
        records = Attendance.query.filter_by(student_id=student.id).all()
        if not records:
            continue
        total = len(records)
        present = sum(1 for r in records if r.status == 'present')
        percentages.append(round((present / total) * 100))
        
    avg_attendance = round(sum(percentages) / len(percentages)) if percentages else 0
    highest_attendance = max(percentages) if percentages else 0
    lowest_attendance = min(percentages) if percentages else 0

    # ── Weekly Absentees (Last 7 Days) ──────────────────────────
    from datetime import timedelta
    weekly_dates = []
    weekly_counts = []
    for i in range(6, -1, -1):
        d = today - timedelta(days=i)
        date_str = d.strftime('%d %b')
        count = Attendance.query.filter_by(date=d, status='absent').count()
        weekly_dates.append(date_str)
        weekly_counts.append(count)

    # ── Monthly Absentees (Last 6 Months) ───────────────────────
    import calendar
    monthly_labels = []
    monthly_counts = []
    current_year = today.year
    current_month = today.month
    
    for i in range(5, -1, -1):
        m = current_month - i
        y = current_year
        if m <= 0:
            m += 12
            y -= 1
        
        d_temp = date(y, m, 1)
        month_label = d_temp.strftime('%b')
        
        _, last_day = calendar.monthrange(y, m)
        start_d = date(y, m, 1)
        end_d = date(y, m, last_day)
        
        count = Attendance.query.filter(
            Attendance.date >= start_d,
            Attendance.date <= end_d,
            Attendance.status == 'absent'
        ).count()
        
        monthly_labels.append(month_label)
        monthly_counts.append(count)

    return jsonify({
        'total_students': total_students,
        'present_today': present_today,
        'absent_today': absent_today,
        'average_attendance': avg_attendance,
        'highest_attendance': highest_attendance,
        'lowest_attendance': lowest_attendance,
        'weekly_absentees': {
            'labels': weekly_dates,
            'data': weekly_counts
        },
        'monthly_absentees': {
            'labels': monthly_labels,
            'data': monthly_counts
        }
    }), 200
