"""
Teacher Routes
Handles teacher-specific endpoints.
"""

from flask import Blueprint, jsonify, request, send_file, g
from models import db, Teacher, Subject, Class, Student, Attendance, TeacherShortageWarning, TeacherNotifRead, get_allowed_subject_types, TeacherAllocation, AttendanceChangeRequest, AttendanceAuditLog, SubjectResource, SystemSettings
from datetime import datetime
from routes.auth import token_required, require_role
import io
import os
from werkzeug.utils import secure_filename
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter
import openpyxl
from openpyxl.styles import Font, Border, Side, Alignment, PatternFill
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import email_service

teacher_bp = Blueprint('teachers', __name__)

def _attendance_weight(subject):
    """Return weight for attendance based on subject type.

    Lab sessions count as 3 attendance hours, all other types count as 1.
    """
    st = getattr(subject, 'subject_type', '').lower()
    return 3 if st == 'lab' else 1


@teacher_bp.route('/', methods=['GET'])
@token_required
@require_role('teacher')
def get_all_teachers():
    """Get a list of all teachers."""
    teachers = Teacher.query.all()
    return jsonify([t.to_dict() for t in teachers]), 200


@teacher_bp.route('/students', methods=['GET'])
@token_required
@require_role('teacher')
def get_students_for_teacher():
    """
    Return students in semesters/classes allocated to this teacher.
    """
    try:
        teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher:
            return jsonify([]), 200
        allocs = TeacherAllocation.query.filter_by(teacher_id=teacher.id).all()
        assigned_classes = {a.class_name for a in allocs if a.class_name}
        if not assigned_classes:
            return jsonify([]), 200
        
        students = Student.query.filter(Student.semester.in_(assigned_classes)).all()
        return jsonify([
            {
                'id':    s.id,
                'name':  s.user.name,
                'email': s.user.email,
                'usn':   s.usn,
            }
            for s in students
        ]), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@teacher_bp.route('/<int:teacher_id>', methods=['GET'])
@token_required
@require_role('teacher')
def get_teacher(teacher_id):
    """Get details of a specific teacher by teachers.id."""
    teacher = Teacher.query.get(teacher_id)
    if not teacher:
        return jsonify({'error': 'Teacher not found'}), 404
    return jsonify(teacher.to_dict()), 200


@teacher_bp.route('/subjects', methods=['GET'])
@token_required
@require_role('teacher')
def get_subjects():
    """Get a list of subjects assigned to the logged-in teacher."""
    try:
        teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher:
            return jsonify([]), 200
        allocs = TeacherAllocation.query.filter_by(teacher_id=teacher.id).all()
        subjects = [a.subject for a in allocs if a.subject]
        seen_ids = set()
        dedup_subjects = []
        for s in subjects:
            if s.id not in seen_ids:
                seen_ids.add(s.id)
                dedup_subjects.append(s)
        return jsonify([s.to_dict() for s in dedup_subjects]), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@teacher_bp.route('/classes', methods=['GET'])
@token_required
@require_role('teacher')
def get_all_classes():
    """Get total classes info for allocated subjects."""
    try:
        teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher:
            return jsonify([]), 200
        allocs = TeacherAllocation.query.filter_by(teacher_id=teacher.id).all()
        subject_ids = [a.subject_id for a in allocs]
        if not subject_ids:
            return jsonify([]), 200
        classes = Class.query.filter(Class.subject_id.in_(subject_ids)).all()
        return jsonify([c.to_dict() for c in classes]), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@teacher_bp.route('/semester-overview', methods=['GET'])
@token_required
@require_role('teacher')
def get_semester_overview():
    """
    Return students and subjects grouped by semester.
    Supports optional ?semester= filter to return a single semester's data.
    Restricted to teacher's allocations.
    """
    from sqlalchemy import text

    semester_filter = request.args.get('semester', '')

    try:
        teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher:
            return jsonify({'semesters': []}), 200
            
        allocs = TeacherAllocation.query.filter_by(teacher_id=teacher.id).all()
        allocated_semesters = {a.class_name for a in allocs if a.class_name}
        allocated_subject_ids = {a.subject_id for a in allocs if a.subject_id}
        
        if not allocated_semesters or not allocated_subject_ids:
            return jsonify({'semesters': []}), 200

        # Fetch semester metadata from students via raw SQL (safe column access)
        with db.engine.connect() as conn:
            # Get distinct semesters
            result = conn.execute(text(
                "SELECT DISTINCT semester FROM students WHERE semester != '' ORDER BY semester"
            ))
            all_semesters = [row[0] for row in result if row[0]]

        if semester_filter:
            semesters_to_show = [s for s in all_semesters if s == semester_filter and s in allocated_semesters]
        else:
            semesters_to_show = [s for s in all_semesters if s in allocated_semesters]

        # Define preferred ordering
        order_map = {'4th Sem CSE(ICB)': 0, '6th Sem CSE(ICB)': 1, '8th Sem CSE(ICB)': 2}
        semesters_to_show.sort(key=lambda x: order_map.get(x, 99))

        response = []
        for sem_label in semesters_to_show:
            # Students in this semester
            with db.engine.connect() as conn:
                result = conn.execute(
                    text("""
                        SELECT s.usn, u.name, s.usn, s.semester, s.section
                        FROM students s
                        JOIN users u ON u.id = s.user_id
                        WHERE s.semester = :sem
                        ORDER BY s.usn
                    """),
                    {'sem': sem_label}
                )
                students = [
                    {
                        'id': row[0],
                        'name': row[1],
                        'usn': row[2],
                        'semester': row[3] or '',
                        'section': row[4] or '',
                    }
                    for row in result
                ]

                # Subjects for this semester (filtered by allocated subjects)
                subjects_objs = Subject.query.filter(
                    Subject.semester == sem_label,
                    Subject.id.in_(list(allocated_subject_ids))
                ).order_by(Subject.name).all()
                subjects = [
                    {
                        'id': sub.id,
                        'name': sub.name,
                        'subject_type': sub.subject_type or 'Theory',
                        'semester': sub.semester or '',
                    }
                    for sub in subjects_objs
                ]

            response.append({
                'label': sem_label,
                'students': students,
                'subjects': subjects,
            })

        return jsonify({'semesters': response}), 200

    except Exception as e:
        return jsonify({'error': str(e)}), 500


@teacher_bp.route('/students-with-attendance', methods=['GET'])
@token_required
@require_role('teacher')
def get_students_with_attendance():
    """
    Return all students merged with their saved attendance status for a
    given subject and date.  Used by the teacher dashboard's Load Students
    button so that re-opening the same date shows the previously saved
    statuses instead of resetting to Present.

    Query params:
        subject_id  (required)  — Subject primary key
        date        (required)  — Date string in YYYY-MM-DD format

    Response:
        [
            {
                "id": <student_id>,
                "name": "...",
                "usn": "...",
                "email": "...",
                "status": "present" | "absent"   # saved or default
            },
            ...
        ]
    """
    subject_id = request.args.get('subject_id', type=int)
    date_str   = request.args.get('date', '')

    if not subject_id:
        return jsonify({'error': 'Missing required query param: subject_id'}), 400
    if not date_str:
        return jsonify({'error': 'Missing required query param: date'}), 400

    # Validate date format
    try:
        attendance_date = datetime.strptime(date_str, '%Y-%m-%d').date()
    except ValueError:
        return jsonify({'error': 'Invalid date format. Use YYYY-MM-DD'}), 400

    try:
        teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher:
            return jsonify({'error': 'Teacher profile not found'}), 404
        alloc = TeacherAllocation.query.filter_by(teacher_id=teacher.id, subject_id=subject_id).first()
        if not alloc:
            return jsonify({'error': 'Unauthorized to view student attendance for this subject'}), 403

        subject = Subject.query.get(subject_id)
        if not subject:
            return jsonify({'error': 'Subject not found'}), 404

        # Build a quick lookup: student_id -> saved status for this subject+date
        saved_records = Attendance.query.filter_by(
            subject_id=subject_id,
            date=attendance_date
        ).all()
        saved_map = {r.student_id: r.status for r in saved_records}

        # Return every student in this subject's semester with their saved status (default = 'present')
        students = Student.query.filter_by(semester=subject.semester).all()
        result = []
        for s in students:
            result.append({
                'id':     s.id,
                'name':   s.user.name  if s.user  else '',
                'email':  s.user.email if s.user  else '',
                'usn':    s.usn,
                'status': saved_map.get(s.id, 'present'),   # saved or default
            })

        return jsonify(result), 200

    except Exception as e:
        return jsonify({'error': f'Internal server error: {str(e)}'}), 500


