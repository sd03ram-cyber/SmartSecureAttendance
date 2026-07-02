"""
Integration test script for student and teacher password reset feature.
"""
import sys
import os
import requests

# Add root and backend paths to sys.path
root_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
backend_dir = os.path.join(root_dir, 'backend')
sys.path.append(root_dir)
sys.path.append(backend_dir)

BASE = "http://127.0.0.1:5000/api"

def main():
    print("=" * 60)
    print("INITIALIZING PASSWORD RESET TEST SUITE")
    print("=" * 60)

    # Import using unified path
    from models import db, Student, User
    from app import create_app
    
    app = create_app()
    with app.app_context():
        student = Student.query.filter_by(usn="1AB25CS001").first()
        if not student:
            print("ERROR: Test student USN 1AB25CS001 not found!")
            sys.exit(1)
        student.mobile_no = "9876543210"
        db.session.commit()
        print("[OK] Seeded test student 1AB25CS001 with mobile 9876543210")

    # 2. TEST CASE 1: Student Password Reset — Mismatch Mobile
    print("\nTEST 1: Student password reset with mismatching mobile (Should fail 400)")
    r = requests.post(f"{BASE}/auth/reset-password", json={
        "username": "1AB25CS001",
        "role": "student",
        "verification_detail": "1234567890",
        "new_password": "newpassword123"
    })
    print("Status:", r.status_code)
    print("Response:", r.json())
    assert r.status_code == 400
    assert "does not match" in r.json()["error"]
    print("[OK] Test passed!")

    # 3. TEST CASE 2: Student Password Reset — Success
    print("\nTEST 2: Student password reset with matching mobile (Should succeed 200)")
    r = requests.post(f"{BASE}/auth/reset-password", json={
        "username": "1AB25CS001",
        "role": "student",
        "verification_detail": "9876543210",
        "new_password": "newpassword123"
    })
    print("Status:", r.status_code)
    print("Response:", r.json())
    assert r.status_code == 200
    assert "reset successfully" in r.json()["message"]
    print("[OK] Test passed!")

    # 4. TEST CASE 3: Student Login with New Password
    print("\nTEST 3: Student login with newly reset password (Should succeed 200)")
    r = requests.post(f"{BASE}/auth/login", json={
        "email": "1AB25CS001",
        "password": "newpassword123"
    })
    print("Status:", r.status_code)
    assert r.status_code == 200
    print("[OK] Test passed!")

    # 5. TEST CASE 4: Teacher Password Reset — Mismatch Name
    print("\nTEST 4: Teacher password reset with mismatching name (Should fail 400)")
    r = requests.post(f"{BASE}/auth/reset-password", json={
        "username": "teacher1@school.com",
        "role": "teacher",
        "verification_detail": "Wrong Teacher Name",
        "new_password": "teacherreset123"
    })
    print("Status:", r.status_code)
    print("Response:", r.json())
    assert r.status_code == 400
    assert "does not match" in r.json()["error"]
    print("[OK] Test passed!")

    # 6. TEST CASE 5: Teacher Password Reset — Success
    print("\nTEST 5: Teacher password reset with matching name (Should succeed 200)")
    r = requests.post(f"{BASE}/auth/reset-password", json={
        "username": "teacher1@school.com",
        "role": "teacher",
        "verification_detail": "Teacher One (Theory)",
        "new_password": "teacherreset123"
    })
    print("Status:", r.status_code)
    print("Response:", r.json())
    assert r.status_code == 200
    assert "reset successfully" in r.json()["message"]
    print("[OK] Test passed!")

    # 7. TEST CASE 6: Teacher Login with New Password
    print("\nTEST 6: Teacher login with newly reset password (Should succeed 200)")
    r = requests.post(f"{BASE}/auth/login", json={
        "email": "teacher1@school.com",
        "password": "teacherreset123"
    })
    print("Status:", r.status_code)
    assert r.status_code == 200
    print("[OK] Test passed!")

    # Restore original passwords for integrity
    with app.app_context():
        u_std = User.query.filter(User.id == Student.user_id, Student.usn == "1AB25CS001").first()
        u_tch = User.query.filter_by(email="teacher1@school.com").first()
        u_std.set_password("student123")
        u_tch.set_password("teacher123")
        db.session.commit()
        print("\n[OK] Restored original demo login passwords successfully")

    print("\n" + "=" * 60)
    print("ALL PASSWORD RESET TESTS PASSED SUCCESSFULLY!")
    print("=" * 60)

if __name__ == "__main__":
    main()
