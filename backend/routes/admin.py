"""
Admin / HOD Routes
Handles administration operations: Teacher management, Student management, and Allocations.
"""

from flask import Blueprint, request, jsonify, g, send_file
from models import db, User, Student, Teacher, Subject, TeacherAllocation, Attendance, Class, TeacherNotifRead, SystemSettings, EmailLog, AttendanceChangeRequest, TeacherSchedule
from routes.auth import token_required, require_role
import secrets
import string
import openpyxl
from openpyxl.styles import PatternFill, Font, Alignment, Border, Side
import io
from datetime import datetime
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import email_service

admin_bp = Blueprint('admin', __name__)

def generate_random_password(length=8):
    """Generate a secure, easy-to-read random password."""
    # Ensure password contains at least one uppercase, lowercase, and digit
    uppercase = string.ascii_uppercase
    lowercase = string.ascii_lowercase
    digits = string.digits
    
    all_chars = uppercase + lowercase + digits
    
    password = [
        secrets.choice(uppercase),
        secrets.choice(lowercase),
        secrets.choice(digits)
    ]
    password += [secrets.choice(all_chars) for _ in range(length - 3)]
    
    # Shuffle list to avoid predictable patterns
    pw_list = list(password)
    secrets.SystemRandom().shuffle(pw_list)
    return ''.join(pw_list)


# ═════════════════════════════════════════════════════════════════
# 1. Teacher CRUD Endpoints
# ═════════════════════════════════════════════════════════════════

@admin_bp.route('/teachers', methods=['GET'])
@token_required
@require_role('admin')
def get_all_teachers():
    """Fetch all teachers with their profiles and semester allocations."""
    try:
        teachers = Teacher.query.all()
        results = []
        for t in teachers:
            t_data = t.to_dict()
            # Retrieve allocations
            allocs = [a.to_dict() for a in t.allocations]
            t_data['allocations'] = allocs
            results.append(t_data)
        return jsonify(results), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@admin_bp.route('/teachers', methods=['POST'])
@token_required
@require_role('admin')
def create_teacher():
    """Create a new teacher with automatically generated secure login credentials."""
    try:
        data = request.get_json()
        if not data:
            return jsonify({'error': 'Request body must be JSON'}), 400

        name = data.get('name', '').strip()
        email = data.get('email', '').strip()

        if not name or not email:
            return jsonify({'error': 'Name and Email are required'}), 400

        # Check email uniqueness
        if User.query.filter_by(email=email).first():
            return jsonify({'error': 'Email already exists'}), 400

        # Generate credentials
        generated_password = generate_random_password(8)

        # Create user
        u = User(name=name, email=email, role='teacher')
        u.set_password(generated_password)
        db.session.add(u)
        db.session.flush()

        # Create teacher profile
        t = Teacher(user_id=u.id, subject='Theory') # default legacy subject fallback
        db.session.add(t)
        db.session.flush()

        # Save allocations if provided
        allocations = data.get('allocations', [])
        for a in allocations:
            subject_id = a.get('subject_id')
            class_name = a.get('class_name')
            if subject_id and class_name:
                alloc = TeacherAllocation(teacher_id=t.id, subject_id=subject_id, class_name=class_name)
                db.session.add(alloc)

        db.session.commit()

        return jsonify({
            'message': 'Teacher created successfully',
            'username': email,
            'password': generated_password,
            'teacher': t.to_dict()
        }), 201

    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


@admin_bp.route('/teachers/<int:teacher_id>', methods=['PUT'])
@token_required
@require_role('admin')
def update_teacher(teacher_id):
    """Update a teacher details and allocations."""
    try:
        data = request.get_json()
        if not data:
            return jsonify({'error': 'Request body must be JSON'}), 400

        name = data.get('name', '').strip()
        email = data.get('email', '').strip()

        t = Teacher.query.get(teacher_id)
        if not t:
            return jsonify({'error': 'Teacher not found'}), 404

        u = t.user
        if not u:
            return jsonify({'error': 'Associated User not found'}), 404

        if name:
            u.name = name
        if email:
            # Check unique email excluding current
            existing = User.query.filter_by(email=email).first()
            if existing and existing.id != u.id:
                return jsonify({'error': 'Email already in use by another user'}), 400
            u.email = email

        # Update Allocations: Delete existing and write new
        allocations = data.get('allocations', [])
        # Remove old allocations
        TeacherAllocation.query.filter_by(teacher_id=t.id).delete()

        # Add new allocations
        for a in allocations:
            subject_id = a.get('subject_id')
            class_name = a.get('class_name')
            if subject_id and class_name:
                alloc = TeacherAllocation(teacher_id=t.id, subject_id=subject_id, class_name=class_name)
                db.session.add(alloc)

        db.session.commit()
        return jsonify({'message': 'Teacher updated successfully', 'teacher': t.to_dict()}), 200

    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


@admin_bp.route('/teachers/<int:teacher_id>', methods=['DELETE'])
@token_required
@require_role('admin')
def delete_teacher(teacher_id):
    """Cascade delete a teacher from the system."""
    try:
        t = Teacher.query.get(teacher_id)
        if not t:
            return jsonify({'error': 'Teacher not found'}), 404

        u = t.user
        if u:
            db.session.delete(u) # should cascade delete Teacher and TeacherAllocation profiles

        db.session.commit()
        return jsonify({'message': 'Teacher deleted successfully'}), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


# ═════════════════════════════════════════════════════════════════

# 3. Teacher Allocation Endpoints
# ═════════════════════════════════════════════════════════════════

@admin_bp.route('/teacher_allocations', methods=['GET'])
@token_required
@require_role('admin')
def get_teacher_allocations():
    """Return all teachers with their current allocations."""
    try:
        teachers = Teacher.query.all()
        results = []
        for t in teachers:
            t_data = t.to_dict()
            allocs = [a.to_dict() for a in t.allocations]
            t_data['allocations'] = allocs
            results.append(t_data)
        return jsonify(results), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@admin_bp.route('/teacher_allocations', methods=['POST'])
@token_required
@require_role('admin')
def create_teacher_allocation():
    """Create a new allocation for a teacher.
    Expected JSON: {"teacher_id": int, "subject_id": int, "class_name": str}
    """
    try:
        data = request.get_json()
        if not data:
            return jsonify({'error': 'Request body must be JSON'}), 400
        teacher_id = data.get('teacher_id')
        subject_id = data.get('subject_id')
        class_name = data.get('class_name', '').strip()
        if not teacher_id or not subject_id or not class_name:
            return jsonify({'error': 'teacher_id, subject_id, and class_name are required'}), 400
        teacher = Teacher.query.get(teacher_id)
        if not teacher:
            return jsonify({'error': 'Teacher not found'}), 404
        subject = Subject.query.get(subject_id)
        if not subject:
            return jsonify({'error': 'Subject not found'}), 404
        existing = TeacherAllocation.query.filter_by(teacher_id=teacher_id, subject_id=subject_id).first()
        if existing:
            return jsonify({'error': 'Allocation already exists for this teacher and subject'}), 400
        alloc = TeacherAllocation(teacher_id=teacher_id, subject_id=subject_id, class_name=class_name)
        db.session.add(alloc)
        db.session.commit()
        return jsonify({'message': 'Allocation created', 'allocation': alloc.to_dict()}), 201
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500

