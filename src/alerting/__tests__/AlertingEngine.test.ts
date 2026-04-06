/**
 * 医保资格告警系统 - 告警引擎测试
 * Insurance Eligibility Alerting System - Alerting Engine Tests
 */

import { AlertingEngine } from '../AlertingEngine';
import { PatientSnapshot, PatientStatus, PatientContext } from '../../engine/types';
import { AlertLevel, AlertRuleType } from '../types';

function createMockSnapshot(overrides: Partial<PatientSnapshot> = {}): PatientSnapshot {
  const context: PatientContext = {
    patient_id: 'P001',
    name: '张三',
    department: '心内科',
    admission_date: new Date('2024-01-01'),
    insurance_type: '城镇职工基本医疗保险',
    registered_date: new Date('2024-01-01'),
  };

  return {
    patient_id: 'P001',
    name: '张三',
    department: '心内科',
    admission_date: new Date('2024-01-01'),
    insurance_type: '城镇职工基本医疗保险',
    current_status: PatientStatus.REGISTERED,
    days_in_current_state: 0,
    state_entered_at: new Date(),
    transitions: [],
    context,
    ...overrides,
  };
}

describe('AlertingEngine', () => {
  describe('基本功能', () => {
    it('should create engine with default config', () => {
      const engine = AlertingEngine.withDefaults({
        registered_to_verified_days: 3,
        pending_confirm_to_timeout_days: 2,
        timeout_to_frozen_hours: 24,
        frozen_warning_hours_before: 24,
      });

      expect(engine.getEnabledRulesCount()).toBe(4);
      expect(engine.getAllAlerts()).toHaveLength(0);
    });

    it('should evaluate patient snapshot and return empty array when no rules triggered', () => {
      const engine = AlertingEngine.withDefaults({
        registered_to_verified_days: 3,
        pending_confirm_to_timeout_days: 2,
        timeout_to_frozen_hours: 24,
        frozen_warning_hours_before: 24,
      });

      const snapshot = createMockSnapshot({
        current_status: PatientStatus.VERIFIED,
        days_in_current_state: 0,
        context: {
          ...createMockSnapshot().context,
          verified_date: new Date(),
        },
      });

      const alerts = engine.evaluate(snapshot);
      expect(alerts).toHaveLength(0);
    });
  });

  describe('TIMEOUT_CHECK 规则', () => {
    it('should trigger alert when patient in REGISTERED state exceeds threshold', () => {
      const engine = AlertingEngine.withDefaults({
        registered_to_verified_days: 3,
        pending_confirm_to_timeout_days: 2,
        timeout_to_frozen_hours: 24,
        frozen_warning_hours_before: 24,
      });

      const snapshot = createMockSnapshot({
        current_status: PatientStatus.REGISTERED,
        days_in_current_state: 4, // exceeds 3 days
      });

      const alerts = engine.evaluate(snapshot);
      expect(alerts).toHaveLength(1);
      expect(alerts[0].rule_type).toBe(AlertRuleType.TIMEOUT_CHECK);
      expect(alerts[0].level).toBe(AlertLevel.WARNING);
      expect(alerts[0].patient_id).toBe('P001');
    });

    it('should not trigger alert when patient within threshold', () => {
      const engine = AlertingEngine.withDefaults({
        registered_to_verified_days: 3,
        pending_confirm_to_timeout_days: 2,
        timeout_to_frozen_hours: 24,
        frozen_warning_hours_before: 24,
      });

      const snapshot = createMockSnapshot({
        current_status: PatientStatus.REGISTERED,
        days_in_current_state: 2, // within 3 days
      });

      const alerts = engine.evaluate(snapshot);
      expect(alerts).toHaveLength(0);
    });
  });

  describe('FROZEN_STATUS 规则', () => {
    it('should trigger CRITICAL alert when patient is FROZEN', () => {
      const engine = AlertingEngine.withDefaults({
        registered_to_verified_days: 3,
        pending_confirm_to_timeout_days: 2,
        timeout_to_frozen_hours: 24,
        frozen_warning_hours_before: 24,
      });

      const snapshot = createMockSnapshot({
        current_status: PatientStatus.FROZEN,
        days_in_current_state: 0,
      });

      const alerts = engine.evaluate(snapshot);
      expect(alerts).toHaveLength(1);
      expect(alerts[0].rule_type).toBe(AlertRuleType.FROZEN_STATUS);
      expect(alerts[0].level).toBe(AlertLevel.CRITICAL);
    });

    it('should not trigger for non-FROZEN status', () => {
      const engine = AlertingEngine.withDefaults({
        registered_to_verified_days: 3,
        pending_confirm_to_timeout_days: 2,
        timeout_to_frozen_hours: 24,
        frozen_warning_hours_before: 24,
      });

      const snapshot = createMockSnapshot({
        current_status: PatientStatus.VERIFIED,
        days_in_current_state: 0,
      });

      const alerts = engine.evaluate(snapshot);
      expect(alerts.filter((a) => a.rule_type === AlertRuleType.FROZEN_STATUS)).toHaveLength(0);
    });
  });

  describe('FROZEN_WARNING 规则', () => {
    it('should trigger warning when TIMEOUT patient is close to FROZEN', () => {
      const engine = AlertingEngine.withDefaults({
        registered_to_verified_days: 3,
        pending_confirm_to_timeout_days: 2,
        timeout_to_frozen_hours: 24,
        frozen_warning_hours_before: 24,
      });

      // Create a snapshot where timeout happened 23 hours ago (1 hour before frozen threshold)
      const timeoutDate = new Date(Date.now() - 23 * 60 * 60 * 1000);

      const snapshot = createMockSnapshot({
        current_status: PatientStatus.TIMEOUT,
        days_in_current_state: 0,
        context: {
          ...createMockSnapshot().context,
          timeout_date: timeoutDate,
        },
      });

      const alerts = engine.evaluate(snapshot);
      const warningAlerts = alerts.filter((a) => a.rule_type === AlertRuleType.FROZEN_WARNING);
      expect(warningAlerts).toHaveLength(1);
      expect(warningAlerts[0].level).toBe(AlertLevel.WARNING);
    });

    it('should not trigger warning when TIMEOUT is fresh', () => {
      const engine = AlertingEngine.withDefaults({
        registered_to_verified_days: 3,
        pending_confirm_to_timeout_days: 2,
        timeout_to_frozen_hours: 24,
        frozen_warning_hours_before: 24,
      });

      // Create a snapshot where timeout happened 1 hour ago (plenty of time before frozen)
      const timeoutDate = new Date(Date.now() - 1 * 60 * 60 * 1000);

      const snapshot = createMockSnapshot({
        current_status: PatientStatus.TIMEOUT,
        days_in_current_state: 0,
        context: {
          ...createMockSnapshot().context,
          timeout_date: timeoutDate,
        },
      });

      const alerts = engine.evaluate(snapshot);
      const warningAlerts = alerts.filter((a) => a.rule_type === AlertRuleType.FROZEN_WARNING);
      expect(warningAlerts).toHaveLength(0);
    });
  });

  describe('PENDING_TOO_LONG 规则', () => {
    it('should trigger alert when patient in PENDING_CONFIRM too long', () => {
      const engine = AlertingEngine.withDefaults({
        registered_to_verified_days: 3,
        pending_confirm_to_timeout_days: 2,
        timeout_to_frozen_hours: 24,
        frozen_warning_hours_before: 24,
      });

      const snapshot = createMockSnapshot({
        current_status: PatientStatus.PENDING_CONFIRM,
        days_in_current_state: 3, // exceeds 2 days threshold
      });

      const alerts = engine.evaluate(snapshot);
      const pendingAlerts = alerts.filter((a) => a.rule_type === AlertRuleType.PENDING_TOO_LONG);
      expect(pendingAlerts).toHaveLength(1);
      expect(pendingAlerts[0].level).toBe(AlertLevel.INFO);
    });
  });

  describe('告警去重', () => {
    it('should not trigger duplicate alerts within deduplication window', () => {
      const engine = AlertingEngine.withDefaults({
        registered_to_verified_days: 3,
        pending_confirm_to_timeout_days: 2,
        timeout_to_frozen_hours: 24,
        frozen_warning_hours_before: 24,
      });

      const snapshot = createMockSnapshot({
        current_status: PatientStatus.REGISTERED,
        days_in_current_state: 4,
      });

      // First evaluation
      const alerts1 = engine.evaluate(snapshot);
      expect(alerts1).toHaveLength(1);

      // Second evaluation immediately (within deduplication window)
      const alerts2 = engine.evaluate(snapshot);
      expect(alerts2).toHaveLength(0);
    });
  });

  describe('告警管理', () => {
    it('should acknowledge alert', () => {
      const engine = AlertingEngine.withDefaults({
        registered_to_verified_days: 3,
        pending_confirm_to_timeout_days: 2,
        timeout_to_frozen_hours: 24,
        frozen_warning_hours_before: 24,
      });

      const snapshot = createMockSnapshot({
        current_status: PatientStatus.FROZEN,
        days_in_current_state: 0,
      });

      const alerts = engine.evaluate(snapshot);
      expect(alerts).toHaveLength(1);

      const alertId = alerts[0].id;
      const result = engine.acknowledgeAlert(alertId, '护士长李四');
      expect(result).toBe(true);

      const allAlerts = engine.getAllAlerts();
      const acknowledgedAlert = allAlerts.find((a) => a.id === alertId);
      expect(acknowledgedAlert?.acknowledged).toBe(true);
      expect(acknowledgedAlert?.acknowledged_by).toBe('护士长李四');
    });

    it('should get unacknowledged alerts', () => {
      const engine = AlertingEngine.withDefaults({
        registered_to_verified_days: 3,
        pending_confirm_to_timeout_days: 2,
        timeout_to_frozen_hours: 24,
        frozen_warning_hours_before: 24,
      });

      const snapshot = createMockSnapshot({
        current_status: PatientStatus.FROZEN,
        days_in_current_state: 0,
      });

      engine.evaluate(snapshot);
      const unacked = engine.getUnacknowledgedAlerts();
      expect(unacked).toHaveLength(1);

      engine.acknowledgeAlert(unacked[0].id);
      expect(engine.getUnacknowledgedAlerts()).toHaveLength(0);
    });

    it('should get alerts by level', () => {
      const engine = AlertingEngine.withDefaults({
        registered_to_verified_days: 3,
        pending_confirm_to_timeout_days: 2,
        timeout_to_frozen_hours: 24,
        frozen_warning_hours_before: 24,
      });

      const snapshot = createMockSnapshot({
        current_status: PatientStatus.FROZEN,
        days_in_current_state: 0,
      });

      engine.evaluate(snapshot);
      const criticalAlerts = engine.getAlertsByLevel(AlertLevel.CRITICAL);
      expect(criticalAlerts).toHaveLength(1);

      const warningAlerts = engine.getAlertsByLevel(AlertLevel.WARNING);
      expect(warningAlerts).toHaveLength(0);
    });
  });

  describe('规则管理', () => {
    it('should disable and enable rules', () => {
      const engine = AlertingEngine.withDefaults({
        registered_to_verified_days: 3,
        pending_confirm_to_timeout_days: 2,
        timeout_to_frozen_hours: 24,
        frozen_warning_hours_before: 24,
      });

      expect(engine.getEnabledRulesCount()).toBe(4);

      engine.disableRule('rule-frozen-status');
      expect(engine.getEnabledRulesCount()).toBe(3);

      engine.enableRule('rule-frozen-status');
      expect(engine.getEnabledRulesCount()).toBe(4);
    });
  });

  describe('evaluateAll', () => {
    it('should evaluate multiple patient snapshots', () => {
      const engine = AlertingEngine.withDefaults({
        registered_to_verified_days: 3,
        pending_confirm_to_timeout_days: 2,
        timeout_to_frozen_hours: 24,
        frozen_warning_hours_before: 24,
      });

      const snapshots: PatientSnapshot[] = [
        createMockSnapshot({
          patient_id: 'P001',
          current_status: PatientStatus.REGISTERED,
          days_in_current_state: 4,
        }),
        createMockSnapshot({
          patient_id: 'P002',
          current_status: PatientStatus.FROZEN,
          days_in_current_state: 0,
        }),
        createMockSnapshot({
          patient_id: 'P003',
          current_status: PatientStatus.VERIFIED,
          days_in_current_state: 0,
        }),
      ];

      const allAlerts = engine.evaluateAll(snapshots);
      expect(allAlerts).toHaveLength(2); // P001 timeout + P002 frozen
    });
  });

  describe('clearAlerts', () => {
    it('should clear all alerts', () => {
      const engine = AlertingEngine.withDefaults({
        registered_to_verified_days: 3,
        pending_confirm_to_timeout_days: 2,
        timeout_to_frozen_hours: 24,
        frozen_warning_hours_before: 24,
      });

      const snapshot = createMockSnapshot({
        current_status: PatientStatus.FROZEN,
        days_in_current_state: 0,
      });

      engine.evaluate(snapshot);
      expect(engine.getAllAlerts()).toHaveLength(1);

      engine.clearAllAlerts();
      expect(engine.getAllAlerts()).toHaveLength(0);
    });
  });

  describe('YAML 配置规则变更后引擎重载', () => {
    const fs = require('fs');
    const path = require('path');
    const os = require('os');

    it('should load rules from YAML config when no alerting rules defined', () => {
      // Create a temporary YAML file with custom rules
      const tempDir = os.tmpdir();
      const tempConfigPath = path.join(tempDir, `test-config-${Date.now()}.yaml`);

      const yamlContent = `
thresholds:
  registered_to_verified_days: 5
  pending_confirm_to_timeout_days: 3
  timeout_to_frozen_hours: 24
  frozen_warning_hours_before: 24
alerting:
  deduplication_window_hours: 12
`;
      fs.writeFileSync(tempConfigPath, yamlContent, 'utf-8');

      try {
        const engine = AlertingEngine.fromYAML(tempConfigPath, {
          registered_to_verified_days: 5,
          pending_confirm_to_timeout_days: 3,
          timeout_to_frozen_hours: 24,
          frozen_warning_hours_before: 24,
        });

        // Should have loaded 4 default rules (from thresholds)
        expect(engine.getEnabledRulesCount()).toBe(4);
        expect(engine.getRules().length).toBe(4);

        // Should have deduplication window from YAML
        const snapshot = createMockSnapshot({
          current_status: PatientStatus.REGISTERED,
          days_in_current_state: 6, // exceeds 5 days threshold
        });

        // First evaluation
        const alerts1 = engine.evaluate(snapshot);
        expect(alerts1).toHaveLength(1);

        // Second evaluation within deduplication window (12 hours)
        const alerts2 = engine.evaluate(snapshot);
        expect(alerts2).toHaveLength(0); // deduplicated
      } finally {
        fs.unlinkSync(tempConfigPath);
      }
    });

    it('should use rules from YAML when alerting.rules is explicitly defined', () => {
      const tempDir = os.tmpdir();
      const tempConfigPath = path.join(tempDir, `test-config-rules-${Date.now()}.yaml`);

      // Use numeric values for level (js-yaml doesn't parse string to enum)
      const yamlContent = `
thresholds:
  registered_to_verified_days: 3
  pending_confirm_to_timeout_days: 2
  timeout_to_frozen_hours: 24
  frozen_warning_hours_before: 24
alerting:
  deduplication_window_hours: 24
  rules:
    - id: custom-timeout
      type: TIMEOUT_CHECK
      enabled: true
      level: 3
      params:
        threshold_days: 1
    - id: custom-frozen
      type: FROZEN_STATUS
      enabled: true
      level: 2
      params: {}
`;
      fs.writeFileSync(tempConfigPath, yamlContent, 'utf-8');

      try {
        const engine = AlertingEngine.fromYAML(tempConfigPath, {
          registered_to_verified_days: 3,
          pending_confirm_to_timeout_days: 2,
          timeout_to_frozen_hours: 24,
          frozen_warning_hours_before: 24,
        });

        // Should have only 2 rules from YAML (not defaults)
        expect(engine.getRules().length).toBe(2);

        // Custom timeout rule has threshold of 1 day
        const snapshot = createMockSnapshot({
          current_status: PatientStatus.REGISTERED,
          days_in_current_state: 2, // exceeds 1 day threshold
        });

        const alerts = engine.evaluate(snapshot);
        expect(alerts).toHaveLength(1);
        expect(alerts[0].level).toBe(3); // CRITICAL (3) from YAML
        expect(alerts[0].rule_type).toBe(AlertRuleType.TIMEOUT_CHECK);
      } finally {
        fs.unlinkSync(tempConfigPath);
      }
    });

    it('should trigger FROZEN alert with WARNING level from custom YAML rule', () => {
      const tempDir = os.tmpdir();
      const tempConfigPath = path.join(tempDir, `test-config-frozen-${Date.now()}.yaml`);

      // Use numeric value for level
      const yamlContent = `
alerting:
  rules:
    - id: custom-frozen
      type: FROZEN_STATUS
      enabled: true
      level: 2
      params: {}
`;
      fs.writeFileSync(tempConfigPath, yamlContent, 'utf-8');

      try {
        const engine = AlertingEngine.fromYAML(tempConfigPath);

        const snapshot = createMockSnapshot({
          current_status: PatientStatus.FROZEN,
          days_in_current_state: 0,
        });

        const alerts = engine.evaluate(snapshot);
        expect(alerts).toHaveLength(1);
        expect(alerts[0].level).toBe(2); // WARNING from YAML (numeric)
        expect(alerts[0].rule_type).toBe(AlertRuleType.FROZEN_STATUS);
      } finally {
        fs.unlinkSync(tempConfigPath);
      }
    });

    it('should handle YAML config with disabled rules', () => {
      const tempDir = os.tmpdir();
      const tempConfigPath = path.join(tempDir, `test-config-disabled-${Date.now()}.yaml`);

      const yamlContent = `
alerting:
  rules:
    - id: timeout-check
      type: TIMEOUT_CHECK
      enabled: false
      level: 2
      params:
        threshold_days: 3
    - id: frozen-status
      type: FROZEN_STATUS
      enabled: true
      level: 3
      params: {}
`;
      fs.writeFileSync(tempConfigPath, yamlContent, 'utf-8');

      try {
        const engine = AlertingEngine.fromYAML(tempConfigPath);

        // Only 1 enabled rule (frozen-status), timeout-check is disabled
        expect(engine.getEnabledRulesCount()).toBe(1);
        expect(engine.getRules().length).toBe(2);

        // Verify disabled rule does not trigger
        const snapshot1 = createMockSnapshot({
          current_status: PatientStatus.REGISTERED,
          days_in_current_state: 10,
        });
        expect(engine.evaluate(snapshot1)).toHaveLength(0);

        // Verify enabled rule triggers
        const snapshot2 = createMockSnapshot({
          current_status: PatientStatus.FROZEN,
          days_in_current_state: 0,
        });
        const alerts = engine.evaluate(snapshot2);
        expect(alerts).toHaveLength(1);
        expect(alerts[0].rule_type).toBe(AlertRuleType.FROZEN_STATUS);
      } finally {
        fs.unlinkSync(tempConfigPath);
      }
    });

    it('should throw error when YAML file not found (fromYAML does not catch ENOENT)', () => {
      // AlertingEngine.fromYAML does not handle missing files gracefully
      // It throws fs.readFileSync error, which is expected behavior
      expect(() => {
        AlertingEngine.fromYAML('/nonexistent/path/config.yaml');
      }).toThrow();
    });
  });

  describe('告警级别边界条件', () => {
    it('should correctly identify TIMEOUT status triggers WARNING level', () => {
      const engine = AlertingEngine.withDefaults({
        registered_to_verified_days: 3,
        pending_confirm_to_timeout_days: 2,
        timeout_to_frozen_hours: 24,
        frozen_warning_hours_before: 24,
      });

      const snapshot = createMockSnapshot({
        current_status: PatientStatus.REGISTERED,
        days_in_current_state: 4,
      });

      const alerts = engine.evaluate(snapshot);
      expect(alerts).toHaveLength(1);
      expect(alerts[0].level).toBe(AlertLevel.WARNING);
      expect(alerts[0].rule_type).toBe(AlertRuleType.TIMEOUT_CHECK);
    });

    it('should correctly identify FROZEN status triggers CRITICAL level', () => {
      const engine = AlertingEngine.withDefaults({
        registered_to_verified_days: 3,
        pending_confirm_to_timeout_days: 2,
        timeout_to_frozen_hours: 24,
        frozen_warning_hours_before: 24,
      });

      const snapshot = createMockSnapshot({
        current_status: PatientStatus.FROZEN,
        days_in_current_state: 0,
      });

      const alerts = engine.evaluate(snapshot);
      expect(alerts).toHaveLength(1);
      expect(alerts[0].level).toBe(AlertLevel.CRITICAL);
      expect(alerts[0].rule_type).toBe(AlertRuleType.FROZEN_STATUS);
    });

    it('should correctly identify PENDING_CONFIRM triggers INFO level', () => {
      const engine = AlertingEngine.withDefaults({
        registered_to_verified_days: 3,
        pending_confirm_to_timeout_days: 2,
        timeout_to_frozen_hours: 24,
        frozen_warning_hours_before: 24,
      });

      const snapshot = createMockSnapshot({
        current_status: PatientStatus.PENDING_CONFIRM,
        days_in_current_state: 5, // exceeds 2 days
      });

      const alerts = engine.evaluate(snapshot);
      expect(alerts).toHaveLength(1);
      expect(alerts[0].level).toBe(AlertLevel.INFO);
      expect(alerts[0].rule_type).toBe(AlertRuleType.PENDING_TOO_LONG);
    });
  });

  describe('clearAcknowledgedAlerts', () => {
    it('should clear acknowledged alerts older than specified hours', () => {
      const engine = AlertingEngine.withDefaults({
        registered_to_verified_days: 3,
        pending_confirm_to_timeout_days: 2,
        timeout_to_frozen_hours: 24,
        frozen_warning_hours_before: 24,
      });

      const snapshot = createMockSnapshot({
        current_status: PatientStatus.FROZEN,
        days_in_current_state: 0,
      });

      engine.evaluate(snapshot);
      const alertId = engine.getAllAlerts()[0].id;

      // Acknowledge the alert
      engine.acknowledgeAlert(alertId, '测试用户');

      // Should not clear yet (too recent)
      let cleared = engine.clearAcknowledgedAlerts(24);
      expect(cleared).toBe(0);
      expect(engine.getAllAlerts()).toHaveLength(1);

      // Manually backdate the alert timestamp to simulate old alert
      const alert = engine.getAllAlerts()[0];
      (alert as any).timestamp = new Date(Date.now() - 25 * 60 * 60 * 1000);

      // Should now clear
      cleared = engine.clearAcknowledgedAlerts(24);
      expect(cleared).toBe(1);
      expect(engine.getAllAlerts()).toHaveLength(0);
    });
  });
});
