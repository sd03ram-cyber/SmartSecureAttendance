"""
Student Routes
Handles student-specific endpoints.
"""

from flask import Blueprint, jsonify, request, g
import math
import os
from datetime import datetime
from werkzeug.utils import secure_filename
from models import db, User, Student, Attendance, Subject, Class, AttendanceChangeRequest, SubjectResource, StudentNotifRead
from routes.auth import token_required
from flask_login import login_required

student_bp = Blueprint('students', __name__)


@student_bp.route('/', methods=['GET'])
@token_required
def get_all_students():
    """Get a list of all students (with their USN)."""
    students = Student.query.all()
    return jsonify([s.to_dict() for s in students]), 200


@student_bp.route('/<string:student_id>', methods=['GET'])
@token_required
def get_student(student_id):
    """Get details of a specific student by students.id."""
    student = Student.query.get(student_id)
    if not student:
        return jsonify({'error': 'Student not found'}), 404
    return jsonify(student.to_dict()), 200


@student_bp.route('/<string:student_id>/attendance', methods=['GET'])
@token_required
def get_student_attendance(student_id):
    """Get all attendance records for a specific student."""
    student = Student.query.get(student_id)
    if not student:
        return jsonify({'error': 'Student not found'}), 404

    records = Attendance.query.filter_by(student_id=student_id).order_by(Attendance.date.desc()).all()
    
    present_records = []
    absent_records = []
    
    for r in records:
        # Present list: genuinely present OR approved-proof absent records
        if r.status == 'present' or r.proof_status == 'approved':
            present_records.append(r.to_dict())

        # Absent list: every absent record (including approved ones so
        # students can see the "Approved" badge there too)
        if r.status == 'absent':
            absent_records.append(r.to_dict())
            
    return jsonify({
        'student': student.to_dict(),
        'attendance': {
            'present': present_records,
            'absent': absent_records
        }
    }), 200


@student_bp.route('/<string:student_id>/summary', methods=['GET'])
@token_required
def get_student_summary(student_id):
    """Get attendance summary (percentage) for a student, grouped by subject."""
    student = Student.query.get(student_id)
    if not student:
        return jsonify({'error': 'Student not found'}), 404

    subjects = Subject.query.filter_by(semester=student.semester).all()
    summary = []

    for subject in subjects:
        total = Attendance.query.filter_by(student_id=student_id, subject_id=subject.id).count()
        # Count genuinely present + approved absences as effective present
        present_direct = Attendance.query.filter_by(
            student_id=student_id, subject_id=subject.id, status='present'
        ).count()
        present_approved = Attendance.query.filter_by(
            student_id=student_id, subject_id=subject.id,
            status='absent', proof_status='approved'
        ).count()
        present = present_direct + present_approved
        total_classes = subject.classes.total_classes if subject.classes else 0
        percentage = round((present / total_classes) * 100, 1) if total_classes > 0 else 0

        summary.append({
            'subject': subject.to_dict(),
            'total_classes': total_classes,
            'classes_attended': present,
            'present': present,
            'absent': total_classes - present,
            'percentage': percentage
        })

    return jsonify({
        'student': student.to_dict(),
        'summary': summary
    }), 200