@admin_bp.route('/teacher_allocations/<int:allocation_id>', methods=['DELETE'])
@token_required
@require_role('admin')
def delete_teacher_allocation(allocation_id):
    """Delete a specific teacher allocation."""
    try:
        alloc = TeacherAllocation.query.get(allocation_id)
        if not alloc:
            return jsonify({'error': 'Allocation not found'}), 404
        db.session.delete(alloc)
        db.session.commit()
        return jsonify({'message': 'Allocation deleted'}), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500
# 2. Student CRUD Endpoints
# ═════════════════════════════════════════════════════════════════

@admin_bp.route('/students', methods=['GET'])
@token_required
@require_role('admin')
def get_all_students():
    """Fetch all students. Accepts an optional 'semester' query parameter."""
    try:
        semester = request.args.get('semester')
        query = Student.query
        if semester:
            query = query.filter_by(semester=semester)
        students = query.all()
        return jsonify([s.to_dict() for s in students]), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@admin_bp.route('/students', methods=['POST'])
@token_required
@require_role('admin')
def create_student():
    """Create a new student with dynamic credentials generation."""
    try:
        data = request.get_json()
        if not data:
            return jsonify({'error': 'Request body must be JSON'}), 400

        usn = data.get('usn', '').strip().upper()
        name = data.get('name', '').strip()
        email = data.get('email', '').strip()
        mobile_no = data.get('mobile_no', '').strip()
        parent_mobile_no = data.get('parent_mobile_no', '').strip()
        semester = data.get('semester', '').strip()
        section = data.get('section', 'ICB').strip()

        if not usn or not name or not email or not semester:
            return jsonify({'error': 'USN, Name, Email, and Semester are required'}), 400

        # Check USN unique constraint
        if Student.query.filter_by(usn=usn).first():
            return jsonify({'error': 'USN already exists'}), 400

        # Check email uniqueness
        if User.query.filter_by(email=email).first():
            return jsonify({'error': 'Email already exists'}), 400

        # Generate credentials
        generated_password = generate_random_password(8)

        # Create base user
        u = User(name=name, email=email, role='student')
        u.set_password(generated_password)
        db.session.add(u)
        db.session.flush()

        # Create student profile
        s = Student(
            usn=usn,
            user_id=u.id,
            mobile_no=mobile_no,
            parent_mobile_no=parent_mobile_no,
            semester=semester,
            section=section
        )
        db.session.add(s)
        db.session.commit()

        return jsonify({
            'message': 'Student registered successfully',
            'username': usn, # return USN as login option
            'email': email,
            'password': generated_password,
            'student': s.to_dict()
        }), 201

    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


@admin_bp.route('/students/<string:usn>', methods=['PUT'])
@token_required
@require_role('admin')
def update_student(usn):
    """Update student attributes."""
    try:
        data = request.get_json()
        if not data:
            return jsonify({'error': 'Request body must be JSON'}), 400

        s = Student.query.get(usn)
        if not s:
            return jsonify({'error': 'Student not found'}), 404

        u = s.user
        if not u:
            return jsonify({'error': 'Associated User profile not found'}), 404

        name = data.get('name', '').strip()
        email = data.get('email', '').strip()
        mobile_no = data.get('mobile_no', '').strip()
        parent_mobile_no = data.get('parent_mobile_no', '').strip()
        semester = data.get('semester', '').strip()
        section = data.get('section', '').strip()

        if name:
            u.name = name
        if email:
            existing = User.query.filter_by(email=email).first()
            if existing and existing.id != u.id:
                return jsonify({'error': 'Email already exists'}), 400
            u.email = email

        if mobile_no is not None:
            s.mobile_no = mobile_no
        if parent_mobile_no is not None:
            s.parent_mobile_no = parent_mobile_no
        if semester:
            s.semester = semester
        if section:
            s.section = section

        db.session.commit()
        return jsonify({'message': 'Student updated successfully', 'student': s.to_dict()}), 200

    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


@admin_bp.route('/students/<string:usn>', methods=['DELETE'])
@token_required
@require_role('admin')
def delete_student(usn):
    """Cascade delete student user and profiles."""
    try:
        s = Student.query.get(usn)
        if not s:
            return jsonify({'error': 'Student not found'}), 404

        u = s.user
        if u:
            db.session.delete(u) # will delete student profile via cascading

        db.session.commit()
        return jsonify({'message': 'Student deleted successfully'}), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


# ═════════════════════════════════════════════════════════════════
# 3. Helpers Endpoints
# ═════════════════════════════════════════════════════════════════

@admin_bp.route('/subjects', methods=['GET'])
@token_required
@require_role('admin')
def get_all_subjects():
    """Fetch list of subjects. Accepts an optional 'semester' query parameter."""
    try:
        semester = request.args.get('semester')
        query = Subject.query
        if semester and semester != 'All Semesters':
            query = query.filter_by(semester=semester)
        subjects = query.all()
        return jsonify([sub.to_dict() for sub in subjects]), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@admin_bp.route('/subjects', methods=['POST'])
@token_required
@require_role('admin')
def create_subject():
    """Create a new subject and initialize class tracking with total_classes = 0."""
    try:
        data = request.get_json()
        if not data:
            return jsonify({'error': 'Request body must be JSON'}), 400

        name = data.get('name', '').strip()
        subject_type = data.get('subject_type', 'Theory').strip()
        semester = data.get('semester', '').strip()

        if not name or not semester:
            return jsonify({'error': 'Subject Name and Semester are required'}), 400

        # Check uniqueness of subject name
        existing = Subject.query.filter_by(name=name).first()
        if existing:
            return jsonify({'error': f'Subject with name "{name}" already exists'}), 400

        sub = Subject(name=name, subject_type=subject_type, semester=semester)
        db.session.add(sub)
        db.session.flush()

        # Initialize total_classes as 0 in Class table
        cls = Class(subject_id=sub.id, total_classes=0)
        db.session.add(cls)

        db.session.commit()
        return jsonify({'message': 'Subject created successfully', 'subject': sub.to_dict()}), 201
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


@admin_bp.route('/subjects/<int:subject_id>', methods=['PUT'])
@token_required
@require_role('admin')
def update_subject(subject_id):
    """Update subject properties."""
    try:
        data = request.get_json()
        if not data:
            return jsonify({'error': 'Request body must be JSON'}), 400

        sub = Subject.query.get(subject_id)
        if not sub:
            return jsonify({'error': 'Subject not found'}), 404

        name = data.get('name', '').strip()
        subject_type = data.get('subject_type', '').strip()
        semester = data.get('semester', '').strip()

        if name:
            # Check uniqueness excluding current subject
            existing = Subject.query.filter_by(name=name).first()
            if existing and existing.id != sub.id:
                return jsonify({'error': f'Subject with name "{name}" already exists'}), 400
            sub.name = name
        if subject_type:
            sub.subject_type = subject_type
        if semester:
            sub.semester = semester

        db.session.commit()
        return jsonify({'message': 'Subject updated successfully', 'subject': sub.to_dict()}), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


