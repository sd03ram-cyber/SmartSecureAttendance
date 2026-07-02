import requests
import time

BASE = 'http://127.0.0.1:5000/api/attendance'

print("Waiting for server to load changes...")
time.sleep(2)

print("="*50)
print("TEST: Get absent days for student 1AB25CS001, subject 1")
print("="*50)
r = requests.get(f'{BASE}/absent-days/1AB25CS001/1')
print(f'Status: {r.status_code}')
data = r.json()
print(f"Absent Count: {data.get('absent_count')}")
print(f"Absent Dates: {data.get('absent_dates')}")
