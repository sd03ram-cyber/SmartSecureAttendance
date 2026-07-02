"""
Standalone academic structure seed script.
Run this ONCE to populate the DB with the 3-semester academic data.
The Flask server must NOT be running when you run this.
"""
import sqlite3
import hashlib
import os

DB_PATH = os.path.join(os.path.dirname(__file__), 'database.db')

# Werkzeug pbkdf2 hash format for password "student123"
# We'll use sqlite3 directly to avoid Flask app-lock issues

def hash_password(password):
    """Werkzeug compatible scrypt hash."""
    from werkzeug.security import generate_password_hash
    return generate_password_hash(password)

SEMESTERS = [
    {
        'label': '4th Sem CSE(ICB)',
        'prefix': '4S',
        'usn_prefix': '1AB22CS',
        'start_usn': 1,
        'subjects': [
            ('DBMS',              'Theory'),
            ('Java Lab',          'Lab'),
            ('Operating Systems', 'Lab + Theory'),
        ],
        'students': [
            'Aditya Kumar',    'Bhavana Reddy',   'Chetan Patil',
            'Deepika Sharma',  'Eshan Verma',     'Farida Begum',
            'Ganesh Nair',     'Harini Pillai',   'Ishaan Gupta',
            'Jyothi Rao',      'Kiran Shetty',    'Lakshmi Menon',
            'Manoj Tiwari',    'Nandini Singh',   'Om Prakash',
            'Priyanka Joshi',  'Qasim Ali',       'Rohit Desai',
            'Shruti Mishra',   'Tarun Mehta',     'Uma Shankar',
            'Vani Krishnan',   'Wasim Khan',      'Xena DSouza',
            'Yash Agarwal',    'Zara Hussain',    'Aryan Malhotra',
            'Bhoomika Yadav',  'Chirag Patel',    'Diya Nambiar',
        ],
    },
    {
        'label': '6th Sem CSE(ICB)',
        'prefix': '6S',
        'usn_prefix': '1AB20CS',
        'start_usn': 1,
        'subjects': [
            ('Cloud Computing',        'Theory'),
            ('CN Lab',                 'Lab'),
            ('Artificial Intelligence','Lab + Theory'),
        ],
        'students': [
            'Akash Sharma',    'Babita Gupta',    'Chethan Reddy',
            'Divya Menon',     'Elijah Thomas',   'Falguni Patel',
            'Gopal Iyer',      'Heena Shaikh',    'Indira Krishnan',
            'Jayanth Rao',     'Kavya Nair',      'Lokesh Tiwari',
            'Meera Pillai',    'Nikhil Soni',     'Ojasvi Mishra',
            'Prateek Anand',   'Ranjita Das',     'Sagar Joshi',
            'Tanya Bhat',      'Ujjwal Verma',    'Vignesh Kumar',
            'Waqar Ahmed',     'Yasmin Siddiqui', 'Zubair Khan',
            'Arun Balaji',     'Bharat Nair',     'Chanda Singh',
            'Deepak Malhotra', 'Esha Dubey',      'Farhan Qureshi',
        ],
    },
    {
        'label': '8th Sem CSE(ICB)',
        'prefix': '8S',
        'usn_prefix': '1AB18CS',
        'start_usn': 1,
        'subjects': [
            ('DevOps',          'Theory'),
            ('Project Lab',     'Lab'),
            ('Cyber Security',  'Lab + Theory'),
        ],
        'students': [
            'Abhishek Rao',    'Bindhu Sharma',   'Chandrashekhar S',
            'Dhanya Pillai',   'Edwin Mathew',    'Fatima Noor',
            'Girish Naik',     'Hema Varma',      'Imran Pasha',
            'Jeetendra Singh', 'Krupa Reddy',     'Laxman Bhat',
            'Madhuri Nair',    'Naresh Kumar',    'Oviya Chandran',
            'Parth Mehta',     'Rachana Hegde',   'Siddharth Roy',
            'Trisha Ghosh',    'Uday Kiran',      'Varsha Desai',
            'Waseem Baig',     'Xiaoming Li',     'Yuvraj Thakur',
            'Zahra Mirza',     'Amruth Nambiar',  'Bindu Lakshmi',
            'Chintamani Rao',  'Devaraj Shetty',  'Elakiya Murugan',
        ],
    },
]


