import requests

# Login as teacher
resp = requests.post('http://127.0.0.1:5000/api/auth/login', json={'email':'teacher1@school.com','password':'teacher123'})
data = resp.json()
token = data.get('token','')
print('[LOGIN]', resp.status_code, 'OK' if token else 'FAILED')

if token:
    headers = {'Authorization': 'Bearer ' + token}
    
    # Test semester-overview endpoint
    resp2 = requests.get('http://127.0.0.1:5000/api/teachers/semester-overview', headers=headers)
    overview = resp2.json()
    print('[SEMESTER OVERVIEW]', resp2.status_code)
    for sem in overview.get('semesters', []):
        label = sem['label']
        s_count = len(sem['students'])
        sub_count = len(sem['subjects'])
        print('  ' + label + ': ' + str(s_count) + ' students, ' + str(sub_count) + ' subjects')
        for s in sem['subjects']:
            print('    - ' + s['name'] + ' (' + s['subject_type'] + ')')
    
    # Test subjects endpoint
    resp3 = requests.get('http://127.0.0.1:5000/api/teachers/subjects', headers=headers)
    subjects = resp3.json()
    print('[SUBJECTS ENDPOINT]', resp3.status_code, len(subjects), 'subjects')
    
    # Test students endpoint
    resp4 = requests.get('http://127.0.0.1:5000/api/teachers/students', headers=headers)
    students = resp4.json()
    print('[STUDENTS ENDPOINT]', resp4.status_code, len(students), 'students')
