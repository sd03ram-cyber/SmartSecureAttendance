"""
Authentication Routes
Handles login, registration, and token-based session management.

Token System:
  - On successful login, a signed token is generated using itsdangerous.
  - The token contains the user_id AND role, and expires after 24 hours.
  - Protected routes use @token_required to verify the token.
  - Role-specific routes additionally use @require_role('teacher'/'student').
  - Frontend sends the token in the Authorization header: "Bearer <token>"
"""

from flask import Blueprint, request, jsonify, g, current_app, session
from functools import wraps
from models import db, User, Student, Teacher
from itsdangerous import URLSafeTimedSerializer, BadSignature, SignatureExpired
from sqlalchemy import func

auth_bp = Blueprint('auth', __name__)

# ── Token Helpers ────────────────────────────────────────────────

TOKEN_MAX_AGE = 86400  # 24 hours in seconds


def generate_token(user_id, role):
    """Create a signed token containing the user_id and role."""
    serializer = URLSafeTimedSerializer(current_app.config['SECRET_KEY'])
    return serializer.dumps({'user_id': user_id, 'role': role}, salt='login-token')


def verify_token(token):
    """
    Verify a token and return (user_id, role).
    Returns (None, None) if the token is invalid or expired.
    """
    serializer = URLSafeTimedSerializer(current_app.config['SECRET_KEY'])
    try:
        data = serializer.loads(token, salt='login-token', max_age=TOKEN_MAX_AGE)
        return data.get('user_id'), data.get('role')
    except (BadSignature, SignatureExpired):
        return None, None


def token_required(f):
    """
    Decorator for protected routes.
    Reads the JWT from Authorization: Bearer <token> or query parameter,
    verifies it, and sets g.current_user and g.token_role.
    Returns 401 if missing/invalid.
    """
    @wraps(f)
    def decorated(*args, **kwargs):
        auth_header = request.headers.get('Authorization', '')
        token = None
        if auth_header.startswith('Bearer '):
            token = auth_header.split(' ', 1)[1]
        else:
            token = request.args.get('token')

        if not token:
            return jsonify({'error': 'Unauthorized'}), 401

        user_id, role = verify_token(token)

        if user_id is None:
            return jsonify({'error': 'Unauthorized'}), 401

        user = User.query.get(user_id)
        if user is None:
            return jsonify({'error': 'Unauthorized'}), 401

        g.current_user = user
        g.token_role = role
        return f(*args, **kwargs)

    return decorated


def require_role(role):
    """
    Decorator to enforce a specific role on a route.
    Must be stacked AFTER @token_required.

    Example:
        @bp.route('/teacher-only')
        @token_required
        @require_role('teacher')
        def teacher_only(): ...
    """
    def decorator(f):
        @wraps(f)
        def decorated(*args, **kwargs):
            if not hasattr(g, 'current_user') or (g.current_user.role != role and g.current_user.role != 'admin'):
                return jsonify({'error': 'Forbidden'}), 403
            return f(*args, **kwargs)
        return decorated
    return decorator


# ═════════════════════════════════════════════════════════════════
# POST /login
# ═════════════════════════════════════════════════════════════════

@auth_bp.route('/login', methods=['POST'])
def login():
    """
    Login an existing user.

    Request JSON:
        {
            "email": "teacher1@school.com",
            "password": "teacher123"
        }

    Response JSON (200):
        {
            "message": "Login successful",
            "token": "<signed_token>",
            "user": {
                "id": 1,
                "role": "teacher",
                "name": "Ms. Sharma",
                ...
            }
        }

    Errors:
        400 - Missing email or password
        401 - Invalid credentials
    """
    data = request.get_json()

    # ── Validate input ────────────────────────────────────────────
    if not data:
        return jsonify({'error': 'Request body must be JSON'}), 400

    email = data.get('email', '').strip()
    password = data.get('password', '')

    if not email or not password:
        return jsonify({'error': 'Email and password are required'}), 400

    # ── Find user by email or USN ─────────────────────────────────
    user = User.query.filter(
        (func.lower(User.email) == email.lower()) |
        (User.id.in_(db.session.query(Student.user_id).filter(func.lower(Student.usn) == email.lower())))
    ).first()

    if user is None or not user.check_password(password):
        return jsonify({'error': 'Invalid email/USN or password'}), 401

    # ── Generate token (includes role) ────────────────────────────
    token = generate_token(user.id, user.role)

    # ── Set session variables ─────────────────────────────────────
    session['user_id'] = user.id
    session['user_name'] = user.name
    session['user_role'] = user.role

    return jsonify({
        'message': 'Login successful',
        'token': token,
        'user': user.to_dict()
    }), 200