@teacher_bp.route('/download-report/<string:student_id>/<int:subject_id>', methods=['GET'])
@token_required
@require_role('teacher')
def download_report(student_id, subject_id):
    """Generate and download a PDF attendance report."""
    student = Student.query.get(student_id)
    subject = Subject.query.get(subject_id)

    if not student or not subject:
        return jsonify({'error': 'Student or Subject not found'}), 404

    # Get total classes
    class_entry = Class.query.filter_by(subject_id=subject_id).first()
    total_classes = class_entry.total_classes if class_entry else 0

    # Determine weight based on subject type (Lab = 3, Theory = 1)
    weight = 3 if subject and getattr(subject, 'subject_type', '').lower() == 'lab' else 1
    weighted_total = total_classes * weight

    # Get present count (apply same weight)
    attended_direct = Attendance.query.filter_by(
        student_id=student_id, subject_id=subject_id, status='present'
    ).count()
    attended_approved = Attendance.query.filter_by(
        student_id=student_id, subject_id=subject_id,
        status='absent', proof_status='approved'
    ).count()
    present_count = (attended_direct + attended_approved) * weight

    absent_count = max(0, weighted_total - present_count)
    
    attendance_percentage = 0
    if weighted_total > 0:
        attendance_percentage = round((present_count / weighted_total) * 100, 1)

    # Generate PDF in memory
    buffer = io.BytesIO()
    p = canvas.Canvas(buffer, pagesize=letter)
    width, height = letter

    # Title
    p.setFont("Helvetica-Bold", 16)
    p.drawString(200, height - 50, "Attendance Report")

    # Content
    p.setFont("Helvetica", 12)
    p.drawString(50, height - 100, f"Student Name: {student.user.name}")
    p.drawString(50, height - 120, f"USN: {student.usn}")
    p.drawString(50, height - 140, f"Subject: {subject.name}")
    
    p.drawString(50, height - 180, f"Total Classes: {total_classes}")
    p.drawString(50, height - 200, f"Present: {present_count}")
    p.drawString(50, height - 220, f"Absent: {absent_count}")
    p.drawString(50, height - 240, f"Attendance Percentage: {attendance_percentage}%")

    p.showPage()
    p.save()
    
    buffer.seek(0)
    
    filename = f"Attendance_Report_{student.usn}_{subject.name.replace(' ', '_')}.pdf"
    
    return send_file(
        buffer,
        as_attachment=True,
        download_name=filename,
        mimetype='application/pdf'
    )


@teacher_bp.route('/export-class-report', methods=['GET'])
@token_required
@require_role('teacher')
def export_class_report():
    """
    Generate a class-level attendance PDF for all students in a semester/subject.
    Query params:
        subject_id: int (required)
        semester:   str (optional, defaults to subject's semester)
    """
    from reportlab.lib import colors
    from reportlab.lib.units import inch
    from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle

    subject_id = request.args.get('subject_id', type=int)
    if not subject_id:
        return jsonify({'error': 'subject_id is required'}), 400

    subject = Subject.query.get(subject_id)
    if not subject:
        return jsonify({'error': 'Subject not found'}), 404

    semester = request.args.get('semester', subject.semester or '')
    students = Student.query.filter_by(semester=semester).order_by(Student.usn).all()

    class_entry = Class.query.filter_by(subject_id=subject_id).first()
    total_classes = class_entry.total_classes if class_entry else 0
    threshold = float(SystemSettings.get('shortage_threshold', '75'))

    # Build PDF in memory using platypus
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=letter,
                            topMargin=0.75*inch, bottomMargin=0.75*inch,
                            leftMargin=0.75*inch, rightMargin=0.75*inch)

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle('title', parent=styles['Heading1'],
                                 alignment=1, fontSize=16, spaceAfter=6)
    sub_style = ParagraphStyle('sub', parent=styles['Normal'],
                               alignment=1, fontSize=10, textColor=colors.grey, spaceAfter=12)

    elements = []
    elements.append(Paragraph("Class Attendance Report", title_style))
    elements.append(Paragraph(
        f"Subject: {subject.name} | Semester: {semester} | Total Classes: {total_classes} | "
        f"Threshold: {threshold:.0f}%  &nbsp;&nbsp; Generated: {datetime.utcnow().strftime('%d %b %Y %H:%M')} UTC",
        sub_style
    ))
    elements.append(Spacer(1, 0.15*inch))

    # Table header
    header = ['#', 'USN', 'Student Name', 'Present', 'Absent', 'Attendance %', 'Status']
    data = [header]

    for idx, student in enumerate(students, 1):
        present_direct = Attendance.query.filter_by(
            student_id=student.id, subject_id=subject_id, status='present'
        ).count()
        present_approved = Attendance.query.filter_by(
            student_id=student.id, subject_id=subject_id,
            status='absent', proof_status='approved'
        ).count()
        present = present_direct + present_approved
        absent = max(0, total_classes - present)
        pct = round((present / total_classes) * 100, 1) if total_classes > 0 else 0.0
        status = 'Shortage' if pct < threshold else 'On Track'
        data.append([str(idx), student.usn, student.user.name if student.user else student.usn,
                      str(present), str(absent), f"{pct}%", status])

    col_widths = [0.4*inch, 1.1*inch, 2.2*inch, 0.7*inch, 0.7*inch, 1.0*inch, 0.9*inch]
    table = Table(data, colWidths=col_widths, repeatRows=1)

    shortage_color = colors.HexColor('#FEE2E2')
    header_color   = colors.HexColor('#1e1b4b')

    style = TableStyle([
        ('BACKGROUND',  (0, 0), (-1, 0), header_color),
        ('TEXTCOLOR',   (0, 0), (-1, 0), colors.white),
        ('FONTNAME',    (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTSIZE',    (0, 0), (-1, 0), 9),
        ('ALIGN',       (0, 0), (-1, -1), 'CENTER'),
        ('ALIGN',       (2, 1), (2, -1), 'LEFT'),
        ('FONTSIZE',    (0, 1), (-1, -1), 8.5),
        ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, colors.HexColor('#F8FAFC')]),
        ('GRID',        (0, 0), (-1, -1), 0.5, colors.HexColor('#E5E7EB')),
        ('TOPPADDING',  (0, 0), (-1, -1), 5),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 5),
    ])
    # Highlight shortage rows
    for row_idx, row in enumerate(data[1:], 1):
        if row[-1] == 'Shortage':
            style.add('BACKGROUND', (0, row_idx), (-1, row_idx), shortage_color)
            style.add('TEXTCOLOR', (5, row_idx), (5, row_idx), colors.HexColor('#DC2626'))

    table.setStyle(style)
    elements.append(table)

    doc.build(elements)
    buffer.seek(0)

    filename = f"Class_Report_{subject.name.replace(' ', '_')}_{semester.replace(' ', '_')}.pdf"
    return send_file(buffer, as_attachment=True, download_name=filename, mimetype='application/pdf')




@teacher_bp.route('/attendance-shortage', methods=['GET'])
@token_required
@require_role('teacher')
def get_attendance_shortage():

    """
    Return all students whose overall attendance is below 75%.
    Calculated across subjects belonging to the student's semester and matching the teacher's allowed types.
    """
    from models import User
    semester_filter = request.args.get('semester', '')
    if semester_filter:
        students = Student.query.filter_by(semester=semester_filter).all()
    else:
        students = Student.query.all()

    allowed_types = get_allowed_subject_types(g.current_user.email)
    subjects = Subject.query.filter(Subject.subject_type.in_(allowed_types)).all()
    shortage_list = []

    for student in students:
        total_all = 0
        present_all = 0
            # Only check subjects from this student's semester
        student_subjects = [s for s in subjects if s.semester == student.semester]
        if not student_subjects:
            continue

        for subject in student_subjects:
            weight = _attendance_weight(subject)
            class_entry = Class.query.filter_by(subject_id=subject.id).first()
            total_classes = class_entry.total_classes if class_entry else 0
            if total_classes == 0:
                continue
            total_all += total_classes * weight

            present_direct = Attendance.query.filter_by(
                student_id=student.id, subject_id=subject.id, status='present'
            ).count()
            present_approved = Attendance.query.filter_by(
                student_id=student.id, subject_id=subject.id,
                status='absent', proof_status='approved'
            ).count()
            present_all += (present_direct + present_approved) * weight

        if total_all == 0:
            continue

        percentage = round((present_all / total_all) * 100, 1)
        if percentage < 75:
            shortage_list.append({
                'student_id': student.id,
                'student_name': student.user.name,
                'usn': student.usn,
                'percentage': percentage,
                'present': present_all,
                'total': total_all,
                'semester': student.semester,
            })

    # Sort worst first
    shortage_list.sort(key=lambda x: x['percentage'])
    return jsonify(shortage_list), 200


