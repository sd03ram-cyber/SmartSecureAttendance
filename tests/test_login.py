"""Test script for POST /mark-attendance endpoint."""
import requests

BASE = "http://127.0.0.1:5000/api"

# ── Helper: login and get token ──────────────────────────────────
def login(email, password):
    r = requests.post(f"{BASE}/auth/login", json={"email": email, "password": password})
    return r.json()["token"], r.json()["user"]

teacher_token, teacher = login("teacher1@school.com", "teacher123")
student_token, student = login("1s.aditya.kumar@college.edu", "student123")
headers_teacher = {"Authorization": f"Bearer {teacher_token}", "Content-Type": "application/json"}
headers_student = {"Authorization": f"Bearer {student_token}", "Content-Type": "application/json"}

print("=" * 60)
print("TEST 1: Mark attendance (valid — teacher)")
print("=" * 60)
r = requests.post(f"{BASE}/attendance/mark-attendance", headers=headers_teacher, json={
    "subject_id": 1,
    "date": "2026-04-25",
    "students": [
        {"student_id": "1AB25CS001", "status": "present"},
        {"student_id": "1AB25CS002", "status": "absent"},
        {"student_id": "1AB25CS003", "status": "present"},
        {"student_id": "1AB25CS004", "status": "present"},
        {"student_id": "1AB25CS005", "status": "absent"}
    ]
})
print(f"Status: {r.status_code}")
data = r.json()
print(f"Message: {data['message']}")
print(f"Subject: {data['subject']}")
print(f"Date: {data['date']}")
print(f"Total Classes: {data['total_classes']}")
print(f"Summary: {data['summary']}")

print()
print("=" * 60)
print("TEST 2: Duplicate date — should UPDATE, not increment classes")
print("=" * 60)
r = requests.post(f"{BASE}/attendance/mark-attendance", headers=headers_teacher, json={
    "subject_id": 1,
    "date": "2026-04-25",
    "students": [
        {"student_id": "1AB25CS001", "status": "absent"},
        {"student_id": "1AB25CS002", "status": "present"},
        {"student_id": "1AB25CS003", "status": "present"},
        {"student_id": "1AB25CS004", "status": "present"},
        {"student_id": "1AB25CS005", "status": "present"}
    ]
})
print(f"Status: {r.status_code}")
data = r.json()
print(f"Message: {data['message']}")
print(f"Total Classes: {data['total_classes']} (should still be 1)")
# Verify student 1 was updated from present -> absent
student1_record = [rec for rec in data["records"] if rec["student_id"] == "1AB25CS001"][0]
print(f"Student 1 status: {student1_record['status']} (should be absent)")

print()
print("=" * 60)
print("TEST 3: Mark for a NEW date — should increment total_classes")
print("=" * 60)
r = requests.post(f"{BASE}/attendance/mark-attendance", headers=headers_teacher, json={
    "subject_id": 1,
    "date": "2026-04-24",
    "students": [
        {"student_id": "1AB25CS001", "status": "present"},
        {"student_id": "1AB25CS002", "status": "present"}
    ]
})
print(f"Status: {r.status_code}")
data = r.json()
print(f"Total Classes: {data['total_classes']} (should be 2)")

print()
print("=" * 60)
print("TEST 4: Student trying to mark attendance (should fail 403)")
print("=" * 60)
r = requests.post(f"{BASE}/attendance/mark-attendance", headers=headers_student, json={
    "subject_id": 1, "date": "2026-04-25",
    "students": [{"student_id": "1AB25CS001", "status": "present"}]
})
print(f"Status: {r.status_code} (should be 403)")
print(f"Error: {r.json()['error']}")

print()
print("=" * 60)
print("TEST 5: No auth token (should fail 401)")
print("=" * 60)
r = requests.post(f"{BASE}/attendance/mark-attendance", json={
    "subject_id": 1, "date": "2026-04-25",
    "students": [{"student_id": "1AB25CS001", "status": "present"}]
})
print(f"Status: {r.status_code} (should be 401)")
print(f"Error: {r.json()['error']}")

print()
print("=" * 60)
print("TEST 6: Invalid subject_id (should fail 404)")
print("=" * 60)
r = requests.post(f"{BASE}/attendance/mark-attendance", headers=headers_teacher, json={
    "subject_id": 999, "date": "2026-04-25",
    "students": [{"student_id": "1AB25CS001", "status": "present"}]
})
print(f"Status: {r.status_code} (should be 404)")
print(f"Error: {r.json()['error']}")

print()
print("=" * 60)
print("TEST 7: Invalid status value (should fail 400)")
print("=" * 60)
r = requests.post(f"{BASE}/attendance/mark-attendance", headers=headers_teacher, json={
    "subject_id": 1, "date": "2026-04-23",
    "students": [{"student_id": "1AB25CS001", "status": "late"}]
})
print(f"Status: {r.status_code} (should be 400)")
data = r.json()
print(f"Error: {data['error']}")
print(f"Details: {data.get('details')}")

print()
print("=" * 60)
print("TEST 8: Future date (should fail 400)")
print("=" * 60)
r = requests.post(f"{BASE}/attendance/mark-attendance", headers=headers_teacher, json={
    "subject_id": 1, "date": "2030-01-01",
    "students": [{"student_id": "1AB25CS001", "status": "present"}]
})
print(f"Status: {r.status_code} (should be 400)")
print(f"Error: {r.json()['error']}")

print()
print("=" * 60)
print("TEST 9: Missing fields (should fail 400)")
print("=" * 60)
r = requests.post(f"{BASE}/attendance/mark-attendance", headers=headers_teacher, json={
    "subject_id": 1
})
print(f"Status: {r.status_code} (should be 400)")
print(f"Error: {r.json()['error']}")

print()
print("ALL TESTS COMPLETE!")
