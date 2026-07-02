// charts.js
// Charts wrapping module

function renderAttendanceChart(summary) {
    const card = document.getElementById('analytics-chart-card');
    const canvas = document.getElementById('attendance-bar-chart');
    if (!card || !canvas) return;

    // Only show card if there is data
    const hasData = summary.some(s => s.total_classes > 0);
    if (!hasData) { card.style.display = 'none'; return; }
    card.style.display = 'block';

    const labels  = summary.map(s => s.subject.name);
    const present = summary.map(s => s.present);
    const absent  = summary.map(s => s.absent);

    // Destroy previous instance to avoid "Canvas already in use" error
    if (_attendanceChart) { _attendanceChart.destroy(); _attendanceChart = null; }

    _attendanceChart = new Chart(canvas, {
        type: 'bar',
        data: {
            labels,
            datasets: [
                {
                    label: 'Present',
                    data: present,
                    backgroundColor: 'rgba(16, 185, 129, 0.75)',   // green
                    borderColor:     'rgba(16, 185, 129, 1)',
                    borderWidth: 2,
                    borderRadius: 6,
                    borderSkipped: false,
                },
                {
                    label: 'Absent',
                    data: absent,
                    backgroundColor: 'rgba(236, 41, 56, 0.75)',    // red
                    borderColor:     '#EC2938',
                    borderWidth: 2,
                    borderRadius: 6,
                    borderSkipped: false,
                }
            ]
        },
        options: {
            responsive: true,
            animation: { duration: 900, easing: 'easeOutQuart' },
            plugins: {
                legend: {
                    labels: {
                        color: '#000000',
                        font: { family: 'Inter, sans-serif', size: 13 },
                        padding: 20,
                        usePointStyle: true,
                        pointStyle: 'rectRounded',
                    }
                },
                tooltip: {
                    backgroundColor: 'rgba(255,255,255,0.95)',
                    titleColor: '#000000',
                    bodyColor: '#000000',
                    borderColor: 'rgba(0,0,0,0.1)',
                    borderWidth: 1,
                    padding: 12,
                    cornerRadius: 8,
                    callbacks: {
                        label: ctx => ` ${ctx.dataset.label}: ${ctx.parsed.y} classes`
                    }
                }
            },
            scales: {
                x: {
                    ticks: { color: '#000000', font: { family: 'Inter, sans-serif' } },
                    grid:  { color: 'rgba(0,0,0,0.05)' }
                },
                y: {
                    beginAtZero: true,
                    ticks: {
                        color: '#000000',
                        font: { family: 'Inter, sans-serif' },
                        stepSize: 1,
                        precision: 0
                    },
                    grid: { color: 'rgba(0,0,0,0.05)' }
                }
            }
        }
    });
}

function renderWeeklyAbsenteesChart(weekly) {
    const canvas = document.getElementById('weekly-absentees-chart');
    if (!canvas || !weekly || !weekly.data || !weekly.labels) return;

    if (_weeklyAbsenteesChart) {
        _weeklyAbsenteesChart.destroy();
        _weeklyAbsenteesChart = null;
    }

    const colors = [
        '#2D135F', // Primary dark
        '#4C1D95', // Violet dark
        '#6D28D9', // Violet medium-dark
        '#7C3AED', // Violet medium
        '#8B5CF6', // Violet
        '#A78BFA', // Violet light
        '#C4B5FD'  // Violet ultra-light
    ];

    const totalAbsentees = weekly.data.reduce((a, b) => a + b, 0);
    const hasData = totalAbsentees > 0;
    
    const dataToRender = hasData ? weekly.data : [1];
    const labelsToRender = hasData ? weekly.labels : ['No Absentees'];
    const bgColorsToRender = hasData ? colors : ['rgba(148, 163, 184, 0.15)'];
    const borderColorsToRender = hasData ? '#ffffff' : 'rgba(148, 163, 184, 0.3)';

    _weeklyAbsenteesChart = new Chart(canvas, {
        type: 'doughnut',
        data: {
            labels: labelsToRender,
            datasets: [{
                data: dataToRender,
                backgroundColor: bgColorsToRender,
                borderColor: borderColorsToRender,
                borderWidth: 2,
                hoverOffset: hasData ? 6 : 0
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 900, easing: 'easeOutQuart' },
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: {
                        color: '#000000',
                        font: { family: 'Inter, sans-serif', size: 11, weight: '600' },
                        padding: 12
                    }
                },
                tooltip: {
                    backgroundColor: 'rgba(255, 255, 255, 0.95)',
                    titleColor: '#000000',
                    bodyColor: '#000000',
                    borderColor: 'rgba(45, 19, 95, 0.15)',
                    borderWidth: 1,
                    padding: 10,
                    cornerRadius: 8,
                    callbacks: {
                        label: function(ctx) {
                            if (!hasData) {
                                return ' No absentees recorded';
                            }
                            return ` ${ctx.label}: ${ctx.raw} Absentees`;
                        }
                    }
                }
            },
            cutout: '65%'
        }
    });
}

