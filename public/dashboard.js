/**
 * Dashboard Frontend JavaScript
 * 医保资格状态监控大屏 - 前端脚本
 */

const API_BASE = '/api';
const REFRESH_INTERVAL = 60000; // 60 seconds

// State
let currentPatients = [];
let currentAlerts = [];
let currentStats = {};
let departments = new Set();
let refreshTimer = null;

// Status labels mapping
const STATUS_LABELS = {
  REGISTERED: '已登记',
  VERIFIED: '已核查',
  PENDING_CONFIRM: '待确认',
  TIMEOUT: '已超时',
  FROZEN: '已冻结',
  DISCHARGED: '已出院'
};

// Initialize
document.addEventListener('DOMContentLoaded', () => {
  initFilters();
  loadAllData();
  startAutoRefresh();
});

/**
 * Initialize filter event listeners
 */
function initFilters() {
  document.getElementById('statusFilter').addEventListener('change', loadPatients);
  document.getElementById('departmentFilter').addEventListener('change', loadPatients);
  document.getElementById('alertLevelFilter').addEventListener('change', loadAlerts);
  document.getElementById('showUnackOnly').addEventListener('change', loadAlerts);
}

/**
 * Load all dashboard data
 */
async function loadAllData() {
  await Promise.all([
    loadStats(),
    loadPatients(),
    loadAlerts(),
    loadDepartments()
  ]);
  updateLastRefreshTime();
}

/**
 * Load statistics
 */
async function loadStats() {
  try {
    const response = await fetch(`${API_BASE}/stats`);
    const data = await response.json();
    currentStats = data;

    // Update stats cards
    const byStatus = data.by_status || {};

    document.getElementById('totalPatients').textContent = data.total_patients || 0;
    document.getElementById('verifiedCount').textContent = byStatus.VERIFIED || 0;
    document.getElementById('pendingCount').textContent = byStatus.PENDING_CONFIRM || 0;
    document.getElementById('timeoutCount').textContent = byStatus.TIMEOUT || 0;
    document.getElementById('frozenCount').textContent = byStatus.FROZEN || 0;
    document.getElementById('totalAlerts').textContent = data.total_alerts || 0;
    document.getElementById('criticalCount').textContent = (data.by_level || {}).CRITICAL || 0;
    document.getElementById('unackCount').textContent = data.unacknowledged_alerts || 0;

    // Update department stats
    renderDepartmentStats(data.by_department || {});

  } catch (error) {
    console.error('[Dashboard] Failed to load stats:', error);
  }
}

/**
 * Load patients with filters
 */
async function loadPatients() {
  const statusFilter = document.getElementById('statusFilter').value;
  const departmentFilter = document.getElementById('departmentFilter').value;

  let url = `${API_BASE}/patients?pageSize=100`;
  if (statusFilter) url += `&status=${statusFilter}`;
  if (departmentFilter) url += `&department=${departmentFilter}`;

  try {
    const response = await fetch(url);
    const data = await response.json();
    currentPatients = data.patients || [];

    renderPatientTable(currentPatients);
    updatePatientCountInfo(data.pagination);

  } catch (error) {
    console.error('[Dashboard] Failed to load patients:', error);
    document.getElementById('patientTableBody').innerHTML =
      '<tr><td colspan="6" class="loading-row">加载失败</td></tr>';
  }
}

/**
 * Load alerts with filters
 */
async function loadAlerts() {
  const levelFilter = document.getElementById('alertLevelFilter').value;
  const showUnackOnly = document.getElementById('showUnackOnly').checked;

  let url = `${API_BASE}/alerts`;
  const params = new URLSearchParams();
  if (levelFilter) params.append('level', levelFilter);
  if (showUnackOnly) params.append('acknowledged', 'false');

  const queryString = params.toString();
  if (queryString) url += '?' + queryString;

  try {
    const response = await fetch(url);
    const data = await response.json();
    currentAlerts = data.alerts || [];

    renderAlertList(currentAlerts);
    updateAlertCountInfo(currentAlerts.length);

  } catch (error) {
    console.error('[Dashboard] Failed to load alerts:', error);
    document.getElementById('alertList').innerHTML =
      '<div class="loading-placeholder">加载失败</div>';
  }
}