def send_shortage_email(student, percentage, subject_name='All Subjects'):
    """Send a real shortage warning email via email_service (SMTP or graceful fallback)."""
    threshold = float(SystemSettings.get('shortage_threshold', '75'))
    email_service.send_shortage_warning(
        student=student,
        subject_name=subject_name,
        percentage=percentage,
        threshold=threshold
    )


@teacher_bp.route('/notifications', methods=['GET'])
@token_required
@require_role('teacher')
def get_teacher_notifications():
    try:
        notifications = []
        allowed_types = get_allowed_subject_types(g.current_user.email)

        # 1. Pending proof uploads
        # Use lowercase 'pending' as that's what's saved in the database
        pending = Attendance.query.join(Subject).filter(
            Attendance.proof_file.isnot(None),
            Attendance.proof_status == "pending",
            Subject.subject_type.in_(allowed_types)
        ).all()

        print("PENDING PROOFS:", len(pending))  # DEBUG

        for p in pending:
            student = Student.query.get(p.student_id)
            if not student or not student.user:
                continue

            already_read = TeacherNotifRead.query.filter_by(
                teacher_id=g.current_user.id,
                attendance_id=p.id,
                notif_type='proof'
            ).first()
            is_read = bool(already_read)
            if is_read:
                continue

            subject_obj = Subject.query.get(p.subject_id)
            subject_name = subject_obj.name if subject_obj else 'Unknown Subject'

            notifications.append({
                "type": "proof",
                "attendance_id": p.id,
                "message": f"{student.user.name} uploaded attendance proof for {subject_name}.",
                "student_id": student.id,
                "student_name": student.user.name,
                "usn": student.usn,
                "subject": subject_name,
                "date": str(p.date),
                "upload_time": p.proof_uploaded_at.strftime("%b %d, %Y %I:%M %p") if getattr(p, 'proof_uploaded_at', None) else "Unknown time",
                "redirect_url": f"/teacher_dashboard.html?open_proof={p.id}#section-home",
                "read": is_read
            })

        # 1c. Pending student correction requests
        teacher_prof = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if teacher_prof:
            allocs = TeacherAllocation.query.filter_by(teacher_id=teacher_prof.id).all()
            teacher_subj_ids = [a.subject_id for a in allocs]
            if teacher_subj_ids:
                pending_corrs = AttendanceChangeRequest.query.filter(
                    AttendanceChangeRequest.subject_id.in_(teacher_subj_ids),
                    AttendanceChangeRequest.status == 'pending'
                ).all()
                for c in pending_corrs:
                    student = Student.query.filter_by(usn=c.student_usn).first()
                    if not student or not student.user:
                        continue
                    already_read = TeacherNotifRead.query.filter_by(
                        teacher_id=g.current_user.id,
                        attendance_id=c.attendance_id,
                        notif_type='correction'
                    ).first()
                    if already_read:
                        continue
                        
                    subj_obj = Subject.query.get(c.subject_id)
                    subj_name = subj_obj.name if subj_obj else 'Unknown Subject'
                    notifications.append({
                        "type": "correction",
                        "attendance_id": c.attendance_id,
                        "request_id": c.id,
                        "message": f"{student.user.name} requested correction: '{c.reason}'",
                        "student_id": student.id,
                        "student_name": student.user.name,
                        "usn": student.usn,
                        "subject": subj_name,
                        "date": str(c.date),
                        "upload_time": c.created_at.strftime("%b %d, %Y %I:%M %p") if c.created_at else "Unknown time",
                        "redirect_url": f"/teacher_dashboard.html#section-corrections",
                        "read": False
                    })

        # 2. Attendance shortage (< 75%)
        students = [] if g.current_user.role == 'admin' else Student.query.all()

        for s in students:
            total_all = 0
            present_all = 0
            subjects = Subject.query.filter(
                Subject.subject_type.in_(allowed_types),
                Subject.semester == s.semester
            ).all()
            if not subjects:
                continue
            for subject in subjects:
                # Apply weighted attendance calculation
                weight = _attendance_weight(subject)
                class_entry = Class.query.filter_by(subject_id=subject.id).first()
                total_classes = class_entry.total_classes if class_entry else 0
                if total_classes == 0:
                    continue
                total_all += total_classes * weight

                present_direct = Attendance.query.filter_by(
                    student_id=s.id, subject_id=subject.id, status='present'
                ).count()
                present_approved = Attendance.query.filter_by(
                    student_id=s.id, subject_id=subject.id,
                    status='absent', proof_status='approved'
                ).count()
                present_all += (present_direct + present_approved) * weight


            if total_all > 0:
                percent = (present_all / total_all) * 100

                _shortage_threshold = float(SystemSettings.get('shortage_threshold', '75'))
                if percent < _shortage_threshold:
                    student_name = s.user.name if s.user else "Unknown"

                    # Check or create warning tracking
                    warning = TeacherShortageWarning.query.filter_by(
                        teacher_id=g.current_user.id,
                        student_id=s.id
                    ).first()

                    if not warning:
                        warning = TeacherShortageWarning(
                            teacher_id=g.current_user.id,
                            student_id=s.id,
                            is_viewed=False
                        )
                        db.session.add(warning)
                        db.session.commit()
                        # Send email to Student, Parent, Mentor
                        send_shortage_email(s, round(percent, 1), subject_name='All Subjects')
                    
                    if warning:
                        # Determine if notification should be shown
                        show_notification = True
                        if warning.is_viewed:
                            # Teacher has viewed; check if 7 days have passed
                            if warning.last_viewed_at:
                                days_since_viewed = (datetime.utcnow() - warning.last_viewed_at).days
                                if days_since_viewed < 7:
                                    show_notification = False
                                else:
                                    # More than a week passed, reset to show again if still short
                                    warning.is_viewed = False
                                    db.session.commit()
                            else:
                                # No timestamp, treat as not viewed long enough
                                show_notification = False
                        if show_notification:
                            notifications.append({
                                "type": "shortage",
                                "message": f"Attendance is below {_shortage_threshold:.0f}% ({round(percent, 1)}%)",
                                "student_id": s.id,
                                "student_name": student_name,
                                "usn": s.usn,
                                "subject": "All Subjects",
                                "date": None,
                                "upload_time": None,
                                "redirect_url": f"/teacher_dashboard.html?student_id={s.id}#attendance-shortage",
                                "read": warning.is_viewed
                            })
                else:
                    # Reset warning if attendance improves
                    warning = TeacherShortageWarning.query.filter_by(
                        teacher_id=g.current_user.id,
                        student_id=s.id
                    ).first()
                    if warning:
                        db.session.delete(warning)
                        db.session.commit()

        print("NOTIFICATIONS:", notifications) # DEBUG
        
        unread_count = sum(1 for n in notifications if not n.get('read', False))

        return jsonify({
            "count": unread_count,
            "notifications": notifications
        })

    except Exception as e:
        print(f"[ERROR] get_teacher_notifications: {e}")
        return jsonify({"error": str(e)}), 500


@teacher_bp.route('/notifications/seen', methods=['POST'])
@token_required
@require_role('teacher')
def mark_shortage_notification_seen():
    """Mark a shortage notification as seen for the current teacher."""
    try:
        data = request.get_json()
        student_id = data.get('student_id')
        if not student_id:
            return jsonify({'error': 'student_id is required'}), 400

        warning = TeacherShortageWarning.query.filter_by(
            teacher_id=g.current_user.id,
            student_id=student_id
        ).first()

        if warning:
            warning.is_viewed = True
            warning.last_viewed_at = datetime.utcnow()
            db.session.commit()
            return jsonify({'success': True}), 200
        else:
            return jsonify({'error': 'Warning not found'}), 404

    except Exception as e:
        print(f"[ERROR] mark_shortage_notification_seen: {e}")
        return jsonify({"error": str(e)}), 500


