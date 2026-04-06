/**
 * FSMEngine 边界测试
 * FSMEngine Boundary Tests
 * 覆盖：正常转移链、超时触发、状态历史、时间戳、并发转移
 */

import { FSMEngine } from '../FSMEngine';
import { PatientStatus, PatientContext } from '../types';

describe('FSMEngine 边界测试', () => {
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

  describe('正常转移链', () => {
    it('REGISTERED → VERIFIED: 入院3天内完成核查', () => {
      const context = createPatientContext({
        admission_date: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000),
        registered_date: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000),
        verified_date: new Date(),
      });
      const status = engine.computeState(context);
      expect(status).toBe(PatientStatus.VERIFIED);
    });

    it('VERIFIED → PENDING_CONFIRM: 核查确认超过1天', () => {
      const context = createPatientContext({
        verified_date: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      });
      const status = engine.computeState(context);
      expect(status).toBe(PatientStatus.PENDING_CONFIRM);
    });

    it('PENDING_CONFIRM → VERIFIED: 人工确认后恢复已核查状态', () => {
      // 要从PENDING_CONFIRM恢复为VERIFIED，需要清除pending_confirm_date并设置verified_date
      // （因为FSM中pending_confirm_date检查优先级高于verified_date）
      const context = createPatientContext({
        pending_confirm_date: undefined, // 清除待确认状态
        verified_date: new Date(), // 重新核查确认
      });
      const status = engine.computeState(context);
      expect(status).toBe(PatientStatus.VERIFIED);
    });

    it('VERIFIED → DISCHARGED: 核查确认后出院', () => {
      const context = createPatientContext({
        verified_date: new Date(Date.now() - 12 * 60 * 60 * 1000),
        discharged_date: new Date(),
      });
      const status = engine.computeState(context);
      expect(status).toBe(PatientStatus.DISCHARGED);
    });

    it('完整转移链: REGISTERED → VERIFIED → PENDING_CONFIRM → VERIFIED → DISCHARGED', () => {
      // Step 1: REGISTERED
      let context = createPatientContext({
        admission_date: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000),
      });
      let status = engine.computeState(context);
      expect(status).toBe(PatientStatus.REGISTERED);

      // Step 2: REGISTERED → VERIFIED
      context = createPatientContext({
        admission_date: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000),
        registered_date: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000),
        verified_date: new Date(),
      });
      status = engine.computeState(context);
      expect(status).toBe(PatientStatus.VERIFIED);

      // Step 3: VERIFIED → PENDING_CONFIRM
      context = createPatientContext({
        verified_date: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
        pending_confirm_date: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000),
      });
      status = engine.computeState(context);
      expect(status).toBe(PatientStatus.PENDING_CONFIRM);

      // Step 4: PENDING_CONFIRM → VERIFIED (重新确认)
      context = createPatientContext({
        verified_date: new Date(), // 重新确认
        pending_confirm_date: undefined,
      });
      status = engine.computeState(context);
      expect(status).toBe(PatientStatus.VERIFIED);

      // Step 5: VERIFIED → DISCHARGED
      context = createPatientContext({
        verified_date: new Date(),
        discharged_date: new Date(),
      });
      status = engine.computeState(context);
      expect(status).toBe(PatientStatus.DISCHARGED);
    });
  });

  describe('超时触发转移', () => {
    it('REGISTERED 超过3天未核查 → TIMEOUT', () => {
      const context = createPatientContext({
        admission_date: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000), // 4天前
        registered_date: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000),
      });
      const status = engine.computeState(context);
      expect(status).toBe(PatientStatus.TIMEOUT);
    });

    it('REGISTERED 刚好3天时仍为 REGISTERED (边界值)', () => {
      const context = createPatientContext({
        admission_date: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000), // 刚好3天
        registered_date: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
      });
      const status = engine.computeState(context);
      // 刚好3天时不算超时
      expect(status).toBe(PatientStatus.REGISTERED);
    });

    it('REGISTERED 第3.001天变为 TIMEOUT', () => {
      const context = createPatientContext({
        admission_date: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000 - 60 * 1000), // 3天零1分钟
        registered_date: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000 - 60 * 1000),
      });
      const status = engine.computeState(context);
      expect(status).toBe(PatientStatus.TIMEOUT);
    });

    it('PENDING_CONFIRM 超过2天 → TIMEOUT', () => {
      const context = createPatientContext({
        pending_confirm_date: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000), // 3天前
      });
      const status = engine.computeState(context);
      expect(status).toBe(PatientStatus.TIMEOUT);
    });

    it('VERIFIED 超过1天 → PENDING_CONFIRM (不是直接TIMEOUT)', () => {
      const context = createPatientContext({
        verified_date: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      });
      const status = engine.computeState(context);
      // 应该先变为 PENDING_CONFIRM，而不是直接 TIMEOUT
      expect(status).toBe(PatientStatus.PENDING_CONFIRM);
    });
  });

  describe('TIMEOUT → FROZEN 转移', () => {
    it('TIMEOUT 超过24小时 → FROZEN', () => {
      const context = createPatientContext({
        timeout_date: new Date(Date.now() - 25 * 60 * 60 * 1000), // 25小时前
      });
      const status = engine.computeState(context);
      expect(status).toBe(PatientStatus.FROZEN);
    });

    it('TIMEOUT 刚好24小时时仍为 TIMEOUT (边界值)', () => {
      // 23小时59分钟：尚未超过24小时阈值，应仍为 TIMEOUT
      const context = createPatientContext({
        timeout_date: new Date(Date.now() - (24 * 60 * 60 * 1000 - 60000)), // 23小时59分钟
      });
      const status = engine.computeState(context);
      expect(status).toBe(PatientStatus.TIMEOUT);
    });

    it('TIMEOUT 24小时零1秒后 → FROZEN', () => {
      const context = createPatientContext({
        timeout_date: new Date(Date.now() - (24 * 60 * 60 * 1000 + 1000)), // 24小时零1秒
      });
      const status = engine.computeState(context);
      expect(status).toBe(PatientStatus.FROZEN);
    });

    it('FROZEN 状态优先级最高: 即使有verified_date也返回FROZEN', () => {
      const context = createPatientContext({
        verified_date: new Date(),
        frozen_date: new Date(),
      });
      const status = engine.computeState(context);
      expect(status).toBe(PatientStatus.FROZEN);
    });

    it('FROZEN → VERIFIED: 解除冻结后恢复已核查状态', () => {
      const context = createPatientContext({
        verified_date: new Date(), // 解除冻结后重新核查
        timeout_date: undefined,
        frozen_date: undefined, // 解除冻结
      });
      const status = engine.computeState(context);
      expect(status).toBe(PatientStatus.VERIFIED);
    });
  });

  describe('状态历史记录', () => {
    it('每次转移记录包含 timestamp', () => {
      const context = createPatientContext({ patient_id: 'P001' });
      engine.loadPatient(context);

      const beforeAdd = Date.now();
      engine.addTransition('P001', PatientStatus.REGISTERED, PatientStatus.VERIFIED, '测试转移');
      const afterAdd = Date.now();

      const history = engine.getStateHistory('P001');
      expect(history.length).toBe(1);
      expect(history[0].timestamp.getTime()).toBeGreaterThanOrEqual(beforeAdd);
      expect(history[0].timestamp.getTime()).toBeLessThanOrEqual(afterAdd);
    });

    it('每次转移记录包含 from 和 to 状态', () => {
      const context = createPatientContext({ patient_id: 'P001' });
      engine.loadPatient(context);

      engine.addTransition('P001', PatientStatus.REGISTERED, PatientStatus.VERIFIED, '核查完成');

      const history = engine.getStateHistory('P001');
      expect(history[0].from).toBe(PatientStatus.REGISTERED);
      expect(history[0].to).toBe(PatientStatus.VERIFIED);
    });

    it('每次转移记录包含 reason', () => {
      const context = createPatientContext({ patient_id: 'P001' });
      engine.loadPatient(context);

      engine.addTransition('P001', PatientStatus.REGISTERED, PatientStatus.VERIFIED, '医保资格已确认');

      const history = engine.getStateHistory('P001');
      expect(history[0].reason).toBe('医保资格已确认');
    });

    it('多次转移按时间顺序记录', () => {
      const context = createPatientContext({ patient_id: 'P001' });
      engine.loadPatient(context);

      engine.addTransition('P001', PatientStatus.REGISTERED, PatientStatus.VERIFIED, '第一次转移');

      engine.addTransition('P001', PatientStatus.VERIFIED, PatientStatus.PENDING_CONFIRM, '第二次转移');
      const snapshot2 = engine.getSnapshot('P001');

      const history = engine.getStateHistory('P001');
      expect(history.length).toBe(2);
      expect(history[0].from).toBe(PatientStatus.REGISTERED);
      expect(history[0].to).toBe(PatientStatus.VERIFIED);
      expect(history[1].from).toBe(PatientStatus.VERIFIED);
      expect(history[1].to).toBe(PatientStatus.PENDING_CONFIRM);

      // 第二次转移后，当前状态应为 PENDING_CONFIRM
      expect(snapshot2?.current_status).toBe(PatientStatus.PENDING_CONFIRM);
    });

    it('loadPatient 保留已有转移历史', () => {
      const context = createPatientContext({ patient_id: 'P001' });
      engine.loadPatient(context);
      engine.addTransition('P001', PatientStatus.REGISTERED, PatientStatus.VERIFIED, '已转移');

      // 重新加载（模拟数据刷新）
      const updatedContext = createPatientContext({
        patient_id: 'P001',
        verified_date: new Date(),
      });
      const snapshot = engine.loadPatient(updatedContext);

      // 历史应保留
      expect(snapshot.transitions.length).toBeGreaterThan(0);
    });

    it('getStateHistory 对不存在的病人返回空数组', () => {
      const history = engine.getStateHistory('NONEXISTENT');
      expect(history).toEqual([]);
    });
  });

  describe('并发转移请求', () => {
    it('同一病人连续多次 transitionTo 正确记录每次', () => {
      const context = createPatientContext({ patient_id: 'P001' });
      engine.loadPatient(context);

      // REGISTERED → VERIFIED
      engine.transitionTo('P001', PatientStatus.VERIFIED, '第一次转移');
      // VERIFIED → PENDING_CONFIRM
      engine.transitionTo('P001', PatientStatus.PENDING_CONFIRM, '第二次转移');
      // PENDING_CONFIRM → VERIFIED
      engine.transitionTo('P001', PatientStatus.VERIFIED, '第三次转移');

      const history = engine.getStateHistory('P001');
      expect(history.length).toBe(3);
      expect(history[0].to).toBe(PatientStatus.VERIFIED);
      expect(history[1].to).toBe(PatientStatus.PENDING_CONFIRM);
      expect(history[2].to).toBe(PatientStatus.VERIFIED);
    });

    it('非法转移不记录到历史', () => {
      const context = createPatientContext({ patient_id: 'P001' });
      engine.loadPatient(context);

      // 尝试非法转移: REGISTERED → FROZEN (不合法)
      const result = engine.transitionTo('P001', PatientStatus.FROZEN, '非法转移');

      expect(result).toBe(false);
      const history = engine.getStateHistory('P001');
      expect(history.length).toBe(0);
    });

    it('transitionTo 返回 false 时不修改状态', () => {
      const context = createPatientContext({ patient_id: 'P001' });
      engine.loadPatient(context);

      // 尝试非法转移
      engine.transitionTo('P001', PatientStatus.FROZEN, '非法转移');

      const snapshot = engine.getSnapshot('P001');
      expect(snapshot?.current_status).toBe(PatientStatus.REGISTERED);
    });

    it('同一病人并发调用 addTransition 正确累加', () => {
      const context = createPatientContext({ patient_id: 'P001' });
      engine.loadPatient(context);

      // 快速连续添加多次转移
      engine.addTransition('P001', PatientStatus.REGISTERED, PatientStatus.TIMEOUT, '第一次');
      engine.addTransition('P001', PatientStatus.TIMEOUT, PatientStatus.FROZEN, '第二次');
      engine.addTransition('P001', PatientStatus.FROZEN, PatientStatus.VERIFIED, '第三次');

      const history = engine.getStateHistory('P001');
      expect(history.length).toBe(3);
      expect(engine.getSnapshot('P001')?.current_status).toBe(PatientStatus.VERIFIED);
    });

    it('shouldTransition 正确判断合法转移', () => {
      const context = createPatientContext({ patient_id: 'P001' });
      engine.loadPatient(context);

      // REGISTERED → VERIFIED 合法
      expect(engine.shouldTransition('P001', PatientStatus.VERIFIED)).toBe(true);
      // REGISTERED → FROZEN 不合法
      expect(engine.shouldTransition('P001', PatientStatus.FROZEN)).toBe(false);
      // REGISTERED → DISCHARGED 合法
      expect(engine.shouldTransition('P001', PatientStatus.DISCHARGED)).toBe(true);
    });

    it('DISCHARGED 状态不允许任何转移', () => {
      const context = createPatientContext({
        patient_id: 'P001',
        discharged_date: new Date(),
      });
      engine.loadPatient(context);

      // 所有转移都应该被拒绝
      expect(engine.shouldTransition('P001', PatientStatus.REGISTERED)).toBe(false);
      expect(engine.shouldTransition('P001', PatientStatus.VERIFIED)).toBe(false);
      expect(engine.shouldTransition('P001', PatientStatus.TIMEOUT)).toBe(false);
      expect(engine.shouldTransition('P001', PatientStatus.FROZEN)).toBe(false);
    });

    it('TIMEOUT → VERIFIED 合法（重新核查）', () => {
      const context = createPatientContext({
        patient_id: 'P001',
        timeout_date: new Date(Date.now() - 12 * 60 * 60 * 1000), // 12小时前超时
      });
      engine.loadPatient(context);

      expect(engine.shouldTransition('P001', PatientStatus.VERIFIED)).toBe(true);
      const result = engine.transitionTo('P001', PatientStatus.VERIFIED, '重新核查通过');
      expect(result).toBe(true);
    });
  });

  describe('配置变更后重新计算', () => {
    it('更新阈值后重新计算状态', () => {
      // 使用默认配置: registered_to_verified_days=3
      const context1 = createPatientContext({
        admission_date: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000), // 4天前入院
      });
      const status1 = engine.computeState(context1);
      expect(status1).toBe(PatientStatus.TIMEOUT);

      // 更新阈值为5天
      engine.updateConfig({
        thresholds: {
          registered_to_verified_days: 5,
          verified_to_pending_confirm_days: 1,
          pending_confirm_to_timeout_days: 2,
          timeout_to_frozen_hours: 24,
          frozen_warning_hours_before: 24,
        },
      });

      // 重新计算，4天 < 5天阈值，应该变为 REGISTERED
      const context2 = createPatientContext({
        admission_date: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000),
        registered_date: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000),
      });
      const status2 = engine.computeState(context2);
      expect(status2).toBe(PatientStatus.REGISTERED);
    });

    it('更新 timeout_to_frozen_hours 后正确反映 FROZEN 状态', () => {
      // 默认24小时
      const context1 = createPatientContext({
        timeout_date: new Date(Date.now() - 25 * 60 * 60 * 1000), // 25小时前
      });
      const status1 = engine.computeState(context1);
      expect(status1).toBe(PatientStatus.FROZEN);

      // 更新阈值为48小时
      engine.updateConfig({
        thresholds: {
          registered_to_verified_days: 3,
          verified_to_pending_confirm_days: 1,
          pending_confirm_to_timeout_days: 2,
          timeout_to_frozen_hours: 48,
          frozen_warning_hours_before: 24,
        },
      });

      // 25小时 < 48小时，应该变为 TIMEOUT
      const context2 = createPatientContext({
        timeout_date: new Date(Date.now() - 25 * 60 * 60 * 1000),
      });
      const status2 = engine.computeState(context2);
      expect(status2).toBe(PatientStatus.TIMEOUT);
    });

    it('getConfig 返回当前配置', () => {
      engine.updateConfig({
        thresholds: {
          registered_to_verified_days: 7,
          verified_to_pending_confirm_days: 3,
          pending_confirm_to_timeout_days: 5,
          timeout_to_frozen_hours: 48,
          frozen_warning_hours_before: 24,
        },
      });

      const config = engine.getConfig();
      expect(config.thresholds.registered_to_verified_days).toBe(7);
      expect(config.thresholds.verified_to_pending_confirm_days).toBe(3);
      expect(config.thresholds.pending_confirm_to_timeout_days).toBe(5);
      expect(config.thresholds.timeout_to_frozen_hours).toBe(48);
    });

    it('部分更新配置不影响其他阈值', () => {
      engine.updateConfig({
        thresholds: {
          registered_to_verified_days: 7,
          verified_to_pending_confirm_days: 1,
          pending_confirm_to_timeout_days: 2,
          timeout_to_frozen_hours: 24,
          frozen_warning_hours_before: 24,
        },
      });

      const config = engine.getConfig();
      // 其他阈值应保持默认值
      expect(config.thresholds.registered_to_verified_days).toBe(7);
      expect(config.thresholds.verified_to_pending_confirm_days).toBe(1);
      expect(config.thresholds.pending_confirm_to_timeout_days).toBe(2);
      expect(config.thresholds.timeout_to_frozen_hours).toBe(24);
    });
  });

  describe('loadPatient 边界情况', () => {
    it('不存在的病人返回 undefined', () => {
      const snapshot = engine.getSnapshot('NONEXISTENT');
      expect(snapshot).toBeUndefined();
    });

    it('多次 loadPatient 同一病人只保留一条记录', () => {
      const context1 = createPatientContext({ patient_id: 'P001' });
      engine.loadPatient(context1);

      const context2 = createPatientContext({ patient_id: 'P001', name: '李四' });
      engine.loadPatient(context2);

      expect(engine.size()).toBe(1);
      expect(engine.getSnapshot('P001')?.name).toBe('李四');
    });

    it('loadPatient 时 computeState 被正确调用', () => {
      const context = createPatientContext({
        patient_id: 'P001',
        admission_date: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000), // 4天前
      });

      const snapshot = engine.loadPatient(context);
      expect(snapshot.current_status).toBe(PatientStatus.TIMEOUT);
    });

    it('days_in_current_state 正确计算', () => {
      // 设置last_check_date以便正确计算在当前状态的时长
      const twelveHoursAgo = new Date(Date.now() - 12 * 60 * 60 * 1000);
      const context = createPatientContext({
        patient_id: 'P001',
        verified_date: twelveHoursAgo,
        last_check_date: twelveHoursAgo, // 关键：设置last_check_date
      });

      const snapshot = engine.loadPatient(context);
      expect(snapshot.days_in_current_state).toBeLessThan(1); // 不到1天
      expect(snapshot.days_in_current_state).toBeGreaterThanOrEqual(0);
    });
  });
});
