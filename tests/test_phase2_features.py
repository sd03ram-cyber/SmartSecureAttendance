import requests
import json

BASE_URL = "http://127.0.0.1:5000/api"

def test_workload_and_student_trends():
    print("Testing Teacher Workload and Student Trends...")
    # Login as admin to get token
    login_payload = {"email": "admin@school.com", "password": "admin123"}
    login_res = requests.post(f"{BASE_URL}/auth/login", json=login_payload)
    token = login_res.json().get("token")
    headers = {"Authorization": f"Bearer {token}"}
    
    # Login as teacher1
    t_login = {"email": "teacher1@school.com", "password": "teacher123"}
    t_res = requests.post(f"{BASE_URL}/auth/login", json=t_login)
    t_token = t_res.json().get("token")
    t_headers = {"Authorization": f"Bearer {t_token}"}
    
    # Get teacher workload
    workload_res = requests.get(f"{BASE_URL}/teachers/workload", headers=t_headers)
    print("Teacher Workload status:", workload_res.status_code)
    print("Teacher Workload data:", workload_res.json())
    assert workload_res.status_code == 200
    
    # Get student attendance trends
    trend_res = requests.get(f"{BASE_URL}/students/1AB22CS001/attendance-trends", headers=headers)
    print("Student Trends status:", trend_res.status_code)
    print("Student Trends data:", trend_res.json())
    assert trend_res.status_code == 200

if __name__ == "__main__":
    try:
        test_workload_and_student_trends()
        print("\nPhase 2 features successfully verified!")
    except Exception as e:
        print("\nPhase 2 verification Failed:", e)