def main():
    conn = sqlite3.connect(DB_PATH, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA journal_mode=DELETE')  # force rollback journal cleanup
    conn.execute('BEGIN EXCLUSIVE')

    try:
        # Ensure columns exist (migration guard)
        cols = [r[1] for r in conn.execute('PRAGMA table_info(students)').fetchall()]
        if 'semester' not in cols:
            conn.execute("ALTER TABLE students ADD COLUMN semester VARCHAR(20) DEFAULT ''")
            print('[OK] Added semester column to students')
        if 'section' not in cols:
            conn.execute("ALTER TABLE students ADD COLUMN section VARCHAR(20) DEFAULT ''")
            print('[OK] Added section column to students')

        cols = [r[1] for r in conn.execute('PRAGMA table_info(subjects)').fetchall()]
        if 'subject_type' not in cols:
            conn.execute("ALTER TABLE subjects ADD COLUMN subject_type VARCHAR(20) DEFAULT 'Theory'")
            print('[OK] Added subject_type column to subjects')
        if 'semester' not in cols:
            conn.execute("ALTER TABLE subjects ADD COLUMN semester VARCHAR(20) DEFAULT ''")
            print('[OK] Added semester column to subjects')

        # Get existing USNs and emails to avoid duplicates
        existing_usns = {r[0] for r in conn.execute('SELECT usn FROM students').fetchall()}
        existing_emails = {r[0] for r in conn.execute('SELECT email FROM users').fetchall()}

        students_added = 0
        subjects_added = 0

        for sem in SEMESTERS:
            sem_label = sem['label']

            # ── Subjects ──────────────────────────────────────────────────
            for (subj_name, subj_type) in sem['subjects']:
                existing = conn.execute('SELECT id FROM subjects WHERE name=?', (subj_name,)).fetchone()
                if not existing:
                    conn.execute('INSERT INTO subjects (name, subject_type, semester) VALUES (?,?,?)',
                                 (subj_name, subj_type, sem_label))
                    subj_id = conn.execute('SELECT last_insert_rowid()').fetchone()[0]
                    conn.execute('INSERT INTO classes (subject_id, total_classes) VALUES (?,0)', (subj_id,))
                    subjects_added += 1
                    print(f'  [+] Subject: {subj_name} ({subj_type}) -> {sem_label}')
                else:
                    conn.execute('UPDATE subjects SET subject_type=?, semester=? WHERE id=?',
                                 (subj_type, sem_label, existing[0]))

            # ── Students ──────────────────────────────────────────────────
            for i, name in enumerate(sem['students']):
                usn = f"{sem['usn_prefix']}{str(sem['start_usn'] + i).zfill(3)}"

                if usn in existing_usns:
                    # Patch semester/section on existing student
                    stud = conn.execute('SELECT usn FROM students WHERE usn=?', (usn,)).fetchone()
                    if stud:
                        conn.execute('UPDATE students SET semester=?, section=? WHERE usn=?',
                                     (sem_label, 'ICB', stud[0]))
                    continue

                # Build unique email
                safe = name.lower().replace(' ', '.').replace("'", '')
                email = f"{sem['prefix'].lower()}.{safe}@college.edu"
                base_email = email
                suffix = 0
                while email in existing_emails:
                    suffix += 1
                    email = base_email.replace('@', f'{suffix}@')

                # Hash password using werkzeug (imported at top)
                pw_hash = hash_password('student123')

                # Insert user
                conn.execute(
                    'INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?,?,?,?,datetime("now"))',
                    (name, email, pw_hash, 'student')
                )
                user_id = conn.execute('SELECT last_insert_rowid()').fetchone()[0]

                # Insert student with semester/section
                conn.execute(
                    'INSERT INTO students (user_id, usn, semester, section) VALUES (?,?,?,?)',
                    (user_id, usn, sem_label, 'ICB')
                )
                existing_usns.add(usn)
                existing_emails.add(email)
                students_added += 1

            print(f'[OK] {sem_label}: done')

        conn.commit()
        print(f'\n[DONE] Added {students_added} students and {subjects_added} subjects.')

        # Verification
        print('\n[VERIFY]')
        sems = conn.execute("SELECT DISTINCT semester FROM students WHERE semester != ''").fetchall()
        for s in sems:
            count = conn.execute('SELECT COUNT(*) FROM students WHERE semester=?', (s[0],)).fetchone()[0]
            print(f'  {s[0]}: {count} students')
        print('  Subjects:')
        for r in conn.execute('SELECT name, subject_type, semester FROM subjects ORDER BY semester, name').fetchall():
            print(f'    {r[0]} | {r[1]} | {r[2]}')

    except Exception as e:
        conn.rollback()
        print(f'[ERROR] {e}')
        raise
    finally:
        conn.close()


if __name__ == '__main__':
    main()
