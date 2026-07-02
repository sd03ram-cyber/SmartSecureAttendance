"""
Email Service — Attendance Management System
============================================
Sends transactional emails for:
  - Attendance shortage warnings (to student / parent / mentor)
  - Proof approved / rejected notifications (to student)
  - Monthly attendance digest (to admin)

Configuration (add to .env):
  MAIL_SERVER=smtp.gmail.com
  MAIL_PORT=587
  MAIL_USERNAME=your@gmail.com
  MAIL_PASSWORD=your-app-password
  MAIL_FROM_EMAIL=attendance@college.edu   (optional, falls back to MAIL_USERNAME)
  MAIL_ENABLED=true                        (set false to disable all emails)

If MAIL_SERVER is not set the service logs to console and records
status='skipped' in the email_log table — no crashes.
"""

import os
import smtplib
import traceback
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from email.mime.base import MIMEBase
from email import encoders
from datetime import datetime


# ─── Configuration helpers ────────────────────────────────────────
def _get_config():
    return {
        'server':   os.environ.get('MAIL_SERVER', ''),
        'port':     int(os.environ.get('MAIL_PORT', 587)),
        'user':     os.environ.get('MAIL_USERNAME', ''),
        'password': os.environ.get('MAIL_PASSWORD', ''),
        'from':     os.environ.get('MAIL_FROM_EMAIL', '') or os.environ.get('MAIL_USERNAME', ''),
        'enabled':  os.environ.get('MAIL_ENABLED', 'true').lower() == 'true',
    }


def _is_configured():
    cfg = _get_config()
    return bool(cfg['server'] and cfg['user'] and cfg['password'] and cfg['enabled'])


# ─── Core SMTP sender ────────────────────────────────────────────
def send_email(to_emails, subject, body_html, attachment_bytes=None, attachment_name=None):
    """
    Send an HTML email. Returns True on success, False on failure.

    Args:
        to_emails: str or list of str
        subject:   str
        body_html: str (HTML body)
        attachment_bytes: bytes or None (for report attachments)
        attachment_name:  str filename for the attachment
    """
    if isinstance(to_emails, str):
        to_emails = [to_emails]

    # Filter out empty/None
    to_emails = [e.strip() for e in to_emails if e and e.strip()]
    if not to_emails:
        print(f"[Email] Skipped — no valid recipients for: {subject}")
        return False

    cfg = _get_config()

    if not _is_configured():
        print(f"[Email FALLBACK] Would send to {to_emails}: {subject}")
        return False  # caller logs as 'skipped'

    try:
        msg = MIMEMultipart('alternative')
        msg['Subject'] = subject
        msg['From']    = cfg['from']
        msg['To']      = ', '.join(to_emails)

        # Plain text fallback
        plain_text = body_html.replace('<br>', '\n').replace('</p>', '\n\n')
        import re
        plain_text = re.sub(r'<[^>]+>', '', plain_text)
        msg.attach(MIMEText(plain_text, 'plain'))
        msg.attach(MIMEText(body_html, 'html'))

        if attachment_bytes and attachment_name:
            part = MIMEBase('application', 'octet-stream')
            part.set_payload(attachment_bytes)
            encoders.encode_base64(part)
            part.add_header('Content-Disposition', f'attachment; filename="{attachment_name}"')
            msg.attach(part)

        with smtplib.SMTP(cfg['server'], cfg['port'], timeout=15) as server:
            server.ehlo()
            server.starttls()
            server.login(cfg['user'], cfg['password'])
            server.sendmail(cfg['from'], to_emails, msg.as_string())

        print(f"[Email] ✅ Sent '{subject}' to {to_emails}")
        return True

    except Exception as exc:
        print(f"[Email] ❌ Failed to send '{subject}': {exc}")
        traceback.print_exc()
        return False


# ─── Log helper (call inside Flask app context) ──────────────────
def _log_email(to_email, subject, email_type, reference, success):
    """Persist send attempt to email_logs table."""
    try:
        from models import db, EmailLog
        log = EmailLog(
            to_email   = to_email,
            subject    = subject,
            email_type = email_type,
            reference  = reference,
            status     = 'sent' if success else ('skipped' if not _is_configured() else 'failed'),
            sent_at    = datetime.utcnow()
        )
        db.session.add(log)
        db.session.commit()
    except Exception:
        pass  # never let logging crash the caller


