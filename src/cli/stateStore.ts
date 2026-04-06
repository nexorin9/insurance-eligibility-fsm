/**
 * CLI State Store - In-memory state storage for CLI operations
 * 内存状态存储，用于 CLI 操作
 */

import { FSMEngine } from '../engine/FSMEngine.js';
import { AlertingEngine } from '../alerting/AlertingEngine.js';
import { PatientSnapshot } from '../engine/types.js';
import { Alert } from '../alerting/types.js';
import { AlertingManager, getAlertingManager } from '../alerting/AlertingManager.js';

export class StateStore {
  private static instance: StateStore | null = null;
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

  /**
   * Create a fresh StateStore instance (used for dry-run mode)
   */
  static createFresh(): StateStore {
    return new StateStore();
  }

  static getInstance(): StateStore {
    if (!StateStore.instance) {
      StateStore.instance = new StateStore();
    }
    return StateStore.instance;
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
   * Load patient snapshots into the store
   */
  loadSnapshots(snapshots: PatientSnapshot[]): void {
    for (const snapshot of snapshots) {
      // Load into FSM engine and use the computed snapshot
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
   * Get all patients
   */
  getAllPatients(): PatientSnapshot[] {
    return Array.from(this.patients.values());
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
      (p) => p.department === department
    );
  }

  /**
   * Run alerting evaluation on all patients
   */
  evaluateAllAlerts(): Alert[] {
    const snapshots = this.getAllPatients();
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
   * Get all alerts
   */
  getAllAlerts(): Alert[] {
    return Array.from(this.alerts.values());
  }

  /**
   * Get unacknowledged alerts
   */
  getUnacknowledgedAlerts(): Alert[] {
    return this.alertingEngine.getUnacknowledgedAlerts();
  }

  /**
   * Get alerts filtered by level
   */
  getAlertsByLevel(level: string): Alert[] {
    const levelNum = parseInt(level, 10);
    if (isNaN(levelNum)) {
      return this.getAllAlerts();
    }
    return this.alertingEngine.getAlertsByLevel(levelNum);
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
  getStats(): Record<string, number> {
    const stats: Record<string, number> = {};
    const patients = this.getAllPatients();

    for (const patient of patients) {
      const status = patient.current_status;
      stats[status] = (stats[status] || 0) + 1;
    }

    stats['total_patients'] = patients.length;
    stats['total_alerts'] = this.alerts.size;

    return stats;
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

export default StateStore;