@teacher_bp.route('/notifications/read', methods=['POST'])
@token_required
@require_role('teacher')
def mark_notif_read():
    """Mark a single proof/approved/rejected notification as read."""
    try:
        data = request.get_json()
        attendance_id = data.get('attendance_id')
        notif_type    = data.get('notif_type')

        if not attendance_id or notif_type not in ('proof', 'approved', 'rejected'):
            return jsonify({'error': 'attendance_id and valid notif_type required'}), 400

        existing = TeacherNotifRead.query.filter_by(
            teacher_id=g.current_user.id,
            attendance_id=attendance_id,
            notif_type=notif_type
        ).first()
        if not existing:
            db.session.add(TeacherNotifRead(
                teacher_id=g.current_user.id,
                attendance_id=attendance_id,
                notif_type=notif_type
            ))
            db.session.commit()
        return jsonify({'success': True}), 200
    except Exception as e:
        print(f"[ERROR] mark_notif_read: {e}")
        return jsonify({'error': str(e)}), 500


@teacher_bp.route('/notifications/read-all', methods=['POST'])
@token_required
@require_role('teacher')
def mark_all_notifs_read():
    """Mark all current unread notifications as read for this teacher."""
    try:
        data = request.get_json() or {}
        notifications_list = data.get('notifications', [])

        for n in notifications_list:
            notif_type    = n.get('type')
            attendance_id = n.get('attendance_id')
            student_id    = n.get('student_id')

            if notif_type in ('proof', 'approved', 'rejected') and attendance_id:
                existing = TeacherNotifRead.query.filter_by(
                    teacher_id=g.current_user.id,
                    attendance_id=attendance_id,
                    notif_type=notif_type
                ).first()
                if not existing:
                    db.session.add(TeacherNotifRead(
                        teacher_id=g.current_user.id,
                        attendance_id=attendance_id,
                        notif_type=notif_type
                    ))
            elif notif_type == 'shortage' and student_id:
                warning = TeacherShortageWarning.query.filter_by(
                    teacher_id=g.current_user.id,
                    student_id=student_id
                ).first()
                if warning and not warning.is_viewed:
                    warning.is_viewed = True
                    warning.last_viewed_at = datetime.utcnow()

        db.session.commit()
        return jsonify({'success': True}), 200
    except Exception as e:
        print(f"[ERROR] mark_all_notifs_read: {e}")
        return jsonify({'error': str(e)}), 500