# ─── Duplicate guard ─────────────────────────────────────────────
def _already_sent_today(email_type, reference):
    """Return True if we already sent this type+reference today (prevents spam)."""
    try:
        from models import EmailLog
        from datetime import date
        start = datetime.combine(date.today(), datetime.min.time())
        existing = EmailLog.query.filter(
            EmailLog.email_type == email_type,
            EmailLog.reference == reference,
            EmailLog.sent_at >= start,
            EmailLog.status == 'sent'
        ).first()
        return existing is not None
    except Exception:
        return False


# ═══════════════════════════════════════════════════════════════════
# 1. Attendance Shortage Warning
# ═══════════════════════════════════════════════════════════════════
def send_shortage_warning(student, subject_name, percentage, threshold):
    """
    Send shortage warning email to student (+ parent/mentor if available).

    Args:
        student:      Student ORM object
        subject_name: str
        percentage:   float (e.g. 68.5)
        threshold:    float (e.g. 75.0)
    """
    ref = f"shortage_{student.usn}_{subject_name.replace(' ', '_')}"
    if _already_sent_today('shortage', ref):
        print(f"[Email] Skipped duplicate shortage email for {student.usn} in {subject_name}")
        return

    student_name = student.user.name if student.user else student.usn
    student_email = student.user.email if student.user else None

    recipients = [e for e in [
        student_email,
        getattr(student, 'parent_email', None),
        getattr(student, 'mentor_email', None),
    ] if e]

    subject_line = f"⚠️ Attendance Shortage Alert — {subject_name}"

    color = '#EF4444' if percentage < 60 else '#F59E0B'
    severity = 'Critical' if percentage < 60 else 'Warning'

    body = f"""
    <div style="font-family: Inter, Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #f8fafc; padding: 32px 24px; border-radius: 16px;">
        <div style="background: linear-gradient(135deg, #1e1b4b 0%, #312e81 100%); border-radius: 12px; padding: 24px 32px; margin-bottom: 24px;">
            <h1 style="color: #ffffff; margin: 0; font-size: 1.5rem;">🎓 Attendance Management System</h1>
            <p style="color: rgba(255,255,255,0.7); margin: 4px 0 0; font-size: 0.9rem;">Automated Attendance Alert</p>
        </div>
        <div style="background: {color}18; border: 2px solid {color}; border-radius: 12px; padding: 20px 24px; margin-bottom: 20px;">
            <h2 style="color: {color}; margin: 0 0 8px; font-size: 1.2rem;">⚠️ {severity}: Low Attendance in {subject_name}</h2>
            <p style="margin: 0; color: #374151; font-size: 0.95rem;">
                Dear <strong>{student_name}</strong>, your current attendance in <strong>{subject_name}</strong>
                is <strong style="color: {color};">{percentage:.1f}%</strong>, which is below the
                required threshold of <strong>{threshold:.0f}%</strong>.
            </p>
        </div>
        <div style="background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 20px 24px; margin-bottom: 20px;">
            <h3 style="margin: 0 0 12px; color: #1f2937; font-size: 1rem;">What you should do:</h3>
            <ul style="margin: 0; padding-left: 20px; color: #374151; line-height: 1.8;">
                <li>Upload medical/valid proof documents for absences</li>
                <li>Attend all upcoming classes to improve your attendance</li>
                <li>Contact your teacher or mentor if you need assistance</li>
            </ul>
        </div>
        <p style="color: #9ca3af; font-size: 0.8rem; text-align: center; margin: 0;">
            This is an automated message from the Attendance Management System.
        </p>
    </div>
    """

    success = send_email(recipients, subject_line, body)
    _log_email(student_email or student.usn, subject_line, 'shortage', ref, success)


