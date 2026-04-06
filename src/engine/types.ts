/**
 * 医保资格状态机 - 核心类型定义
 * Insurance Eligibility FSM - Core Type Definitions
 */

export enum PatientStatus {
  /** 已登记（入院但未完成医保资格核查） */
  REGISTERED = 'REGISTERED',
  /** 已核查（医保资格已确认） */
  VERIFIED = 'VERIFIED',
  /** 待确认（核查结果需人工确认） */
  PENDING_CONFIRM = 'PENDING_CONFIRM',
  /** 已超时（核查超过规定时限） */
  TIMEOUT = 'TIMEOUT',
  /** 已冻结（医保资格被冻结） */
  FROZEN = 'FROZEN',
  /** 已出院 */
  DISCHARGED = 'DISCHARGED',
}

export enum AlertLevel {
  INFO = 1,
  WARNING = 2,
  CRITICAL = 3,
}

export interface StateTransition {
  from: PatientStatus;
  to: PatientStatus;
  timestamp: Date;
  reason?: string;
}

export interface PatientContext {
  patient_id: string;
  name: string;
  department: string;
  admission_date: Date;
  insurance_type: string;
  registered_date?: Date;
  verified_date?: Date;
  pending_confirm_date?: Date;
  timeout_date?: Date;
  frozen_date?: Date;
  discharged_date?: Date;
  last_check_date?: Date;
}

export interface PatientSnapshot {
  patient_id: string;
  name: string;
  department: string;
  admission_date: Date;
  insurance_type: string;
  current_status: PatientStatus;
  days_in_current_state: number;
  state_entered_at: Date;
  transitions: StateTransition[];
  context: PatientContext;
}

export interface FSMConfig {
  thresholds: {
    registered_to_verified_days: number;
    verified_to_pending_confirm_days: number;
    pending_confirm_to_timeout_days: number;
    timeout_to_frozen_hours: number;
    frozen_warning_hours_before: number;
  };
  departments?: Record<string, string>;
}

export const DEFAULT_CONFIG: FSMConfig = {
  thresholds: {
    registered_to_verified_days: 3,
    verified_to_pending_confirm_days: 1,
    pending_confirm_to_timeout_days: 2,
    timeout_to_frozen_hours: 24,
    frozen_warning_hours_before: 24,
  },
};
