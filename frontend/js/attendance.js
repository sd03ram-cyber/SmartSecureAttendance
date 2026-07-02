// attendance.js
// Attendance marking controllers

function openProofModal(encodedData) {
    const modal = document.getElementById('proof-modal');
    if (!modal) return;
    
    let r;
    if (encodedData && typeof encodedData === 'object') {
        r = encodedData;
    } else {
        try {
            r = JSON.parse(decodeURIComponent(atob(encodedData)));
        } catch(e) {
            console.error("Failed to parse proof data", e);
            return;
        }
    }
    
    const token = getToken();
    const url = `${API_BASE.replace('/api', '')}${r.proof_file}${token ? '?token=' + token : ''}`;
    
    const body = document.getElementById('proof-modal-body');
    const downloadBtn = document.getElementById('proof-modal-download');
    const fullscreenBtn = document.getElementById('proof-modal-fullscreen');
    
    if (downloadBtn) downloadBtn.href = url;
    if (fullscreenBtn) fullscreenBtn.href = url;
    
    // Populate Metadata
    const elStudent = document.getElementById('proof-modal-student');
    const elUsn = document.getElementById('proof-modal-usn');
    const elDate = document.getElementById('proof-modal-date');
    const elUploaded = document.getElementById('proof-modal-uploaded');
    const elStatusContainer = document.getElementById('proof-modal-status-container');
    const actionTeacher = document.getElementById('proof-modal-teacher-actions');
    
    if (elStudent) elStudent.textContent = r.student_name || 'You';
    if (elUsn) elUsn.textContent = r.student_usn || '';
    if (elDate) {
        elDate.textContent = r.date ? new Date(r.date).toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' }) : '';
    }
    
    const uploadTime = r.proof_uploaded_at ? new Date(r.proof_uploaded_at).toLocaleString() : 'Unknown';
    if (elUploaded) elUploaded.textContent = uploadTime;
    
    // Status Badge
    if (elStatusContainer) {
        const status = (r.proof_status || 'pending').toLowerCase();
        if (status === 'approved') {
            elStatusContainer.innerHTML = `<span class="badge-approved" style="font-size: 0.85rem;">Approved</span>`;
        } else if (status === 'rejected') {
            elStatusContainer.innerHTML = `<span class="badge-rejected" style="font-size: 0.85rem;">Rejected</span>`;
        } else {
            elStatusContainer.innerHTML = `<span class="badge-pending" style="font-size: 0.85rem;">Pending Review</span>`;
        }
    }
    
    // Actions - Only show if teacher/admin
    if (actionTeacher) {
        const role = localStorage.getItem('role') || 'student';
        const status = (r.proof_status || 'pending').toLowerCase();
        if ((role === 'teacher' || role === 'admin') && status === 'pending') {
            actionTeacher.style.display = 'flex';
            const approveBtn = document.getElementById('proof-modal-approve-btn');
            const rejectBtn = document.getElementById('proof-modal-reject-btn');
            
            if (approveBtn) approveBtn.onclick = () => { closeProofModal(); updateAttendance(r.id, 'approved'); _lastTeacherNotifJson = null; initTeacherDashboard(); };
            if (rejectBtn) rejectBtn.onclick = () => { closeProofModal(); openRejectionModal(r.id); _lastTeacherNotifJson = null; initTeacherDashboard(); };
        } else {
            actionTeacher.style.display = 'none';
        }
    }
    
    const lowerUrl = url.toLowerCase();
    const isPdf = lowerUrl.endsWith('.pdf');
    const isImage = lowerUrl.endsWith('.jpg') || lowerUrl.endsWith('.jpeg') || lowerUrl.endsWith('.png');
    
    // Initial loading state
    const spinnerHtml = `
        <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; color:var(--text-muted); height:100%;">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation: spin-modal 1s linear infinite; margin-bottom:12px;">
                <circle cx="12" cy="12" r="10" stroke-opacity="0.25"></circle>
                <path d="M12 2v4"></path>
            </svg>
            <p style="margin:0;">Loading proof...</p>
        </div>
    `;
    
    const errorHtml = `
        <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; color:var(--accent-red); height:100%; text-align:center; padding: 20px;">
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-bottom:12px;">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="12" y1="8" x2="12" y2="12"></line>
                <line x1="12" y1="16" x2="12.01" y2="16"></line>
            </svg>
            <h4 style="margin:0 0 8px 0;">Proof file not found.</h4>
            <p style="margin:0 0 16px 0; color:var(--text-muted); font-size:0.9rem;">The file may have been moved, deleted, or is temporarily unavailable.</p>
            <button class="btn btn-outline" onclick="openProofModal('${encodedData}')">Retry Loading</button>
        </div>
    `;

    body.innerHTML = spinnerHtml;
    
    if (!document.getElementById('spinner-style-modal')) {
        const style = document.createElement('style');
        style.id = 'spinner-style-modal';
        style.innerHTML = `@keyframes spin-modal { 100% { transform: rotate(360deg); } }`;
        document.head.appendChild(style);
    }

    if (isImage) {
        const img = new Image();
        img.onload = () => {
            body.innerHTML = '';
            img.style.maxWidth = '100%';
            img.style.maxHeight = '100%';
            img.style.objectFit = 'contain';
            img.style.borderRadius = '4px';
            body.appendChild(img);
        };
        img.onerror = () => {
            body.innerHTML = errorHtml;
        };
        img.src = url;
    } else if (isPdf) {
        fetch(url, { method: 'HEAD' })
            .then(res => {
                if (res.ok) {
                    body.innerHTML = `<iframe src="${url}" style="width:100%; height:100%; border:none;"></iframe>`;
                } else {
                    body.innerHTML = errorHtml;
                }
            })
            .catch(() => {
                body.innerHTML = errorHtml;
            });
    } else {
        body.innerHTML = `
            <div style="text-align: center; color: var(--text-muted); display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%;">
                <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-bottom: 12px; opacity: 0.5;">
                    <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path>
                    <polyline points="13 2 13 9 20 9"></polyline>
                </svg>
                <p>Preview not available. Please download the file.</p>
            </div>
        `;
    }
    
    modal.style.display = 'flex';
}