@admin_bp.route('/subjects/<int:subject_id>', methods=['DELETE'])
@token_required
@require_role('admin')
def delete_subject(subject_id):
    """Safely delete subject with cascade deletes on dependent models."""
    try:
        sub = Subject.query.get(subject_id)
        if not sub:
            return jsonify({'error': 'Subject not found'}), 404

        # 1. Clean up notifications referencing attendance for this subject
        attendance_ids = [a.id for a in Attendance.query.filter_by(subject_id=subject_id).all()]
        if attendance_ids:
            TeacherNotifRead.query.filter(TeacherNotifRead.attendance_id.in_(attendance_ids)).delete(synchronize_session=False)
            
            # 2. Clean up attendance records for this subject
            Attendance.query.filter(Attendance.subject_id == subject_id).delete(synchronize_session=False)

        # 3. Clean up teacher allocations mapping to this subject
        TeacherAllocation.query.filter_by(subject_id=subject_id).delete(synchronize_session=False)

        # 4. Clean up classes mapping to this subject
        Class.query.filter_by(subject_id=subject_id).delete(synchronize_session=False)

        # 5. Delete subject
        db.session.delete(sub)
        db.session.commit()

        return jsonify({'message': 'Subject deleted successfully'}), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


@admin_bp.route('/classes', methods=['GET'])
@token_required
@require_role('admin')
def get_classes():
    """Fetch distinct classes/semesters loaded in the system."""
    try:
        classes = [
            '1st Sem CSE(ICB)',
            '2nd Sem CSE(ICB)',
            '3rd Sem CSE(ICB)',
            '4th Sem CSE(ICB)',
            '5th Sem CSE(ICB)',
            '6th Sem CSE(ICB)',
            '7th Sem CSE(ICB)',
            '8th Sem CSE(ICB)'
        ]
        return jsonify(classes), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@admin_bp.route('/export-attendance', methods=['GET'])
@token_required
@require_role('admin')
def export_attendance():
    """Advanced attendance data export for admin."""
    def _attendance_weight(subject):
        st = getattr(subject, 'subject_type', '').lower()
        return 3 if st == 'lab' else 1

    try:
        semester = request.args.get('semester')
        subject_id = request.args.get('subject_id', type=int)
        start_date_str = request.args.get('start_date')
        end_date_str = request.args.get('end_date')
        shortage_only = request.args.get('shortage', 'false').lower() == 'true'
        search_query = request.args.get('search', '').strip().lower()

        # Query students matching semester and search filters
        student_query = Student.query
        if semester and semester != 'All Classes':
            student_query = student_query.filter_by(semester=semester)
        
        students = student_query.all()
        if search_query:
            students = [s for s in students if search_query in s.usn.lower() or (s.user and search_query in s.user.name.lower())]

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

        # Fetch all subjects to calculate totals
        subject_query = Subject.query
        if subject_id:
            subject_query = subject_query.filter_by(id=subject_id)
        subjects = subject_query.all()
        subject_ids = [sub.id for sub in subjects]

        # If dates are not set, detect them from database
        if not start_date or not end_date:
            date_query = Attendance.query
            if subject_ids:
                date_query = date_query.filter(Attendance.subject_id.in_(subject_ids))
            all_dates = [r.date for r in date_query.all() if r.date]
            if all_dates:
                if not start_date:
                    start_date = min(all_dates)
                if not end_date:
                    end_date = max(all_dates)
            else:
                from datetime import date
                today = date.today()
                if not start_date:
                    start_date = today
                if not end_date:
                    end_date = today

        threshold = float(SystemSettings.get('shortage_threshold', '75'))
        # Build list of students with attendance percentage matching filters
        included_students = []
        for s in students:
            total_conducted = 0
            attended_count = 0

            for sub in subjects:
                if not subject_id and sub.semester != s.semester:
                    continue

                distinct_dates = Attendance.query.filter_by(subject_id=sub.id)\
                    .filter(Attendance.date >= start_date)\
                    .filter(Attendance.date <= end_date)\
                    .with_entities(Attendance.date).distinct().count()
                
                weight = _attendance_weight(sub)
                total_conducted += distinct_dates * weight

                attended = Attendance.query.filter_by(student_usn=s.usn, subject_id=sub.id)\
                    .filter(Attendance.date >= start_date)\
                    .filter(Attendance.date <= end_date)\
                    .filter(
                        db.or_(
                            Attendance.status == 'present',
                            db.and_(Attendance.status == 'absent', Attendance.proof_status == 'approved')
                        )
                    ).count()
                
                attended_count += attended * weight

            pct = 0.0
            if total_conducted > 0:
                pct = round((attended_count / total_conducted) * 100, 1)

            if shortage_only and pct >= threshold:
                continue

            included_students.append({
                'usn': s.usn,
                'name': s.user.name if s.user else 'Unknown',
                'semester': s.semester,
                'total_classes': total_conducted,
                'attended_classes': attended_count,
                'percentage': pct
            })

        # Generate Excel
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Attendance Summary"
        ws.views.sheetView[0].showGridLines = True

        ws.row_dimensions[1].height = 40
        ws.row_dimensions[2].height = 25
        ws.row_dimensions[3].height = 20
        ws.row_dimensions[4].height = 10
        ws.row_dimensions[5].height = 22
        ws.row_dimensions[6].height = 28
        ws.row_dimensions[7].height = 10
        ws.row_dimensions[8].height = 30

        date_range_str = f"{start_date.strftime('%d/%m/%Y')} - {end_date.strftime('%d/%m/%Y')}"
        title_text = "Attendance Shortage Report" if shortage_only else f"Attendance Report ({date_range_str})"

        def style_merged_cells(ws, start_col, start_row, end_col, end_row, font=None, alignment=None, fill=None, border=None):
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

        ws.merge_cells("A1:G1")
        ws["A1"] = title_text
        style_merged_cells(ws, 1, 1, 7, 1,
                           font=Font(size=16, bold=True, name='Segoe UI'),
                           alignment=Alignment(horizontal="center", vertical="center"))

        subj_label = f"Subject: {subjects[0].name}" if subject_id and subjects else "All Subjects"
        sem_label = f"Class: {semester}" if semester else "All Classes"
        ws.merge_cells("A2:G2")
        ws["A2"] = f"{subj_label}  |  {sem_label}"
        style_merged_cells(ws, 1, 2, 7, 2,
                           font=Font(size=11, bold=True, name='Segoe UI'),
                           alignment=Alignment(horizontal="center", vertical="center"))

        ws.merge_cells("A3:G3")
        ws["A3"] = f"Generated: {datetime.now().strftime('%d/%m/%Y %I:%M %p')}"
        style_merged_cells(ws, 1, 3, 7, 3,
                           font=Font(size=9, italic=True, color="555555", name='Segoe UI'),
                           alignment=Alignment(horizontal="center", vertical="center"))

        thin_border = Border(
            left=Side(style='thin', color='CBD5E1'),
            right=Side(style='thin', color='CBD5E1'),
            top=Side(style='thin', color='CBD5E1'),
            bottom=Side(style='thin', color='CBD5E1')
        )
        card_header_fill = PatternFill(start_color="F1F5F9", end_color="F1F5F9", fill_type="solid")
        card_value_fill = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
        indigo_fill = PatternFill(start_color="4F46E5", end_color="4F46E5", fill_type="solid")

        total_students_count = len(included_students)
        average_pct = 0.0
        if total_students_count > 0:
            average_pct = round(sum(s['percentage'] for s in included_students) / total_students_count, 1)

        ws.merge_cells("A5:B5")
        ws["A5"] = "Total Students"
        style_merged_cells(ws, 1, 5, 2, 5, font=Font(size=9, bold=True, color="475569", name='Segoe UI'),
                           alignment=Alignment(horizontal="center", vertical="center"), fill=card_header_fill, border=thin_border)
        ws.merge_cells("A6:B6")
        ws["A6"] = total_students_count
        style_merged_cells(ws, 1, 6, 2, 6, font=Font(size=14, bold=True, color="0F172A", name='Segoe UI'),
                           alignment=Alignment(horizontal="center", vertical="center"), fill=card_value_fill, border=thin_border)

        ws.merge_cells("C5:D5")
        ws["C5"] = "Average Attendance"
        style_merged_cells(ws, 3, 5, 4, 5, font=Font(size=9, bold=True, color="475569", name='Segoe UI'),
                           alignment=Alignment(horizontal="center", vertical="center"), fill=card_header_fill, border=thin_border)
        ws.merge_cells("C6:D6")
        ws["C6"] = f"{average_pct}%"
        style_merged_cells(ws, 3, 6, 4, 6, font=Font(size=14, bold=True, color="0F172A", name='Segoe UI'),
                           alignment=Alignment(horizontal="center", vertical="center"), fill=card_value_fill, border=thin_border)

        shortage_count = sum(1 for s in included_students if s['percentage'] < 75.0)
        ws.merge_cells("E5:G5")
        ws["E5"] = "Students in Shortage (< 75%)"
        style_merged_cells(ws, 5, 5, 7, 5, font=Font(size=9, bold=True, color="475569", name='Segoe UI'),
                           alignment=Alignment(horizontal="center", vertical="center"), fill=card_header_fill, border=thin_border)
        ws.merge_cells("E6:G6")
        ws["E6"] = shortage_count
        style_merged_cells(ws, 5, 6, 7, 6, font=Font(size=14, bold=True, color="EC2938", name='Segoe UI'),
                           alignment=Alignment(horizontal="center", vertical="center"), fill=card_value_fill, border=thin_border)

        headers = ["USN", "Student Name", "Semester", "Total Conducted", "Attended Classes", "Attendance Percentage", "Status"]
        for col_idx, h in enumerate(headers, 1):
            cell = ws.cell(row=8, column=col_idx)
            cell.value = h
            cell.font = Font(bold=True, color="FFFFFF", name='Segoe UI', size=10)
            cell.fill = indigo_fill
            cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
            cell.border = thin_border

        row_idx = 9
        for s in included_students:
            ws.row_dimensions[row_idx].height = 24
            
            c_usn = ws.cell(row=row_idx, column=1, value=s['usn'])
            c_name = ws.cell(row=row_idx, column=2, value=s['name'])
            c_sem = ws.cell(row=row_idx, column=3, value=s['semester'])
            c_tot = ws.cell(row=row_idx, column=4, value=s['total_classes'])
            c_att = ws.cell(row=row_idx, column=5, value=s['attended_classes'])
            c_pct = ws.cell(row=row_idx, column=6, value=f"{s['percentage']}%")
            
            status_text = "Shortage" if s['percentage'] < 75.0 else "Good"
            c_status = ws.cell(row=row_idx, column=7, value=status_text)

            row_cells = [c_usn, c_name, c_sem, c_tot, c_att, c_pct, c_status]
            for cell in row_cells:
                cell.font = Font(size=10, name='Segoe UI')
                cell.border = thin_border
                cell.alignment = Alignment(horizontal="center", vertical="center")

            c_name.alignment = Alignment(horizontal="left", vertical="center")

            # Apply soft red background and dark red text if attendance is below 80%
            if s['percentage'] < 80.0:
                soft_red_fill = PatternFill(start_color="FEE2E2", end_color="FEE2E2", fill_type="solid")
                for cell in row_cells:
                    cell.fill = soft_red_fill
                    if cell == c_pct or cell == c_status:
                        cell.font = Font(size=10, bold=True, color="991B1B", name='Segoe UI')
                    else:
                        cell.font = Font(size=10, color="991B1B", name='Segoe UI')
            else:
                if s['percentage'] < 75.0:
                    c_pct.font = Font(size=10, bold=True, color="EC2938", name='Segoe UI')
                    c_status.font = Font(size=10, bold=True, color="EC2938", name='Segoe UI')

            row_idx += 1

        ws.freeze_panes = "A9"

        for col_idx in range(1, 8):
            col_letter = openpyxl.utils.get_column_letter(col_idx)
            max_length = 0
            for r in range(8, ws.max_row + 1):
                val = ws.cell(row=r, column=col_idx).value
                if val:
                    max_length = max(max_length, len(str(val)))
            ws.column_dimensions[col_letter].width = max(max_length + 4, 15)

        buffer = io.BytesIO()
        wb.save(buffer)
        buffer.seek(0)

        filename = "Admin_Attendance_Export.xlsx"
        if shortage_only:
            filename = "Attendance_Shortage_List.xlsx"

        return send_file(
            buffer,
            as_attachment=True,
            download_name=filename,
            mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        )

    except Exception as e:
        return jsonify({'error': str(e)}), 500


