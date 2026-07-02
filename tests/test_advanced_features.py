import requests
import json

BASE_URL = "http://127.0.0.1:5000/api"

def test_otp_flow():
    print("Testing Forgot Password OTP Flow...")
    # Request OTP
    payload = {"email": "admin@school.com"}
    response = requests.post(f"{BASE_URL}/auth/forgot-password", json=payload)
    print("forgot-password status:", response.status_code)
    data = response.json()
    print("forgot-password response:", data)
    assert response.status_code == 200
    otp = data.get("otp_code")
    assert otp is not None
    
    # Reset Password using OTP
    reset_payload = {
        "email": "admin@school.com",
        "otp": otp,
        "new_password": "admin_new_password"
    }
    reset_response = requests.post(f"{BASE_URL}/auth/reset-password-otp", json=reset_payload)
    print("reset-password-otp status:", reset_response.status_code)
    print("reset-password-otp response:", reset_response.json())
    assert reset_response.status_code == 200

    # Restore old password using OTP again
    res2 = requests.post(f"{BASE_URL}/auth/forgot-password", json={"email": "admin@school.com"})
    otp2 = res2.json().get("otp_code")
    restore_response = requests.post(f"{BASE_URL}/auth/reset-password-otp", json={
        "email": "admin@school.com",
        "otp": otp2,
        "new_password": "admin123"
    })
    print("Restored admin password status:", restore_response.status_code)
    assert restore_response.status_code == 200

def test_analytics_and_predictions():
    print("\nTesting Analytics and Predictions...")
    # Login as admin to get token
    login_payload = {"email": "admin@school.com", "password": "admin123"}
    login_res = requests.post(f"{BASE_URL}/auth/login", json=login_payload)
    token = login_res.json().get("token")
    headers = {"Authorization": f"Bearer {token}"}

    # HOD Analytics
    analytics_res = requests.get(f"{BASE_URL}/admin/analytics", headers=headers)
    print("HOD Analytics status:", analytics_res.status_code)
    print("HOD Analytics data:", analytics_res.json())
    assert analytics_res.status_code == 200

    # Attendance Trends
    trends_res = requests.get(f"{BASE_URL}/admin/attendance-trends", headers=headers)
    print("Attendance Trends status:", trends_res.status_code)
    print("Attendance Trends data:", trends_res.json())
    assert trends_res.status_code == 200

    # Login as student to get student prediction
    student_login = {"email": "1AB22CS001", "password": "student123"}
    st_res = requests.post(f"{BASE_URL}/auth/login", json=student_login)
    st_token = st_res.json().get("token")
    st_headers = {"Authorization": f"Bearer {st_token}"}
    
    pred_res = requests.get(f"{BASE_URL}/students/1AB22CS001/prediction", headers=st_headers)
    print("Student Prediction status:", pred_res.status_code)
    print("Student Prediction data:", pred_res.json())
    assert pred_res.status_code == 200

if __name__ == "__main__":
    try:
        test_otp_flow()
        test_analytics_and_predictions()
        print("\nAll advanced features successfully verified!")
    except Exception as e:
        print("\nVerification Failed:", e)