/**
 * Load departments for filter dropdown
 */
async function loadDepartments() {
  try {
    const response = await fetch(`${API_BASE}/patients?pageSize=100`);
    const data = await response.json();
    const patients = data.patients || [];

    departments = new Set(patients.map(p => p.department));

    const select = document.getElementById('departmentFilter');
    // Clear existing options except "All"
    select.innerHTML = '<option value="">全部科室</option>';

    Array.from(departments).sort().forEach(dept => {
      const option = document.createElement('option');
      option.value = dept;
      option.textContent = dept;
      select.appendChild(option);
    });

  } catch (error) {
    console.error('[Dashboard] Failed to load departments:', error);
  }
}

/**
 * Render patient table
 */
function renderPatientTable(patients) {
  const tbody = document.getElementById('patientTableBody');

  if (patients.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="loading-row">暂无数据</td></tr>';
    return;
  }

  tbody.innerHTML = patients.map(p => `
    <tr onclick="showPatientDetail('${p.patient_id}')">
      <td>${escapeHtml(p.patient_id)}</td>
      <td>${escapeHtml(p.name)}</td>
      <td>${escapeHtml(p.department)}</td>
      <td><span class="status-badge status-${p.current_status}">${STATUS_LABELS[p.current_status] || p.current_status}</span></td>
      <td>${p.days_in_current_state.toFixed(1)}天</td>
      <td>${escapeHtml(p.insurance_type || '--')}</td>
    </tr>
  `).join('');
}

/**
 * Render alert list
 */
function renderAlertList(alerts) {
  const container = document.getElementById('alertList');

  if (alerts.length === 0) {
    container.innerHTML = '<div class="loading-placeholder">暂无告警</div>';
    return;
  }

  container.innerHTML = alerts.map(alert => `
    <div class="alert-item level-${alert.level} ${alert.acknowledged ? 'acknowledged' : ''}">
      <div class="alert-header">
        <span class="alert-level level-${alert.level}">${alert.level}</span>
        <span class="alert-time">${formatTime(alert.timestamp)}</span>
      </div>
      <div class="alert-message">${escapeHtml(alert.message)}</div>
      <div class="alert-footer">
        <span>${escapeHtml(alert.patient_name)} · ${escapeHtml(alert.department)}</span>
        ${!alert.acknowledged ?
          `<button class="alert-ack-btn" onclick="acknowledgeAlert('${alert.id}', event)">确认</button>`
          : '<span>✓ 已确认</span>'}
      </div>
    </div>
  `).join('');
}

/**
 * Render department statistics
 */
function renderDepartmentStats(byDepartment) {
  const container = document.getElementById('deptStats');

  const entries = Object.entries(byDepartment).sort((a, b) => b[1] - a[1]);

  if (entries.length === 0) {
    container.innerHTML = '<div class="dept-item"><span class="dept-name">暂无数据</span></div>';
    return;
  }

  container.innerHTML = entries.map(([dept, count]) => `
    <div class="dept-item">
      <span class="dept-name">${escapeHtml(dept)}</span>
      <span class="dept-count">${count}</span>
    </div>
  `).join('');
}

/**
 * Show patient detail modal
 */
async function showPatientDetail(patientId) {
  try {
    const response = await fetch(`${API_BASE}/patients/${patientId}`);
    const data = await response.json();

    const patient = data.patient;
    const timeline = data.timeline || [];
    const alerts = data.alerts || [];
    const context = data.context || {};

    // Fill patient info
    document.getElementById('modalPatientName').textContent = `病人详情 - ${patient.name}`;
    document.getElementById('modalPatientId').textContent = patient.patient_id;
    document.getElementById('modalName').textContent = patient.name;
    document.getElementById('modalDepartment').textContent = patient.department;
    document.getElementById('modalInsuranceType').textContent = patient.insurance_type || '--';
    document.getElementById('modalAdmissionDate').textContent = formatDate(patient.admission_date);

    const statusEl = document.getElementById('modalCurrentStatus');
    statusEl.textContent = STATUS_LABELS[patient.current_status] || patient.current_status;
    statusEl.className = `status-badge status-${patient.current_status}`;

    // Render timeline
    renderTimeline(timeline);

    // Render alerts
    renderModalAlerts(alerts);

    // Show modal
    document.getElementById('patientModal').classList.add('show');

  } catch (error) {
    console.error('[Dashboard] Failed to load patient detail:', error);
  }
}