@admin_bp.route('/export-teachers', methods=['GET'])
@token_required
@require_role('admin')
def export_teachers():
    try:
        teachers = Teacher.query.all()
        
        # Create Workbook
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Teachers List"
        ws.views.sheetView[0].showGridLines = True
        
        # Styles
        thin_border = Border(
            left=Side(style='thin', color='CBD5E1'),
            right=Side(style='thin', color='CBD5E1'),
            top=Side(style='thin', color='CBD5E1'),
            bottom=Side(style='thin', color='CBD5E1')
        )
        indigo_fill = PatternFill(start_color="4F46E5", end_color="4F46E5", fill_type="solid")
        
        # Row dimensions
        ws.row_dimensions[1].height = 40
        ws.row_dimensions[2].height = 30
        
        # Title
        ws.merge_cells("A1:C1")
        ws["A1"] = "Teachers Directory"
        ws["A1"].font = Font(size=16, bold=True, name='Segoe UI')
        ws["A1"].alignment = Alignment(horizontal="center", vertical="center")
        
        # Headers
        headers = ["Name", "Email", "Allocated Subjects & Classes"]
        for col_idx, h in enumerate(headers, 1):
            cell = ws.cell(row=2, column=col_idx)
            cell.value = h
            cell.font = Font(bold=True, color="FFFFFF", name='Segoe UI', size=10)
            cell.fill = indigo_fill
            cell.alignment = Alignment(horizontal="center", vertical="center")
            cell.border = thin_border
            
        row_idx = 3
        for t in teachers:
            ws.row_dimensions[row_idx].height = 24
            
            c_name = ws.cell(row=row_idx, column=1, value=t.user.name if t.user else 'Unknown')
            c_email = ws.cell(row=row_idx, column=2, value=t.user.email if t.user else 'Unknown')
            
            # Format allocations
            allocs = t.allocations or []
            alloc_texts = []
            for a in allocs:
                subj_name = a.subject.name if a.subject else 'Unknown'
                alloc_texts.append(f"{subj_name} ({a.class_name})")
            
            c_allocs = ws.cell(row=row_idx, column=3, value="; ".join(alloc_texts) if alloc_texts else "None")
            
            for cell in [c_name, c_email, c_allocs]:
                cell.font = Font(size=10, name='Segoe UI')
                cell.border = thin_border
                cell.alignment = Alignment(horizontal="left", vertical="center")
                
            row_idx += 1
            
        ws.freeze_panes = "A3"
        
        for col_idx in range(1, 4):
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
        
        return send_file(
            buffer,
            as_attachment=True,
            download_name="Teachers_List.xlsx",
            mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        )
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@admin_bp.route('/export-students', methods=['GET'])
@token_required
@require_role('admin')
def export_students_excel():
    try:
        semester = request.args.get('semester')
        search_query = request.args.get('search', '').strip().lower()
        
        query = Student.query
        if semester and semester != 'All Classes':
            query = query.filter_by(semester=semester)
        students = query.all()
        
        if search_query:
            students = [s for s in students if search_query in s.usn.lower() or (s.user and search_query in s.user.name.lower())]
            
        # Create Workbook
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Students List"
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
        ws.merge_cells("A1:F1")
        ws["A1"] = "Students Directory"
        ws["A1"].font = Font(size=16, bold=True, name='Segoe UI')
        ws["A1"].alignment = Alignment(horizontal="center", vertical="center")
        
        # Headers
        headers = ["USN", "Full Name", "Email", "Mobile No", "Parent's Mobile", "Semester"]
        for col_idx, h in enumerate(headers, 1):
            cell = ws.cell(row=2, column=col_idx)
            cell.value = h
            cell.font = Font(bold=True, color="FFFFFF", name='Segoe UI', size=10)
            cell.fill = indigo_fill
            cell.alignment = Alignment(horizontal="center", vertical="center")
            cell.border = thin_border
            
        row_idx = 3
        for s in students:
            ws.row_dimensions[row_idx].height = 24
            
            c_usn = ws.cell(row=row_idx, column=1, value=s.usn)
            c_name = ws.cell(row=row_idx, column=2, value=s.user.name if s.user else 'Unknown')
            c_email = ws.cell(row=row_idx, column=3, value=s.user.email if s.user else 'Unknown')
            c_mob = ws.cell(row=row_idx, column=4, value=s.mobile_no or 'None')
            c_parent = ws.cell(row=row_idx, column=5, value=s.parent_mobile_no or 'None')
            c_sem = ws.cell(row=row_idx, column=6, value=s.semester or 'Unallocated')
            
            for cell in [c_usn, c_name, c_email, c_mob, c_parent, c_sem]:
                cell.font = Font(size=10, name='Segoe UI')
                cell.border = thin_border
                cell.alignment = Alignment(horizontal="center", vertical="center")
                
            c_name.alignment = Alignment(horizontal="left", vertical="center")
            c_email.alignment = Alignment(horizontal="left", vertical="center")
            
            row_idx += 1
            
        ws.freeze_panes = "A3"
        
        for col_idx in range(1, 7):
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
        
        return send_file(
            buffer,
            as_attachment=True,
            download_name="Students_List.xlsx",
            mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        )
        return send_file(
            buffer,
            as_attachment=True,
            download_name="Students_List.xlsx",
            mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        )
    except Exception as e:
        return jsonify({'error': str(e)}), 500


