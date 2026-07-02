// student.js
// Student dashboard controllers

async function initStudentDashboard() {
    const user = getCurrentUser();
    if (!user || user.role !== 'student') {
        window.location.href = 'index.html';
        return;
    }

    // Set user info
    document.getElementById('student-name').textContent = user.name;
    document.getElementById('student-avatar').textContent = user.name.charAt(0);
    setDateDisplay();

    try {
        // Fetch notifications → bell dropdown + warning banners
        loadNotifications(user.student_id);

        // Fetch overall analytics (ring chart + status banner)
        try {
            const analyticsData = await apiRequest(`/students/${user.student_id}/analytics`);
            renderAnalyticsBanner(analyticsData.analytics);
        } catch (e) {
            console.error('Failed to load analytics:', e);
        }

        // Fetch attendance summary
        const summaryData = await apiRequest(`/students/${user.student_id}/summary`);
        window.studentSummary = summaryData.summary;
        renderStudentStats(summaryData.summary);
        renderSubjectCards(summaryData.summary);
        renderAttendanceChart(summaryData.summary);   // ← bar chart

        // --- NEW FEATURE: Low Attendance Warnings ---
        try {
            await checkLowAttendance(user.student_id, summaryData.summary);
        } catch (e) {
            console.error('Failed to load low attendance warnings:', e);
        }

        // --- NEW FEATURE: Smart Insights ---
        try {
            await fetchAndRenderSmartInsights(user.student_id, summaryData.summary);
        } catch (e) {
            console.error('Failed to load smart insights:', e);
        }

        // Fetch attendance records
        const recordsData = await apiRequest(`/students/${user.student_id}/attendance`);
        renderStudentRecords(recordsData.attendance);

        // Handle redirects from student notifications to highlight the related record
        await handleStudentDashboardRedirect();

        // Fetch AI Prediction
        try {
            const predData = await apiRequest(`/students/${user.student_id}/prediction`);
            const curPct = predData.current_attendance;
            const projPct = predData.predicted_end_semester;
            const risk = predData.risk;

            document.getElementById('student-current-pct').textContent = curPct + '%';
            document.getElementById('student-projected-pct').textContent = projPct + '%';
            document.getElementById('student-risk-value').textContent = risk;
            if (document.getElementById('student-classes-remaining')) {
                document.getElementById('student-classes-remaining').textContent = predData.classes_remaining !== undefined ? predData.classes_remaining : '30';
            }

            const riskCard = document.getElementById('student-risk-card');
            const riskIcon = document.getElementById('student-risk-icon');
            if (riskCard && riskIcon) {
                if (risk === 'HIGH') {
                    riskCard.style.borderColor = '#ef4444';
                    riskIcon.style.color = '#ef4444';
                    riskIcon.style.background = '#fee2e2';
                } else if (risk === 'MEDIUM') {
                    riskCard.style.borderColor = '#f59e0b';
                    riskIcon.style.color = '#f59e0b';
                    riskIcon.style.background = '#fffbeb';
                } else {
                    riskCard.style.borderColor = '#10b981';
                    riskIcon.style.color = '#10b981';
                    riskIcon.style.background = '#ecfdf5';
                }
            }
        } catch (e) {
            console.error('Failed to load AI prediction:', e);
        }

        try {
            await renderStudentTrendChart(user.student_id);
        } catch (e) {
            console.error('Failed to load student trend chart:', e);
        }


    } catch (error) {
        console.error('Failed to load student data:', error);
    }
}

async function checkLowAttendance(studentId, summary) {
    const container = document.getElementById('low-attendance-warnings');
    if (!container) return;

    let html = '';
    
    // Loop through each subject from summary
    for (const item of summary) {
        const subjectId = item.subject.id;
        const subjectName = item.subject.name;
        
        try {
            const data = await apiRequest(`/students/${studentId}/attendance-status/${subjectId}`);
            if (data.low_attendance) {
                html += `
                <div style="background-color: #fee2e2; border-left: 5px solid #EC2938; color: #000000; padding: 15px; margin-bottom: 15px; border-radius: 6px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); border: 1px solid #dc2626;">
                    <div style="font-weight: bold; font-size: 1.1rem; margin-bottom: 5px;">
                        ⚠️ ${subjectName}: Your attendance is below 75%. Please improve.
                    </div>
                    <div style="font-size: 0.95rem; color: #000000;">
                        Attendance: <strong>${data.attendance_percentage}%</strong> 
                        (Present: ${data.present_classes} / Total: ${data.total_classes})
                    </div>
                </div>`;
            }
        } catch (e) {
            console.error(`Error fetching status for subject ${subjectId}:`, e);
        }
    }
    
    container.innerHTML = html;
}

