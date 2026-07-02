from flask import Blueprint, request, jsonify, send_file, g
from datetime import datetime
import io
import os
from database import db
from models import Student, Subject, Class, SystemSettings, Attendance, get_allowed_subject_types
from routes.auth import token_required, require_role
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter
import openpyxl
from openpyxl.styles import Font, Border, Side, Alignment, PatternFill

reports_bp = Blueprint('reports', __name__)

# Helper (copied from teacher_routes)
def _attendance_weight(subject):
    st = getattr(subject, 'subject_type', '').lower()
    return 3 if st == 'lab' else 1

@reports_bp.route('/download-report/<string:student_id>/<int:subject_id>', methods=['GET'])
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




@reports_bp.route('/export-class-report', methods=['GET'])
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






@reports_bp.route('/export-attendance', methods=['GET'])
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




@reports_bp.route('/export-students', methods=['GET'])
@token_required
@require_role('teacher')
def export_students():
    from sqlalchemy import text
    semester_filter = request.args.get('semester', '')
    
    if not semester_filter:
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Student Import Template"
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
        ws.merge_cells("A1:E1")
        ws["A1"] = "Student Bulk Import Template"
        ws["A1"].font = Font(size=14, bold=True, name='Segoe UI')
        ws["A1"].alignment = Alignment(horizontal="center", vertical="center")
        
        # Headers
        headers = ["USN", "Name", "Email", "Semester", "Section"]
        for col_idx, h in enumerate(headers, 1):
            cell = ws.cell(row=2, column=col_idx)
            cell.value = h
            cell.font = Font(bold=True, color="FFFFFF", name='Segoe UI', size=10)
            cell.fill = indigo_fill
            cell.alignment = Alignment(horizontal="center", vertical="center")
            cell.border = thin_border
            
        # Example row
        example_data = ["1MS21CS001", "John Doe", "johndoe@college.edu", "4th Sem CSE(ICB)", "A"]
        ws.row_dimensions[3].height = 24
        for col_idx, val in enumerate(example_data, 1):
            cell = ws.cell(row=3, column=col_idx, value=val)
            cell.font = Font(size=10, italic=True, color="555555", name='Segoe UI')
            cell.border = thin_border
            cell.alignment = Alignment(horizontal="center", vertical="center")
            if col_idx == 2 or col_idx == 3:
                cell.alignment = Alignment(horizontal="left", vertical="center")
        
        # Adjust column widths
        for col_idx in range(1, 6):
            col_letter = openpyxl.utils.get_column_letter(col_idx)
            ws.column_dimensions[col_letter].width = 25
            
        buffer = io.BytesIO()
        wb.save(buffer)
        buffer.seek(0)
        
        return send_file(
            buffer,
            as_attachment=True,
            download_name="Student_Import_Template.xlsx",
            mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        )
        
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



