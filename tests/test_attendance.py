import requests
import time

BASE = 'http://127.0.0.1:5000/api/attendance'

print("Waiting for server to load changes...")
time.sleep(2) # Give Flask stat auto-reloader time to pick up changes

print("="*50)
print("TEST 1: Valid student and subject")
print("="*50)
r = requests.get(f'{BASE}/attendance-percentage/1AB25CS001/1')
print(f'Status: {r.status_code}')
print(f'Response: {r.json()}')

print("\n" + "="*50)
print("TEST 2: Invalid student")
print("="*50)
r = requests.get(f'{BASE}/attendance-percentage/999/1')
print(f'Status: {r.status_code}')
print(f'Response: {r.json()}')

print("\n" + "="*50)
print("TEST 3: Invalid subject")
print("="*50)
r = requests.get(f'{BASE}/attendance-percentage/1AB25CS001/999')
print(f'Status: {r.status_code}')
print(f'Response: {r.json()}')