async function fetchAndRenderSmartInsights(studentId, summary) {
    const container = document.getElementById('smart-insights-container');
    if (!container) return;

    let html = '';
    
    for (const item of summary) {
        const subjectId = item.subject.id;
        const subjectName = item.subject.name;
        
        try {
            const data = await apiRequest(`/students/${studentId}/smart-insights/${subjectId}`);
            
            let colorHex, bgColor, icon;
            if (data.risk_level === 'HIGH RISK') {
                colorHex = '#EC2938'; bgColor = 'rgba(236, 41, 56, 0.1)'; icon = '⚠️';
            } else if (data.risk_level === 'MEDIUM RISK') {
                colorHex = '#f59e0b'; bgColor = 'rgba(245, 158, 11, 0.1)'; icon = '⚡';
            } else {
                colorHex = '#10b981'; bgColor = 'rgba(16, 185, 129, 0.1)'; icon = '✅';
            }
            
            html += `
                <div class="glass-card" style="border-left: 4px solid ${colorHex}; padding: 1rem; display: flex; flex-direction: column; gap: 0.5rem; background: ${bgColor}">
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <strong style="font-size: 1.1rem; color: #000000;">${icon} ${subjectName}</strong>
                        <span style="color: #000000; font-weight: bold; font-size: 0.85rem; padding: 2px 8px; border-radius: 12px; background: rgba(0,0,0,0.08); border: 1px solid rgba(0,0,0,0.15); letter-spacing: 0.5px;">${data.risk_level}</span>
                    </div>
                    <div style="display: flex; gap: 1.5rem; color: #000000; font-size: 0.95rem;">
                        <span>Attendance: <strong style="color: #000000;">${data.attendance_percentage}%</strong></span>
                        <span>Required Classes: <strong style="color: #000000;">${data.required_classes}</strong></span>
                    </div>
                    <div style="color: #000000; font-size: 0.95rem; margin-top: 0.25rem;">
                        "${data.message}"
                    </div>
                </div>
            `;
        } catch (e) {
            console.error(`Failed to load smart insights for subject ${subjectId}:`, e);
        }
    }
    
    container.innerHTML = html;
}

function renderStudentStats(summary) {
    if (!summary || summary.length === 0) return;

    let overallConducted = 0;
    let overallAttended = 0;
    let overallMissed = 0;

    summary.forEach(s => {
        const conducted = s.total_classes || 0;
        const attended = s.present || 0;
        const missed = Math.max(0, conducted - attended);

        overallConducted += conducted;
        overallAttended += attended;
        overallMissed += missed;
    });

    const overallPct = overallConducted > 0 ? Math.round((overallAttended / overallConducted) * 100) : 100;

    // Populate Cards
    const elConducted = document.getElementById('student-total-conducted');
    if (elConducted) elConducted.textContent = overallConducted;

    const elAttended = document.getElementById('student-total-attended');
    if (elAttended) elAttended.textContent = overallAttended;

    const elMissed = document.getElementById('student-total-missed');
    if (elMissed) elMissed.textContent = overallMissed;

    const elOverallPct = document.getElementById('student-overall-pct');
    if (elOverallPct) elOverallPct.textContent = overallPct + '%';

    // Populate alert warning badge / banner
    const alertBanner = document.getElementById('student-shortage-alert-banner');
    if (alertBanner) {
        if (overallPct < 80) {
            alertBanner.innerHTML = `
                <div class="glass-card warning-banner" style="background: rgba(239, 68, 68, 0.1); border: 1px solid var(--accent-red); border-left: 5px solid var(--accent-red); padding: 16px 20px; border-radius: 12px; margin-bottom: 24px; display: flex; align-items: center; gap: 16px;">
                    <div style="background: rgba(239, 68, 68, 0.2); color: var(--accent-red); width: 40px; height: 40px; border-radius: 50%; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    </div>
                    <div>
                        <h4 style="margin: 0; font-size: 1rem; font-weight: 700; color: #991B1B;">Critical Attendance Alert</h4>
                        <p style="margin: 4px 0 0; font-size: 0.85rem; color: #7F1D1D;">Your overall attendance is <strong>${overallPct}%</strong>, which is below the mandatory 80% threshold. Please upload proofs for your absences or contact your teacher immediately.</p>
                    </div>
                </div>
            `;
            alertBanner.style.display = 'block';
        } else {
            alertBanner.style.display = 'none';
            alertBanner.innerHTML = '';
        }
    }
}

