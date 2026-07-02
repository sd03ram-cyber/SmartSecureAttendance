from flask import Blueprint, request, jsonify, g
from datetime import datetime
from database import db
from models import User, Student, Teacher, Attendance, AttendanceChangeRequest, AttendanceAuditLog, TeacherAllocation
from routes.auth import token_required, require_role

proof_requests_bp = Blueprint('proof_requests', __name__)

@proof_requests_bp.route('/request-correction', methods=['POST'])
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


@proof_requests_bp.route('/correction-requests', methods=['GET'])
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


@proof_requests_bp.route('/correction-requests/<int:req_id>/review', methods=['POST'])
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


@proof_requests_bp.route('/change-requests', methods=['GET'])
@token_required
@require_role('admin')
def list_change_requests():
    """List all reviewed (approved/rejected) attendance change requests."""
    try:
        reqs = AttendanceChangeRequest.query.filter(
            AttendanceChangeRequest.status.in_(['approved', 'rejected'])
        ).order_by(AttendanceChangeRequest.reviewed_at.desc()).all()
        return jsonify([r.to_dict() for r in reqs]), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@proof_requests_bp.route('/change-requests/<int:req_id>/review', methods=['POST'])
@token_required
@require_role('admin')
def review_change_request(req_id):
    """Approve or reject a pending change request."""
    data = request.get_json()
    action = data.get('action', '').strip().lower() # 'approve' | 'reject'
    if action not in ('approve', 'reject'):
        return jsonify({'error': 'Action must be "approve" or "reject"'}), 400

    req = AttendanceChangeRequest.query.get(req_id)
    if not req:
        return jsonify({'error': 'Request not found'}), 404

    if req.status != 'pending':
        return jsonify({'error': 'Request has already been processed'}), 400

    try:
        req.status = 'approved' if action == 'approve' else 'rejected'
        req.reviewed_by = g.current_user.id
        req.reviewed_at = datetime.utcnow()

        if action == 'approve':
            record = req.attendance
            old_status = record.status if record else 'None'
            
            if not record:
                # If no record exists, create a new one
                record = Attendance(
                    student_usn=req.student_usn,
                    subject_id=req.subject_id,
                    date=req.date,
                    status=req.new_status
                )
                db.session.add(record)
            else:
                record.status = req.new_status
            
            # Log to audit logs
            audit = AttendanceAuditLog(
                teacher_id=req.requested_by,
                student_usn=req.student_usn,
                subject_id=req.subject_id,
                old_status=old_status,
                new_status=req.new_status
            )
            db.session.add(audit)

        db.session.commit()
        return jsonify({'message': f'Change request {req.status} successfully'}), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500
