/**
 * 医保资格告警系统 - 告警引擎
 * Insurance Eligibility Alerting System - Alerting Engine
 */

import * as yaml from 'js-yaml';
import * as fs from 'fs';
import {
  Alert,
  AlertLevel,
  AlertRule,
  AlertRuleType,
  AlertingConfig,
  DEFAULT_ALERTING_CONFIG,
} from './types';
import { getDefaultRules } from './rules';
import { PatientSnapshot, PatientStatus } from '../engine/types';
import { getLogger } from '../utils/logger';

const logger = getLogger();

export class AlertingEngine {
  private config: AlertingConfig;
  private alerts: Map<string, Alert> = new Map(); // key: alertId
  private recentAlerts: Map<string, { timestamp: Date; alertId: string }> = new Map(); // for deduplication
  private rules: Map<string, AlertRule> = new Map();

  constructor(config?: Partial<AlertingConfig>) {
    this.config = {
      ...DEFAULT_ALERTING_CONFIG,
      ...config,
      rules: config?.rules ?? [],
    };
    // Initialize rules map
    for (const rule of this.config.rules) {
      this.rules.set(rule.id, rule);
    }
  }

  /**
   * 从 YAML 文件加载规则配置
   */
  static fromYAML(filePath: string, fsmThresholds?: {
    registered_to_verified_days: number;
    pending_confirm_to_timeout_days: number;
    timeout_to_frozen_hours: number;
    frozen_warning_hours_before: number;
  }): AlertingEngine {
    const fileContent = fs.readFileSync(filePath, 'utf-8');
    const yamlConfig = yaml.load(fileContent) as { alerting?: AlertingConfig; thresholds?: Record<string, number> };

    // If no alerting rules defined, use defaults
    const alertingConfig: AlertingConfig = {
      ...DEFAULT_ALERTING_CONFIG,
      ...yamlConfig.alerting,
      rules: yamlConfig.alerting?.rules && yamlConfig.alerting.rules.length > 0
        ? yamlConfig.alerting.rules
        : getDefaultRules(fsmThresholds ?? {
            registered_to_verified_days: 3,
            pending_confirm_to_timeout_days: 2,
            timeout_to_frozen_hours: 24,
            frozen_warning_hours_before: 24,
          }),
    };

    return new AlertingEngine(alertingConfig);
  }

  /**
   * 使用 FSM 阈值创建默认规则
   */
  static withDefaults(fsmThresholds: {
    registered_to_verified_days: number;
    pending_confirm_to_timeout_days: number;
    timeout_to_frozen_hours: number;
    frozen_warning_hours_before: number;
  }): AlertingEngine {
    const rules = getDefaultRules(fsmThresholds);
    return new AlertingEngine({
      ...DEFAULT_ALERTING_CONFIG,
      rules,
    });
  }

  /**
   * 评估单个病人快照，返回告警列表
   */
  evaluate(snapshot: PatientSnapshot): Alert[] {
    const newAlerts: Alert[] = [];

    for (const rule of this.rules.values()) {
      if (!rule.enabled) continue;

      const alert = this.evaluateRule(snapshot, rule);
      if (alert) {
        // Check deduplication
        const dedupKey = `${snapshot.patient_id}:${rule.type}`;
        const recent = this.recentAlerts.get(dedupKey);
        const now = new Date();

        if (recent) {
          const hoursDiff = (now.getTime() - recent.timestamp.getTime()) / (1000 * 60 * 60);
          if (hoursDiff < this.config.deduplication_window_hours) {
            // Skip duplicate alert
            logger.debug('Alert deduplicated', {
              patient_id: snapshot.patient_id,
              rule_type: rule.type,
              hours_since_last: hoursDiff.toFixed(2),
            });
            continue;
          }
        }

        newAlerts.push(alert);
        this.alerts.set(alert.id, alert);
        this.recentAlerts.set(dedupKey, { timestamp: now, alertId: alert.id });

        logger.info('Alert created', {
          patient_id: snapshot.patient_id,
          patient_name: snapshot.name,
          department: snapshot.department,
          alert_level: AlertLevel[alert.level],
          rule_type: alert.rule_type,
          message: alert.message,
        });
      }
    }

    return newAlerts;
  }

  /**
   * 评估所有病人快照
   */
  evaluateAll(snapshots: PatientSnapshot[]): Alert[] {
    const allAlerts: Alert[] = [];
    for (const snapshot of snapshots) {
      const alerts = this.evaluate(snapshot);
      allAlerts.push(...alerts);
    }
    return allAlerts;
  }

  /**
   * 对单个规则进行评估
   */
  private evaluateRule(snapshot: PatientSnapshot, rule: AlertRule): Alert | null {
    switch (rule.type) {
      case AlertRuleType.TIMEOUT_CHECK:
        return this.checkTimeout(snapshot, rule);
      case AlertRuleType.FROZEN_STATUS:
        return this.checkFrozen(snapshot, rule);
      case AlertRuleType.FROZEN_WARNING:
        return this.checkFrozenWarning(snapshot, rule);
      case AlertRuleType.PENDING_TOO_LONG:
        return this.checkPendingTooLong(snapshot, rule);
      default:
        return null;
    }
  }

