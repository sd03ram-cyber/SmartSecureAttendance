from flask import Blueprint, request, jsonify, g
from functools import wraps
from datetime import datetime
from database import db
from models import User, Student, Teacher, Subject, Attendance, TeacherShortageWarning, TeacherNotifRead, StudentNotifRead, AttendanceChangeRequest, SubjectResource, Class, SystemSettings
from routes.auth import token_required, require_role
from services.email_service import send_email  # We will put email functions here or in a service later

notifications_bp = Blueprint('notifications', __name__)

# Helpers for teacher shortage calculations (copied from original teacher routes)
def _attendance_weight(subject_obj):
    if subject_obj.subject_type == 'Theory':
        return 1
    elif subject_obj.subject_type == 'Lab':
        return 1.5
    elif subject_obj.subject_type == 'Lab + Theory':
        return 2
    return 1

def send_shortage_email(student, percent, subject_name):
    # Stub: will call our email service send function
    from services.email_service import send_email
    
    threshold = float(SystemSettings.get('shortage_threshold', '75'))
    
    # 1. Student Email
    if student.user and student.user.email:
        body = f"Dear {student.user.name},<br>Your attendance in {subject_name} is {percent}%, which is below the threshold of {threshold}%. Please attend classes regularly.<br>Best regards,<br>Academic Office"
        send_email(student.user.email, "Attendance Shortage Warning", body)
        
    # 2. Parent Email
    if student.parent_email:
        body = f"Dear Parent,<br>This is to inform you that your child, {student.user.name}, has an attendance of {percent}% in {subject_name}, which is below the threshold of {threshold}%.<br>Best regards,<br>Academic Office"
        send_email(student.parent_email, "Attendance Shortage Notification (Parent)", body)

    # 3. Mentor Email
    if student.mentor_email:
        body = f"Dear Mentor,<br>Your mentee, {student.user.name}, has an attendance of {percent}% in {subject_name}.<br>Best regards,<br>Academic Office"
        send_email(student.mentor_email, "Attendance Shortage Notification (Mentor)", body)


@notifications_bp.route('/teacher', methods=['GET'])
@token_required
@require_role('teacher')
def get_teacher_notifications():
    try:
        notifications = []
        # Get allowed subject types based on teacher email
        from models import get_allowed_subject_types
        allowed_types = get_allowed_subject_types(g.current_user.email)

        # 1. Pending proof uploads
        pending = Attendance.query.join(Subject).filter(
            Attendance.proof_file.isnot(None),
            Attendance.proof_status == "pending",
            Subject.subject_type.in_(allowed_types)
        ).all()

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
            from models import TeacherAllocation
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
                        send_shortage_email(s, round(percent, 1), subject_name='All Subjects')
                    
                    if warning:
                        show_notification = True
                        if warning.is_viewed:
                            if warning.last_viewed_at:
                                days_since_viewed = (datetime.utcnow() - warning.last_viewed_at).days
                                if days_since_viewed < 7:
                                    show_notification = False
                                else:
                                    warning.is_viewed = False
                                    db.session.commit()
                            else:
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
                    warning = TeacherShortageWarning.query.filter_by(
                        teacher_id=g.current_user.id,
                        student_id=s.id
                    ).first()
                    if warning:
                        db.session.delete(warning)
                        db.session.commit()

        unread_count = sum(1 for n in notifications if not n.get('read', False))
        return jsonify({
            "count": unread_count,
            "notifications": notifications
        })
    except Exception as e:
        print(f"[ERROR] get_teacher_notifications: {e}")
        return jsonify({"error": str(e)}), 500


@notifications_bp.route('/teacher/seen', methods=['POST'])
@token_required
@require_role('teacher')
def mark_shortage_notification_seen():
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
        return jsonify({"error": str(e)}), 500


@notifications_bp.route('/teacher/read', methods=['POST'])
@token_required
@require_role('teacher')
def mark_notif_read():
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
        return jsonify({'error': str(e)}), 500