function renderSubjectCards(summary) {
    const container = document.getElementById('subject-cards');
    if (summary.length === 0) {
        container.innerHTML = '<div class="empty-state glass-card"><p>No attendance data available yet.</p></div>';
        return;
    }
    
    container.innerHTML = summary.map(s => {
        const pct = s.percentage;
        const TARGET = 0.75;
        let requiredClasses = 0;
        let message = "Your attendance is on track.";
        let riskLevel = "SAFE";
        let statusColor = "#059669"; // Soft green
        let bgColor = "#ecfdf5"; // Light green background
        
        if (s.total_classes === 0) {
            message = "No classes have been conducted yet.";
            riskLevel = "PENDING";
            statusColor = "#94a3b8"; 
            bgColor = "#f8fafc";
        } else if (pct < 75) {
            requiredClasses = Math.ceil((TARGET * s.total_classes - s.present) / (1 - TARGET));
            message = `Attend next ${requiredClasses} classes to reach 75%`;
            if (pct < 60) {
                riskLevel = "HIGH RISK";
                statusColor = "#EC2938"; 
                bgColor = "#fef2f2"; // Light red background
            } else {
                riskLevel = "WARNING";
                statusColor = "#d97706"; // Soft orange
                bgColor = "#fffbeb"; // Soft yellow/orange background
            }
        }
        
        const reqHtml = requiredClasses > 0 ? 
            `<span style="color: var(--text-muted); margin-left: 6px;">&bull; Req: ${requiredClasses}</span>` : '';
            
        return `
        <div class="subject-card glass-card" style="display: flex; flex-direction: column; gap: 12px; padding: 20px;">
            <div style="display: flex; justify-content: space-between; align-items: flex-start;">
                <div>
                    <h4 style="margin: 0; font-size: 1.1rem; color: var(--text-color); font-weight: 700;">${s.subject.name}</h4>
                    <div style="font-size: 0.85rem; color: var(--text-muted); margin-top: 4px;">
                        <span style="font-weight: 600; color: #000000;">${pct}%</span> ${reqHtml}
                    </div>
                </div>
                <span style="font-size: 0.7rem; font-weight: 700; padding: 4px 8px; border-radius: 6px; background: ${bgColor}; color: #000000; border: 1px solid ${statusColor}33; letter-spacing: 0.5px;">${riskLevel}</span>
            </div>
            
            <div style="font-size: 0.85rem; color: var(--text-secondary);">
                ${message}
            </div>
            
            <div style="height: 4px; background: var(--border-color); border-radius: 2px; position: relative; overflow: hidden; margin-top: 4px;">
                <div class="modern-progress-fill" style="width: 0%; height: 100%; border-radius: 2px; background: ${statusColor}; transition: width 1s cubic-bezier(0.22, 1, 0.36, 1);" data-target="${pct}"></div>
            </div>
        </div>`;
    }).join('');

    // Trigger smooth loading animations for the progress bars
    setTimeout(() => {
        const fills = container.querySelectorAll('.modern-progress-fill');
        fills.forEach(fill => {
            fill.style.width = fill.getAttribute('data-target') + '%';
        });
    }, 50);

    // Populate Subject-wise Attendance Breakdown Table
    const tbody = document.getElementById('student-subject-breakdown-tbody');
    if (tbody) {
        if (summary.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" class="empty-cell">No attendance data available yet.</td></tr>';
        } else {
            let html = summary.map(s => {
                const statusText = s.percentage < 80 ? 'Shortage' : 'On Track';
                const statusColor = s.percentage < 80 ? '#EF4444' : '#10B981';
                const statusBg = s.percentage < 80 ? 'rgba(239, 68, 68, 0.1)' : 'rgba(16, 185, 129, 0.1)';
                const statusBorder = s.percentage < 80 ? 'rgba(239, 68, 68, 0.2)' : 'rgba(16, 185, 129, 0.2)';
                return `
                <tr>
                    <td style="font-weight: 600; color: #2563EB;">${s.subject.name}</td>
                    <td style="text-align: center; color: #475569; font-weight: 500;">${s.total_classes}</td>
                    <td style="text-align: center; color: #475569; font-weight: 500;">${s.present}</td>
                    <td style="text-align: center; font-weight: 700; color: ${s.percentage < 80 ? '#EF4444' : '#10B981'};">${s.percentage}%</td>
                    <td style="text-align: center;">
                        <span style="font-size: 0.8rem; font-weight: 700; padding: 4px 10px; border-radius: 6px; background: ${statusBg}; color: ${statusColor}; border: 1px solid ${statusBorder};">${statusText}</span>
                    </td>
                </tr>
                `;
            }).join('');
            
            tbody.innerHTML = html;
        }
    }
}

