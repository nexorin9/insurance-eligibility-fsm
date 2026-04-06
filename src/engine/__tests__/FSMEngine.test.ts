/**
 * FSMEngine 单元测试
 * FSMEngine Unit Tests
 */

import { FSMEngine } from '../FSMEngine';
import { PatientStatus, PatientContext, FSMConfig } from '../types';

describe('FSMEngine', () => {
  let engine: FSMEngine;

  const createPatientContext = (overrides: Partial<PatientContext> = {}): PatientContext => {
    const now = new Date();
    return {
      patient_id: 'P001',
      name: '张三',
      department: '内科',
      admission_date: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000), // 2天前入院
      insurance_type: '城镇职工',
      registered_date: undefined,
      verified_date: undefined,
      pending_confirm_date: undefined,
      timeout_date: undefined,
      frozen_date: undefined,
      discharged_date: undefined,
      last_check_date: undefined,
      ...overrides,
    };
  };

  beforeEach(() => {
    engine = new FSMEngine();
  });

  describe('computeState', () => {
    it('新入院病人状态为 REGISTERED', () => {
      const context = createPatientContext({
        admission_date: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000),
      });
      const status = engine.computeState(context);
      expect(status).toBe(PatientStatus.REGISTERED);
    });

    it('入院超过3天未核查变为 TIMEOUT', () => {
      const context = createPatientContext({
        admission_date: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000),
      });
      const status = engine.computeState(context);
      expect(status).toBe(PatientStatus.TIMEOUT);
    });

    it('已核查病人在1天内为 VERIFIED', () => {
      const context = createPatientContext({
        verified_date: new Date(Date.now() - 12 * 60 * 60 * 1000), // 12小时前
      });
      const status = engine.computeState(context);
      expect(status).toBe(PatientStatus.VERIFIED);
    });

    it('已核查超过1天变为 PENDING_CONFIRM', () => {
      const context = createPatientContext({
        verified_date: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000), // 2天前
      });
      const status = engine.computeState(context);
      expect(status).toBe(PatientStatus.PENDING_CONFIRM);
    });

    it('待确认超过2天变为 TIMEOUT', () => {
      const context = createPatientContext({
        pending_confirm_date: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
      });
      const status = engine.computeState(context);
      expect(status).toBe(PatientStatus.TIMEOUT);
    });

    it('超时超过24小时变为 FROZEN', () => {
      const context = createPatientContext({
        timeout_date: new Date(Date.now() - 25 * 60 * 60 * 1000), // 25小时前
      });
      const status = engine.computeState(context);
      expect(status).toBe(PatientStatus.FROZEN);
    });

    it('已出院病人状态为 DISCHARGED', () => {
      const context = createPatientContext({
        discharged_date: new Date(),
      });
      const status = engine.computeState(context);
      expect(status).toBe(PatientStatus.DISCHARGED);
    });
  });

  describe('loadPatient', () => {
    it('加载病人并计算状态', () => {
      const context = createPatientContext();
      const snapshot = engine.loadPatient(context);

      expect(snapshot.patient_id).toBe('P001');
      expect(snapshot.current_status).toBe(PatientStatus.REGISTERED);
      expect(snapshot.name).toBe('张三');
      expect(snapshot.department).toBe('内科');
    });

    it('多次加载同一病人保留历史', () => {
      const context = createPatientContext();
      engine.loadPatient(context);

      // 模拟状态转移
      engine.addTransition('P001', PatientStatus.REGISTERED, PatientStatus.VERIFIED, '手动核查');
      const snapshot2 = engine.loadPatient(context);

      expect(snapshot2.transitions.length).toBeGreaterThan(0);
    });
  });

  describe('addTransition', () => {
    it('添加状态转移记录', () => {
      const context = createPatientContext();
      engine.loadPatient(context);

      const success = engine.addTransition('P001', PatientStatus.REGISTERED, PatientStatus.VERIFIED, '测试转移');
      expect(success).toBeUndefined(); // addTransition returns void

      const history = engine.getStateHistory('P001');
      expect(history.length).toBe(1);
      expect(history[0].from).toBe(PatientStatus.REGISTERED);
      expect(history[0].to).toBe(PatientStatus.VERIFIED);
      expect(history[0].reason).toBe('测试转移');
    });
  });

  describe('transitionTo', () => {
    it('执行合法状态转移', () => {
      const context = createPatientContext();
      engine.loadPatient(context);

      const success = engine.transitionTo('P001', PatientStatus.VERIFIED, '医保资格已确认');
      expect(success).toBe(true);

      const snapshot = engine.getSnapshot('P001');
      expect(snapshot?.current_status).toBe(PatientStatus.VERIFIED);
    });

    it('拒绝非法状态转移', () => {
      const context = createPatientContext();
      engine.loadPatient(context);

      // REGISTERED 不能直接转为 FROZEN
      const success = engine.transitionTo('P001', PatientStatus.FROZEN, '非法转移');
      expect(success).toBe(false);

      const snapshot = engine.getSnapshot('P001');
      expect(snapshot?.current_status).toBe(PatientStatus.REGISTERED);
    });
  });

  describe('getSnapshot', () => {
    it('获取不存在的病人返回 undefined', () => {
      const snapshot = engine.getSnapshot('NONEXISTENT');
      expect(snapshot).toBeUndefined();
    });
  });

  describe('getAllSnapshots', () => {
    it('返回所有病人快照', () => {
      engine.loadPatient(createPatientContext({ patient_id: 'P001' }));
      engine.loadPatient(createPatientContext({ patient_id: 'P002' }));

      const all = engine.getAllSnapshots();
      expect(all.length).toBe(2);
    });
  });

  describe('clear', () => {
    it('清除所有病人数据', () => {
      engine.loadPatient(createPatientContext());
      engine.clear();
      expect(engine.size()).toBe(0);
    });
  });

  describe('updateConfig', () => {
    it('更新超时阈值', () => {
      const newConfig: Partial<FSMConfig> = {
        thresholds: {
          registered_to_verified_days: 5,
          verified_to_pending_confirm_days: 2,
          pending_confirm_to_timeout_days: 3,
          timeout_to_frozen_hours: 48,
          frozen_warning_hours_before: 24,
        },
      };

      engine.updateConfig(newConfig);
      const config = engine.getConfig();

      expect(config.thresholds.registered_to_verified_days).toBe(5);
    });
  });

  describe('边缘情况', () => {
    it('处理无日期的上下文', () => {
      const context: PatientContext = {
        patient_id: 'P999',
        name: '测试',
        department: '测试科',
        admission_date: new Date(), // 只有入院日期
        insurance_type: '测试',
      };

      const status = engine.computeState(context);
      expect(status).toBe(PatientStatus.REGISTERED);
    });

    it('处理边界时间（刚好超时）', () => {
      const context = createPatientContext({
        admission_date: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000), // 刚好3天
      });

      const status = engine.computeState(context);
      // 刚好3天时不算超时，第3.001天才算
      expect(status).toBe(PatientStatus.REGISTERED);
    });
  });
});