@notifications_bp.route('/teacher/read-all', methods=['POST'])
@token_required
@require_role('teacher')
def mark_all_notifs_read():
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
        return jsonify({'error': str(e)}), 500


@notifications_bp.route('/student/<string:student_id>', methods=['GET'])
@token_required
def get_student_notifications(student_id):
    student = Student.query.get(student_id)
    if not student:
        return jsonify({'error': 'Student not found'}), 404

    subjects = Subject.query.filter_by(semester=student.semester).all()
    notifications = []
    subject_ids = [s.id for s in subjects]

    read_notifs = StudentNotifRead.query.filter_by(student_id=student.usn).all()
    read_resources = {r.ref_id for r in read_notifs if r.notif_type == 'resource'}

    for subject in subjects:
        # Low attendance warning
        total_classes = subject.classes.total_classes if subject.classes else 0
        if total_classes > 0:
            present_direct = Attendance.query.filter_by(
                student_id=student_id, subject_id=subject.id, status='present'
            ).count()
            present_approved = Attendance.query.filter_by(
                student_id=student_id, subject_id=subject.id,
                status='absent', proof_status='approved'
            ).count()
            present = present_direct + present_approved

            percentage = round((present / total_classes) * 100, 1)
            if percentage < 75.0:
                notifications.append({
                    'type': 'warning',
                    'subject': subject.name,
                    'subject_name': subject.name,
                    'message': f'Warning: Your attendance in {subject.name} is {percentage}%, which is below the required 75%.',
                    'date': None,
                    'student_id': student_id,
                    'redirect_url': '/student_dashboard.html#records'
                })

        # Absent-marked notifications
        absent_records = Attendance.query.filter(
            Attendance.student_id == student_id,
            Attendance.subject_id == subject.id,
            Attendance.status == 'absent',
            Attendance.proof_status.is_(None),
            (Attendance.student_notif_seen == False) | (Attendance.student_notif_seen.is_(None))
        ).order_by(Attendance.date.desc()).all()

        for record in absent_records:
            date_str = record.date.isoformat()
            notifications.append({
                'type': 'absent',
                'attendance_id': record.id,
                'subject': subject.name,
                'subject_name': subject.name,
                'subject_id': subject.id,
                'message': f'You were marked absent in {subject.name} on {date_str}. Upload proof if applicable.',
                'date': date_str,
                'student_id': student_id,
                'read': bool(record.student_notif_seen),
                'redirect_url': f'/student_dashboard.html?attendance_id={record.id}&date={date_str}&subject_name={subject.name}#records'
            })

        # Proof status notifications
        proof_records = Attendance.query.filter(
            Attendance.student_id == student_id,
            Attendance.subject_id == subject.id,
            Attendance.proof_status.in_(['approved', 'rejected']),
            (Attendance.student_notif_seen == False) | (Attendance.student_notif_seen.is_(None))
        ).order_by(Attendance.date.desc()).all()

        for record in proof_records:
            action = record.proof_status
            date_str = record.date.isoformat()

            if action == 'rejected':
                msg = f'Your proof for {subject.name} on {date_str} was rejected. Please re-upload.'
            else:
                msg = f'Your proof for {subject.name} on {date_str} was approved.'

            teacher_name = 'Unknown Teacher'
            teacher_id = record.approved_by if action == 'approved' else record.rejected_by
            if teacher_id:
                teacher_user = User.query.get(teacher_id)
                if teacher_user:
                    teacher_name = teacher_user.name
            
            teacher_remarks = record.rejection_comment if action == 'rejected' else None
            notif_time = record.approved_at if action == 'approved' else record.rejected_at
            timestamp_str = notif_time.strftime("%b %d, %Y %I:%M %p") if notif_time else None

            notifications.append({
                'type': action,
                'attendance_id': record.id,
                'subject': subject.name,
                'subject_name': subject.name,
                'subject_id': subject.id,
                'message': msg,
                'date': date_str,
                'student_id': student_id,
                'teacher_name': teacher_name,
                'teacher_remarks': teacher_remarks,
                'timestamp': timestamp_str,
                'read': bool(record.student_notif_seen),
                'redirect_url': f'/student_dashboard.html?attendance_id={record.id}&date={date_str}&subject_name={subject.name}&proof_status={action}#records'
            })

        # Correction request status notifications
        corr_records = AttendanceChangeRequest.query.filter(
            AttendanceChangeRequest.student_usn == student.usn,
            AttendanceChangeRequest.subject_id == subject.id,
            AttendanceChangeRequest.status.in_(['approved', 'rejected']),
            (AttendanceChangeRequest.student_notif_seen == False) | (AttendanceChangeRequest.student_notif_seen.is_(None))
        ).order_by(AttendanceChangeRequest.created_at.desc()).all()

        for req in corr_records:
            action = req.status
            date_str = req.date.isoformat()
            
            reviewer_name = 'Unknown Teacher'
            if req.reviewed_by:
                reviewer_user = User.query.get(req.reviewed_by)
                if reviewer_user:
                    reviewer_name = reviewer_user.name
            
            if action == 'rejected':
                msg = f"Your correction request for {subject.name} on {date_str} was rejected."
            else:
                msg = f"Your correction request for {subject.name} on {date_str} was approved."
                
            notif_time = req.reviewed_at or req.created_at
            timestamp_str = notif_time.strftime("%b %d, %Y %I:%M %p") if notif_time else None
            
            notifications.append({
                'type': 'correction_' + action,
                'request_id': req.id,
                'attendance_id': req.attendance_id,
                'subject': subject.name,
                'subject_name': subject.name,
                'subject_id': subject.id,
                'message': msg,
                'date': date_str,
                'student_id': student_id,
                'teacher_name': reviewer_name,
                'teacher_remarks': req.teacher_comment,
                'timestamp': timestamp_str,
                'read': bool(req.student_notif_seen),
                'redirect_url': f'/student_dashboard.html?attendance_id={req.attendance_id}&date={date_str}&subject_name={subject.name}&proof_status={action}#records'
            })

    # Resources notifications
    resources = SubjectResource.query.filter(
        SubjectResource.subject_id.in_(subject_ids)
    ).all()
    for res in resources:
        if res.id not in read_resources:
            notifications.append({
                'type': 'resource',
                'ref_id': res.id,
                'subject': res.subject.name if res.subject else 'Unknown Subject',
                'subject_name': res.subject.name if res.subject else 'Unknown Subject',
                'message': f"New Resource: '{res.title}' ({res.resource_type})",
                'date': res.uploaded_at.isoformat() if res.uploaded_at else None,
                'student_id': student_id,
                'read': False,
                'redirect_url': '/student_dashboard.html#resources'
            })

    def get_notif_date(n):
        d = n.get('date') or n.get('timestamp')
        return d if d else '1970-01-01T00:00:00'
    
    notifications.sort(key=get_notif_date, reverse=True)

    return jsonify({
        'student_id': student_id,
        'notifications': notifications
    }), 200