function renderStudentRecords(attendanceObj) {
    const presentTbody = document.getElementById('present-records-tbody');
    const absentTbody = document.getElementById('absent-records-tbody');
    
    // --- Render Present Records ---
    if (!attendanceObj.present || attendanceObj.present.length === 0) {
        presentTbody.innerHTML = '<tr><td colspan="3" class="empty-cell">No present records found</td></tr>';
    } else {
        presentTbody.innerHTML = attendanceObj.present.map(r => {
            // Approved-absence records have status='absent' in the DB but
            // are shown here as 'Present' because proof was accepted.
            const displayStatus = r.proof_status === 'approved' ? 'present' : r.status;
            return `
            <tr>
                <td>${formatDate(r.date)}</td>
                <td>${r.subject_name}</td>
                <td><span class="status-badge present">${displayStatus}</span></td>
            </tr>
            `;
        }).join('');
    }

    // --- Render Absent Records ---
    if (!attendanceObj.absent || attendanceObj.absent.length === 0) {
        absentTbody.innerHTML = '<tr><td colspan="7" class="empty-cell">No absent records found</td></tr>';
    } else {
        absentTbody.innerHTML = attendanceObj.absent.map(r => {
            // ── Proof Upload column ─────────────────────────────
            let proofUploadHtml = '—';
            if (!r.proof_file) {
                // No proof uploaded yet — show upload form
                proofUploadHtml = `
                    <form class="proof-upload-form" onsubmit="uploadProof(event, ${r.subject_id}, '${r.date}')">
                        <input type="file" class="proof-input" accept=".jpg,.jpeg,.png,.pdf" required>
                        <button type="submit" class="btn-upload">Upload Proof</button>
                    </form>
                `;
            } else if (r.proof_status === 'rejected') {
                // Proof was rejected — allow re-upload
                proofUploadHtml = `
                    <form class="proof-upload-form" onsubmit="uploadProof(event, ${r.subject_id}, '${r.date}')">
                        <input type="file" class="proof-input" accept=".jpg,.jpeg,.png,.pdf" required>
                        <button type="submit" class="btn-upload">Re-upload</button>
                    </form>
                `;
            } else {
                // Proof uploaded and pending/approved
                const token = getToken();
                const fullProofUrl = `${API_BASE.replace('/api', '')}${r.proof_file}${token ? '?token=' + token : ''}`;
                const encodedData = btoa(encodeURIComponent(JSON.stringify(r)));
                const isPdf = r.proof_file.toLowerCase().endsWith('.pdf');
                
                if (!isPdf) {
                    proofUploadHtml = `
                        <div class="proof-thumbnail-wrap" onclick="openProofModal('${encodedData}')" title="Click to view">
                            <div class="proof-thumb-img-container">
                                <img src="${fullProofUrl}" class="proof-thumb-img" />
                            </div>
                            <span class="proof-link-text">View File</span>
                        </div>
                    `;
                } else {
                    proofUploadHtml = `
                        <div class="proof-thumbnail-wrap" onclick="openProofModal('${encodedData}')" title="Click to view">
                            <div class="proof-thumb-pdf-container">PDF</div>
                            <span class="proof-link-text">View File</span>
                        </div>
                    `;
                }
            }

            // ── Proof Status column ─────────────────────────────
            let proofStatusHtml = '—';
            if (r.proof_status === "approved") {
                proofStatusHtml = `<span class="badge-approved">Approved</span>`;
            } else if (r.proof_status === "rejected") {
                proofStatusHtml = `<span class="badge-rejected">Rejected ❌</span>`;
            } else if (r.proof_status === "pending") {
                proofStatusHtml = `<span class="badge-pending">Pending</span>`;
            }

            // ── Remarks & Decision Date columns ────────────────
            let teacherRemarks = '—';
            let decisionDate = '—';
            if (r.proof_status === 'approved') {
                teacherRemarks = 'Proof approved';
                decisionDate = r.approved_at ? formatDateTime(r.approved_at) : '—';
            } else if (r.proof_status === 'rejected') {
                teacherRemarks = r.rejection_comment || '—';
                decisionDate = r.rejected_at ? formatDateTime(r.rejected_at) : '—';
            }

            return `
                <tr class="attendance-row" data-attendance-id="${r.id}" data-subject="${r.subject_name}" data-date="${r.date}">
                    <td>${formatDate(r.date)}</td>
                    <td>${r.subject_name}</td>
                    <td>${proofUploadHtml}</td>
                    <td>${proofStatusHtml}</td>
                    <td>${teacherRemarks}</td>
                    <td style="text-align: center;">${decisionDate}</td>
                    <td style="text-align: center; vertical-align: middle;">
                        ${
                            r.correction_status === 'pending'
                                ? `<span class="badge-pending" style="display: inline-flex; align-items: center; gap: 4px; opacity: 0.7; cursor: not-allowed;" title="Correction request pending">🟡 Pending</span>`
                            : r.correction_status === 'approved'
                                ? `<span class="badge-approved" style="display: inline-flex; align-items: center; gap: 4px;" title="Correction approved">🟢 Approved</span>`
                            : r.correction_status === 'rejected'
                                ? `<div style="display: flex; flex-direction: column; gap: 6px; align-items: center;">
                                     <span class="badge-rejected" style="display: inline-flex; align-items: center; gap: 4px;" title="Correction rejected">🔴 Rejected</span>
                                     <button class="btn btn-primary btn-sm" onclick="openCorrectionRequestModal(${r.id}, '${(r.subject_name || '').replace(/'/g, "\\'")}', '${r.date}')" style="font-size: 0.78rem; padding: 4px 8px;">Raise Correction</button>
                                   </div>`
                            : `<button class="btn btn-primary btn-sm" onclick="openCorrectionRequestModal(${r.id}, '${(r.subject_name || '').replace(/'/g, "\\'")}', '${r.date}')" style="font-size: 0.78rem; padding: 4px 8px;">Raise Correction</button>`
                        }
                    </td>
                </tr>
            `;
        }).join('');
    }

    // Default to 'present' view when records are loaded
    toggleRecordsView('present');
}

function toggleRecordsView(viewType) {
    const layout = document.getElementById('records-layout');
    if (!layout) return;

    // Reset layout classes and buttons
    layout.classList.remove('show-present', 'show-absent');
    document.querySelectorAll('.view-toggles .btn').forEach(btn => btn.classList.remove('active'));

    // Apply selected view class
    if (viewType === 'present') {
        layout.classList.add('show-present');
        document.getElementById('btn-view-present').classList.add('active');
    } else if (viewType === 'absent') {
        layout.classList.add('show-absent');
        document.getElementById('btn-view-absent').classList.add('active');
    }
}

function insertOrHighlightAttendanceRecord(r) {
    try {
        const existing = document.querySelector(`tr[data-attendance-id="${r.id}"]`);
        if (existing) {
            scrollToElementAndHighlight(existing, { offset: 100, duration: 3000 });
            return;
        }

        const isPresent = (r.status === 'present' || r.proof_status === 'approved');
        const tbody = isPresent ? document.getElementById('present-records-tbody') : document.getElementById('absent-records-tbody');
        if (!tbody) return;

        const proofStatusHtml = r.proof_status === 'approved' ? `<span class="badge-approved">Approved</span>`
            : (r.proof_status === 'rejected' ? `<span class="badge-rejected">Rejected ❌</span>`
            : (r.proof_status === 'pending' ? `<span class="badge-pending">Pending</span>` : '—'));

        const safeSubject = (r.subject_name || '').replace(/'/g, "\\'");

        const tr = document.createElement('tr');
        tr.className = 'attendance-row';
        tr.setAttribute('data-attendance-id', r.id);
        tr.setAttribute('data-subject', r.subject_name || '');
        tr.setAttribute('data-date', r.date || '');

        tr.innerHTML = `
            <td>${formatDate(r.date)}</td>
            <td>${r.subject_name || ''}</td>
            <td>—</td>
            <td>${proofStatusHtml}</td>
            <td>—</td>
            <td style="text-align: center;">—</td>
            <td style="text-align: center; vertical-align: middle;">
                <button class="btn btn-primary btn-sm" onclick="openCorrectionRequestModal(${r.id}, '${safeSubject}', '${r.date}')" style="font-size: 0.78rem; padding: 4px 8px;">Raise Correction</button>
            </td>
        `;

        // Insert at top for visibility
        tbody.insertBefore(tr, tbody.firstChild);
        // Use smart scroll + highlight so nested scroll containers are handled
        scrollToElementAndHighlight(tr, { offset: 90, duration: 3000 });
    } catch (e) {
        console.error('Failed to insert/highlight attendance record:', e);
    }
}

async function handleStudentDashboardRedirect() {
    const params = new URLSearchParams(window.location.search);
    const attendanceId = params.get('attendance_id');
    const proofStatus = params.get('proof_status');

    if (!attendanceId) {
        return;
    }

    // Switch to records view
    showSection('records');
    
    if (proofStatus === 'approved') {
        toggleRecordsView('present');
    } else {
        // Both 'rejected' and 'absent' (no proof_status) go to absent tab
        toggleRecordsView('absent');
    }

    const row = document.querySelector(`tr[data-attendance-id="${attendanceId}"]`);
    if (row) {
        scrollToElementAndHighlight(row, { offset: 100, duration: 3000 });
        let blinkClass;
        if (proofStatus === 'approved') {
            blinkClass = 'blink-green';
        } else if (proofStatus === 'rejected') {
            blinkClass = 'blink-red';
        } else {
            blinkClass = 'blink-amber';
        }
        row.classList.add(blinkClass);
        setTimeout(() => row.classList.remove(blinkClass), 3000);
    }

    window.history.replaceState(null, '', window.location.pathname + window.location.hash);
}

function renderStudentsTable(students) {
    const tbody = document.getElementById('students-tbody');
    if (!tbody) return;
    if (students.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" class="empty-cell">No students found</td></tr>';
        return;
    }
    tbody.innerHTML = students.map(s => `
        <tr data-student-id="${s.id}">
            <td>${s.id}</td>
            <td>${s.name}</td>
            <td>${s.email}</td>
            <td>${s.usn}</td>
        </tr>
    `).join('');
}

async function selectStudentSemester(semester) {
    _currentStudentSemester = semester;
    await loadStudentList();
    syncAllSemesterViews(semester, 'student-list');
}

async function loadStudentList() {
    const tbody = document.getElementById('student-directory-tbody');
    if (!tbody) return;
    
    tbody.innerHTML = '<tr><td colspan="4" class="empty-cell">Loading student directory...</td></tr>';

    // Highlight active toggle buttons for student list
    document.querySelectorAll('.student-sem-btn').forEach(btn => {
        btn.style.borderColor = 'var(--border-color)';
        btn.style.background  = 'var(--bg-card)';
        btn.style.color       = 'var(--text-color)';
    });

    const semNum = _currentStudentSemester.match(/\d+/);
    let activeBtnId = semNum ? `student-sem-btn-${semNum[0]}` : 'student-sem-btn-4';

    const activeBtn = document.getElementById(activeBtnId);
    if (activeBtn) {
        activeBtn.style.borderColor = '#6366f1';
        activeBtn.style.background  = 'rgba(99,102,241,0.12)';
        activeBtn.style.color       = '#000000';
    }

    try {
        const enc = encodeURIComponent(_currentStudentSemester);
        const data = await apiRequest(`/teachers/semester-overview?semester=${enc}`);
        const semesters = data.semesters || [];

        if (semesters.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" class="empty-cell">No students or subjects found for this semester</td></tr>';
            return;
        }

        const sem = semesters[0];
        
        // Render subjects badges
        const typeColors = {
            'Theory':      { bg: 'rgba(99,102,241,0.12)',  color: '#000000' },
            'Lab':         { bg: 'rgba(16,185,129,0.12)',  color: '#000000' },
            'Lab + Theory':{ bg: 'rgba(245,158,11,0.12)', color: '#000000' },
        };

        const allowedTypes = getTeacherAllowedSubjectTypes();
        const subjectFilter = document.getElementById('student-subject-filter');
        const selectedSubjectId = subjectFilter ? subjectFilter.value : '';

        const filteredSubjects = sem.subjects.filter(sub => {
            if (!allowedTypes.includes(sub.subject_type)) return false;
            if (selectedSubjectId && sub.id.toString() !== selectedSubjectId.toString()) return false;
            return true;
        });

        if (selectedSubjectId && filteredSubjects.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" class="empty-cell">No students found for this subject in the current semester</td></tr>';
            return;
        }

        const subjectBadgesHtml = filteredSubjects.map(sub => {
            const tc = typeColors[sub.subject_type] || typeColors['Theory'];
            return `<span class="badge" style="display: inline-block; padding: 2px 8px; border-radius: 12px; font-size: 0.75rem; font-weight: 600; background: ${tc.bg}; color: ${tc.color}; border: 1px solid ${tc.color}33; margin-right: 4px; margin-bottom: 4px;">${sub.name}</span>`;
        }).join('');

        if (sem.students.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" class="empty-cell">No students found in this semester</td></tr>';
            return;
        }

        tbody.innerHTML = sem.students.map(s => `
            <tr>
                <td style="text-align: center; font-weight: 600;">${s.usn}</td>
                <td>${s.name}</td>
                <td style="text-align: center;">${s.semester}</td>
                <td>${subjectBadgesHtml || '<span style="color: var(--text-muted); font-style: italic;">None</span>'}</td>
            </tr>
        `).join('');

        // Dynamically update the student subject filter option matching current semester
        const teacherSubjects = await apiRequest('/teachers/subjects');
        if (subjectFilter) {
            const currentSemSubjects = teacherSubjects.filter(s => s.semester === _currentStudentSemester);
            const prevVal = subjectFilter.value;
            subjectFilter.innerHTML = '<option value="">Select Subject</option>' + 
                currentSemSubjects.map(s => `<option value="${s.id}">${s.name}</option>`).join('');
            if (currentSemSubjects.some(s => s.id.toString() === prevVal)) {
                subjectFilter.value = prevVal;
            } else {
                subjectFilter.value = '';
            }
        }

    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="4" class="empty-cell" style="color: var(--accent-red);">Error loading student list: ${e.message}</td></tr>`;
        console.error('loadStudentList error:', e);
    }
}

