/**
 * 医保资格状态机 - 常量定义
 * Insurance Eligibility FSM - Constants
 */

import { FSMConfig, PatientStatus } from './types';

export const STATE_THRESHOLDS = {
  /** REGISTERED → VERIFIED: 默认3天 */
  REGISTERED_TO_VERIFIED_DAYS: 3,
  /** VERIFIED → PENDING_CONFIRM: 默认1天 */
  VERIFIED_TO_PENDING_CONFIRM_DAYS: 1,
  /** PENDING_CONFIRM → TIMEOUT: 默认2天 */
  PENDING_CONFIRM_TO_TIMEOUT_DAYS: 2,
  /** TIMEOUT → FROZEN: 默认24小时 */
  TIMEOUT_TO_FROZEN_HOURS: 24,
  /** 冻结预警提前时间 */
  FROZEN_WARNING_HOURS_BEFORE: 24,
} as const;

export const DEFAULT_TIMEOUT_THRESHOLDS: FSMConfig['thresholds'] = {
  registered_to_verified_days: 3,
  verified_to_pending_confirm_days: 1,
  pending_confirm_to_timeout_days: 2,
  timeout_to_frozen_hours: 24,
  frozen_warning_hours_before: 24,
};

/** 状态转移图定义（哪些转移是合法的） */
export const VALID_TRANSITIONS: Record<string, PatientStatus[]> = {
  REGISTERED: [PatientStatus.VERIFIED, PatientStatus.TIMEOUT, PatientStatus.DISCHARGED],
  VERIFIED: [PatientStatus.PENDING_CONFIRM, PatientStatus.DISCHARGED],
  PENDING_CONFIRM: [PatientStatus.VERIFIED, PatientStatus.TIMEOUT, PatientStatus.DISCHARGED],
  TIMEOUT: [PatientStatus.FROZEN, PatientStatus.VERIFIED, PatientStatus.DISCHARGED],
  FROZEN: [PatientStatus.VERIFIED, PatientStatus.DISCHARGED],
  DISCHARGED: [],
} as const;