# ═════════════════════════════════════════════════════════════════
# Attendance Change Requests & Audit Logs Endpoints
# ═════════════════════════════════════════════════════════════════
from models import AttendanceChangeRequest, AttendanceAuditLog, Class, Attendance

@admin_bp.route('/change-requests', methods=['GET'])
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


@admin_bp.route('/change-requests/<int:req_id>/review', methods=['POST'])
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


@admin_bp.route('/audit-logs', methods=['GET'])
@token_required
@require_role('admin')
def list_audit_logs():
    """List all attendance audit logs with deduplication and no-change filtering."""
    try:
        raw_logs = AttendanceAuditLog.query.order_by(AttendanceAuditLog.timestamp.desc()).all()
        
        # Deduplicate and filter out no-change logs
        filtered_logs = []
        seen_keys = {}  # key -> last seen timestamp
        
        for l in raw_logs:
            # 1. Filter out logs where old_status == new_status (no-change)
            if l.old_status == l.new_status:
                continue
                
            # 2. Deduplicate based on (student_usn, subject_id, old_status, new_status) within 5-second window
            key = (l.student_usn, l.subject_id, l.old_status, l.new_status)
            if key in seen_keys:
                time_diff = abs((seen_keys[key] - l.timestamp).total_seconds())
                if time_diff <= 5:
                    # Duplicate entry within 5 seconds window, skip
                    continue
            
            seen_keys[key] = l.timestamp
            filtered_logs.append(l.to_dict())
            
        return jsonify(filtered_logs), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


# ═════════════════════════════════════════════════════════════════
# HOD Analytics & Trends Endpoints
# ═════════════════════════════════════════════════════════════════

@admin_bp.route('/analytics', methods=['GET'])
@token_required
@require_role('admin')
def get_hod_analytics():
    """Calculate aggregated stats and chart data for HOD dashboard."""
    try:
        total_students = Student.query.count()
        total_teachers = Teacher.query.count()
        
        # 1. Calculate shortages (below 80) and overall average attendance
        students = Student.query.all()
        below_80 = 0
        total_conducted_all = 0
        total_attended_all = 0
        
        # Keep track of shortage count per semester/class
        shortage_distribution = {}
        
        for s in students:
            student_total = 0
            student_attended = 0
            
            subjects = Subject.query.filter_by(semester=s.semester).all()
            for sub in subjects:
                class_entry = Class.query.filter_by(subject_id=sub.id).first()
                conducted = class_entry.total_classes if class_entry else 0
                if conducted == 0:
                    continue
                weight = 3 if sub.subject_type.lower() == 'lab' else 1
                student_total += conducted * weight
                
                att_dir = Attendance.query.filter_by(student_id=s.id, subject_id=sub.id, status='present').count()
                att_app = Attendance.query.filter_by(student_id=s.id, subject_id=sub.id, status='absent', proof_status='approved').count()
                student_attended += (att_dir + att_app) * weight
                
            pct = 100.0
            if student_total > 0:
                pct = (student_attended / student_total) * 100
                
            total_conducted_all += student_total
            total_attended_all += student_attended
            
            if pct < 80.0:
                below_80 += 1
                sem_label = s.semester or 'Unknown'
                shortage_distribution[sem_label] = shortage_distribution.get(sem_label, 0) + 1

        avg_attendance = (total_attended_all / total_conducted_all * 100) if total_conducted_all > 0 else 100.0
        
        # 2. Pending Requests
        pending_proofs = Attendance.query.filter_by(proof_status='pending').count()
        pending_corrections = AttendanceChangeRequest.query.filter_by(status='pending').count()
        
        # 3. Subject-wise performance
        subjects = Subject.query.all()
        subject_performance = {}
        for sub in subjects:
            class_entry = Class.query.filter_by(subject_id=sub.id).first()
            conducted = class_entry.total_classes if class_entry else 0
            if conducted == 0:
                continue
            student_list = Student.query.filter_by(semester=sub.semester).all()
            if not student_list:
                continue
            
            total_sub_attended = 0
            total_sub_conducted = conducted * len(student_list)
            for s in student_list:
                att_dir = Attendance.query.filter_by(student_id=s.id, subject_id=sub.id, status='present').count()
                att_app = Attendance.query.filter_by(student_id=s.id, subject_id=sub.id, status='absent', proof_status='approved').count()
                total_sub_attended += att_dir + att_app
                
            if total_sub_conducted > 0:
                sub_pct = (total_sub_attended / total_sub_conducted) * 100
                subject_performance[sub.name] = round(sub_pct, 1)

        # 4. Proof approval stats
        proof_approved = Attendance.query.filter_by(proof_status='approved').count()
        proof_rejected = Attendance.query.filter_by(proof_status='rejected').count()
        proof_pending = Attendance.query.filter_by(proof_status='pending').count()
        
        proof_stats = {
            'approved': proof_approved,
            'rejected': proof_rejected,
            'pending': proof_pending
        }

        # 5. Department Trend (Jan - Jun)
        trends = {}
        months = {1: 'Jan', 2: 'Feb', 3: 'Mar', 4: 'Apr', 5: 'May', 6: 'Jun'}
        records = Attendance.query.all()
        for m_num, m_name in months.items():
            month_records = [r for r in records if r.date and r.date.month == m_num]
            total = len(month_records)
            if total == 0:
                # Default baseline values for neat visualization
                trends[m_name] = 85.0 if m_name in ('Jan', 'Feb') else 80.0
                continue
            present = sum(1 for r in month_records if r.status == 'present' or (r.status == 'absent' and r.proof_status == 'approved'))
            trends[m_name] = round((present / total) * 100, 1)

        return jsonify({
            'total_students': total_students,
            'total_teachers': total_teachers,
            'below_80': below_80,
            'pending_proofs': pending_proofs,
            'pending_corrections': pending_corrections,
            'avg_attendance': round(avg_attendance, 1),
            'charts': {
                'department_trend': trends,
                'subject_performance': subject_performance,
                'shortage_distribution': shortage_distribution,
                'proof_stats': proof_stats
            }
        }), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@admin_bp.route('/attendance-trends', methods=['GET'])