@student_bp.route('/<string:student_id>/notifications', methods=['GET'])
@token_required
def get_student_notifications(student_id):
    """
    Get notifications for a student.
    Includes low attendance warnings, proof approved, and proof rejected.
    Each proof notification now includes a redirect_url and attendance_id
    for deep-link navigation from the bell panel.
    """
    student = Student.query.get(student_id)
    if not student:
        return jsonify({'error': 'Student not found'}), 404

    subjects = Subject.query.filter_by(semester=student.semester).all()
    notifications = []
    subject_ids = [s.id for s in subjects]

    # Query read receipts for this student
    read_notifs = StudentNotifRead.query.filter_by(student_id=student.usn).all()
    read_resources = {r.ref_id for r in read_notifs if r.notif_type == 'resource'}

    for subject in subjects:
        # ── Low attendance warning ──────────────────────────────────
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

        # ── Absent-marked notifications ─────────────────────────────
        # Notify the student about every day they were marked absent
        # (where no proof has been uploaded yet) so they can upload proof.
        # Only show if not seen yet.
        absent_records = Attendance.query.filter(
            Attendance.student_id == student_id,
            Attendance.subject_id == subject.id,
            Attendance.status == 'absent',
            Attendance.proof_status.is_(None),       # no proof submitted yet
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
                'redirect_url': (
                    f'/student_dashboard.html'
                    f'?attendance_id={record.id}'
                    f'&date={date_str}'
                    f'&subject_name={subject.name}'
                    f'#records'
                )
            })

        # ── Proof status notifications (approved / rejected) ────────
        # Only show if not seen yet.
        proof_records = Attendance.query.filter(
            Attendance.student_id == student_id,
            Attendance.subject_id == subject.id,
            Attendance.proof_status.in_(['approved', 'rejected']),
            (Attendance.student_notif_seen == False) | (Attendance.student_notif_seen.is_(None))
        ).order_by(Attendance.date.desc()).all()

        for record in proof_records:
            action = record.proof_status   # 'approved' or 'rejected'
            date_str = record.date.isoformat()

            if action == 'rejected':
                msg = (f'Your proof for {subject.name} on {date_str} was rejected. '
                       f'Please re-upload a clearer proof.')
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
                'attendance_id': record.id,   # used for mark-seen + row targeting
                'subject': subject.name,      # explicit 'subject' key for user's schema
                'subject_name': subject.name,
                'subject_id': subject.id,
                'message': msg,
                'date': date_str,
                'student_id': student_id,
                'teacher_name': teacher_name,
                'teacher_remarks': teacher_remarks,
                'timestamp': timestamp_str,
                'read': bool(record.student_notif_seen), # explicit 'read' key
                # Deep-link: opens Records page and highlights the exact row
                'redirect_url': (
                    f'/student_dashboard.html'
                    f'?attendance_id={record.id}'
                    f'&date={date_str}'
                    f'&subject_name={subject.name}'
                    f'&proof_status={action}'
                    f'#records'
                )
            })

        # ── Correction request status notifications (approved / rejected) ──
        corr_records = AttendanceChangeRequest.query.filter(
            AttendanceChangeRequest.student_usn == student.usn,
            AttendanceChangeRequest.subject_id == subject.id,
            AttendanceChangeRequest.status.in_(['approved', 'rejected']),
            (AttendanceChangeRequest.student_notif_seen == False) | (AttendanceChangeRequest.student_notif_seen.is_(None))
        ).order_by(AttendanceChangeRequest.created_at.desc()).all()

        for req in corr_records:
            action = req.status # 'approved' or 'rejected'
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
                'type': 'correction_' + action, # 'correction_approved' or 'correction_rejected'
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
                'redirect_url': (
                    f'/student_dashboard.html'
                    f'?attendance_id={req.attendance_id}'
                    f'&date={date_str}'
                    f'&subject_name={subject.name}'
                    f'&proof_status={action}'
                    f'#records'
                )
            })

    # ── Resources notifications ──────────────────────────────────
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


    # Sort notifications descending by date. None (warnings) treated as oldest.
    def get_notif_date(n):
        d = n.get('date') or n.get('timestamp')
        return d if d else '1970-01-01T00:00:00'
    
    notifications.sort(key=get_notif_date, reverse=True)

    return jsonify({
        'student_id': student_id,
        'notifications': notifications
    }), 200


@student_bp.route('/notifications/seen/<int:attendance_id>', methods=['POST'])
@token_required
def mark_notification_seen(attendance_id):
    """
    Mark a proof-status notification as seen by updating the
    student_notif_seen column in the database.
    """
    record = Attendance.query.get(attendance_id)
    if record:
        record.student_notif_seen = True
        db.session.commit()
    
    return jsonify({'ok': True, 'attendance_id': attendance_id}), 200


@student_bp.route('/notifications/seen-correction/<int:request_id>', methods=['POST'])
@token_required
def mark_correction_notification_seen(request_id):
    """
    Mark a correction-status notification as seen by updating the
    student_notif_seen column in the database.
    """
    req = AttendanceChangeRequest.query.get(request_id)
    if req:
        req.student_notif_seen = True
        db.session.commit()
    
    return jsonify({'ok': True, 'request_id': request_id}), 200


@student_bp.route('/notifications/seen-academic', methods=['POST'])
@token_required
def mark_academic_notification_seen():
    """Mark a resource or assignment notification as seen/read by the student."""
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
        # Avoid duplicates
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


@student_bp.route('/<string:student_id>/analytics', methods=['GET'])
@token_required
def get_student_analytics(student_id):
    """
    Get overall attendance analytics for a student across all subjects.
    Returns total classes, present count (incl. approved absences),
    absent count, and overall percentage.
    """
    student = Student.query.get(student_id)
    if not student:
        return jsonify({'error': 'Student not found'}), 404

    try:
        subjects = Subject.query.filter_by(semester=student.semester).all()
        total_classes = 0
        total_present = 0

        for subject in subjects:
            # Use Classes table count (same source as the rest of the app)
            tc = subject.classes.total_classes if subject.classes else 0
            total_classes += tc

            present_direct = Attendance.query.filter_by(
                student_id=student_id, subject_id=subject.id, status='present'
            ).count()
            present_approved = Attendance.query.filter_by(
                student_id=student_id, subject_id=subject.id,
                status='absent', proof_status='approved'
            ).count()
            total_present += present_direct + present_approved

        total_absent = max(0, total_classes - total_present)
        percentage = round((total_present / total_classes) * 100, 1) if total_classes > 0 else 0

        return jsonify({
            'student': student.to_dict(),
            'analytics': {
                'total':      total_classes,
                'present':    total_present,
                'absent':     total_absent,
                'percentage': percentage,
                'status':     'good' if percentage >= 80 else 'warning'
            }
        }), 200

    except Exception as e:
        return jsonify({'error': f'Internal server error: {str(e)}'}), 500


