/**
 * Dashboard State Store - In-memory state storage for Web Dashboard
 * 仪表盘状态存储 - 用于 Web 仪表盘
 */

import { FSMEngine } from '../engine/FSMEngine.js';
import { AlertingEngine } from '../alerting/AlertingEngine.js';
import { PatientSnapshot, PatientStatus, PatientContext } from '../engine/types.js';
import { Alert, AlertLevel } from '../alerting/types.js';
import { AlertingManager, getAlertingManager } from '../alerting/AlertingManager.js';

export class DashboardStateStore {
  private static instance: DashboardStateStore | null = null;
  private fsmEngine: FSMEngine;
  private alertingEngine: AlertingEngine;
  private alertingManager: AlertingManager;
  private patients: Map<string, PatientSnapshot> = new Map();
  private alerts: Map<string, Alert> = new Map();

  private constructor() {
    this.fsmEngine = new FSMEngine();
    this.alertingEngine = AlertingEngine.withDefaults(
      this.fsmEngine.getConfig().thresholds
    );
    this.alertingManager = getAlertingManager();
  }

  static getInstance(): DashboardStateStore {
    if (!DashboardStateStore.instance) {
      DashboardStateStore.instance = new DashboardStateStore();
    }
    return DashboardStateStore.instance;
  }

  /**
   * Create a fresh instance (for testing or isolated sessions)
   */
  static createFresh(): DashboardStateStore {
    return new DashboardStateStore();
  }

  getFSMEngine(): FSMEngine {
    return this.fsmEngine;
  }

  getAlertingEngine(): AlertingEngine {
    return this.alertingEngine;
  }

  getAlertingManager(): AlertingManager {
    return this.alertingManager;
  }

  /**
   * Load patient contexts and compute their states
   */
  loadContexts(contexts: PatientContext[]): void {
    for (const context of contexts) {
      const snapshot = this.fsmEngine.loadPatient(context);
      this.patients.set(snapshot.patient_id, snapshot);
    }
  }

  /**
   * Load patient snapshots into the store
   */
  loadSnapshots(snapshots: PatientSnapshot[]): void {
    for (const snapshot of snapshots) {
      const computed = this.fsmEngine.loadPatient(snapshot.context);
      this.patients.set(computed.patient_id, computed);
    }
  }

  /**
   * Get a single patient snapshot
   */
  getPatient(patientId: string): PatientSnapshot | undefined {
    return this.patients.get(patientId);
  }

  /**
   * Get all patients with optional filters
   */
  getAllPatients(options?: {
    status?: PatientStatus;
    department?: string;
    page?: number;
    pageSize?: number;
  }): { patients: PatientSnapshot[]; total: number; page: number; pageSize: number } {
    let patients = Array.from(this.patients.values());

    if (options?.status) {
      patients = patients.filter((p) => p.current_status === options.status);
    }

    if (options?.department) {
      patients = patients.filter(
        (p) => p.department.toLowerCase() === options.department?.toLowerCase()
      );
    }

    const total = patients.length;
    const page = options?.page || 1;
    const pageSize = options?.pageSize || 50;

    // Sort by patient_id
    patients.sort((a, b) => a.patient_id.localeCompare(b.patient_id));

    // Paginate
    const start = (page - 1) * pageSize;
    const paginatedPatients = patients.slice(start, start + pageSize);

    return { patients: paginatedPatients, total, page, pageSize };
  }

  /**
   * Get patients filtered by status
   */
  getPatientsByStatus(status: string): PatientSnapshot[] {
    return Array.from(this.patients.values()).filter(
      (p) => p.current_status === status
    );
  }

  /**
   * Get patients filtered by department
   */
  getPatientsByDepartment(department: string): PatientSnapshot[] {
    return Array.from(this.patients.values()).filter(
      (p) => p.department.toLowerCase() === department.toLowerCase()
    );
  }

  /**
   * Run alerting evaluation on all patients
   */
  evaluateAllAlerts(): Alert[] {
    const snapshots = this.getAllPatients().patients;
    const newAlerts = this.alertingEngine.evaluateAll(snapshots);

    // Store alerts and dispatch to notification channels
    for (const alert of newAlerts) {
      this.alerts.set(alert.id, alert);
    }

    // Dispatch to all enabled notification channels (console, file, api)
    if (newAlerts.length > 0) {
      this.alertingManager.dispatchBatch(newAlerts);
    }

    return newAlerts;
  }

  /**
   * Get all alerts with optional filters
   */
  getAllAlerts(options?: {
    level?: AlertLevel;
    department?: string;
    patientId?: string;
    acknowledged?: boolean;
  }): Alert[] {
    let alerts = Array.from(this.alerts.values());

    if (options?.level !== undefined) {
      alerts = alerts.filter((a) => a.level === options.level);
    }

    if (options?.department) {
      alerts = alerts.filter(
        (a) => a.department.toLowerCase() === options.department?.toLowerCase()
      );
    }

    if (options?.patientId) {
      alerts = alerts.filter((a) => a.patient_id === options.patientId);
    }

    if (options?.acknowledged !== undefined) {
      alerts = alerts.filter((a) => a.acknowledged === options.acknowledged);
    }

    // Sort by timestamp descending (newest first)
    alerts.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());

    return alerts;
  }

  /**
   * Get unacknowledged alerts
   */
  getUnacknowledgedAlerts(): Alert[] {
    return this.alertingEngine.getUnacknowledgedAlerts();
  }

  /**
   * Acknowledge an alert
   */
  acknowledgeAlert(alertId: string, acknowledgedBy?: string): boolean {
    return this.alertingEngine.acknowledgeAlert(alertId, acknowledgedBy);
  }

  /**
   * Get patient count
   */
  getPatientCount(): number {
    return this.patients.size;
  }

  /**
   * Get alert count
   */
  getAlertCount(): number {
    return this.alerts.size;
  }

  /**
   * Get statistics summary
   */
  getStats(): {
    by_status: Record<string, number>;
    by_department: Record<string, number>;
    by_level: Record<string, number>;
    total_patients: number;
    total_alerts: number;
    unacknowledged_alerts: number;
  } {
    const patients = this.getAllPatients().patients;
    const alerts = Array.from(this.alerts.values());

    const byStatus: Record<string, number> = {};
    const byDepartment: Record<string, number> = {};
    const byLevel: Record<string, number> = {};

    // Count patients by status
    for (const patient of patients) {
      const status = patient.current_status;
      byStatus[status] = (byStatus[status] || 0) + 1;

      // Count patients by department
      byDepartment[patient.department] = (byDepartment[patient.department] || 0) + 1;
    }

    // Count alerts by level
    for (const alert of alerts) {
      const levelName = AlertLevel[alert.level] || 'UNKNOWN';
      byLevel[levelName] = (byLevel[levelName] || 0) + 1;
    }

    return {
      by_status: byStatus,
      by_department: byDepartment,
      by_level: byLevel,
      total_patients: patients.length,
      total_alerts: alerts.length,
      unacknowledged_alerts: alerts.filter((a) => !a.acknowledged).length,
    };
  }

  /**
   * Clear all data
   */
  clear(): void {
    this.patients.clear();
    this.alerts.clear();
    this.fsmEngine.clear();
    this.alertingEngine.clearAllAlerts();
  }
}

export default DashboardStateStore;