function renderMonthlyAbsenteesChart(monthly) {
    const canvas = document.getElementById('monthly-absentees-chart');
    if (!canvas || !monthly || !monthly.data || !monthly.labels) return;

    if (_monthlyAbsenteesChart) {
        _monthlyAbsenteesChart.destroy();
        _monthlyAbsenteesChart = null;
    }

    const colors = [
        '#2D135F', // Primary dark purple
        '#EC2938', // Muted Red
        '#10B981', // Emerald green
        '#F59E0B', // Amber
        '#06B6D4', // Cyan
        '#E11D48'  // Rose
    ];

    const totalAbsentees = monthly.data.reduce((a, b) => a + b, 0);
    const hasData = totalAbsentees > 0;
    
    const dataToRender = hasData ? monthly.data : [1];
    const labelsToRender = hasData ? monthly.labels : ['No Absentees'];
    const bgColorsToRender = hasData ? colors : ['rgba(148, 163, 184, 0.15)'];
    const borderColorsToRender = hasData ? '#ffffff' : 'rgba(148, 163, 184, 0.3)';

    _monthlyAbsenteesChart = new Chart(canvas, {
        type: 'doughnut',
        data: {
            labels: labelsToRender,
            datasets: [{
                data: dataToRender,
                backgroundColor: bgColorsToRender,
                borderColor: borderColorsToRender,
                borderWidth: 2,
                hoverOffset: hasData ? 6 : 0
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 900, easing: 'easeOutQuart' },
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: {
                        color: '#000000',
                        font: { family: 'Inter, sans-serif', size: 11, weight: '600' },
                        padding: 12
                    }
                },
                tooltip: {
                    backgroundColor: 'rgba(255, 255, 255, 0.95)',
                    titleColor: '#000000',
                    bodyColor: '#000000',
                    borderColor: 'rgba(45, 19, 95, 0.15)',
                    borderWidth: 1,
                    padding: 10,
                    cornerRadius: 8,
                    callbacks: {
                        label: function(ctx) {
                            if (!hasData) {
                                return ' No absentees recorded';
                            }
                            return ` ${ctx.label}: ${ctx.raw} Absentees`;
                        }
                    }
                }
            },
            cutout: '65%'
        }
    });
}

async function renderMonthlyTrendsChart() {
    const canvas = document.getElementById('monthly-trends-chart');
    if (!canvas) return;

    try {
        const trends = await apiRequest('/admin/attendance-trends');
        const labels = Object.keys(trends);
        const data = Object.values(trends);

        new Chart(canvas, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Average Attendance %',
                    data: data,
                    borderColor: '#6366f1',
                    backgroundColor: 'rgba(99, 102, 241, 0.1)',
                    borderWidth: 3,
                    fill: true,
                    tension: 0.4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    y: {
                        beginAtZero: true,
                        max: 100,
                        ticks: { color: '#000000' }
                    },
                    x: {
                        ticks: { color: '#000000' }
                    }
                },
                plugins: {
                    legend: { display: false }
                }
            }
        });
    } catch (e) {
        console.error('Failed to load attendance trends chart:', e);
    }
}

async function renderStudentTrendChart(studentId) {
    const canvas = document.getElementById('student-trend-chart');
    if (!canvas) return;
    
    try {
        const trends = await apiRequest(`/students/${studentId}/attendance-trends`);
        const labels = Object.keys(trends);
        const data = Object.values(trends);
        
        if (_studentTrendChart) { _studentTrendChart.destroy(); }
        
        _studentTrendChart = new Chart(canvas, {
            type: 'line',
            data: {
                labels,
                datasets: [{
                    label: 'Attendance %',
                    data,
                    fill: true,
                    backgroundColor: 'rgba(79, 70, 229, 0.1)',
                    borderColor: '#4f46e5',
                    borderWidth: 3,
                    tension: 0.4,
                    pointBackgroundColor: '#4f46e5',
                    pointHoverRadius: 7
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    y: {
                        min: 0,
                        max: 100,
                        ticks: { callback: value => `${value}%` }
                    }
                }
            }
        });
    } catch (e) {
        console.error('Failed to render student trend chart:', e);
    }
}