@notifications_bp.route('/student/seen/<int:attendance_id>', methods=['POST'])
@token_required
def mark_notification_seen(attendance_id):
    record = Attendance.query.get(attendance_id)
    if record:
        record.student_notif_seen = True
        db.session.commit()
    return jsonify({'ok': True, 'attendance_id': attendance_id}), 200


@notifications_bp.route('/student/seen-correction/<int:request_id>', methods=['POST'])
@token_required
def mark_correction_notification_seen(request_id):
    req = AttendanceChangeRequest.query.get(request_id)
    if req:
        req.student_notif_seen = True
        db.session.commit()
    return jsonify({'ok': True, 'request_id': request_id}), 200


@notifications_bp.route('/student/seen-academic', methods=['POST'])
@token_required
def mark_academic_notification_seen():
    student = Student.query.filter_by(user_id=g.current_user.id).first()
    if not student:
        return jsonify({'error': 'Student profile not found'}), 404

    data = request.get_json() or {}
    notif_type = data.get('notif_type')
    ref_id = data.get('ref_id')

    if not notif_type or not ref_id:
        return jsonify({'error': 'notif_type and ref_id are required'}), 400

    if notif_type not in ('resource',):
        return jsonify({'error': 'Invalid notif_type'}), 400

    try:
        existing = StudentNotifRead.query.filter_by(
            student_id=student.usn,
            notif_type=notif_type,
            ref_id=ref_id
        ).first()

        if not existing:
            read_rec = StudentNotifRead(
                student_id=student.usn,
                notif_type=notif_type,
                ref_id=ref_id
            )
            db.session.add(read_rec)
            db.session.commit()
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500
    return jsonify({'ok': True}), 200