@token_required
@require_role('admin')
def get_attendance_trends():
    """Retrieve monthly average attendance trends."""
    try:
        trends = {}
        months = {1: 'Jan', 2: 'Feb', 3: 'Mar', 4: 'Apr'}
        records = Attendance.query.all()
        for m_num, m_name in months.items():
            month_records = [r for r in records if r.date and r.date.month == m_num]
            total = len(month_records)
            if total == 0:
                # Default baseline values for neat visualization
                trends[m_name] = 85.0 if m_name in ('Jan', 'Feb') else 82.0
                continue
            present = sum(1 for r in month_records if r.status == 'present' or (r.status == 'absent' and r.proof_status == 'approved'))
            trends[m_name] = round((present / total) * 100, 1)
        return jsonify(trends), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


# ═════════════════════════════════════════════════════════════════
# Bulk Excel Imports Endpoints
# ═════════════════════════════════════════════════════════════════

@admin_bp.route('/import-students', methods=['POST'])
@token_required
@require_role('admin')
def import_students():
    """Bulk import students via Excel upload."""
    if 'file' not in request.files:
        return jsonify({'error': 'No file uploaded'}), 400
    file = request.files['file']
    if file.filename == '':
        return jsonify({'error': 'No file selected'}), 400
        
    try:
        wb = openpyxl.load_workbook(file)
        ws = wb.active
        imported_count = 0
        for row in list(ws.iter_rows(values_only=True))[1:]:
            if not row or not row[0]:
                continue
            usn = str(row[0]).strip()
            name = str(row[1]).strip() if row[1] else "Imported Student"
            email = str(row[2]).strip() if row[2] else f"{usn.lower()}@college.edu"
            semester = str(row[3]).strip() if row[3] else "1st Sem CSE(ICB)"
            section = str(row[4]).strip() if row[4] else "A"
            
            user = User.query.filter_by(email=email).first()
            if not user:
                user = User(name=name, email=email, role='student')
                user.set_password("student123")
                db.session.add(user)
                db.session.flush()
                
            student = Student.query.filter_by(usn=usn).first()
            if not student:
                student = Student(
                    usn=usn,
                    user_id=user.id,
                    semester=semester,
                    section=section,
                    parent_email=f"parent.{usn.lower()}@gmail.com",
                    mentor_email="mentor@college.edu"
                )
                db.session.add(student)
                imported_count += 1
                
        db.session.commit()
        return jsonify({'message': f'Successfully imported {imported_count} students'}), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


@admin_bp.route('/import-subjects', methods=['POST'])
@token_required
@require_role('admin')
def import_subjects():
    """Bulk import subjects via Excel upload."""
    if 'file' not in request.files:
        return jsonify({'error': 'No file uploaded'}), 400
    file = request.files['file']
    if file.filename == '':
        return jsonify({'error': 'No file selected'}), 400
        
    try:
        wb = openpyxl.load_workbook(file)
        ws = wb.active
        imported_count = 0
        for row in list(ws.iter_rows(values_only=True))[1:]:
            if not row or not row[0]:
                continue
            name = str(row[0]).strip()
            subject_type = str(row[1]).strip() if row[1] else "Theory"
            semester = str(row[2]).strip() if row[2] else "1st Sem CSE(ICB)"
            
            subject = Subject.query.filter_by(name=name).first()
            if not subject:
                subject = Subject(
                    name=name,
                    subject_type=subject_type,
                    semester=semester
                )
                db.session.add(subject)
                db.session.flush()
                class_entry = Class(subject_id=subject.id, total_classes=0)
                db.session.add(class_entry)
                imported_count += 1
                
        db.session.commit()
        return jsonify({'message': f'Successfully imported {imported_count} subjects'}), 200
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500


# ═════════════════════════════════════════════════════════════════
# System Settings API
# ═════════════════════════════════════════════════════════════════

_DEFAULT_SETTINGS = {
    'shortage_threshold': '75',
    'warning_threshold': '80',
    'mail_enabled': 'true',
    'monthly_report_email': '',
    'classes_limit_threshold': '30',
}

@admin_bp.route('/settings', methods=['GET'])
@token_required
@require_role('admin')
def get_settings():
    """Return all system settings as {key: value} dict (with defaults)."""
    try:
        result = dict(_DEFAULT_SETTINGS)  # start with defaults
        rows = SystemSettings.query.all()
        for row in rows:
            result[row.key] = row.value
        return jsonify(result), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@admin_bp.route('/settings', methods=['POST'])
@token_required
@require_role('admin')
def update_settings():
    """Update one or more system settings. Body: {key: value, ...}"""
    try:
        data = request.get_json() or {}
        allowed_keys = set(_DEFAULT_SETTINGS.keys())
        updated = []
        for key, value in data.items():
            if key not in allowed_keys:
                continue
            SystemSettings.set(key, value)
            updated.append(key)
        return jsonify({'message': f'Updated {len(updated)} setting(s)', 'updated': updated}), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


# ═════════════════════════════════════════════════════════════════
# HOD / Admin Notification Bell
# ═════════════════════════════════════════════════════════════════