  /**
   * 超时未核查检查
   */
  private checkTimeout(snapshot: PatientSnapshot, rule: AlertRule): Alert | null {
    if (snapshot.current_status !== PatientStatus.REGISTERED) {
      return null;
    }

    const thresholdDays = rule.params.threshold_days as number;
    if (snapshot.days_in_current_state > thresholdDays) {
      return this.createAlert(snapshot, rule, `病人在登记状态已超过 ${snapshot.days_in_current_state.toFixed(1)} 天，未完成医保资格核查`);
    }

    return null;
  }

  /**
   * 冻结状态检查
   */
  private checkFrozen(snapshot: PatientSnapshot, rule: AlertRule): Alert | null {
    if (snapshot.current_status === PatientStatus.FROZEN) {
      return this.createAlert(snapshot, rule, '病人医保资格已被冻结，请及时处理');
    }
    return null;
  }

  /**
   * 即将冻结预警检查
   */
  private checkFrozenWarning(snapshot: PatientSnapshot, rule: AlertRule): Alert | null {
    if (snapshot.current_status !== PatientStatus.TIMEOUT) {
      return null;
    }

    // Check if context has timeout_date to calculate hours until frozen
    const timeoutDate = snapshot.context.timeout_date;
    if (!timeoutDate) {
      return null;
    }

    const frozenHours = rule.params.timeout_to_frozen_hours as number ?? 24;
    const hoursUntilFrozen = frozenHours - (Date.now() - timeoutDate.getTime()) / (1000 * 60 * 60);

    // Warn only when truly approaching frozen deadline (within 25% of frozen window)
    const warningThreshold = frozenHours * 0.25;
    if (hoursUntilFrozen <= warningThreshold && hoursUntilFrozen > 0) {
      return this.createAlert(
        snapshot,
        rule,
        `病人即将冻结，预计还有 ${hoursUntilFrozen.toFixed(1)} 小时，请尽快处理`
      );
    }

    return null;
  }

  /**
   * 长期待确认检查
   */
  private checkPendingTooLong(snapshot: PatientSnapshot, rule: AlertRule): Alert | null {
    if (snapshot.current_status !== PatientStatus.PENDING_CONFIRM) {
      return null;
    }

    const thresholdDays = rule.params.threshold_days as number;
    if (snapshot.days_in_current_state > thresholdDays) {
      return this.createAlert(
        snapshot,
        rule,
        `病人在待确认状态已超过 ${snapshot.days_in_current_state.toFixed(1)} 天`
      );
    }

    return null;
  }

  /**
   * 创建告警对象
   */
  private createAlert(snapshot: PatientSnapshot, rule: AlertRule, message: string): Alert {
    return {
      id: `alert-${snapshot.patient_id}-${rule.type}-${Date.now()}`,
      patient_id: snapshot.patient_id,
      patient_name: snapshot.name,
      department: snapshot.department,
      level: rule.level,
      rule_type: rule.type,
      message,
      timestamp: new Date(),
      acknowledged: false,
    };
  }

  /**
   * 注册新规则
   */
  registerRule(rule: AlertRule): void {
    this.rules.set(rule.id, rule);
  }

  /**
   * 禁用规则
   */
  disableRule(ruleId: string): void {
    const rule = this.rules.get(ruleId);
    if (rule) {
      rule.enabled = false;
    }
  }

  /**
   * 启用规则
   */
  enableRule(ruleId: string): void {
    const rule = this.rules.get(ruleId);
    if (rule) {
      rule.enabled = true;
    }
  }

  /**
   * 获取所有告警
   */
  getAllAlerts(): Alert[] {
    return Array.from(this.alerts.values());
  }

  /**
   * 获取未确认告警
   */
  getUnacknowledgedAlerts(): Alert[] {
    return Array.from(this.alerts.values()).filter((a) => !a.acknowledged);
  }

  /**
   * 按级别获取告警
   */
  getAlertsByLevel(level: AlertLevel): Alert[] {
    return Array.from(this.alerts.values()).filter((a) => a.level === level);
  }

  /**
   * 确认告警
   */
  acknowledgeAlert(alertId: string, acknowledgedBy?: string): boolean {
    const alert = this.alerts.get(alertId);
    if (!alert) return false;

    alert.acknowledged = true;
    alert.acknowledged_by = acknowledgedBy;
    alert.acknowledged_at = new Date();
    return true;
  }

  /**
   * 清除已确认的旧告警
   */
  clearAcknowledgedAlerts(olderThanHours: number = 24): number {
    const cutoff = new Date(Date.now() - olderThanHours * 60 * 60 * 1000);
    let count = 0;

    for (const [id, alert] of this.alerts.entries()) {
      if (alert.acknowledged && alert.timestamp < cutoff) {
        this.alerts.delete(id);
        count++;
      }
    }

    return count;
  }

  /**
   * 清除所有告警
   */
  clearAllAlerts(): void {
    this.alerts.clear();
    this.recentAlerts.clear();
  }

  /**
   * 获取规则列表
   */
  getRules(): AlertRule[] {
    return Array.from(this.rules.values());
  }

  /**
   * 获取启用的规则数量
   */
  getEnabledRulesCount(): number {
    return Array.from(this.rules.values()).filter((r) => r.enabled).length;
  }
}

export default AlertingEngine;