# ═══════════════════════════════════════════════════════════════════
# 2. Proof Decision Notification (Approved / Rejected)
# ═══════════════════════════════════════════════════════════════════
def send_proof_decision(student, subject_name, absence_date, status, remarks=None):
    """
    Notify student that their proof was approved or rejected.

    Args:
        student:      Student ORM object
        subject_name: str
        absence_date: date or str
        status:       'approved' | 'rejected'
        remarks:      str or None (rejection reason)
    """
    if not student or not student.user:
        return

    student_email = student.user.email
    student_name  = student.user.name
    date_str = absence_date.strftime('%d %b %Y') if hasattr(absence_date, 'strftime') else str(absence_date)
    ref = f"proof_{status}_{student.usn}_{subject_name.replace(' ', '_')}_{date_str}"

    if status == 'approved':
        subject_line = f"✅ Proof Approved — {subject_name} ({date_str})"
        color = '#10B981'
        icon = '✅'
        status_label = 'APPROVED'
        detail_html = '<p style="color: #374151;">Your attendance has been updated to <strong>Present</strong>.</p>'
    else:
        subject_line = f"❌ Proof Rejected — {subject_name} ({date_str})"
        color = '#EF4444'
        icon = '❌'
        status_label = 'REJECTED'
        remarks_html = f'<p style="color: #374151;"><strong>Reason:</strong> {remarks}</p>' if remarks else ''
        detail_html = f"""
            {remarks_html}
            <p style="color: #374151;">Your attendance remains <strong>Absent</strong>.
            You may upload a different proof document if you have one.</p>
        """

    body = f"""
    <div style="font-family: Inter, Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #f8fafc; padding: 32px 24px; border-radius: 16px;">
        <div style="background: linear-gradient(135deg, #1e1b4b 0%, #312e81 100%); border-radius: 12px; padding: 24px 32px; margin-bottom: 24px;">
            <h1 style="color: #ffffff; margin: 0; font-size: 1.5rem;">🎓 Attendance Management System</h1>
            <p style="color: rgba(255,255,255,0.7); margin: 4px 0 0; font-size: 0.9rem;">Proof Review Decision</p>
        </div>
        <div style="background: {color}18; border: 2px solid {color}; border-radius: 12px; padding: 20px 24px; margin-bottom: 20px;">
            <h2 style="color: {color}; margin: 0 0 4px;">{icon} Proof {status_label}</h2>
            <p style="margin: 0; color: #6b7280; font-size: 0.9rem;">
                Dear <strong>{student_name}</strong> — your proof for <strong>{subject_name}</strong> on <strong>{date_str}</strong>
                has been reviewed.
            </p>
        </div>
        <div style="background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 20px 24px; margin-bottom: 20px;">
            {detail_html}
        </div>
        <p style="color: #9ca3af; font-size: 0.8rem; text-align: center; margin: 0;">
            Log in to your dashboard to view details or take further action.
        </p>
    </div>
    """

    success = send_email(student_email, subject_line, body)
    _log_email(student_email, subject_line, f'proof_{status}', ref, success)


# ═══════════════════════════════════════════════════════════════════
# 3. Monthly Attendance Report Email (to admin)
# ═══════════════════════════════════════════════════════════════════
def send_monthly_report(admin_email, month_label, report_bytes, filename):
    """
    Send the monthly Excel report as an email attachment to the admin.

    Args:
        admin_email:   str
        month_label:   str (e.g. "June 2026")
        report_bytes:  bytes (Excel file content)
        filename:      str (e.g. "monthly_report_June_2026.xlsx")
    """
    subject_line = f"📊 Monthly Attendance Report — {month_label}"

    body = f"""
    <div style="font-family: Inter, Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #f8fafc; padding: 32px 24px; border-radius: 16px;">
        <div style="background: linear-gradient(135deg, #1e1b4b 0%, #312e81 100%); border-radius: 12px; padding: 24px 32px; margin-bottom: 24px;">
            <h1 style="color: #ffffff; margin: 0; font-size: 1.5rem;">🎓 Attendance Management System</h1>
            <p style="color: rgba(255,255,255,0.7); margin: 4px 0 0; font-size: 0.9rem;">Monthly Report — {month_label}</p>
        </div>
        <div style="background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 20px 24px; margin-bottom: 20px;">
            <p style="color: #374151; margin: 0;">
                Please find attached the monthly attendance report for <strong>{month_label}</strong>.
                The report includes subject-wise attendance, shortage students, and proof approval statistics.
            </p>
        </div>
        <p style="color: #9ca3af; font-size: 0.8rem; text-align: center; margin: 0;">
            Generated automatically by the Attendance Management System.
        </p>
    </div>
    """

    success = send_email(admin_email, subject_line, body,
                         attachment_bytes=report_bytes, attachment_name=filename)
    _log_email(admin_email, subject_line, 'monthly_report', month_label.replace(' ', '_'), success)
    return success