function renderStudentsTable(students) {
    const tbody = document.getElementById('students-tbody');
    if (!tbody) return;
    
    if (students.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="empty-cell">No students found</td></tr>';
        return;
    }
    
    tbody.innerHTML = students.map(s => `
        <tr data-student-usn="${s.usn}">
            <td style="font-weight: 600;">${s.usn}</td>
            <td>${s.name}</td>
            <td>${s.email}</td>
            <td>${s.mobile_no || '<span style="color:var(--text-muted); font-style:italic;">None</span>'}</td>
            <td>${s.parent_mobile_no || '<span style="color:var(--text-muted); font-style:italic;">None</span>'}</td>
            <td>${s.semester || 'Unallocated'}</td>
            <td style="white-space: nowrap;">
                <button class="btn btn-outline btn-sm" onclick="openStudentModal('${s.usn}')" style="margin-right: 8px;">Edit</button>
                <button class="btn btn-outline btn-sm" style="color: #000000; border-color: rgba(236,41,56,0.2); font-weight: 600;" onclick="deleteStudent('${s.usn}')">Delete</button>
            </td>
        </tr>
    `).join('');
}

function searchStudents() {
    const query = document.getElementById('student-search-input').value.toLowerCase().trim();
    if (!query) {
        renderStudentsTable(allAdminStudentsList);
        return;
    }
    
    const filtered = allAdminStudentsList.filter(s => 
        s.usn.toLowerCase().includes(query) || 
        (s.name && s.name.toLowerCase().includes(query)) ||
        (s.email && s.email.toLowerCase().includes(query))
    );
    renderStudentsTable(filtered);
}