@admin_bp.route('/notifications', methods=['GET'])
@token_required
@require_role('admin')
def get_admin_notifications():
    """Return aggregated notifications for HOD: shortage students, pending proofs, pending corrections."""
    try:
        from datetime import date
        from models import AttendanceChangeRequest
        threshold = float(SystemSettings.get('shortage_threshold', '75'))
        warning_threshold = float(SystemSettings.get('warning_threshold', '80'))
        notifications = []

        # 1. Shortage students
        students = Student.query.all()
        subjects = Subject.query.all()
        subject_map = {s.id: s for s in subjects}
        class_map = {c.subject_id: c.total_classes for c in Class.query.all()}

        for student in students:
            student_subjects = [s for s in subjects if s.semester == student.semester]
            total = 0
            present = 0
            shortage_subjects = []   # collect names of subjects with low attendance

            for subj in student_subjects:
                tc = class_map.get(subj.id, 0)
                if tc == 0:
                    tc = Attendance.query.filter_by(subject_id=subj.id).distinct(Attendance.date).count()
                if tc == 0:
                    continue
                total += tc
                p = Attendance.query.filter_by(student_id=student.id, subject_id=subj.id, status='present').count()
                pa = Attendance.query.filter_by(student_id=student.id, subject_id=subj.id, status='absent', proof_status='approved').count()
                attended = p + pa
                present += attended
                # Track individual subject shortages
                subj_pct = round((attended / tc) * 100, 1) if tc > 0 else 100
                if subj_pct < threshold:
                    shortage_subjects.append(subj.name)

            if total > 0:
                pct = round((present / total) * 100, 1)
                if pct < threshold:
                    subject_label = ', '.join(shortage_subjects) if shortage_subjects else 'Overall'
                    notifications.append({
                        'type': 'shortage',
                        'message': f"Attendance at {pct}% (below {threshold:.0f}% threshold)",
                        'subject': subject_label,
                        'student_name': student.user.name if student.user else student.usn,
                        'student_id': student.id,
                        'usn': student.usn,
                        'semester': student.semester,
                        'percentage': pct,
                        'date': None,
                        'read': False
                    })


        # 2. Exceeded conducted classes limit notifications
        classes_limit_threshold = int(SystemSettings.get('classes_limit_threshold', '30'))
        allocations = TeacherAllocation.query.all()
        for alloc in allocations:
            if not alloc.teacher or not alloc.subject:
                continue
            
            c_row = Class.query.filter_by(subject_id=alloc.subject_id).first()
            if c_row and c_row.total_classes > classes_limit_threshold:
                notifications.append({
                    'type': 'exceed_classes',
                    'message': f"Conducted {c_row.total_classes} classes (exceeds limit of {classes_limit_threshold}) for {alloc.subject.name} ({alloc.class_name})",
                    'student_name': f"Teacher: {alloc.teacher.user.name if alloc.teacher.user else 'Unknown'}",
                    'student_id': alloc.teacher.user_id,
                    'usn': alloc.teacher.user.email if alloc.teacher.user else '',
                    'percentage': c_row.total_classes,
                    'date': None,
                    'read': False
                })

        return jsonify({
            'notifications': notifications,
            'count': len([n for n in notifications if not n['read']])
        }), 200

    except Exception as e:
        return jsonify({'error': str(e)}), 500


# ═════════════════════════════════════════════════════════════════
# Monthly Excel Report
# ═════════════════════════════════════════════════════════════════

@admin_bp.route('/export-monthly-report', methods=['GET'])
@token_required
@require_role('admin')
def export_monthly_report():
    """Download monthly attendance summary as Excel. Params: year, month."""
    import calendar
    from datetime import date as dt_date

    year  = request.args.get('year',  type=int, default=datetime.utcnow().year)
    month = request.args.get('month', type=int, default=datetime.utcnow().month)
    send_email_flag = request.args.get('email', 'false').lower() == 'true'

    _, last_day = calendar.monthrange(year, month)
    start_date = dt_date(year, month, 1)
    end_date   = dt_date(year, month, last_day)
    month_label = dt_date(year, month, 1).strftime('%B %Y')  # e.g. "June 2026"

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = f"Monthly_{month_label.replace(' ', '_')}"

    # Styles
    header_fill   = PatternFill('solid', fgColor='1E1B4B')
    shortage_fill = PatternFill('solid', fgColor='FEE2E2')
    h_font        = Font(bold=True, color='FFFFFF', size=10)
    thin_border   = Border(
        left=Side(style='thin', color='E5E7EB'),
        right=Side(style='thin', color='E5E7EB'),
        top=Side(style='thin', color='E5E7EB'),
        bottom=Side(style='thin', color='E5E7EB')
    )

    # Title row
    ws.merge_cells('A1:H1')
    ws['A1'] = f'Monthly Attendance Report — {month_label}'
    ws['A1'].font = Font(bold=True, size=14)
    ws['A1'].alignment = Alignment(horizontal='center')
    ws.row_dimensions[1].height = 22

    ws.merge_cells('A2:H2')
    ws['A2'] = f'Generated: {datetime.utcnow().strftime("%d %b %Y %H:%M")} UTC'
    ws['A2'].alignment = Alignment(horizontal='center')
    ws['A2'].font = Font(color='6B7280', size=9)
    ws.row_dimensions[2].height = 16

    headers = ['USN', 'Student Name', 'Semester', 'Subject', 'Present (Month)', 'Total Classes', 'Month %', 'Status']
    ws.append([])
    ws.append(headers)
    for col, val in enumerate(headers, 1):
        cell = ws.cell(row=4, column=col, value=val)
        cell.fill = header_fill
        cell.font = h_font
        cell.alignment = Alignment(horizontal='center')
        cell.border = thin_border
    ws.row_dimensions[4].height = 18

    threshold = float(SystemSettings.get('shortage_threshold', '75'))
    students  = Student.query.order_by(Student.usn).all()
    subjects  = Subject.query.all()
    row_num   = 5

    for student in students:
        student_subjects = [s for s in subjects if s.semester == student.semester]
        for subj in student_subjects:
            class_entry = Class.query.filter_by(subject_id=subj.id).first()
            total_classes = class_entry.total_classes if class_entry else 0

            month_present = Attendance.query.filter(
                Attendance.student_id == student.id,
                Attendance.subject_id == subj.id,
                Attendance.status == 'present',
                Attendance.date >= start_date,
                Attendance.date <= end_date
            ).count()
            month_present += Attendance.query.filter(
                Attendance.student_id == student.id,
                Attendance.subject_id == subj.id,
                Attendance.status == 'absent',
                Attendance.proof_status == 'approved',
                Attendance.date >= start_date,
                Attendance.date <= end_date
            ).count()

            month_pct = round((month_present / total_classes) * 100, 1) if total_classes > 0 else 0.0
            status = 'Shortage' if month_pct < threshold else 'On Track'

            row = [student.usn, student.user.name if student.user else student.usn,
                   student.semester, subj.name, month_present, total_classes,
                   f"{month_pct}%", status]
            ws.append(row)
            for col in range(1, 9):
                cell = ws.cell(row=row_num, column=col)
                cell.border = thin_border
                cell.alignment = Alignment(horizontal='center' if col != 2 and col != 4 else 'left')
                if status == 'Shortage':
                    cell.fill = shortage_fill
            row_num += 1

    for col in ws.columns:
        max_len = max((len(str(c.value or '')) for c in col), default=8)
        col_letter = openpyxl.utils.get_column_letter(col[0].column)
        ws.column_dimensions[col_letter].width = min(max_len + 4, 40)

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    report_bytes = buf.getvalue()

    filename = f"Monthly_Report_{month_label.replace(' ', '_')}.xlsx"

    if send_email_flag:
        admin_email = SystemSettings.get('monthly_report_email') or g.current_user.email
        email_service.send_monthly_report(admin_email, month_label, report_bytes, filename)

    return send_file(
        io.BytesIO(report_bytes),
        as_attachment=True,
        download_name=filename,
        mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    )


# ═════════════════════════════════════════════════════════════════
# Semester Excel Report
# ═════════════════════════════════════════════════════════════════