@teacher_bp.route('/export-attendance', methods=['GET'])
@token_required
def export_attendance():
    """Export attendance data to an Excel (.xlsx) file with summarized metrics and formatting."""
    subject_id = request.args.get('subject_id', type=int)
    start_date_str = request.args.get('start_date')
    end_date_str = request.args.get('end_date')
    class_filter = request.args.get('class')
    shortage_only = request.args.get('shortage', 'false').lower() == 'true'

    # Date parsing
    start_date = None
    end_date = None

    if start_date_str:
        try:
            start_date = datetime.strptime(start_date_str, '%Y-%m-%d').date()
        except ValueError:
            pass

    if end_date_str:
        try:
            end_date = datetime.strptime(end_date_str, '%Y-%m-%d').date()
        except ValueError:
            pass

    # Determine subjects to process for this teacher
    allowed_types = get_allowed_subject_types(g.current_user.email)
    if subject_id:
        subjects_to_process = Subject.query.filter_by(id=subject_id).all()
    else:
        subjects_query = Subject.query.filter(Subject.subject_type.in_(allowed_types))
        if class_filter:
            subjects_query = subjects_query.filter(Subject.semester == class_filter)
        subjects_to_process = subjects_query.all()

    # Filter base query
    query = Attendance.query
    if subject_id:
        query = query.filter_by(subject_id=subject_id)
    else:
        subj_ids = [s.id for s in subjects_to_process]
        if subj_ids:
            query = query.filter(Attendance.subject_id.in_(subj_ids))
        else:
            query = query.filter(Attendance.id == -1)

    # Auto date detection if not provided
    if not start_date or not end_date:
        date_query = Attendance.query
        if subject_id:
            date_query = date_query.filter_by(subject_id=subject_id)
        else:
            subj_ids = [s.id for s in subjects_to_process]
            if subj_ids:
                date_query = date_query.filter(Attendance.subject_id.in_(subj_ids))
        
        all_dates = [r.date for r in date_query.all() if r.date]
        if all_dates:
            if not start_date:
                start_date = min(all_dates)
            if not end_date:
                end_date = max(all_dates)
        else:
            today = datetime.utcnow().date()
            if not start_date:
                start_date = today
            if not end_date:
                end_date = today

    # Apply date filters to query
    query = query.filter(Attendance.date >= start_date).filter(Attendance.date <= end_date)

    # Fetch records
    records = query.all()

    # 1. Group records by student
    student_records = {}
    for r in records:
        s_id = r.student_id
        if s_id not in student_records:
            student_records[s_id] = []
        student_records[s_id].append(r)

    # Format Dates in "DD/MM/YYYY" format
    from_date_str = start_date.strftime('%d/%m/%Y')
    to_date_str = end_date.strftime('%d/%m/%Y')
    same_date = (start_date == end_date)
    if same_date:
        date_range_str = from_date_str
    else:
        date_range_str = f"{from_date_str} - {to_date_str}"

    # Calculate conducted classes per subject in the range
    subject_classes = {}
    for subj in subjects_to_process:
        subj_distinct_dates = Attendance.query.filter_by(subject_id=subj.id)\
            .filter(Attendance.date >= start_date)\
            .filter(Attendance.date <= end_date)\
            .with_entities(Attendance.date).distinct().count()
        subject_classes[subj.id] = subj_distinct_dates

    # Determine total classes for the export scope (weighted)
    if subject_id:
        subj = Subject.query.get(subject_id)
        weight = _attendance_weight(subj) if subj else 1
        total_classes = subject_classes.get(subject_id, 0) * weight
    else:
        total_classes = sum(
            subject_classes.get(subj.id, 0) * _attendance_weight(subj)
            for subj in subjects_to_process
        )

    # 2. Iterate students and compute metrics
    included_students = []
    if class_filter:
        students = Student.query.filter_by(semester=class_filter).all()
    else:
        students = Student.query.all()

    for student in students:
        if not student.user:
            continue

        student_subjects = [sub for sub in subjects_to_process if sub.semester == student.semester]
        if not student_subjects:
            continue

        s_total_classes = 0
        s_attended_classes = 0

        for subj in student_subjects:
            weight = _attendance_weight(subj)
            conducted = subject_classes.get(subj.id, 0)
            if conducted == 0:
                continue
            s_total_classes += conducted * weight

            attended_direct = Attendance.query.filter_by(
                student_id=student.id, subject_id=subj.id, status='present'
            ).filter(Attendance.date >= start_date).filter(Attendance.date <= end_date).count()

            attended_approved = Attendance.query.filter_by(
                student_id=student.id, subject_id=subj.id,
                status='absent', proof_status='approved'
            ).filter(Attendance.date >= start_date).filter(Attendance.date <= end_date).count()

            s_attended_classes += (attended_direct + attended_approved) * weight

        if s_total_classes == 0:
            continue

        pct = round((s_attended_classes / s_total_classes) * 100, 1)

        # Filter shortage
        _shortage_threshold = float(SystemSettings.get('shortage_threshold', '75'))
        if shortage_only and pct >= _shortage_threshold:
            continue

        included_students.append({
            'usn': student.usn,
            'name': student.user.name,
            'from_date': from_date_str,
            'to_date': to_date_str,
            'total_classes': s_total_classes,
            'attended_classes': s_attended_classes,
            'percentage': pct
        })

    # Summary Calculations
    total_students_count = len(included_students)
    average_pct = 0.0
    if total_students_count > 0:
        average_pct = round(sum(s['percentage'] for s in included_students) / total_students_count, 1)

    # Setup top heading titles
    if shortage_only:
        title_text = "Attendance Shortage Students"
    else:
        title_text = f"Attendance List ({date_range_str})"

    # Create Workbook
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Attendance List"

    # Setup grid line visibility explicitly
    ws.views.sheetView[0].showGridLines = True

    # Setup Row Heights
    ws.row_dimensions[1].height = 40
    ws.row_dimensions[2].height = 25
    ws.row_dimensions[3].height = 20
    ws.row_dimensions[4].height = 10  # Spacing row
    ws.row_dimensions[5].height = 22  # Stats headers row
    ws.row_dimensions[6].height = 28  # Stats values row
    ws.row_dimensions[7].height = 10  # Spacing row
    ws.row_dimensions[8].height = 30  # Table Column Headers row

    # Helper for styling merged ranges
    def style_merged(ws, start_col, start_row, end_col, end_row, font=None, alignment=None, fill=None, border=None):
        for r in range(start_row, end_row + 1):
            for c in range(start_col, end_col + 1):
                cell = ws.cell(row=r, column=c)
                if fill:
                    cell.fill = fill
                if border:
                    cell.border = border
        top_left = ws.cell(row=start_row, column=start_col)
        if font:
            top_left.font = font
        if alignment:
            top_left.alignment = alignment

    # Title Merged Heading 1 (across A1:G1 or A1:F1)
    end_col_idx = 6 if same_date else 7
    end_col_letter = "F" if same_date else "G"

    ws.merge_cells(f"A1:{end_col_letter}1")
    ws["A1"] = title_text
    style_merged(ws, 1, 1, end_col_idx, 1,
                 font=Font(size=16, bold=True, name='Segoe UI'),
                 alignment=Alignment(horizontal="center", vertical="center"))

    # Sub-info Merged Heading 2 (across A2:G2 or A2:F2)
    subj_name = "All Subjects"
    if subject_id:
        subj = Subject.query.get(subject_id)
        if subj:
            subj_name = subj.name
    else:
        if subjects_to_process:
            subj_name = ", ".join([s.name for s in subjects_to_process])
    cls_name = class_filter if class_filter else "All Classes"
    sub_text = f"Subject: {subj_name}  |  Class: {cls_name}"
    
    ws.merge_cells(f"A2:{end_col_letter}2")
    ws["A2"] = sub_text
    style_merged(ws, 1, 2, end_col_idx, 2,
                 font=Font(size=11, bold=True, name='Segoe UI'),
                 alignment=Alignment(horizontal="center", vertical="center"))

    # Generated date Row 3 (across A3:G3 or A3:F3)
    gen_time = datetime.now().strftime("%d/%m/%Y %I:%M %p")
    ws.merge_cells(f"A3:{end_col_letter}3")
    ws["A3"] = f"Generated: {gen_time}"
    style_merged(ws, 1, 3, end_col_idx, 3,
                 font=Font(size=9, italic=True, color="555555", name='Segoe UI'),
                 alignment=Alignment(horizontal="center", vertical="center"))

    # Common fills and borders
    thin_border = Border(
        left=Side(style='thin', color='CBD5E1'),
        right=Side(style='thin', color='CBD5E1'),
        top=Side(style='thin', color='CBD5E1'),
        bottom=Side(style='thin', color='CBD5E1')
    )
    
    card_header_fill = PatternFill(start_color="F1F5F9", end_color="F1F5F9", fill_type="solid")
    card_value_fill = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
    indigo_fill = PatternFill(start_color="4F46E5", end_color="4F46E5", fill_type="solid")

    # Box 1: Total Students (A5:B5 merged, A6:B6 merged)
    ws.merge_cells("A5:B5")
    ws["A5"] = "Total Students"
    style_merged(ws, 1, 5, 2, 5,
                 font=Font(size=9, bold=True, color="475569", name='Segoe UI'),
                 alignment=Alignment(horizontal="center", vertical="center"),
                 fill=card_header_fill, border=thin_border)

    ws.merge_cells("A6:B6")
    ws["A6"] = total_students_count
    style_merged(ws, 1, 6, 2, 6,
                 font=Font(size=14, bold=True, color="0F172A", name='Segoe UI'),
                 alignment=Alignment(horizontal="center", vertical="center"),
                 fill=card_value_fill, border=thin_border)

    # Box 2: Total Classes Conducted (C5:D5 merged, C6:D6 merged)
    ws.merge_cells("C5:D5")
    ws["C5"] = "Total Classes Conducted"
    style_merged(ws, 3, 5, 4, 5,
                 font=Font(size=9, bold=True, color="475569", name='Segoe UI'),
                 alignment=Alignment(horizontal="center", vertical="center"),
                 fill=card_header_fill, border=thin_border)

    ws.merge_cells("C6:D6")
    ws["C6"] = total_classes
    style_merged(ws, 3, 6, 4, 6,
                 font=Font(size=14, bold=True, color="0F172A", name='Segoe UI'),
                 alignment=Alignment(horizontal="center", vertical="center"),
                 fill=card_value_fill, border=thin_border)

    # Box 3: Average Attendance (E5:end_col_letter5 merged, E6:end_col_letter6 merged)
    ws.merge_cells(f"E5:{end_col_letter}5")
    ws["E5"] = "Average Attendance"
    style_merged(ws, 5, 5, end_col_idx, 5,
                 font=Font(size=9, bold=True, color="475569", name='Segoe UI'),
                 alignment=Alignment(horizontal="center", vertical="center"),
                 fill=card_header_fill, border=thin_border)

    ws.merge_cells(f"E6:{end_col_letter}6")
    ws["E6"] = f"{average_pct}%"
    style_merged(ws, 5, 6, end_col_idx, 6,
                 font=Font(size=14, bold=True, color="0F172A", name='Segoe UI'),
                 alignment=Alignment(horizontal="center", vertical="center"),
                 fill=card_value_fill, border=thin_border)

    # Table Column Headers
    if same_date:
        headers = [
            "USN",
            "Student Name",
            "Date",
            "Total Classes",
            "Attended Classes",
            "Attendance Percentage"
        ]
    else:
        headers = [
            "USN",
            "Student Name",
            "From Date",
            "To Date",
            "Total Classes",
            "Attended Classes",
            "Attendance Percentage"
        ]
    
    # Fill headers in row 8
    for col_idx, h in enumerate(headers, 1):
        cell = ws.cell(row=8, column=col_idx)
        cell.value = h
        cell.font = Font(bold=True, color="FFFFFF", name='Segoe UI', size=10)
        cell.fill = indigo_fill
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = thin_border

    # Populate Student Rows
    row_idx = 9
    for s in included_students:
        ws.row_dimensions[row_idx].height = 24
        
        # Col A: USN
        cell_usn = ws.cell(row=row_idx, column=1, value=s['usn'])
        cell_usn.font = Font(size=10, name='Segoe UI')
        cell_usn.alignment = Alignment(horizontal="center", vertical="center")
        cell_usn.border = thin_border
        
        # Col B: Student Name (Left aligned!)
        cell_name = ws.cell(row=row_idx, column=2, value=s['name'])
        cell_name.font = Font(size=10, name='Segoe UI')
        cell_name.alignment = Alignment(horizontal="left", vertical="center")
        cell_name.border = thin_border
        
        if same_date:
            # Col C: Date
            cell_date = ws.cell(row=row_idx, column=3, value=s['from_date'])
            cell_date.font = Font(size=10, name='Segoe UI')
            cell_date.alignment = Alignment(horizontal="center", vertical="center")
            cell_date.border = thin_border
            
            # Col D: Total Classes
            cell_tot = ws.cell(row=row_idx, column=4, value=s['total_classes'])
            cell_tot.font = Font(size=10, name='Segoe UI')
            cell_tot.alignment = Alignment(horizontal="center", vertical="center")
            cell_tot.border = thin_border

            # Col E: Attended Classes
            cell_att = ws.cell(row=row_idx, column=5, value=s['attended_classes'])
            cell_att.font = Font(size=10, name='Segoe UI')
            cell_att.alignment = Alignment(horizontal="center", vertical="center")
            cell_att.border = thin_border
            
            # Col F: Attendance Percentage
            cell_pct = ws.cell(row=row_idx, column=6, value=f"{s['percentage']}%")
            cell_pct.font = Font(size=10, bold=True, name='Segoe UI')
            cell_pct.alignment = Alignment(horizontal="center", vertical="center")
            cell_pct.border = thin_border

            row_cells = [cell_usn, cell_name, cell_date, cell_tot, cell_att, cell_pct]
        else:
            # Col C: From Date
            cell_from = ws.cell(row=row_idx, column=3, value=s['from_date'])
            cell_from.font = Font(size=10, name='Segoe UI')
            cell_from.alignment = Alignment(horizontal="center", vertical="center")
            cell_from.border = thin_border
            
            # Col D: To Date
            cell_to = ws.cell(row=row_idx, column=4, value=s['to_date'])
            cell_to.font = Font(size=10, name='Segoe UI')
            cell_to.alignment = Alignment(horizontal="center", vertical="center")
            cell_to.border = thin_border

            # Col E: Total Classes
            cell_tot = ws.cell(row=row_idx, column=5, value=s['total_classes'])
            cell_tot.font = Font(size=10, name='Segoe UI')
            cell_tot.alignment = Alignment(horizontal="center", vertical="center")
            cell_tot.border = thin_border

            # Col F: Attended Classes
            cell_att = ws.cell(row=row_idx, column=6, value=s['attended_classes'])
            cell_att.font = Font(size=10, name='Segoe UI')
            cell_att.alignment = Alignment(horizontal="center", vertical="center")
            cell_att.border = thin_border
            
            # Col G: Attendance Percentage
            cell_pct = ws.cell(row=row_idx, column=7, value=f"{s['percentage']}%")
            cell_pct.font = Font(size=10, bold=True, name='Segoe UI')
            cell_pct.alignment = Alignment(horizontal="center", vertical="center")
            cell_pct.border = thin_border

            row_cells = [cell_usn, cell_name, cell_from, cell_to, cell_tot, cell_att, cell_pct]

        # Highlight in soft red if attendance is below 80%
        if s['percentage'] < 80.0:
            soft_red_fill = PatternFill(start_color="FEE2E2", end_color="FEE2E2", fill_type="solid")
            for cell in row_cells:
                cell.fill = soft_red_fill
                if cell == cell_pct:
                    cell.font = Font(size=10, bold=True, color="991B1B", name='Segoe UI')
                else:
                    cell.font = Font(size=10, color="991B1B", name='Segoe UI')
        
        row_idx += 1

    # Freeze top headers: freeze row 1-8, scrolling starts at Row 9
    ws.freeze_panes = "A9"

    # Auto-adjust column widths (Col A to end_col_letter) scanning row 8 onwards
    for col_idx in range(1, end_col_idx + 1):
        col_letter = openpyxl.utils.get_column_letter(col_idx)
        max_length = 0
        for row in range(8, ws.max_row + 1):
            cell_val = ws.cell(row=row, column=col_idx).value
            if cell_val is not None:
                max_length = max(max_length, len(str(cell_val)))
        adjusted_width = max(max_length + 4, 15)
        ws.column_dimensions[col_letter].width = adjusted_width

    buffer = io.BytesIO()
    wb.save(buffer)
    buffer.seek(0)

    filename = "Attendance_Export.xlsx"
    if shortage_only:
        filename = "Attendance_Shortage_Students.xlsx"
    elif subject_id:
        subj = Subject.query.get(subject_id)
        if subj:
            filename = f"Attendance_Export_{subj.name.replace(' ', '_')}.xlsx"

    return send_file(
        buffer,
        as_attachment=True,
        download_name=filename,
        mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    )