async function openStudentModal(studentUsn = null) {
    const modal = document.getElementById('student-modal');
    const titleEl = document.getElementById('student-modal-title');
    const usnInput = document.getElementById('student-usn-input');
    const nameInput = document.getElementById('student-name-input');
    const emailInput = document.getElementById('student-email-input');
    const mobileInput = document.getElementById('student-mobile-input');
    const parentMobileInput = document.getElementById('student-parent-mobile-input');
    const semesterInput = document.getElementById('student-semester-input');

    if (!modal) return;

    usnInput.value = '';
    usnInput.disabled = false;
    nameInput.value = '';
    emailInput.value = '';
    mobileInput.value = '';
    parentMobileInput.value = '';
    semesterInput.value = '';

    if (studentUsn) {
        titleEl.textContent = 'Edit Student';
        usnInput.value = studentUsn;
        usnInput.disabled = true;

        const student = allAdminStudentsList.find(s => s.usn === studentUsn);
        if (student) {
            nameInput.value = student.name || '';
            emailInput.value = student.email || '';
            mobileInput.value = student.mobile_no || '';
            parentMobileInput.value = student.parent_mobile_no || '';
            semesterInput.value = student.semester || '';
        }
    } else {
        titleEl.textContent = 'Add Student';
    }

    modal.style.display = 'flex';
}