# ═════════════════════════════════════════════════════════════════
# POST /register
# ═════════════════════════════════════════════════════════════════

@auth_bp.route('/register', methods=['POST'])
def register():
    """
    Register a new user (student or teacher).

    Request JSON:
        {
            "name": "John",
            "email": "john@school.com",
            "password": "pass123",
            "role": "student",
            "usn": "1AB22CS006"        // required if role=student
            "subject": "Mathematics"   // required if role=teacher
        }

    Response JSON (201):
        {
            "message": "User registered successfully",
            "token": "<signed_token>",
            "user": { ... }
        }
    """
    data = request.get_json()

    if not data:
        return jsonify({'error': 'Request body must be JSON'}), 400

    # ── Validate required fields ──────────────────────────────────
    required = ['name', 'email', 'password', 'role']
    for field in required:
        if not data.get(field, '').strip():
            return jsonify({'error': f'Missing field: {field}'}), 400

    if data['role'] not in ('student', 'teacher'):
        return jsonify({'error': 'Role must be "student" or "teacher"'}), 400

    # ── Check if email already exists ─────────────────────────────
    if User.query.filter_by(email=data['email'].strip()).first():
        return jsonify({'error': 'Email already exists'}), 400

    # ── Create user ───────────────────────────────────────────────
    user = User(
        name=data['name'].strip(),
        email=data['email'].strip(),
        role=data['role']
    )
    user.set_password(data['password'])
    db.session.add(user)
    db.session.flush()  # Get user.id before creating profile

    # ── Create role-specific profile ──────────────────────────────
    if data['role'] == 'student':
        usn = data.get('usn', '').strip()
        if not usn:
            db.session.rollback()
            return jsonify({'error': 'USN is required for students'}), 400
        if Student.query.filter_by(usn=usn).first():
            db.session.rollback()
            return jsonify({'error': 'USN already exists'}), 400
        db.session.add(Student(user_id=user.id, usn=usn))

    elif data['role'] == 'teacher':
        subject = data.get('subject', '').strip()
        if not subject:
            db.session.rollback()
            return jsonify({'error': 'Subject is required for teachers'}), 400
        db.session.add(Teacher(user_id=user.id, subject=subject))

    db.session.commit()

    # ── Auto-login after registration (token includes role) ───────
    token = generate_token(user.id, user.role)

    return jsonify({
        'message': 'User registered successfully',
        'token': token,
        'user': user.to_dict()
    }), 201


# ═════════════════════════════════════════════════════════════════
# GET /me  (protected — requires token)
# ═════════════════════════════════════════════════════════════════

@auth_bp.route('/me', methods=['GET'])
@token_required
def get_current_user():
    """
    Get the currently logged-in user's details using their token.
    """
    return jsonify({'user': g.current_user.to_dict()}), 200


# ═════════════════════════════════════════════════════════════════
# POST /reset-password
# ═════════════════════════════════════════════════════════════════

