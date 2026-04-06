/**
 * 医保资格告警系统 - 预定义规则
 * Insurance Eligibility Alerting System - Predefined Rules
 */

import { AlertRule, AlertRuleType, AlertLevel } from './types';

/**
 * 超时未核查告警规则
 * 触发条件：REGISTERED 状态超过阈值天数未转为 VERIFIED
 */
export function createTimeoutCheckRule(params: {
  threshold_days: number;
}): AlertRule {
  return {
    id: 'rule-timeout-check',
    type: AlertRuleType.TIMEOUT_CHECK,
    name: '超时未核查告警',
    description: '病人登记超过规定天数仍未完成医保资格核查',
    level: AlertLevel.WARNING,
    enabled: true,
    params: {
      threshold_days: params.threshold_days,
    },
  };
}

/**
 * 状态冻结告警规则
 * 触发条件：病人状态变为 FROZEN
 */
export function createFrozenStatusRule(): AlertRule {
  return {
    id: 'rule-frozen-status',
    type: AlertRuleType.FROZEN_STATUS,
    name: '资格冻结告警',
    description: '病人医保资格已被冻结，需要关注',
    level: AlertLevel.CRITICAL,
    enabled: true,
    params: {},
  };
}

/**
 * 即将冻结预警规则
 * 触发条件：TIMEOUT 状态即将超过冻结时限（提前24小时预警）
 */
export function createFrozenWarningRule(params: {
  warning_hours_before: number;
}): AlertRule {
  return {
    id: 'rule-frozen-warning',
    type: AlertRuleType.FROZEN_WARNING,
    name: '即将冻结预警',
    description: '病人核查超时即将触发资格冻结，请尽快处理',
    level: AlertLevel.WARNING,
    enabled: true,
    params: {
      warning_hours_before: params.warning_hours_before,
    },
  };
}

/**
 * 长期待确认告警规则
 * 触发条件：PENDING_CONFIRM 状态超过阈值天数
 */
export function createPendingTooLongRule(params: {
  threshold_days: number;
}): AlertRule {
  return {
    id: 'rule-pending-too-long',
    type: AlertRuleType.PENDING_TOO_LONG,
    name: '长期待确认告警',
    description: '病人核查结果待确认时间过长',
    level: AlertLevel.INFO,
    enabled: true,
    params: {
      threshold_days: params.threshold_days,
    },
  };
}

/**
 * 获取所有默认规则
 */
export function getDefaultRules(params: {
  registered_to_verified_days: number;
  pending_confirm_to_timeout_days: number;
  timeout_to_frozen_hours: number;
  frozen_warning_hours_before: number;
}): AlertRule[] {
  return [
    createTimeoutCheckRule({ threshold_days: params.registered_to_verified_days }),
    createFrozenStatusRule(),
    createFrozenWarningRule({ warning_hours_before: params.frozen_warning_hours_before }),
    createPendingTooLongRule({ threshold_days: params.pending_confirm_to_timeout_days }),
  ];
}

/**
 * 规则名称到创建函数的映射
 */
export const RULE_FACTORIES: Record<string, (params: Record<string, unknown>) => AlertRule> = {
  [AlertRuleType.TIMEOUT_CHECK]: (params) =>
    createTimeoutCheckRule({ threshold_days: params.threshold_days as number ?? 3 }),
  [AlertRuleType.FROZEN_STATUS]: () => createFrozenStatusRule(),
  [AlertRuleType.FROZEN_WARNING]: (params) =>
    createFrozenWarningRule({ warning_hours_before: params.warning_hours_before as number ?? 24 }),
  [AlertRuleType.PENDING_TOO_LONG]: (params) =>
    createPendingTooLongRule({ threshold_days: params.threshold_days as number ?? 2 }),
};