function closeStudentModal() {
    const modal = document.getElementById('student-modal');
    if (modal) modal.style.display = 'none';
}

async function saveStudent() {
    const usn = document.getElementById('student-usn-input').value.trim();
    const name = document.getElementById('student-name-input').value.trim();
    const email = document.getElementById('student-email-input').value.trim();
    const mobile_no = document.getElementById('student-mobile-input').value.trim();
    const parent_mobile_no = document.getElementById('student-parent-mobile-input').value.trim();
    const semester = document.getElementById('student-semester-input').value;

    const isEdit = document.getElementById('student-usn-input').disabled;

    if (!usn || !name || !email || !semester) {
        alert('USN, Name, Email, and Semester are required fields.');
        return;
    }

    const payload = {
        usn: usn,
        name: name,
        email: email,
        mobile_no: mobile_no,
        parent_mobile_no: parent_mobile_no,
        semester: semester
    };

    try {
        if (isEdit) {
            await apiRequest(`/admin/students/${usn}`, 'PUT', payload);
            alert('Student details updated successfully.');
            closeStudentModal();
            loadAdminStudents();
        } else {
            const result = await apiRequest('/admin/students', 'POST', payload);
            closeStudentModal();
            loadAdminStudents();
            showCredentialsModal(result.username, result.password);
        }
    } catch (e) {
        alert('Error saving student: ' + e.message);
    }
}