@teacher_bp.route('/home-data', methods=['GET'])
@token_required
@require_role('teacher')
def get_home_data():
    """
    Returns all data needed for the teacher home dashboard:
    - pending_proofs: list of pending proof approvals
    - shortage_students: students with attendance < 75%
    - recent_activity: last 15 attendance events
    """
    try:
        from datetime import date, timedelta
        allowed_types = get_allowed_subject_types(g.current_user.email)

        # ── 1. Pending Proof Approvals ──────────────────────────────
        pending_records = Attendance.query.join(Subject).filter(
            Attendance.proof_status == 'pending',
            Subject.subject_type.in_(allowed_types)
        ).order_by(Attendance.proof_uploaded_at.desc()).limit(20).all()

        pending_proofs = []
        for rec in pending_records:
            student = Student.query.get(rec.student_id)
            subj = Subject.query.get(rec.subject_id)
            if not student or not subj:
                continue
            pending_proofs.append({
                'attendance_id': rec.id,
                'student_name': student.user.name,
                'usn': student.usn,
                'subject': subj.name,
                'date': rec.date.isoformat(),
                'uploaded_at': rec.proof_uploaded_at.isoformat() if rec.proof_uploaded_at else None,
                'proof_file': rec.proof_file,
            })

        # ── 2. Shortage Students (< 75%) ────────────────────────────
        all_students = Student.query.all()
        shortage_students = []
        for student in all_students:
            subjects = Subject.query.filter(
                Subject.subject_type.in_(allowed_types),
                Subject.semester == student.semester
            ).all()
            for subj in subjects:
                from models import Class
                class_entry = Class.query.filter_by(subject_id=subj.id).first()
                total_classes = class_entry.total_classes if class_entry else 0
                if total_classes == 0:
                    continue
                weight = _attendance_weight(subj)
                weighted_total = total_classes * weight
                attended = Attendance.query.filter(
                    Attendance.student_id == student.id,
                    Attendance.subject_id == subj.id,
                    db.or_(
                        Attendance.status == 'present',
                        db.and_(Attendance.status == 'absent', Attendance.proof_status == 'approved')
                    )
                ).count()
                weighted_attended = attended * weight
                pct = round((weighted_attended / weighted_total) * 100, 1)
                if pct < 75:
                    classes_needed = 0
                    deficit = (0.75 * weighted_total - weighted_attended)
                    if deficit > 0:
                        classes_needed = int(-(-deficit // weight))  # ceiling division by weight
                    shortage_students.append({
                        'student_id': student.id,
                        'student_name': student.user.name,
                        'usn': student.usn,
                        'subject': subj.name,
                        'subject_id': subj.id,
                        'attended': weighted_attended,
                        'total': weighted_total,
                        'percentage': pct,
                        'classes_needed': classes_needed,
                    })


        shortage_students.sort(key=lambda x: x['percentage'])

        # ── 3. Recent Activity (latest actions) ──────────────────────
        activities = []

        # 1. Proof Uploaded
        proof_records = Attendance.query.join(Subject).filter(
            Attendance.proof_uploaded_at.isnot(None),
            Subject.subject_type.in_(allowed_types)
        ).order_by(Attendance.proof_uploaded_at.desc()).limit(20).all()
        for rec in proof_records:
            student = Student.query.get(rec.student_id)
            subj = Subject.query.get(rec.subject_id)
            if student and subj:
                activities.append({
                    'type': 'proof_uploaded',
                    'timestamp': rec.proof_uploaded_at.isoformat(),
                    'student_name': student.user.name,
                    'usn': student.usn,
                    'subject': subj.name,
                    'date': rec.date.isoformat(),
                    'message': f"Uploaded proof for absence in {subj.name} on {rec.date.strftime('%d-%b-%Y')}"
                })

        # 2. Attendance Approved
        approved_records = Attendance.query.join(Subject).filter(
            Attendance.proof_status == 'approved',
            Subject.subject_type.in_(allowed_types)
        ).filter(Attendance.approved_at.isnot(None)).order_by(Attendance.approved_at.desc()).limit(20).all()
        for rec in approved_records:
            student = Student.query.get(rec.student_id)
            subj = Subject.query.get(rec.subject_id)
            if student and subj:
                activities.append({
                    'type': 'approved',
                    'timestamp': rec.approved_at.isoformat(),
                    'student_name': student.user.name,
                    'usn': student.usn,
                    'subject': subj.name,
                    'date': rec.date.isoformat(),
                    'message': f"Proof approved for absence in {subj.name} on {rec.date.strftime('%d-%b-%Y')}"
                })

        # 3. Attendance Rejected
        rejected_records = Attendance.query.join(Subject).filter(
            Attendance.proof_status == 'rejected',
            Subject.subject_type.in_(allowed_types)
        ).filter(Attendance.rejected_at.isnot(None)).order_by(Attendance.rejected_at.desc()).limit(20).all()
        for rec in rejected_records:
            student = Student.query.get(rec.student_id)
            subj = Subject.query.get(rec.subject_id)
            if student and subj:
                reason = f": {rec.rejection_comment}" if rec.rejection_comment else ""
                activities.append({
                    'type': 'rejected',
                    'timestamp': rec.rejected_at.isoformat(),
                    'student_name': student.user.name,
                    'usn': student.usn,
                    'subject': subj.name,
                    'date': rec.date.isoformat(),
                    'message': f"Proof rejected for absence in {subj.name} on {rec.date.strftime('%d-%b-%Y')}{reason}"
                })

        # 4. Shortage Alerts
        shortage_records = TeacherShortageWarning.query.filter_by(
            teacher_id=g.current_user.id
        ).order_by(TeacherShortageWarning.created_at.desc()).limit(20).all()
        for rec in shortage_records:
            student = Student.query.get(rec.student_id)
            if student:
                activities.append({
                    'type': 'shortage_alert',
                    'timestamp': rec.created_at.isoformat(),
                    'student_name': student.user.name,
                    'usn': student.usn,
                    'subject': 'Overall',
                    'message': f"Attendance shortage warning (< 75%)"
                })

        # Sort latest first and limit to 20
        activities.sort(key=lambda x: x['timestamp'], reverse=True)
        recent_activity = activities[:20]

        return jsonify({
            'pending_proofs': pending_proofs,
            'shortage_students': shortage_students,
            'recent_activity': recent_activity,
        }), 200

    except Exception as e:
        import traceback
        print(f"[ERROR] get_home_data: {traceback.format_exc()}")
        return jsonify({'error': str(e)}), 500


@teacher_bp.route('/export-students', methods=['GET'])
@token_required
@require_role('teacher')
def export_students():
    from sqlalchemy import text
    semester_filter = request.args.get('semester', '')
    
    if not semester_filter:
        return jsonify({'error': 'Semester parameter is required'}), 400
        
    try:
        # Fetch students
        with db.engine.connect() as conn:
            result = conn.execute(
                text("""
                    SELECT s.usn, u.name, s.semester, s.section
                    FROM students s
                    JOIN users u ON u.id = s.user_id
                    WHERE s.semester = :sem
                    ORDER BY s.usn
                """),
                {'sem': semester_filter}
            )
            students = [
                {
                    'usn': row[0],
                    'name': row[1],
                    'semester': row[2] or '',
                    'section': row[3] or '',
                }
                for row in result
            ]

            # Fetch subjects
            allowed_types = get_allowed_subject_types(g.current_user.email)
            placeholders = ", ".join(f":t{i}" for i in range(len(allowed_types)))
            query_params = {'sem': semester_filter}
            for i, t in enumerate(allowed_types):
                query_params[f't{i}'] = t

            result = conn.execute(
                text(f"""
                    SELECT name, subject_type
                    FROM subjects
                    WHERE semester = :sem AND subject_type IN ({placeholders})
                    ORDER BY name
                """),
                query_params
            )
            subjects = [
                f"{row[0]} ({row[1]})"
                for row in result
            ]

        # Create Workbook
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Student Directory"
        ws.views.sheetView[0].showGridLines = True
        
        # Styles
        thin_border = Border(
            left=Side(style='thin', color='CBD5E1'),
            right=Side(style='thin', color='CBD5E1'),
            top=Side(style='thin', color='CBD5E1'),
            bottom=Side(style='thin', color='CBD5E1')
        )
        indigo_fill = PatternFill(start_color="4F46E5", end_color="4F46E5", fill_type="solid")
        
        ws.row_dimensions[1].height = 40
        ws.row_dimensions[2].height = 30
        
        # Title
        ws.merge_cells("A1:D1")
        ws["A1"] = f"Student Directory — {semester_filter}"
        ws["A1"].font = Font(size=14, bold=True, name='Segoe UI')
        ws["A1"].alignment = Alignment(horizontal="center", vertical="center")
        
        # Headers
        headers = ["USN", "Student Name", "Semester", "Assigned Subjects"]
        for col_idx, h in enumerate(headers, 1):
            cell = ws.cell(row=2, column=col_idx)
            cell.value = h
            cell.font = Font(bold=True, color="FFFFFF", name='Segoe UI', size=10)
            cell.fill = indigo_fill
            cell.alignment = Alignment(horizontal="center", vertical="center")
            cell.border = thin_border
            
        row_idx = 3
        subjects_str = ", ".join(subjects) if subjects else "None"
        for s in students:
            ws.row_dimensions[row_idx].height = 24
            
            c_usn = ws.cell(row=row_idx, column=1, value=s['usn'])
            c_name = ws.cell(row=row_idx, column=2, value=s['name'])
            c_sem = ws.cell(row=row_idx, column=3, value=s['semester'])
            c_subj = ws.cell(row=row_idx, column=4, value=subjects_str)
            
            for cell in [c_usn, c_name, c_sem, c_subj]:
                cell.font = Font(size=10, name='Segoe UI')
                cell.border = thin_border
                cell.alignment = Alignment(horizontal="center", vertical="center")
                
            c_name.alignment = Alignment(horizontal="left", vertical="center")
            c_subj.alignment = Alignment(horizontal="left", vertical="center")
            
            row_idx += 1
            
        ws.freeze_panes = "A3"
        
        for col_idx in range(1, 5):
            col_letter = openpyxl.utils.get_column_letter(col_idx)
            max_length = 0
            for r in range(2, ws.max_row + 1):
                val = ws.cell(row=r, column=col_idx).value
                if val:
                    max_length = max(max_length, len(str(val)))
            ws.column_dimensions[col_letter].width = max(max_length + 4, 15)
            
        buffer = io.BytesIO()
        wb.save(buffer)
        buffer.seek(0)
        
        safe_sem = semester_filter.replace(' ', '_').replace('(', '').replace(')', '')
        filename = f"Student_Directory_{safe_sem}.xlsx"
        
        return send_file(
            buffer,
            as_attachment=True,
            download_name=filename,
            mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        )
        
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@teacher_bp.route('/overview-stats', methods=['GET'])
@token_required
@require_role('teacher')
def get_teacher_overview_stats():
    """Retrieve overview statistics for the logged-in teacher."""
    try:
        from datetime import date
        teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
        if not teacher:
            return jsonify({'error': 'Teacher profile not found'}), 404

        allocs = TeacherAllocation.query.filter_by(teacher_id=teacher.id).all()
        allocated_semesters = {a.class_name for a in allocs if a.class_name}
        allocated_subject_ids = [a.subject_id for a in allocs if a.subject_id]
        
        # 1. Total Assigned Students
        total_students = Student.query.filter(Student.semester.in_(allocated_semesters)).count() if allocated_semesters else 0

        # 2. Present Today
        present_today = 0
        if allocated_subject_ids:
            present_today = Attendance.query.filter(
                Attendance.subject_id.in_(allocated_subject_ids),
                Attendance.date == date.today(),
                Attendance.status == 'present'
            ).count()

        # 3. Absent Today
        absent_today = 0
        if allocated_subject_ids:
            absent_today = Attendance.query.filter(
                Attendance.subject_id.in_(allocated_subject_ids),
                Attendance.date == date.today(),
                Attendance.status == 'absent',
                (Attendance.proof_status != 'approved') | (Attendance.proof_status.is_(None))
            ).count()

        # 4. Overall Attendance Percentage (weighted)
        total_slots = 0
        attended_slots = 0
        for alloc in allocs:
            subj_id = alloc.subject_id
            semester = alloc.class_name
            num_students = Student.query.filter_by(semester=semester).count()
            class_entry = Class.query.filter_by(subject_id=subj_id).first()
            total_classes = class_entry.total_classes if class_entry else 0
            
            total_slots += total_classes * num_students
            
            present_count = Attendance.query.filter(
                Attendance.subject_id == subj_id,
                Attendance.status == 'present'
            ).count()
            approved_proof_count = Attendance.query.filter(
                Attendance.subject_id == subj_id,
                Attendance.status == 'absent',
                Attendance.proof_status == 'approved'
            ).count()
            attended_slots += present_count + approved_proof_count

        overall_pct = round((attended_slots / total_slots * 100), 1) if total_slots > 0 else 100.0

        # 5. Pending Proof Requests
        pending_proofs = 0
        pending_corrections = 0
        if allocated_subject_ids:
            pending_proofs = Attendance.query.filter(
                Attendance.subject_id.in_(allocated_subject_ids),
                Attendance.proof_status == 'pending'
            ).count()
            pending_corrections = AttendanceChangeRequest.query.filter(
                AttendanceChangeRequest.subject_id.in_(allocated_subject_ids),
                AttendanceChangeRequest.status == 'pending'
            ).count()

        # 6. Students Below Threshold
        warning_threshold = float(SystemSettings.get('warning_threshold', '80'))
        students_below_80 = 0
        students = Student.query.filter(Student.semester.in_(allocated_semesters)).all() if allocated_semesters else []
        for s in students:
            student_total = 0
            student_attended = 0
            teacher_subjects_in_sem = [a.subject_id for a in allocs if a.class_name == s.semester]
            for subj_id in teacher_subjects_in_sem:
                class_entry = Class.query.filter_by(subject_id=subj_id).first()
                total_classes = class_entry.total_classes if class_entry else 0
                if total_classes == 0:
                    continue
                student_total += total_classes
                
                present_direct = Attendance.query.filter_by(
                    student_id=s.id, subject_id=subj_id, status='present'
                ).count()
                present_approved = Attendance.query.filter_by(
                    student_id=s.id, subject_id=subj_id,
                    status='absent', proof_status='approved'
                ).count()
                student_attended += present_direct + present_approved
                
            if student_total > 0:
                s_pct = (student_attended / student_total) * 100
                if s_pct < warning_threshold:
                    students_below_80 += 1

        # 7. Subject-wise stats
        subject_stats = []
        for alloc in allocs:
            subj_id = alloc.subject_id
            semester = alloc.class_name
            subj = alloc.subject
            if not subj:
                continue
            class_entry = Class.query.filter_by(subject_id=subj_id).first()
            total_classes = class_entry.total_classes if class_entry else 0
            
            num_students = Student.query.filter_by(semester=semester).count()
            subj_total_slots = total_classes * num_students
            subj_attended_slots = Attendance.query.filter(
                Attendance.subject_id == subj_id,
                Attendance.status == 'present'
            ).count() + Attendance.query.filter(
                Attendance.subject_id == subj_id,
                Attendance.status == 'absent',
                Attendance.proof_status == 'approved'
            ).count()
            
            subj_avg_pct = (subj_attended_slots / subj_total_slots * 100) if subj_total_slots > 0 else 100.0
            
            shortage_count = 0
            students_in_sem = Student.query.filter_by(semester=semester).all()
            for s in students_in_sem:
                if total_classes > 0:
                    att_count = Attendance.query.filter_by(
                        student_id=s.id, subject_id=subj_id, status='present'
                    ).count() + Attendance.query.filter_by(
                        student_id=s.id, subject_id=subj_id, status='absent', proof_status='approved'
                    ).count()
                    s_pct = (att_count / total_classes) * 100
                    if s_pct < warning_threshold:
                        shortage_count += 1
                        
            marked_today = Attendance.query.filter(
                Attendance.subject_id == subj_id,
                Attendance.date == date.today()
            ).first() is not None

            subject_stats.append({
                'subject_id': subj_id,
                'subject_name': subj.name,
                'semester': semester,
                'total_classes': total_classes,
                'avg_attendance': round(subj_avg_pct, 1),
                'shortage_count': shortage_count,
                'marked_today': marked_today
            })

        return jsonify({
            'total_students': total_students,
            'present_today': present_today,
            'absent_today': absent_today,
            'attendance_percentage': overall_pct,
            'pending_proofs': pending_proofs,
            'pending_corrections': pending_corrections,
            'students_shortage': students_below_80,
            'subject_stats': subject_stats
        }), 200

    except Exception as e:
        return jsonify({'error': str(e)}), 500


@teacher_bp.route('/workload', methods=['GET'])
@token_required
def get_teacher_workload():
    """Retrieve workload stats for the logged-in teacher."""
    teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
    if not teacher:
        return jsonify({'error': 'Teacher profile not found'}), 404
        
    allocations = TeacherAllocation.query.filter_by(teacher_id=teacher.id).all()
    subjects_assigned = len(allocations)
    
    semesters = {a.class_name for a in allocations}
    students_count = 0
    if semesters:
        students_count = Student.query.filter(Student.semester.in_(semesters)).count()
        
    subject_ids = [a.subject_id for a in allocations]
    proof_requests = 0
    correction_requests = 0
    if subject_ids:
        proof_requests = Attendance.query.filter(
            Attendance.subject_id.in_(subject_ids),
            Attendance.proof_status == 'pending'
        ).count()
        
        correction_requests = AttendanceChangeRequest.query.filter(
            AttendanceChangeRequest.subject_id.in_(subject_ids),
            AttendanceChangeRequest.status == 'pending'
        ).count()
        
    attendance_pending = 2
    
    return jsonify({
        'subjects_assigned': subjects_assigned,
        'students_count': students_count,
        'attendance_pending': attendance_pending,
        'proof_requests': proof_requests,
        'correction_requests': correction_requests
    }), 200


@teacher_bp.route('/resources', methods=['POST'])
@token_required
def upload_resource():
    """Upload a resource for a subject."""
    teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
    if not teacher:
        return jsonify({'error': 'Teacher profile not found'}), 404
        
    subject_id = request.form.get('subject_id')
    title = request.form.get('title')
    resource_type = request.form.get('resource_type')
    
    if not subject_id or not title or not resource_type:
        return jsonify({'error': 'subject_id, title, and resource_type are required'}), 400
        
    if 'file' not in request.files:
        return jsonify({'error': 'No file uploaded'}), 400
    file = request.files['file']
    if file.filename == '':
        return jsonify({'error': 'No file selected'}), 400
        
    ext = file.filename.rsplit('.', 1)[-1].lower() if '.' in file.filename else ''
    allowed_exts = ('pdf', 'docx', 'doc', 'pptx', 'ppt', 'xls', 'xlsx', 'zip', 'png', 'jpg', 'jpeg')
    if ext not in allowed_exts:
        return jsonify({'error': 'File type not allowed'}), 400
        
    filename = secure_filename(f"res_{subject_id}_{int(datetime.utcnow().timestamp())}_{file.filename}")
    upload_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'uploads')
    os.makedirs(upload_dir, exist_ok=True)
    file_path = os.path.join(upload_dir, filename)
    file.save(file_path)
    
    resource = SubjectResource(
        subject_id=int(subject_id),
        title=title.strip(),
        resource_type=resource_type.strip(),
        file_path=f"/uploads/{filename}"
    )
    db.session.add(resource)
    db.session.commit()
    
    return jsonify({'message': 'Resource uploaded successfully', 'resource': resource.to_dict()}), 201


@teacher_bp.route('/resources', methods=['GET'])
@token_required
def get_resources():
    """Get resources list, optionally filtered by subject."""
    subject_id = request.args.get('subject_id')
    if subject_id:
        resources = SubjectResource.query.filter_by(subject_id=int(subject_id)).order_by(SubjectResource.uploaded_at.desc()).all()
    else:
        resources = SubjectResource.query.order_by(SubjectResource.uploaded_at.desc()).all()
    return jsonify([r.to_dict() for r in resources]), 200


@teacher_bp.route('/resources/<int:resource_id>', methods=['DELETE'])
@token_required
def delete_resource(resource_id):
    """Delete a resource."""
    resource = SubjectResource.query.get(resource_id)
    if not resource:
        return jsonify({'error': 'Resource not found'}), 404
        
    db.session.delete(resource)
    db.session.commit()
    return jsonify({'message': 'Resource deleted successfully'}), 200





@teacher_bp.route('/correction-requests', methods=['GET'])
@token_required
@require_role('teacher')
def get_teacher_correction_requests():
    """Retrieve all student correction requests for the teacher's subjects."""
    teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
    if not teacher:
        return jsonify({'error': 'Teacher profile not found'}), 404
    allocations = TeacherAllocation.query.filter_by(teacher_id=teacher.id).all()
    subject_ids = [a.subject_id for a in allocations]
    if not subject_ids:
        return jsonify([]), 200
    requests = AttendanceChangeRequest.query.filter(
        AttendanceChangeRequest.subject_id.in_(subject_ids)
    ).order_by(AttendanceChangeRequest.created_at.desc()).all()
    return jsonify([r.to_dict() for r in requests]), 200


@teacher_bp.route('/correction-requests/<int:req_id>/review', methods=['POST'])
@token_required
@require_role('teacher')
def review_correction_request(req_id):
    """Approve or reject a student correction request with an optional teacher comment."""
    teacher = Teacher.query.filter_by(user_id=g.current_user.id).first()
    if not teacher:
        return jsonify({'error': 'Teacher profile not found'}), 404
    
    data = request.get_json() or {}
    action = data.get('action', '').strip().lower() # 'approve' | 'reject'
    comment = data.get('comment', '').strip()
    
    if action not in ('approve', 'reject'):
        return jsonify({'error': 'Action must be "approve" or "reject"'}), 400
        
    req = AttendanceChangeRequest.query.get(req_id)
    if not req:
        return jsonify({'error': 'Request not found'}), 404
        
    # Verify teacher owns this subject
    alloc = TeacherAllocation.query.filter_by(teacher_id=teacher.id, subject_id=req.subject_id).first()
    if not alloc:
        return jsonify({'error': 'Unauthorized to review requests for this subject'}), 403
        
    if req.status != 'pending':
        return jsonify({'error': 'Request has already been processed'}), 400
        
    try:
        req.status = 'approved' if action == 'approve' else 'rejected'
        req.reviewed_by = g.current_user.id
        req.reviewed_at = datetime.utcnow()
        req.teacher_comment = comment if comment else None
        
        if action == 'approve':
            record = req.attendance
            old_status = record.status if record else 'None'
            
            if not record:
                # If no record exists, create a new one
                record = Attendance(
                    student_id=Student.query.filter_by(usn=req.student_usn).first().usn,
                    subject_id=req.subject_id,
                    date=req.date,
                    status=req.new_status
                )
                db.session.add(record)
            else:
                record.status = req.new_status
                
            # Log to audit logs
            audit = AttendanceAuditLog(
                teacher_id=g.current_user.id,
                student_usn=req.student_usn,
                subject_id=req.subject_id,
                old_status=old_status,
                new_status=req.new_status
            )
            db.session.add(audit)
            
        db.session.commit()
        return jsonify({'message': f'Correction request {req.status} successfully', 'request': req.to_dict()}), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500

