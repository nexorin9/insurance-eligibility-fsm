/**
 * 医保资格状态机 - 核心引擎
 * Insurance Eligibility FSM - Core Engine
 */

import {
  PatientStatus,
  StateTransition,
  PatientSnapshot,
  PatientContext,
  FSMConfig,
  DEFAULT_CONFIG,
} from './types';
import { VALID_TRANSITIONS } from './constants';
import { getLogger } from '../utils/logger';

const logger = getLogger();

export class FSMEngine {
  private config: FSMConfig;
  private patients: Map<string, PatientSnapshot> = new Map();

  constructor(config: FSMConfig = DEFAULT_CONFIG) {
    this.config = config;
  }

  /**
   * 计算病人的当前状态（基于时间和配置自动转移）
   */
  computeState(context: PatientContext): PatientStatus {
    const now = new Date();
    const thresholds = this.config.thresholds;

    let computedStatus: PatientStatus;

    // 按时间顺序检查状态
    if (context.discharged_date) {
      computedStatus = PatientStatus.DISCHARGED;
    } else if (context.frozen_date) {
      computedStatus = PatientStatus.FROZEN;
    } else if (context.timeout_date) {
      const timeoutAge = now.getTime() - context.timeout_date.getTime();
      const frozenHours = thresholds.timeout_to_frozen_hours;
      if (timeoutAge >= frozenHours * 60 * 60 * 1000) {
        computedStatus = PatientStatus.FROZEN;
      } else {
        computedStatus = PatientStatus.TIMEOUT;
      }
    } else if (context.pending_confirm_date) {
      const pendingAge = this.daysBetween(context.pending_confirm_date, now);
      if (pendingAge > thresholds.pending_confirm_to_timeout_days) {
        computedStatus = PatientStatus.TIMEOUT;
      } else {
        computedStatus = PatientStatus.PENDING_CONFIRM;
      }
    } else if (context.verified_date) {
      const verifiedAge = this.daysBetween(context.verified_date, now);
      if (verifiedAge > thresholds.verified_to_pending_confirm_days) {
        computedStatus = PatientStatus.PENDING_CONFIRM;
      } else {
        computedStatus = PatientStatus.VERIFIED;
      }
    } else if (context.registered_date) {
      const registeredAge = this.daysBetween(context.registered_date, now);
      if (registeredAge > thresholds.registered_to_verified_days) {
        computedStatus = PatientStatus.TIMEOUT;
      } else {
        computedStatus = PatientStatus.REGISTERED;
      }
    } else {
      // 默认状态
      if (context.admission_date) {
        const admissionAge = this.daysBetween(context.admission_date, now);
        if (admissionAge > thresholds.registered_to_verified_days) {
          computedStatus = PatientStatus.TIMEOUT;
        } else {
          computedStatus = PatientStatus.REGISTERED;
        }
      } else {
        computedStatus = PatientStatus.REGISTERED;
      }
    }

    logger.debug('Computed patient state', {
      patient_id: context.patient_id,
      patient_name: context.name,
      computed_status: computedStatus,
    });

    return computedStatus;
  }

  /**
   * 添加状态转移记录
   */
  addTransition(patientId: string, from: PatientStatus, to: PatientStatus, reason?: string): void {
    let snapshot = this.patients.get(patientId);
    if (!snapshot) {
      logger.warn('Attempted to add transition for non-existent patient', { patient_id: patientId });
      return;
    }

    const transition: StateTransition = {
      from,
      to,
      timestamp: new Date(),
      reason,
    };

    snapshot.transitions.push(transition);
    snapshot.current_status = to;
    snapshot.state_entered_at = new Date();
    snapshot.days_in_current_state = 0;

    this.patients.set(patientId, snapshot);

    logger.info('State transition recorded', {
      patient_id: patientId,
      patient_name: snapshot.name,
      from_status: from,
      to_status: to,
      reason: reason || 'automatic',
    });
  }

  /**
   * 获取病人状态历史
   */
  getStateHistory(patientId: string): StateTransition[] {
    const snapshot = this.patients.get(patientId);
    return snapshot ? snapshot.transitions : [];
  }

  /**
   * 获取病人当前快照
   */
  getSnapshot(patientId: string): PatientSnapshot | undefined {
    return this.patients.get(patientId);
  }

  /**
   * 获取所有病人快照
   */
  getAllSnapshots(): PatientSnapshot[] {
    return Array.from(this.patients.values());
  }

  /**
   * 加载病人数据并计算状态
   */
  loadPatient(context: PatientContext): PatientSnapshot {
    const currentStatus = this.computeState(context);
    const now = new Date();

    logger.debug('Loading patient data', {
      patient_id: context.patient_id,
      patient_name: context.name,
      department: context.department,
      current_status: currentStatus,
    });

    // 计算在当前状态的时长
    let stateEnteredAt = context.last_check_date || context.admission_date || now;
    let daysInState = this.daysBetween(stateEnteredAt, now);

    // 如果是超时状态，重新计算
    if (currentStatus === PatientStatus.TIMEOUT) {
      if (context.timeout_date) {
        stateEnteredAt = context.timeout_date;
        daysInState = this.hoursBetween(context.timeout_date, now) / 24;
      }
    }

    const snapshot: PatientSnapshot = {
      patient_id: context.patient_id,
      name: context.name,
      department: context.department,
      admission_date: context.admission_date,
      insurance_type: context.insurance_type,
      current_status: currentStatus,
      days_in_current_state: Math.max(0, daysInState),
      state_entered_at: stateEnteredAt,
      transitions: [],
      context,
    };

    // 如果已有记录，保留历史
    const existing = this.patients.get(context.patient_id);
    if (existing) {
      snapshot.transitions = [...existing.transitions];
    }

    this.patients.set(context.patient_id, snapshot);
    return snapshot;
  }

  /**
   * 检查是否应该触发转移
   */
  shouldTransition(patientId: string, targetStatus: PatientStatus): boolean {
    const snapshot = this.patients.get(patientId);
    if (!snapshot) return false;

    const currentStatus = snapshot.current_status;
    const validTargets = VALID_TRANSITIONS[currentStatus] || [];

    return validTargets.includes(targetStatus);
  }

  /**
   * 手动触发状态转移
   */
  transitionTo(patientId: string, to: PatientStatus, reason?: string): boolean {
    const snapshot = this.patients.get(patientId);
    if (!snapshot) return false;

    if (!this.shouldTransition(patientId, to)) {
      return false;
    }

    this.addTransition(patientId, snapshot.current_status, to, reason);
    return true;
  }

  /**
   * 更新配置
   */
  updateConfig(config: Partial<FSMConfig>): void {
    this.config = {
      ...this.config,
      ...config,
      thresholds: {
        ...this.config.thresholds,
        ...(config.thresholds || {}),
      },
    };
  }

  /**
   * 获取当前配置
   */
  getConfig(): FSMConfig {
    return this.config;
  }

  /**
   * 计算两个日期之间的天数
   */
  private daysBetween(date1: Date, date2: Date): number {
    const diffMs = date2.getTime() - date1.getTime();
    return diffMs / (1000 * 60 * 60 * 24);
  }

  /**
   * 计算两个日期之间的小时数
   */
  private hoursBetween(date1: Date, date2: Date): number {
    const diffMs = date2.getTime() - date1.getTime();
    return diffMs / (1000 * 60 * 60);
  }

  /**
   * 清除所有病人数据
   */
  clear(): void {
    this.patients.clear();
  }

  /**
   * 获取病人数量
   */
  size(): number {
    return this.patients.size;
  }
}

export default FSMEngine;