/**
 * Render timeline in modal
 */
function renderTimeline(timeline) {
  const container = document.getElementById('timeline');

  if (timeline.length === 0) {
    container.innerHTML = '<div class="timeline-item"><span class="timeline-time">暂无时间线数据</span></div>';
    return;
  }

  container.innerHTML = timeline.map(item => `
    <div class="timeline-item">
      <div class="timeline-status">
        <span class="status-badge status-${item.status}">${STATUS_LABELS[item.status] || item.status}</span>
      </div>
      <div class="timeline-time">${formatDateTime(item.timestamp)}</div>
      ${item.days_in_state > 0 ? `<div class="timeline-days">持续 ${item.days_in_state.toFixed(1)} 天</div>` : ''}
    </div>
  `).join('');
}

/**
 * Render alerts in modal
 */
function renderModalAlerts(alerts) {
  const container = document.getElementById('modalAlerts');

  if (alerts.length === 0) {
    container.innerHTML = '<div class="loading-placeholder">暂无相关告警</div>';
    return;
  }

  container.innerHTML = alerts.map(alert => `
    <div class="alert-item level-${alert.level} ${alert.acknowledged ? 'acknowledged' : ''}">
      <div class="alert-header">
        <span class="alert-level level-${alert.level}">${alert.level}</span>
        <span class="alert-time">${formatTime(alert.timestamp)}</span>
      </div>
      <div class="alert-message">${escapeHtml(alert.message)}</div>
    </div>
  `).join('');
}

/**
 * Close patient detail modal
 */
function closeModal() {
  document.getElementById('patientModal').classList.remove('show');
}

// Close modal on backdrop click
document.getElementById('patientModal').addEventListener('click', (e) => {
  if (e.target.id === 'patientModal') {
    closeModal();
  }
});

// Close modal on Escape key
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeModal();
  }
});

/**
 * Acknowledge an alert
 */
async function acknowledgeAlert(alertId, event) {
  event.stopPropagation();

  try {
    const response = await fetch(`${API_BASE}/alerts/${alertId}/acknowledge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ acknowledged_by: 'dashboard' })
    });

    if (response.ok) {
      // Reload alerts
      await loadAlerts();
      await loadStats(); // Update unacknowledged count
    }
  } catch (error) {
    console.error('[Dashboard] Failed to acknowledge alert:', error);
  }
}

/**
 * Start auto-refresh timer
 */
function startAutoRefresh() {
  if (refreshTimer) {
    clearInterval(refreshTimer);
  }
  refreshTimer = setInterval(() => {
    loadAllData();
  }, REFRESH_INTERVAL);
}

/**
 * Update last refresh time display
 */
function updateLastRefreshTime() {
  const now = new Date();
  document.getElementById('lastUpdate').textContent =
    `最后更新: ${now.toLocaleTimeString('zh-CN')}`;
}

/**
 * Update patient count info
 */
function updatePatientCountInfo(pagination) {
  const text = pagination ? `共 ${pagination.total} 条记录，第 ${pagination.page}/${Math.max(1, pagination.totalPages)} 页` : '共 -- 条记录';
  document.getElementById('patientCountInfo').textContent = text;
}

/**
 * Update alert count info
 */
function updateAlertCountInfo(count) {
  document.getElementById('alertCountInfo').textContent = `共 ${count} 条告警`;
}

/**
 * Format timestamp for display
 */
function formatTime(timestamp) {
  if (!timestamp) return '--';
  const date = new Date(timestamp);
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

/**
 * Format date for display
 */
function formatDate(timestamp) {
  if (!timestamp) return '--';
  const date = new Date(timestamp);
  return date.toLocaleDateString('zh-CN');
}

/**
 * Format date and time for display
 */
function formatDateTime(timestamp) {
  if (!timestamp) return '--';
  const date = new Date(timestamp);
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

/**
 * Escape HTML to prevent XSS
 */
function escapeHtml(text) {
  if (text === null || text === undefined) return '';
  const div = document.createElement('div');
  div.textContent = String(text);
  return div.innerHTML;
}
