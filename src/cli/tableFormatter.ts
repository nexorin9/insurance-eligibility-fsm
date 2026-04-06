/**
 * CLI Table Formatter - Format data as ASCII tables
 * CLI 表格格式化工具
 */

import { PatientSnapshot } from '../engine/types.js';
import { Alert, AlertLevel } from '../alerting/types.js';

/**
 * Truncate string to max length
 */
function truncate(str: string, maxLen: number): string {
  if (str.length <= maxLen) return str;
  return str.slice(0, maxLen - 1) + '…';
}

/**
 * Pad string to specified length
 */
function pad(str: string, len: number): string {
  const s = String(str);
  if (s.length >= len) return truncate(s, len);
  return s + ' '.repeat(len - s.length);
}

/**
 * Get status display text with color indicator (ANSI codes)
 */
function statusText(status: string): string {
  const colors: Record<string, string> = {
    REGISTERED: '\x1b[36m',     // cyan
    VERIFIED: '\x1b[32m',       // green
    PENDING_CONFIRM: '\x1b[33m', // yellow
    TIMEOUT: '\x1b[35m',        // magenta
    FROZEN: '\x1b[31m',         // red
    DISCHARGED: '\x1b[90m',     // bright black/gray
  };
  const color = colors[status] || '\x1b[0m';
  const reset = '\x1b[0m';
  return `${color}${status}${reset}`;
}

/**
 * Get alert level display text
 */
function alertLevelText(level: AlertLevel): string {
  const colors: Record<number, string> = {
    [AlertLevel.INFO]: '\x1b[34m',      // blue
    [AlertLevel.WARNING]: '\x1b[33m',   // yellow
    [AlertLevel.CRITICAL]: '\x1b[31m',  // red
  };
  const color = colors[level] || '\x1b[0m';
  const reset = '\x1b[0m';
  const names: Record<number, string> = {
    [AlertLevel.INFO]: 'INFO',
    [AlertLevel.WARNING]: 'WARNING',
    [AlertLevel.CRITICAL]: 'CRITICAL',
  };
  return `${color}${names[level] || level}${reset}`;
}

/**
 * Format patient list as ASCII table
 */
export function formatPatientTable(patients: PatientSnapshot[]): string {
  if (patients.length === 0) {
    return '（无数据）';
  }

  const cols = {
    patient_id: 10,
    name: 8,
    department: 8,
    status: 16,
    days: 6,
  };

  const header = `| ${pad('ID', cols.patient_id)} | ${pad('姓名', cols.name)} | ${pad('科室', cols.department)} | ${pad('状态', cols.status)} | ${pad('天数', cols.days)} |`;
  const separator = `+${'-'.repeat(cols.patient_id + 2)}+${'-'.repeat(cols.name + 2)}+${'-'.repeat(cols.department + 2)}+${'-'.repeat(cols.status + 2)}+${'-'.repeat(cols.days + 2)}+`;

  const lines = [separator, header, separator];

  for (const p of patients) {
    const name = truncate(p.name, cols.name);
    const dept = truncate(p.department, cols.department);
    const status = statusText(p.current_status);
    const days = p.days_in_current_state.toFixed(1);

    lines.push(
      `| ${pad(p.patient_id, cols.patient_id)} | ${pad(name, cols.name)} | ${pad(dept, cols.department)} | ${status} | ${pad(days, cols.days)} |`
    );
  }

  lines.push(separator);
  return lines.join('\n');
}

/**
 * Format single patient detail
 */
export function formatPatientDetail(patient: PatientSnapshot): string {
  const lines: string[] = [];

  lines.push('');
  lines.push(`  病人ID: ${patient.patient_id}`);
  lines.push(`  姓名: ${patient.name}`);
  lines.push(`  科室: ${patient.department}`);
  lines.push(`  入院日期: ${patient.admission_date.toISOString().split('T')[0]}`);
  lines.push(`  保险类型: ${patient.insurance_type}`);
  lines.push(`  当前状态: ${statusText(patient.current_status)}`);
  lines.push(`  在当前状态: ${patient.days_in_current_state.toFixed(1)} 天`);
  lines.push(`  状态开始时间: ${patient.state_entered_at.toISOString()}`);

  if (patient.transitions.length > 0) {
    lines.push('');
    lines.push('  状态历史:');
    for (const t of patient.transitions) {
      const from = statusText(t.from);
      const to = statusText(t.to);
      const time = t.timestamp.toISOString();
      lines.push(`    - ${from} → ${to} @ ${time}${t.reason ? ` (${t.reason})` : ''}`);
    }
  }

  lines.push('');
  return lines.join('\n');
}

/**
 * Format alert list as ASCII table
 */
export function formatAlertTable(alerts: Alert[]): string {
  if (alerts.length === 0) {
    return '（无活跃告警）';
  }

  const cols = {
    id: 8,
    level: 10,
    patient_id: 10,
    patient_name: 8,
    department: 8,
    message: 40,
  };

  const header = `| ${pad('ID', cols.id)} | ${pad('级别', cols.level)} | ${pad('病人ID', cols.patient_id)} | ${pad('姓名', cols.patient_name)} | ${pad('科室', cols.department)} | ${pad('消息', cols.message)} |`;
  const separator = `+${'-'.repeat(cols.id + 2)}+${'-'.repeat(cols.level + 2)}+${'-'.repeat(cols.patient_id + 2)}+${'-'.repeat(cols.patient_name + 2)}+${'-'.repeat(cols.department + 2)}+${'-'.repeat(cols.message + 2)}+`;

  const lines = [separator, header, separator];

  for (const a of alerts) {
    const level = alertLevelText(a.level);
    const name = truncate(a.patient_name, cols.patient_name);
    const dept = truncate(a.department, cols.department);
    const msg = truncate(a.message, cols.message);
    const id = truncate(a.id, cols.id);

    lines.push(
      `| ${pad(id, cols.id)} | ${level} | ${pad(a.patient_id, cols.patient_id)} | ${pad(name, cols.patient_name)} | ${pad(dept, cols.department)} | ${msg} |`
    );
  }

  lines.push(separator);
  return lines.join('\n');
}

/**
 * Format statistics summary
 */
export function formatStats(stats: Record<string, number>): string {
  const lines: string[] = [];
  lines.push('');
  lines.push('  统计摘要:');
  lines.push(`    总病人数: ${stats['total_patients'] || 0}`);
  lines.push(`    总告警数: ${stats['total_alerts'] || 0}`);
  lines.push('');

  // Status breakdown
  const statusOrder = ['REGISTERED', 'VERIFIED', 'PENDING_CONFIRM', 'TIMEOUT', 'FROZEN', 'DISCHARGED'];
  lines.push('    各状态病人数:');
  for (const status of statusOrder) {
    if (stats[status]) {
      lines.push(`      ${statusText(status)}: ${stats[status]}`);
    }
  }

  lines.push('');
  return lines.join('\n');
}

/**
 * Format JSON output for machine-readable results
 */
export function formatJSON(data: unknown): string {
  return JSON.stringify(data, null, 2);
}
