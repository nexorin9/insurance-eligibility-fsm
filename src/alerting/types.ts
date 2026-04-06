/**
 * 医保资格告警系统 - 类型定义
 * Insurance Eligibility Alerting System - Type Definitions
 */

export enum AlertLevel {
  INFO = 1,
  WARNING = 2,
  CRITICAL = 3,
}

export enum AlertRuleType {
  /** 超时未核查告警 */
  TIMEOUT_CHECK = 'TIMEOUT_CHECK',
  /** 状态冻结告警 */
  FROZEN_STATUS = 'FROZEN_STATUS',
  /** 即将冻结预警（提前24h） */
  FROZEN_WARNING = 'FROZEN_WARNING',
  /** 长期待确认告警 */
  PENDING_TOO_LONG = 'PENDING_TOO_LONG',
  /** 重复告警（去重） */
  DUPLICATE_ALERT = 'DUPLICATE_ALERT',
}

export interface Alert {
  id: string;
  patient_id: string;
  patient_name: string;
  department: string;
  level: AlertLevel;
  rule_type: AlertRuleType;
  message: string;
  timestamp: Date;
  acknowledged: boolean;
  acknowledged_by?: string;
  acknowledged_at?: Date;
}

export interface AlertRule {
  id: string;
  type: AlertRuleType;
  name: string;
  description: string;
  level: AlertLevel;
  enabled: boolean;
  params: Record<string, unknown>;
}

export interface AlertingConfig {
  rules: AlertRule[];
  deduplication_window_hours: number;
  notification_channels: string[];
}

export const DEFAULT_ALERTING_CONFIG: AlertingConfig = {
  rules: [],
  deduplication_window_hours: 24,
  notification_channels: ['console', 'file'],
};