function closeProofModal() {
    const modal = document.getElementById('proof-modal');
    if (modal) {
        modal.style.display = 'none';
        const body = document.getElementById('proof-modal-body');
        if (body) body.innerHTML = ''; // Clear iframe/img to stop loading
    }
}

async function uploadProof(event, subjectId, dateStr) {
    event.preventDefault();
    const form = event.target;
    const fileInput = form.querySelector('input[type="file"]');
    const file = fileInput.files[0];
    const btn = form.querySelector('button');

    if (!file) return;

    // Client-side validation
    const allowedTypes = ['image/jpeg', 'image/png', 'application/pdf'];
    if (!allowedTypes.includes(file.type)) {
        alert('Only JPG, PNG, or PDF allowed');
        return;
    }

    if (file.type === 'application/pdf') {
        if (file.size > 10 * 1024 * 1024) {
            alert('PDF must be under 10MB');
            return;
        }
    } else {
        if (file.size > 2 * 1024 * 1024) {
            alert('Image must be under 2MB');
            return;
        }
    }

    btn.disabled = true;
    btn.textContent = 'Uploading...';

    const formData = new FormData();
    formData.append('subject_id', subjectId);
    formData.append('date', dateStr);
    formData.append('file', file);

    try {
        const token = getToken();
        const response = await fetch(`${API_BASE}/attendance/upload-proof`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` },
            body: formData
        });
        
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Upload failed');
        
        alert('Proof uploaded successfully!');
        _lastTeacherNotifJson = null; // Invalidate teacher cache
        initStudentDashboard(); // Refresh
    } catch (error) {
        alert(error.message);
        btn.disabled = false;
        btn.textContent = 'Upload Proof';
    }
}

async function loadStudentsForAttendance() {
    const subjectId = document.getElementById('subject-select').value;
    const dateVal = document.getElementById('attendance-date').value;

    if (!subjectId) { alert('Please select a subject'); return; }
    if (!dateVal) { alert('Please select a date'); return; }

    const container = document.getElementById('attendance-form-container');
    const list = document.getElementById('student-attendance-list');
    const successEl = document.getElementById('mark-success');

    // Show loading state
    list.innerHTML = '<div style="padding: 20px; text-align: center; color: var(--text-muted);">Loading students...</div>';
    successEl.style.display = 'none';
    container.style.display = 'block';

    // ── Single call: returns students pre-merged with their saved status ──
    // If attendance was already saved for this subject+date, each student
    // gets their real status back.  Otherwise defaults to "present".
    let studentsWithStatus;
    try {
        studentsWithStatus = await apiRequest(
            `/teachers/students-with-attendance?subject_id=${subjectId}&date=${dateVal}`
        );
    } catch (e) {
        list.innerHTML = `<div style="padding:20px;color:var(--accent-red)">
            Failed to load students: ${e.message}
        </div>`;
        console.error('loadStudentsForAttendance error:', e);
        return;
    }

    // Also refresh the global studentsList so submitAttendance stays in sync
    studentsList = studentsWithStatus;

    list.innerHTML = studentsWithStatus.map(s => {
        const status = s.status || 'present';
        const presentActive = status === 'present' ? 'present-active' : '';
        const absentActive  = status === 'absent'  ? 'absent-active'  : '';

        return `
        <div class="student-attendance-item" data-student-id="${s.id}">
            <div class="student-info">
                <div class="avatar">${s.name.charAt(0)}</div>
                <span>${s.name} <small style="color:var(--text-muted)">${s.usn}</small></span>
            </div>
            <div class="toggle-group">
                <button class="toggle-btn ${presentActive}" onclick="toggleStatus(this, '${s.id}', 'present')">Present</button>
                <button class="toggle-btn ${absentActive}"  onclick="toggleStatus(this, '${s.id}', 'absent')">Absent</button>
            </div>
        </div>
        `;
    }).join('');
}

function markAll(status) {
    const items = document.querySelectorAll('.student-attendance-item');
    items.forEach(item => {
        const buttons = item.querySelectorAll('.toggle-btn');
        buttons.forEach(b => b.className = 'toggle-btn');
        if (status === 'present') {
            buttons[0].classList.add('present-active');
        } else {
            buttons[1].classList.add('absent-active');
        }
    });
}

async function submitAttendance() {
    const user = getCurrentUser();
    const subjectId = document.getElementById('subject-select').value;
    const dateVal = document.getElementById('attendance-date').value;

    const records = [];
    document.querySelectorAll('.student-attendance-item').forEach(item => {
        const studentId = item.dataset.studentId;
        const presentBtn = item.querySelector('.toggle-btn:first-child');
        const status = presentBtn.classList.contains('present-active') ? 'present' : 'absent';
        records.push({ student_id: studentId, status });
    });

    if (records.length === 0) { alert('No students to mark'); return; }

    const submitBtn = document.getElementById('submit-attendance-btn');
    submitBtn.disabled = true;
    submitBtn.innerHTML = 'Submitting…';

    try {
        const data = await apiRequest('/attendance/mark-attendance', 'POST', {
            subject_id: parseInt(subjectId),
            date: dateVal,
            students: records
        });

        // Show success
        document.getElementById('attendance-form-container').style.display = 'none';
        const successEl = document.getElementById('mark-success');
        successEl.style.display = 'flex';
        document.getElementById('success-details').textContent =
            `${data.records.length} records saved for ${dateVal}`;
    } catch (error) {
        alert('Error: ' + error.message);
    } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg> Submit Attendance';
    }
}

async function updateAttendanceStatus(attendanceId, action) {
    if (action === 'rejected') {
        currentRejectionAttendanceId = attendanceId;
        document.getElementById('rejection-reason').value = '';
        document.getElementById('rejection-modal').style.display = 'flex';
        return;
    }

    if (!confirm(`Are you sure you want to approve this proof?`)) return;

    try {
        const data = await apiRequest('/attendance/update-attendance', 'POST', {
            attendance_id: attendanceId,
            action: action
        });
        alert(data.message);
        removeNotificationById(attendanceId);
        _lastTeacherNotifJson = null;
        setTimeout(() => {
            loadTeacherNotifications(true);
        }, 300);
        if (typeof filterRecords === 'function') filterRecords(); // Refresh the list
        if (typeof loadHomeData === 'function') loadHomeData(); // Refresh dashboard
    } catch (error) {
        alert('Error updating attendance: ' + error.message);
    }
}

function printAttendance() {
    // Check if table is empty
    const tbody = document.getElementById('view-records-tbody');
    if (!tbody || tbody.innerHTML.includes('No records found') || tbody.innerHTML.includes('Select a subject')) {
        alert('No records to print.');
        return;
    }
    
    // Populate Print Header
    const subjectSelect = document.getElementById('view-subject');
    const startVal = document.getElementById('view-start-date')?.value;
    const endVal = document.getElementById('view-end-date')?.value;
    const classVal = document.getElementById('view-class')?.value || 'All Classes';
    
    let subjectText = subjectSelect && subjectSelect.selectedIndex > -1 ? subjectSelect.options[subjectSelect.selectedIndex].text : "All Subjects";
    if (!subjectText) subjectText = "All Subjects";
    
    // Group records by student
    const rows = Array.from(tbody.querySelectorAll('tr.proof-row'));
    const studentRecords = {};
    const datesSet = new Set();

    rows.forEach(row => {
        const studentId = row.getAttribute('data-student-id');
        const usn = row.getAttribute('data-usn') || '';
        const name = row.getAttribute('data-student-name') || row.cells[0].textContent.trim();
        const date = row.getAttribute('data-date') || '';
        const status = row.cells[3].textContent.trim().toLowerCase();
        
        if (date) datesSet.add(date);

        if (!studentRecords[studentId]) {
            studentRecords[studentId] = {
                usn: usn,
                name: name,
                presentCount: 0,
                absentCount: 0
            };
        }

        // Attended is present OR approved absences
        const proofStatus = row.cells[5].textContent.trim().toLowerCase();
        if (status === 'present' || (status === 'absent' && proofStatus === 'approved')) {
            studentRecords[studentId].presentCount++;
        } else {
            studentRecords[studentId].absentCount++;
        }
    });

    const totalConducted = datesSet.size;

    // Detect earliest and latest dates if not filtered explicitly
    let startD = startVal;
    let endD = endVal;
    if (!startD && datesSet.size > 0) {
        startD = Array.from(datesSet).sort()[0];
    }
    if (!endD && datesSet.size > 0) {
        endD = Array.from(datesSet).sort().reverse()[0];
    }

    const dateRangeStr = (startD && endD) ? `${formatDateDMY(startD)} - ${formatDateDMY(endD)}` : (startD ? `From ${formatDateDMY(startD)}` : (endD ? `Until ${formatDateDMY(endD)}` : '—'));
    const fromDateStr = startD ? formatDateDMY(startD) : '—';
    const toDateStr = endD ? formatDateDMY(endD) : '—';

    document.getElementById('print-heading').textContent = `Attendance List (${dateRangeStr})`;
    document.getElementById('print-sub-details').textContent = `Subject: ${subjectText}  |  Class: ${classVal}`;
    
    const now = new Date();
    const genDay = String(now.getDate()).padStart(2, '0');
    const genMonth = String(now.getMonth() + 1).padStart(2, '0');
    const genYear = now.getFullYear();
    const genTimeStr = now.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
    document.getElementById('print-generated-info').textContent = `Generated: ${genDay}/${genMonth}/${genYear} ${genTimeStr}`;

    // Set columns specifically for this standard report in A4 printout
    const printContainer = document.getElementById('print-container');
    if (printContainer) {
        const thead = printContainer.querySelector('thead');
        if (thead) {
            thead.innerHTML = `
                <tr style="background-color: #f0f0f0; border-bottom: 2px solid #333;">
                    <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">USN</th>
                    <th style="border: 1px solid #ddd; padding: 8px; text-align: left; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">Student Name</th>
                    <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">From Date</th>
                    <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">To Date</th>
                    <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">Total Classes</th>
                    <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">Attended Classes</th>
                    <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">Attendance Percentage</th>
                </tr>
            `;
        }
    }

    const printTbody = document.getElementById('print-table-tbody');
    printTbody.innerHTML = '';

    let totalStudents = 0;
    let grandPercentageSum = 0;

    Object.values(studentRecords).forEach(student => {
        totalStudents++;
        const studentPct = totalConducted > 0 ? ((student.presentCount / totalConducted) * 100).toFixed(1) : "0.0";
        grandPercentageSum += parseFloat(studentPct);

        const tr = document.createElement('tr');
        const lowAttendance = parseFloat(studentPct) < 80.0;
        if (lowAttendance) {
            tr.style.backgroundColor = '#fee2e2';
            tr.style.color = '#991b1b';
        }
        const cellStyle = lowAttendance ? 'background-color: #fee2e2; color: #991b1b;' : '';
        tr.innerHTML = `
            <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; ${cellStyle}">${student.usn}</td>
            <td style="border: 1px solid #ddd; padding: 8px; text-align: left; font-size: 10pt; ${cellStyle}">${student.name}</td>
            <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; ${cellStyle}">${fromDateStr}</td>
            <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; ${cellStyle}">${toDateStr}</td>
            <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; ${cellStyle}">${totalConducted}</td>
            <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; ${cellStyle}">${student.presentCount}</td>
            <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-weight: 600; ${cellStyle}">${studentPct}%</td>
        `;
        printTbody.appendChild(tr);
    });

    const averagePct = totalStudents > 0 ? (grandPercentageSum / totalStudents).toFixed(1) : "0.0";

    const card2 = document.getElementById('print-stat-attended');
    if (card2 && card2.parentElement) {
        card2.parentElement.style.display = 'block';
    }
    document.getElementById('print-stat-total').textContent = totalStudents;
    document.getElementById('print-stat-attended').textContent = totalConducted;
    document.getElementById('print-stat-percentage').textContent = `${averagePct}%`;

    window.print();
}

function openApproveProofs() {
    // Scroll to notifications or open the dropdown
    const bellBtn = document.getElementById('teacher-notif-bell-btn');
    if (bellBtn) {
        bellBtn.click();
    } else {
        alert('Check the notification bell for pending proofs.');
    }
}

function exportAttendance() {
    if (typeof downloadExcel === 'function') {
        // Switch to view records section first to ensure filters are available
        showSection('view');
        setTimeout(() => {
            downloadExcel();
        }, 100);
    } else {
        alert('Export function not available.');
    }
}

function renderPendingProofs(proofs) {
    const list = document.getElementById('pending-proofs-list');
    const badge = document.getElementById('pending-count-badge');
    if (!list) return;

    if (badge) {
        badge.textContent = proofs.length;
        badge.style.background = proofs.length > 0 ? 'var(--accent-purple)' : '#94a3b8';
    }

    if (proofs.length === 0) {
        list.innerHTML = `<div class="home-loading">✅ No pending proof approvals</div>`;
        return;
    }

    list.innerHTML = proofs.map(p => {
        const mockRecord = {
            id: p.attendance_id,
            student_id: p.student_id,
            student_name: p.student_name,
            student_usn: p.usn,
            subject_name: p.subject,
            date: p.date,
            proof_file: p.proof_file,
            proof_status: 'pending',
            proof_uploaded_at: p.uploaded_at
        };
        const encodedData = btoa(encodeURIComponent(JSON.stringify(mockRecord)));
        const uploadDateStr = p.uploaded_at ? timeAgo(p.uploaded_at) : formatDate(p.date);

        return `
        <div class="proof-approval-card" id="proof-card-${p.attendance_id}">
            <div class="proof-card-info">
                <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px;">
                    <span class="proof-card-name">${p.student_name}</span>
                    <span class="status-pill pending" style="padding: 2px 8px; font-size: 0.7rem; font-weight: 700;">Pending</span>
                </div>
                <div class="proof-card-meta">
                    <strong>Subject:</strong> ${p.subject} <br>
                    <strong>Date of Absence:</strong> ${formatDate(p.date)} <br>
                    <strong>Uploaded:</strong> ${uploadDateStr}
                </div>
                <div style="margin-top: 8px;">
                    <a href="#" class="proof-link-text" onclick="openProofModal('${encodedData}'); return false;" style="font-size: 0.85rem; font-weight: 600; color: var(--accent-purple); display: inline-flex; align-items: center; gap: 4px;">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                        View Document
                    </a>
                </div>
            </div>
            <div class="proof-card-actions">
                <button class="btn-approve" onclick="quickApproveProof(${p.attendance_id})">Approve</button>
                <button class="btn-reject" onclick="quickRejectProof(${p.attendance_id})">Reject</button>
            </div>
        </div>
        `;
    }).join('');
}

async function quickApproveProof(attendanceId) {
    if (!confirm('Approve this proof? The student will be marked Present.')) return;
    try {
        const token = getToken();
        const res = await fetch(`${API_BASE}/attendance/update-attendance`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ attendance_id: attendanceId, action: 'approved' })
        });
        const data = await res.json();
        if (res.ok) {
            const card = document.getElementById(`proof-card-${attendanceId}`);
            if (card) {
                card.style.opacity = '0';
                card.style.transform = 'translateX(20px)';
                card.style.transition = 'all 0.3s ease';
            }
            removeNotificationById(attendanceId);
            _lastTeacherNotifJson = null;
            setTimeout(() => {
                loadTeacherNotifications(true);
            }, 300);
            setTimeout(() => {
                loadHomeData();
                if (typeof filterRecords === 'function') filterRecords();
            }, 300);
        } else {
            alert('Error: ' + (data.error || 'Unknown error'));
        }
    } catch (e) {
        alert('Failed to approve proof.');
    }
}

function quickRejectProof(attendanceId) {
    if (typeof openRejectionModal === 'function') {
        openRejectionModal(attendanceId);
    } else {
        const reason = prompt('Reason for rejection:');
        if (!reason) return;
        submitRejectionById(attendanceId, reason);
    }
}

function updateAttendance(attendanceId, action) {
    updateAttendanceStatus(attendanceId, action);
}

function openCorrectionRequestModal(attId, subjectName, date) {
    document.getElementById('correction-attendance-id').value = attId;
    document.getElementById('correction-details-text').innerHTML = `
        <strong>Subject:</strong> ${subjectName}<br>
        <strong>Date:</strong> ${formatDate(date)}
    `;
    document.getElementById('student-correction-modal').style.display = 'flex';
}

function closeCorrectionModal() {
    document.getElementById('student-correction-modal').style.display = 'none';
}

async function submitCorrectionRequest(event) {
    event.preventDefault();
    const attendanceId = document.getElementById('correction-attendance-id').value;
    const reason = document.getElementById('correction-reason').value;
    
    try {
        const response = await apiRequest('/students/request-correction', 'POST', { attendance_id: attendanceId, reason });
        alert('Correction request raised successfully! Teacher will review it.');
        closeCorrectionModal();
        document.getElementById('correction-form').reset();
    } catch (e) {
        alert('Request Error: ' + e.message);
    }
}

async function loadCorrectionsPage() {
    const tbody = document.getElementById('corrections-tbody');
    if (!tbody) return;
    try {
        const requests = await apiRequest('/teachers/correction-requests');
        allTeacherCorrectionRequests = requests;
        if (requests.length === 0) {
            tbody.innerHTML = '<tr><td colspan="8" class="empty-cell">No correction requests found.</td></tr>';
            return;
        }
        tbody.innerHTML = requests.map(r => {
            let actionsHtml = '—';
            if (r.status === 'pending') {
                actionsHtml = `
                    <div style="display:flex; gap:6px;">
                        <button class="btn btn-success btn-sm" onclick="openTeacherCorrectionReview(${r.id}, 'approve')">Approve</button>
                        <button class="btn btn-danger btn-sm" onclick="openTeacherCorrectionReview(${r.id}, 'reject')">Reject</button>
                    </div>
                `;
            }
            let rowClass = '';
            if (r.status === 'approved') {
                rowClass = 'correction-row-approved';
            } else if (r.status === 'rejected') {
                rowClass = 'correction-row-rejected';
            }
            return `
            <tr class="${rowClass}" data-request-id="${r.id}">
                <td>${r.student_name}</td>
                <td>${r.student_usn}</td>
                <td>${r.subject_name}</td>
                <td>${new Date(r.date).toLocaleDateString()}</td>
                <td class="reason-cell" onclick="this.classList.toggle('clicked-reason')" style="cursor: pointer; transition: all 0.2s;" title="Click to highlight">${r.reason || 'No comments'}</td>
                <td><span class="status-badge ${r.status}">${r.status}</span></td>
                <td>${r.teacher_comment || '—'}</td>
                <td>${actionsHtml}</td>
            </tr>`;
        }).join('');
    } catch (e) {
        console.error('Failed to load correction requests:', e);
    }
}

function openTeacherCorrectionReview(reqId, action) {
    const req = allTeacherCorrectionRequests.find(r => r.id === reqId);
    let detailsHtml = '';
    if (req) {
        detailsHtml = `
            <div style="background: var(--bg-hover, #f1f5f9); padding: 16px; border-radius: 8px; margin-bottom: 16px; font-size: 0.9rem; border: 1px solid var(--border-color, #e2e8f0);">
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
                    <div><strong>Name:</strong> ${req.student_name}</div>
                    <div><strong>USN:</strong> ${req.student_usn}</div>
                    <div><strong>Semester:</strong> ${req.semester || 'N/A'}</div>
                    <div><strong>Subject:</strong> ${req.subject_name}</div>
                    <div><strong>Date:</strong> ${new Date(req.date).toLocaleDateString()}</div>
                    <div><strong>Period:</strong> N/A</div>
                    <div><strong>HOD Status:</strong> N/A</div>
                    <div><strong>Admin Status:</strong> N/A</div>
                    <div style="grid-column: 1 / -1;"><strong>Proof Attached:</strong> ${req.proof_attached ? '<span style="color:#059669;font-weight:bold;">Yes</span>' : 'No'}</div>
                    <div style="grid-column: 1 / -1;"><strong>Reason:</strong> <span style="color:var(--text-muted);">${req.reason || 'No reason provided'}</span></div>
                </div>
            </div>
        `;
    }

    let detailsContainer = document.getElementById('teacher-correction-details');
    if (!detailsContainer) {
        detailsContainer = document.createElement('div');
        detailsContainer.id = 'teacher-correction-details';
        const form = document.getElementById('teacher-correction-comment-form');
        form.parentNode.insertBefore(detailsContainer, form);
    }
    detailsContainer.innerHTML = detailsHtml;

    document.getElementById('teacher-correction-req-id').value = reqId;
    document.getElementById('teacher-correction-action').value = action;
    document.getElementById('teacher-correction-submit-btn').textContent = action === 'approve' ? 'Approve & Comment' : 'Reject & Comment';
    document.getElementById('teacher-correction-comment-modal').style.display = 'flex';
}

function closeTeacherCorrectionCommentModal() {
    document.getElementById('teacher-correction-comment-modal').style.display = 'none';
}

async function submitTeacherCorrectionReview(event) {
    event.preventDefault();
    const reqId = document.getElementById('teacher-correction-req-id').value;
    const action = document.getElementById('teacher-correction-action').value;
    const comment = document.getElementById('teacher-correction-comment').value;
    
    try {
        const token = getToken();
        const response = await fetch(`${API_BASE}/teachers/correction-requests/${reqId}/review`, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ action, comment })
        });
        const res = await response.json();
        if (!response.ok) throw new Error(res.error || 'Failed to review request');
        alert(`Request ${action}d successfully!`);
        closeTeacherCorrectionCommentModal();
        document.getElementById('teacher-correction-comment-form').reset();
        loadCorrectionsPage();
        loadOverviewPage();
    } catch (e) {
        alert('Review Error: ' + e.message);
    }
}

async function openProofModalById(attendanceId) {
    const dropdown = document.getElementById('admin-notif-dropdown');
    if (dropdown && dropdown.style.display !== 'none') {
        toggleAdminNotifications();
    }
    try {
        const attendance = await apiRequest(`/attendance/${attendanceId}`);
        if (attendance) {
            openProofModal(attendance);
        }
    } catch (e) {
        alert('Failed to load proof details: ' + e.message);
    }
}