@notifications_bp.route('/admin', methods=['GET'])
@token_required
@require_role('admin')
def get_admin_notifications():
    try:
        notifications = []
        # Aggregated HOD notifications:
        # 1. Low attendance shortage students
        all_students = Student.query.all()
        for s in all_students:
            total_all = 0
            present_all = 0
            subjects = Subject.query.filter_by(semester=s.semester).all()
            for subj in subjects:
                weight = _attendance_weight(subj)
                class_entry = Class.query.filter_by(subject_id=subj.id).first()
                total_classes = class_entry.total_classes if class_entry else 0
                if total_classes == 0:
                    continue
                total_all += total_classes * weight
                present_direct = Attendance.query.filter_by(
                    student_id=s.id, subject_id=subj.id, status='present'
                ).count()
                present_approved = Attendance.query.filter_by(
                    student_id=s.id, subject_id=subj.id,
                    status='absent', proof_status='approved'
                ).count()
                present_all += (present_direct + present_approved) * weight

            if total_all > 0:
                percent = (present_all / total_all) * 100
                _shortage_threshold = float(SystemSettings.get('shortage_threshold', '75'))
                if percent < _shortage_threshold:
                    notifications.append({
                        "type": "shortage",
                        "message": f"Student {s.user.name} ({s.usn}) has low attendance: {percent:.1f}%",
                        "student_id": s.id,
                        "student_name": s.user.name,
                        "usn": s.usn,
                        "subject": "All",
                        "read": False,
                        "redirect_url": f"/admin_dashboard.html?student_id={s.id}#section-reports"
                    })

        # 2. Pending proofs
        pending_proofs = Attendance.query.filter(
            Attendance.proof_file.isnot(None),
            Attendance.proof_status == 'pending'
        ).all()
        for p in pending_proofs:
            notifications.append({
                "type": "proof",
                "attendance_id": p.id,
                "message": f"Pending proof review: {p.student.user.name} ({p.student_usn})",
                "student_id": p.student_id,
                "student_name": p.student.user.name if p.student and p.student.user else "Unknown",
                "usn": p.student_usn,
                "read": False,
                "redirect_url": f"/admin_dashboard.html?open_proof={p.id}#section-home"
            })

        # 3. Pending corrections
        pending_corrs = AttendanceChangeRequest.query.filter_by(status='pending').all()
        for c in pending_corrs:
            notifications.append({
                "type": "correction",
                "request_id": c.id,
                "message": f"Pending correction request: {c.student.user.name} ({c.student_usn})",
                "student_id": c.student_usn,
                "student_name": c.student.user.name if c.student and c.student.user else "Unknown",
                "usn": c.student_usn,
                "read": False,
                "redirect_url": f"/admin_dashboard.html#section-requests"
            })

        return jsonify({
            'notifications': notifications,
            'count': len(notifications)
        }), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500