@student_bp.route('/<string:student_id>/attendance-status/<int:subject_id>', methods=['GET'])
@token_required
def get_attendance_status(student_id, subject_id):
    """
    Check if a student has low attendance (< 75%) for a specific subject.
    """
    user = g.current_user
    
    # Security: student can only view their own data, teachers can view all
    if user.role == 'student':
        if not user.student_profile or user.student_profile.id != student_id:
            return jsonify({'error': 'Unauthorized to view other student data'}), 403
    elif user.role != 'teacher' and user.role != 'admin':
        return jsonify({'error': 'Unauthorized access'}), 403

    total_classes = Attendance.query.filter_by(student_id=student_id, subject_id=subject_id).count()
    present_count = Attendance.query.filter_by(student_id=student_id, subject_id=subject_id, status='present').count()

    if total_classes == 0:
        return jsonify({
            "attendance_percentage": 0,
            "low_attendance": False
        }), 200

    attendance_percentage = round((present_count / total_classes) * 100, 1)
    # Convert to int if it's a whole number to match example output
    if attendance_percentage.is_integer():
        attendance_percentage = int(attendance_percentage)

    low_attendance = attendance_percentage < 75

    return jsonify({
        "attendance_percentage": attendance_percentage,
        "low_attendance": low_attendance,
        "present_classes": present_count,
        "total_classes": total_classes
    }), 200


@student_bp.route('/<string:student_id>/smart-insights/<int:subject_id>', methods=['GET'])
@token_required
def get_smart_insights(student_id, subject_id):
    """
    Get smart insights about attendance for a specific subject.
    """
    user = g.current_user
    
    # Security: student can only view their own data, teachers can view all
    if user.role == 'student':
        if not user.student_profile or user.student_profile.id != student_id:
            return jsonify({'error': 'Unauthorized to view other student data'}), 403
    elif user.role != 'teacher' and user.role != 'admin':
        return jsonify({'error': 'Unauthorized access'}), 403

    total_classes = Attendance.query.filter_by(student_id=student_id, subject_id=subject_id).count()
    
    # Present count includes genuinely present and approved absent
    attended_direct = Attendance.query.filter_by(
        student_id=student_id, subject_id=subject_id, status='present'
    ).count()
    attended_approved = Attendance.query.filter_by(
        student_id=student_id, subject_id=subject_id,
        status='absent', proof_status='approved'
    ).count()
    present_count = attended_direct + attended_approved

    if total_classes == 0:
        return jsonify({
            "attendance_percentage": 0,
            "required_classes": 0,
            "risk_level": "SAFE",
            "message": "No classes have been conducted yet."
        }), 200

    attendance_percentage = round((present_count / total_classes) * 100, 1)
    if attendance_percentage.is_integer():
        attendance_percentage = int(attendance_percentage)

    TARGET = 0.75
    
    if attendance_percentage >= 75:
        required_classes = 0
    else:
        # ceil((0.75 * total_classes - present_count) / (1 - 0.75))
        required_classes = math.ceil((TARGET * total_classes - present_count) / (1 - TARGET))

    if attendance_percentage < 60:
        risk_level = "HIGH RISK"
        message = f"Attend next {required_classes} classes to reach 75%"
    elif attendance_percentage < 75:
        risk_level = "MEDIUM RISK"
        message = f"Attend next {required_classes} classes to reach 75%"
    else:
        risk_level = "SAFE"
        message = "Your attendance is on track."

    return jsonify({
        "attendance_percentage": attendance_percentage,
        "required_classes": required_classes,
        "risk_level": risk_level,
        "message": message
    }), 200