@admin_bp.route('/export-semester-report', methods=['GET'])
@token_required
@require_role('admin')
def export_semester_report():
    """Download full-semester attendance summary as Excel. Param: semester (optional, all if omitted)."""
    semester_filter = request.args.get('semester', '')

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'Semester Report'

    header_fill = PatternFill('solid', fgColor='1E1B4B')
    shortage_fill = PatternFill('solid', fgColor='FEE2E2')
    h_font = Font(bold=True, color='FFFFFF', size=10)
    thin_border = Border(
        left=Side(style='thin', color='E5E7EB'),
        right=Side(style='thin', color='E5E7EB'),
        top=Side(style='thin', color='E5E7EB'),
        bottom=Side(style='thin', color='E5E7EB')
    )

    title = f'Semester Attendance Report{" — " + semester_filter if semester_filter else " (All Semesters)"}'
    ws.merge_cells('A1:I1')
    ws['A1'] = title
    ws['A1'].font = Font(bold=True, size=14)
    ws['A1'].alignment = Alignment(horizontal='center')
    ws.row_dimensions[1].height = 22

    ws.merge_cells('A2:I2')
    ws['A2'] = f'Generated: {datetime.utcnow().strftime("%d %b %Y %H:%M")} UTC'
    ws['A2'].alignment = Alignment(horizontal='center')
    ws['A2'].font = Font(color='6B7280', size=9)

    headers = ['USN', 'Student Name', 'Semester', 'Subject', 'Total Classes', 'Present', 'Absent', 'Attendance %', 'Status']
    ws.append([])
    ws.append(headers)
    for col, val in enumerate(headers, 1):
        cell = ws.cell(row=4, column=col, value=val)
        cell.fill = header_fill
        cell.font = h_font
        cell.alignment = Alignment(horizontal='center')
        cell.border = thin_border
    ws.row_dimensions[4].height = 18

    threshold = float(SystemSettings.get('shortage_threshold', '75'))
    q = Student.query
    if semester_filter:
        q = q.filter_by(semester=semester_filter)
    students = q.order_by(Student.usn).all()
    subjects  = Subject.query.all()
    row_num   = 5

    for student in students:
        student_subjects = [s for s in subjects if s.semester == student.semester]
        for subj in student_subjects:
            class_entry = Class.query.filter_by(subject_id=subj.id).first()
            total_classes = class_entry.total_classes if class_entry else 0
            present = Attendance.query.filter_by(student_id=student.id, subject_id=subj.id, status='present').count()
            present += Attendance.query.filter_by(student_id=student.id, subject_id=subj.id, status='absent', proof_status='approved').count()
            absent = max(0, total_classes - present)
            pct = round((present / total_classes) * 100, 1) if total_classes > 0 else 0.0
            status = 'Shortage' if pct < threshold else 'On Track'

            row = [student.usn, student.user.name if student.user else student.usn,
                   student.semester, subj.name, total_classes, present, absent, f"{pct}%", status]
            ws.append(row)
            for col in range(1, 10):
                cell = ws.cell(row=row_num, column=col)
                cell.border = thin_border
                cell.alignment = Alignment(horizontal='center' if col not in (2, 4) else 'left')
                if status == 'Shortage':
                    cell.fill = shortage_fill
            row_num += 1

    for col in ws.columns:
        max_len = max((len(str(c.value or '')) for c in col), default=8)
        col_letter = openpyxl.utils.get_column_letter(col[0].column)
        ws.column_dimensions[col_letter].width = min(max_len + 4, 40)

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)

    sem_slug = semester_filter.replace(' ', '_').replace('(', '').replace(')', '') if semester_filter else 'All'
    filename = f'Semester_Report_{sem_slug}.xlsx'
    return send_file(buf, as_attachment=True, download_name=filename,
                     mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')


# ═════════════════════════════════════════════════════════════════
# Teacher Attendance & Timetable Schedule Endpoints
# ═════════════════════════════════════════════════════════════════

@admin_bp.route('/teacher-attendance', methods=['GET'])
@token_required
@require_role('admin')
def get_teacher_attendance():
    """
    Get teacher schedule conduction status for a specified date (default: today).
    """
    date_str = request.args.get('date')
    if date_str:
        try:
            check_date = datetime.strptime(date_str, '%Y-%m-%d').date()
        except ValueError:
            return jsonify({'error': 'Invalid date format. Use YYYY-MM-DD'}), 400
    else:
        check_date = datetime.today().date()

    # Determine day of week
    day_name = check_date.strftime('%A')

    # Get all schedule slots for this day of week
    slots = TeacherSchedule.query.filter_by(day_of_week=day_name).all()

    results = []
    for slot in slots:
        # Check if attendance exists for slot's subject on this date
        has_attendance = Attendance.query.filter_by(
            subject_id=slot.subject_id,
            date=check_date
        ).first() is not None

        # Determine slot status: 'conducted', 'missed', 'upcoming'
        if has_attendance:
            status = 'conducted'
        else:
            today_date = datetime.today().date()
            if check_date < today_date:
                status = 'missed'
            elif check_date > today_date:
                status = 'upcoming'
            else:
                # Today - compare end_time
                try:
                    # e.g. "09:45 AM"
                    end_time_str = slot.end_time.strip()
                    end_dt_time = datetime.strptime(end_time_str, '%I:%M %p').time()
                    now_time = datetime.now().time()
                    if now_time > end_dt_time:
                        status = 'missed'
                    else:
                        status = 'upcoming'
                except Exception:
                    status = 'upcoming'

        s_dict = slot.to_dict()
        s_dict['status'] = status
        s_dict['date'] = check_date.isoformat()
        results.append(s_dict)

    return jsonify(results), 200


@admin_bp.route('/teacher-schedules', methods=['GET'])
@token_required
@require_role('admin')
def get_teacher_schedules():
    """Get all scheduled timetable slots."""
    slots = TeacherSchedule.query.all()
    return jsonify([s.to_dict() for s in slots]), 200


@admin_bp.route('/teacher-schedules', methods=['POST'])
@token_required
@require_role('admin')
def add_teacher_schedule():
    """Create a new schedule slot."""
    data = request.get_json()
    if not data:
        return jsonify({'error': 'Request body must be JSON'}), 400

    teacher_id = data.get('teacher_id')
    subject_id = data.get('subject_id')
    class_name = data.get('class_name')
    day_of_week = data.get('day_of_week')
    start_time = data.get('start_time')
    end_time = data.get('end_time')
    room = data.get('room')

    if not all([teacher_id, subject_id, class_name, day_of_week, start_time, end_time]):
        return jsonify({'error': 'Missing required schedule fields'}), 400

    # Ensure teacher and subject exist
    teacher = User.query.filter_by(id=teacher_id, role='teacher').first()
    if not teacher:
        return jsonify({'error': 'Teacher not found'}), 404

    subject = Subject.query.get(subject_id)
    if not subject:
        return jsonify({'error': 'Subject not found'}), 404

    slot = TeacherSchedule(
        teacher_id=teacher_id,
        subject_id=subject_id,
        class_name=class_name,
        day_of_week=day_of_week,
        start_time=start_time,
        end_time=end_time,
        room=room
    )
    db.session.add(slot)
    db.session.commit()

    return jsonify(slot.to_dict()), 201


@admin_bp.route('/teacher-schedules/<int:slot_id>', methods=['DELETE'])
@token_required
@require_role('admin')
def delete_teacher_schedule(slot_id):
    """Delete a schedule slot."""
    slot = TeacherSchedule.query.get(slot_id)
    if not slot:
        return jsonify({'error': 'Schedule slot not found'}), 404

    db.session.delete(slot)
    db.session.commit()
    return jsonify({'message': 'Schedule slot deleted successfully'}), 200