@auth_bp.route('/reset-password', methods=['POST'])
def reset_password():
    """
    Reset a user's password using matching profile verification details.
    """
    data = request.get_json()
    if not data:
        return jsonify({'error': 'Request body must be JSON'}), 400

    username = data.get('username', '').strip()
    role = data.get('role', '').strip()
    verification_detail = data.get('verification_detail', '').strip()
    new_password = data.get('new_password', '')

    if not username or not role or not verification_detail or not new_password:
        return jsonify({'error': 'All fields are required'}), 400

    if role not in ('student', 'teacher'):
        return jsonify({'error': 'Invalid role for password reset'}), 400

    # Find user by email or USN
    user = User.query.filter(
        (User.email == username) |
        (User.id.in_(db.session.query(Student.user_id).filter(Student.usn == username)))
    ).first()

    if user is None:
        return jsonify({'error': 'User matching the provided Email or USN was not found'}), 404

    if user.role != role:
        return jsonify({'error': 'The provided role does not match this account'}), 400

    # Verification Logic
    if role == 'student':
        student = Student.query.filter_by(user_id=user.id).first()
        if not student:
            return jsonify({'error': 'Student profile not found'}), 404
        
        mob = (student.mobile_no or '').strip()
        pmob = (student.parent_mobile_no or '').strip()
        detail = verification_detail.strip()
        
        if not mob and not pmob:
            return jsonify({'error': 'No registered mobile number exists for this profile. Contact HOD/Admin.'}), 400
            
        if detail != mob and detail != pmob:
            return jsonify({'error': 'Verification detail does not match registered mobile number'}), 400

    elif role == 'teacher':
        if user.name.strip().lower() != verification_detail.lower():
            return jsonify({'error': 'Verification detail does not match registered full name'}), 400

    # Reset Password
    user.set_password(new_password)
    db.session.commit()

    return jsonify({'message': 'Password has been reset successfully'}), 200


# ═════════════════════════════════════════════════════════════════
# OTP Password Reset Routes
# ═════════════════════════════════════════════════════════════════
import random
from datetime import datetime, timedelta
from models import PasswordOTP

@auth_bp.route('/forgot-password', methods=['POST'])
def forgot_password():
    data = request.get_json()
    if not data or not data.get('email'):
        return jsonify({'error': 'Email is required'}), 400
    
    email = data.get('email').strip()
    user = User.query.filter_by(email=email).first()
    if not user:
        return jsonify({'error': 'User with this email not found'}), 404
        
    # Generate 6-digit OTP
    otp_code = str(random.randint(100000, 999999))
    expires_at = datetime.utcnow() + timedelta(minutes=10)
    
    # Save OTP to database
    otp_entry = PasswordOTP(
        email=email,
        otp_code=otp_code,
        expires_at=expires_at,
        is_used=False
    )
    db.session.add(otp_entry)
    db.session.commit()
    
    # Send email (mock to console for development, return in response for UI ease)
    print(f"\n========================================")
    print(f"OTP FOR PASSWORD RESET ({email}): {otp_code}")
    print(f"========================================\n")
    
    return jsonify({
        'message': 'OTP sent to your email successfully',
        'otp_code': otp_code
    }), 200


@auth_bp.route('/reset-password-otp', methods=['POST'])
def reset_password_otp():
    data = request.get_json()
    if not data or not data.get('email') or not data.get('otp') or not data.get('new_password'):
        return jsonify({'error': 'Email, OTP, and new password are required'}), 400
        
    email = data.get('email').strip()
    otp_code = data.get('otp').strip()
    new_password = data.get('new_password')
    
    otp_entry = PasswordOTP.query.filter_by(
        email=email,
        otp_code=otp_code,
        is_used=False
    ).filter(PasswordOTP.expires_at > datetime.utcnow()).order_by(PasswordOTP.created_at.desc()).first()
    
    if not otp_entry:
        return jsonify({'error': 'Invalid or expired OTP'}), 400
        
    user = User.query.filter_by(email=email).first()
    if not user:
        return jsonify({'error': 'User not found'}), 404
        
    # Mark OTP as used
    otp_entry.is_used = True
    user.set_password(new_password)
    db.session.commit()
    
    return jsonify({'message': 'Password has been reset successfully'}), 200


# ═════════════════════════════════════════════════════════════════
# POST /logout
# ═════════════════════════════════════════════════════════════════

@auth_bp.route('/logout', methods=['POST'])
def logout():
    """
    Logout the user by clearing their session.
    """
    session.clear()
    return jsonify({'message': 'Logged out successfully'}), 200