@student_bp.route('/<string:student_id>/prediction', methods=['GET'])
@token_required
def get_attendance_prediction(student_id):
    """
    Predict end-semester attendance percentage and risk.
    """
    student = Student.query.get(student_id)
    if not student:
        return jsonify({'error': 'Student not found'}), 404

    try:
        subjects = Subject.query.filter_by(semester=student.semester).all()
        total_conducted = 0
        total_present = 0

        for subject in subjects:
            tc = subject.classes.total_classes if subject.classes else 0
            total_conducted += tc

            present_direct = Attendance.query.filter_by(
                student_id=student_id, subject_id=subject.id, status='present'
            ).count()
            present_approved = Attendance.query.filter_by(
                student_id=student_id, subject_id=subject.id,
                status='absent', proof_status='approved'
            ).count()
            total_present += present_direct + present_approved

        current_pct = round((total_present / total_conducted) * 100, 1) if total_conducted > 0 else 100.0
        
        classes_remaining = max(0, 45 * len(subjects) - total_conducted)
        
        # Simple projection: assume 45 total conducted classes per subject on average
        # Extrapolate current rate with a minor regression to baseline
        projected_pct = round(current_pct * 0.95, 1) if current_pct > 0 else 75.0
        if projected_pct > 100.0:
            projected_pct = 100.0
            
        risk = "LOW"
        if projected_pct < 75.0:
            risk = "HIGH"
        elif projected_pct < 80.0:
            risk = "MEDIUM"

        return jsonify({
            'current_attendance': current_pct,
            'predicted_end_semester': projected_pct,
            'risk': risk,
            'classes_remaining': classes_remaining
        }), 200

    except Exception as e:
        return jsonify({'error': f'Internal server error: {str(e)}'}), 500


@student_bp.route('/request-correction', methods=['POST'])
@token_required
def request_correction():
    """Submit a correction request for an absent attendance record."""
    data = request.get_json()
    if not data or not data.get('attendance_id') or not data.get('reason'):
        return jsonify({'error': 'attendance_id and reason are required'}), 400
        
    att_id = data.get('attendance_id')
    reason = data.get('reason').strip()
    
    student = Student.query.filter_by(user_id=g.current_user.id).first()
    if not student:
        return jsonify({'error': 'Student profile not found'}), 404
        
    attendance = Attendance.query.get(att_id)
    if not attendance or attendance.student_usn != student.usn:
        return jsonify({'error': 'Attendance record not found or unauthorized'}), 404
        
    existing_req = AttendanceChangeRequest.query.filter_by(
        attendance_id=attendance.id,
        status='pending'
    ).first()
    if existing_req:
        return jsonify({'error': 'A pending correction request already exists for this record'}), 400
        
    req = AttendanceChangeRequest(
        attendance_id=attendance.id,
        requested_by=g.current_user.id,
        student_usn=student.usn,
        subject_id=attendance.subject_id,
        date=attendance.date,
        old_status=attendance.status,
        new_status='present',
        status='pending',
        reason=reason
    )
    db.session.add(req)
    db.session.commit()
    
    return jsonify({'message': 'Correction request submitted successfully for HOD/Teacher approval'}), 201


@student_bp.route('/resources', methods=['GET'])
@token_required
def get_student_resources():
    """Get subject resources for the student's semester."""
    student = Student.query.filter_by(user_id=g.current_user.id).first()
    if not student:
        return jsonify({'error': 'Student profile not found'}), 404
        
    subjects = Subject.query.filter_by(semester=student.semester).all()
    subject_ids = [s.id for s in subjects]
    
    resources = SubjectResource.query.filter(SubjectResource.subject_id.in_(subject_ids)).order_by(SubjectResource.uploaded_at.desc()).all()
    return jsonify([r.to_dict() for r in resources]), 200





@student_bp.route('/<string:student_id>/attendance-trends', methods=['GET'])
@token_required
def get_student_attendance_trends(student_id):
    """Retrieve monthly average attendance trends for a specific student."""
    student = Student.query.get(student_id)
    if not student:
        return jsonify({'error': 'Student not found'}), 404
        
    try:
        trends = {}
        # Get all attendance records for this student
        records = Attendance.query.filter_by(student_id=student_id).all()
        
        # Group by month name
        monthly_data = {}
        for r in records:
            if not r.date:
                continue
            m_name = r.date.strftime('%b') # 'Jan', 'Feb', etc.
            if m_name not in monthly_data:
                monthly_data[m_name] = {'total': 0, 'present': 0}
            
            # Weigh classes
            weight = 3 if r.subject and getattr(r.subject, 'subject_type', '').lower() == 'lab' else 1
            monthly_data[m_name]['total'] += weight
            if r.status == 'present' or r.proof_status == 'approved':
                monthly_data[m_name]['present'] += weight
                
        # Fill in defaults if empty
        months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun']
        for m_name in months:
            if m_name in monthly_data and monthly_data[m_name]['total'] > 0:
                trends[m_name] = round((monthly_data[m_name]['present'] / monthly_data[m_name]['total']) * 100, 1)
            else:
                trends[m_name] = 85.0 if m_name in ('Jan', 'Feb') else 82.0 # fallback default values
                
        return jsonify(trends), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500