async function deleteStudent(usn) {
    if (!confirm(`Are you sure you want to delete student ${usn}? All their attendance records will be deleted permanently.`)) {
        return;
    }

    try {
        await apiRequest(`/admin/students/${usn}`, 'DELETE');
        alert('Student deleted successfully.');
        loadAdminStudents();
    } catch (e) {
        alert('Failed to delete student: ' + e.message);
    }
}

async function exportStudentDirectory() {
    const sem = _currentStudentSemester || '4th_Sem_CSE_ICB';
    const url = `${API_BASE}/teachers/export-students?semester=${encodeURIComponent(sem)}`;
    const filename = `Student_Directory_${sem.replace(/\s+/g, '_')}.xlsx`;
    await downloadExcelFromEndpoint(url, filename);
}

function selectStudentSemesterTab(semester) {
    _currentAdminStudentSemester = semester;
    
    // Update active tab button style specifically under all-students-view
    document.querySelectorAll('#all-students-view .semester-tabs-container button').forEach(btn => {
        btn.classList.remove('active');
    });
    
    let activeBtnId = 'btn-student-sem-all';
    if (semester !== 'All Semesters') {
        const semNum = semester.match(/\d+/);
        if (semNum) activeBtnId = `btn-student-sem-${semNum[0]}`;
    }
    
    const activeBtn = document.getElementById(activeBtnId);
    if (activeBtn) activeBtn.classList.add('active');
    
    loadAdminStudents();
}

async function uploadBulkStudents(event) {
    const file = event.target.files[0];
    if (!file) return;

    const formData = new FormData();
    formData.append('file', file);

    try {
        const token = getToken();
        const response = await fetch(`${API_BASE}/admin/import-students`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` },
            body: formData
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Import failed');
        alert(data.message || 'Students imported successfully!');
        loadAdminStudents();
    } catch (e) {
        alert('Error: ' + e.message);
    }
}

function renderStudentResources(resources) {
    const tbody = document.getElementById('resources-tbody');
    if (!tbody) return;
    if (resources.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" class="empty-cell">No resources available yet.</td></tr>';
        return;
    }
    const token = getToken();
    tbody.innerHTML = resources.map(r => {
        const fullPath = `${API_BASE.replace('/api', '')}${r.file_path}${token ? '?token=' + token : ''}`;
        return `
        <tr>
            <td>${r.subject_name || 'Subject'}</td>
            <td>${r.title}</td>
            <td><span class="status-badge present">${r.resource_type}</span></td>
            <td>${new Date(r.uploaded_at).toLocaleDateString()}</td>
            <td>
                <a href="${fullPath}" target="_blank" class="btn btn-outline btn-sm">Download</a>
            </td>
        </tr>`;
    }).join('');
}

function viewStudentShortage(studentId) {
    toggleAdminNotifications();
    showSection('shortage');
    loadAdminShortageList(studentId);
}
