/**
 * CLI Main Entry
 * 医保资格状态机 - CLI 入口
 */

import { program } from 'commander';
import { join } from 'path';
import * as yaml from 'js-yaml';
import * as fs from 'fs';
import { writeFileSync } from 'fs';
import { StateStore } from './stateStore.js';
import { loadAllData } from './dataLoader.js';
import {
  formatPatientTable,
  formatPatientDetail,
  formatAlertTable,
  formatStats,
  formatJSON,
} from './tableFormatter.js';
import { PatientStatus, PatientSnapshot } from '../engine/types.js';
import { AlertLevel } from '../alerting/types.js';
import { getLogger } from '../utils/logger.js';

const logger = getLogger();

// 版本信息
const version = '1.0.0';

// 默认配置路径 - 在 CommonJS 中 __dirname 是全局可用的
const DEFAULT_CONFIG_PATH = join(__dirname, '..', '..', 'config.yaml');
const DEFAULT_DATA_DIR = join(__dirname, '..', '..', 'data');

// CLI State
let stateStore: StateStore | null = null;
let currentDataDir: string | null = null;
let dryRunMode = false;
let globalOptions: { json?: boolean; dataDir?: string; config?: string; dryRun?: boolean } = {};

/**
 * Initialize state store and load data
 */
async function initStateStore(dataDir?: string): Promise<StateStore> {
  const effectiveDataDir = dataDir || DEFAULT_DATA_DIR;

  // In dry-run mode, always create a fresh state store
  if (dryRunMode) {
    stateStore = StateStore.createFresh();
    currentDataDir = null; // Force reload
  } else if (!stateStore) {
    stateStore = StateStore.getInstance();
  }

  // Reload if data dir changed or data not yet loaded
  if (currentDataDir !== effectiveDataDir) {
    const { contexts } = loadAllData(effectiveDataDir);

    // Load patients into FSM engine and get computed snapshots
    const engine = stateStore.getFSMEngine();
    const snapshots: PatientSnapshot[] = [];
    for (const ctx of contexts) {
      const snapshot = engine.loadPatient(ctx);
      snapshots.push(snapshot);
    }

    // Load computed snapshots into state store
    stateStore.loadSnapshots(snapshots);

    // Evaluate all alerts
    stateStore.evaluateAllAlerts();
    currentDataDir = effectiveDataDir;

    if (dryRunMode) {
      if (!globalOptions.json) console.log(`[Dry-Run] 已加载 ${contexts.length} 条病人记录（无持久化）`);
    } else {
      if (!globalOptions.json) console.log(`[数据] 已加载 ${contexts.length} 条病人记录`);
    }
  }

  return stateStore;
}

/**
 * Load configuration
 */
function loadConfig(configPath?: string): Record<string, unknown> {
  const path = configPath || DEFAULT_CONFIG_PATH;
  try {
    if (fs.existsSync(path)) {
      const fileContents = fs.readFileSync(path, 'utf8');
      return yaml.load(fileContents) as Record<string, unknown>;
    }
  } catch (error) {
    logger.warn('Config file load failed', { path, error: error instanceof Error ? error.message : String(error) });
  }
  return {};
}

/**
 * Validate status value
 */
function isValidStatus(status: string): boolean {
  return Object.values(PatientStatus).includes(status as PatientStatus);
}

/**
 * Validate alert level value
 */
function isValidAlertLevel(level: string): boolean {
  const levels = ['1', '2', '3', 'INFO', 'WARNING', 'CRITICAL'];
  return levels.includes(level.toUpperCase());
}

// 主程序
async function main() {
  program
    .name('insurance-eligibility-fsm')
    .description('医保资格状态机实时追踪系统 - 将医保资格核查规则建模为有限状态机')
    .version(version);

  // 全局选项
  program
    .option('-c, --config <path>', '配置文件路径')
    .option('-d, --data-dir <path>', '数据目录路径')
    .option('--json', 'JSON 输出格式')
    .option('--dry-run', 'Dry-run 模式：读取数据但不持久化状态')
    .hook('preAction', async (thisCommand) => {
      globalOptions = thisCommand.opts();
      dryRunMode = globalOptions.dryRun || false;
      const dataDir = globalOptions.dataDir || DEFAULT_DATA_DIR;
      await initStateStore(dataDir);
    });

  // status 命令 - 查询单个病人状态
  program
    .command('status <patient_id>')
    .description('查询单个病人当前状态和状态历史')
    .action(async (patientId: string) => {
      try {
        const store = await initStateStore();
        const patient = store.getPatient(patientId);

        if (!patient) {
          if (globalOptions.json) {
            console.log(formatJSON({ error: '病人不存在', patient_id: patientId }));
          } else {
            console.log(`[错误] 病人不存在: ${patientId}`);
          }
          return;
        }

        if (globalOptions.json) {
          console.log(
            formatJSON({
              patient_id: patient.patient_id,
              name: patient.name,
              department: patient.department,
              current_status: patient.current_status,
              days_in_current_state: patient.days_in_current_state,
              state_entered_at: patient.state_entered_at.toISOString(),
              transitions: patient.transitions.map((t) => ({
                from: t.from,
                to: t.to,
                timestamp: t.timestamp.toISOString(),
                reason: t.reason,
              })),
            })
          );
        } else {
          console.log(`\n[病人状态] ${patientId}`);
          console.log(formatPatientDetail(patient));
        }
      } catch (error) {
        console.error('[错误]', error instanceof Error ? error.message : error);
        process.exit(1);
      }
    });

  // list 命令 - 列出病人列表
  program
    .command('list')
    .description('列出所有病人或按状态过滤')
    .option('-s, --status <status>', '按状态过滤 (REGISTERED|VERIFIED|PENDING_CONFIRM|TIMEOUT|FROZEN|DISCHARGED)')
    .option('-d, --department <dept>', '按科室过滤')
    .action(async (opts: { status?: string; department?: string }) => {
      try {
        const store = await initStateStore();
        let patients = store.getAllPatients();

        // Apply filters
        if (opts.status) {
          const statusUpper = opts.status.toUpperCase();
          if (!isValidStatus(statusUpper)) {
            console.log(`[错误] 无效状态: ${opts.status}`);
            console.log(`有效状态: ${Object.values(PatientStatus).join(' | ')}`);
            return;
          }
          patients = patients.filter((p) => p.current_status === statusUpper);
        }

        if (opts.department) {
          patients = patients.filter(
            (p) => p.department.toLowerCase().includes(opts.department!.toLowerCase())
          );
        }

        if (globalOptions.json) {
          console.log(
            formatJSON(
              patients.map((p) => ({
                patient_id: p.patient_id,
                name: p.name,
                department: p.department,
                current_status: p.current_status,
                days_in_current_state: p.days_in_current_state,
              }))
            )
          );
        } else {
          console.log(`\n[病人列表] 共 ${patients.length} 条记录`);
          if (opts.status) console.log(`  状态过滤: ${opts.status}`);
          if (opts.department) console.log(`  科室过滤: ${opts.department}`);
          console.log('');
          console.log(formatPatientTable(patients));
        }
      } catch (error) {
        console.error('[错误]', error instanceof Error ? error.message : error);
        process.exit(1);
      }
    });

  // alert 命令 - 显示告警
  program
    .command('alert')
    .description('显示所有活跃告警')
    .option('-l, --level <level>', '按级别过滤 (INFO=1|WARNING=2|CRITICAL=3)')
    .option('--acknowledged', '显示已确认的告警')
    .action(async (opts: { level?: string; acknowledged?: boolean }) => {
      try {
        const store = await initStateStore();
        let alerts = opts.acknowledged ? store.getAllAlerts() : store.getUnacknowledgedAlerts();

        // Apply level filter
        if (opts.level) {
          const levelUpper = opts.level.toUpperCase();
          if (!isValidAlertLevel(levelUpper)) {
            console.log(`[错误] 无效告警级别: ${opts.level}`);
            console.log(`有效级别: INFO(1) | WARNING(2) | CRITICAL(3)`);
            return;
          }

          const levelMap: Record<string, number> = {
            '1': AlertLevel.INFO,
            'INFO': AlertLevel.INFO,
            '2': AlertLevel.WARNING,
            'WARNING': AlertLevel.WARNING,
            '3': AlertLevel.CRITICAL,
            'CRITICAL': AlertLevel.CRITICAL,
          };
          const levelNum = levelMap[levelUpper];
          alerts = alerts.filter((a) => a.level === levelNum);
        }

        if (globalOptions.json) {
          console.log(
            formatJSON(
              alerts.map((a) => ({
                id: a.id,
                patient_id: a.patient_id,
                patient_name: a.patient_name,
                department: a.department,
                level: a.level,
                level_name: AlertLevel[a.level],
                message: a.message,
                timestamp: a.timestamp.toISOString(),
                acknowledged: a.acknowledged,
              }))
            )
          );
        } else {
          console.log(`\n[告警列表] 共 ${alerts.length} 条活跃告警`);
          if (opts.level) console.log(`  级别过滤: ${opts.level}`);
          console.log('');
          console.log(formatAlertTable(alerts));
        }
      } catch (error) {
        console.error('[错误]', error instanceof Error ? error.message : error);
        process.exit(1);
      }
    });

  // stats 命令 - 显示统计摘要
  program
    .command('stats')
    .description('显示统计摘要')
    .action(async () => {
      try {
        const store = await initStateStore();
        const stats = store.getStats();

        if (globalOptions.json) {
          console.log(formatJSON(stats));
        } else {
          console.log(formatStats(stats));
        }
      } catch (error) {
        console.error('[错误]', error instanceof Error ? error.message : error);
        process.exit(1);
      }
    });

  // config 命令 - 配置管理
  const configCmd = program.command('config').description('配置管理');
  configCmd
    .command('show')
    .description('显示当前配置')
    .action(() => {
      const config = loadConfig();

      if (globalOptions.json) {
        console.log(formatJSON(config));
      } else {
        console.log('\n[当前配置]');
        console.log(yaml.dump(config));
      }
    });

  configCmd
    .command('get <key>')
    .description('获取配置项值')
    .action((key: string) => {
      const config = loadConfig();
      const keys = key.split('.');
      let value: unknown = config;

      for (const k of keys) {
        if (value && typeof value === 'object' && k in value) {
          value = (value as Record<string, unknown>)[k];
        } else {
          value = undefined;
          break;
        }
      }

      if (value === undefined) {
        if (globalOptions.json) {
          console.log(formatJSON({ error: '配置项不存在', key }));
        } else {
          console.log(`[错误] 配置项不存在: ${key}`);
        }
        return;
      }

      if (globalOptions.json) {
        console.log(formatJSON({ key, value }));
      } else {
        console.log(`\n[配置项] ${key}`);
        console.log(yaml.dump(value));
      }
    });

  configCmd
    .command('set <key> <value>')
    .description('设置配置项值（仅修改运行时配置，不持久化）')
    .action((key: string, value: string) => {
      // Note: This modifies the in-memory config only for this session
      // To persist, user should directly edit config.yaml
      const config = loadConfig();
      const keys = key.split('.');
      let current: Record<string, unknown> = config;

      for (let i = 0; i < keys.length - 1; i++) {
        const k = keys[i];
        if (!(k in current) || typeof current[k] !== 'object') {
          current[k] = {};
        }
        current = current[k] as Record<string, unknown>;
      }

      const lastKey = keys[keys.length - 1];
      // Try to parse value as number or boolean
      let parsedValue: unknown = value;
      if (value === 'true') parsedValue = true;
      else if (value === 'false') parsedValue = false;
      else if (!isNaN(Number(value)) && value !== '') parsedValue = Number(value);

      current[lastKey] = parsedValue;

      if (globalOptions.json) {
        console.log(formatJSON({ key, value: parsedValue, message: '运行时配置已更新（重启后失效）' }));
      } else {
        console.log(`\n[配置项] ${key} 已设置为: ${parsedValue}`);
        console.log('[提示] 此修改仅影响当前会话，要持久化请直接编辑 config.yaml');
      }
    });

  // export 命令 - 导出告警报告
  program
    .command('export')
    .description('导出告警报告')
    .requiredOption('-o, --output <path>', '输出文件路径')
    .option('-f, --format <format>', '输出格式 (json|csv)', 'json')
    .option('--alerts', '导出告警报告')
    .option('--patients', '导出病人数据')
    .option('--stats', '导出统计摘要')
    .action(async (opts: { output: string; format: string; alerts?: boolean; patients?: boolean; stats?: boolean }) => {
      try {
        const store = await initStateStore();

        // Default to alerts if no specific option is selected
        const exportAlerts = opts.alerts || (!opts.patients && !opts.stats);
        const exportPatients = opts.patients;
        const exportStats = opts.stats;

        let outputData: Record<string, unknown> = {};

        if (exportAlerts) {
          const alerts = store.getUnacknowledgedAlerts();
          outputData.alerts = alerts.map((a) => ({
            id: a.id,
            patient_id: a.patient_id,
            patient_name: a.patient_name,
            department: a.department,
            level: a.level,
            level_name: AlertLevel[a.level],
            message: a.message,
            timestamp: a.timestamp.toISOString(),
            acknowledged: a.acknowledged,
          }));
        }

        if (exportPatients) {
          const patients = store.getAllPatients();
          outputData.patients = patients.map((p) => ({
            patient_id: p.patient_id,
            name: p.name,
            department: p.department,
            current_status: p.current_status,
            days_in_current_state: p.days_in_current_state,
            state_entered_at: p.state_entered_at.toISOString(),
          }));
        }

        if (exportStats) {
          outputData.stats = store.getStats();
        }

        const format = opts.format.toLowerCase();
        let fileContent: string;

        if (format === 'csv') {
          // CSV export only works for single type exports
          if (exportAlerts && !exportPatients && !exportStats) {
            const alerts = outputData.alerts as Array<Record<string, unknown>>;
            const headers = ['id', 'patient_id', 'patient_name', 'department', 'level', 'level_name', 'message', 'timestamp', 'acknowledged'];
            const csvLines = [headers.join(',')];
            for (const a of alerts) {
              csvLines.push(headers.map((h) => {
                const val = a[h];
                const str = String(val ?? '');
                return str.includes(',') ? `"${str}"` : str;
              }).join(','));
            }
            fileContent = csvLines.join('\n');
          } else if (exportPatients && !exportAlerts && !exportStats) {
            const patients = outputData.patients as Array<Record<string, unknown>>;
            const headers = ['patient_id', 'name', 'department', 'current_status', 'days_in_current_state', 'state_entered_at'];
            const csvLines = [headers.join(',')];
            for (const p of patients) {
              csvLines.push(headers.map((h) => {
                const val = p[h];
                const str = String(val ?? '');
                return str.includes(',') ? `"${str}"` : str;
              }).join(','));
            }
            fileContent = csvLines.join('\n');
          } else {
            // For mixed exports, fall back to JSON
            fileContent = JSON.stringify(outputData, null, 2);
          }
        } else {
          fileContent = JSON.stringify(outputData, null, 2);
        }

        writeFileSync(opts.output, fileContent, 'utf-8');

        if (globalOptions.json) {
          console.log(formatJSON({ success: true, path: opts.output, records: Array.isArray(outputData.alerts) ? outputData.alerts.length : Array.isArray(outputData.patients) ? outputData.patients.length : 1 }));
        } else {
          console.log(`\n[导出成功] ${opts.output}`);
          if (outputData.alerts) console.log(`  告警记录: ${(outputData.alerts as unknown[]).length} 条`);
          if (outputData.patients) console.log(`  病人记录: ${(outputData.patients as unknown[]).length} 条`);
          if (outputData.stats) console.log(`  统计摘要: 已导出`);
        }
      } catch (error) {
        console.error('[错误]', error instanceof Error ? error.message : error);
        process.exit(1);
      }
    });

  // rules 命令 - 列出告警规则
  program
    .command('rules')
    .description('列出所有告警规则')
    .action(async () => {
      try {
        const store = await initStateStore();
        const rules = store.getAlertingEngine().getRules();

        if (globalOptions.json) {
          console.log(
            formatJSON(
              rules.map((r) => ({
                id: r.id,
                type: r.type,
                name: r.name,
                description: r.description,
                level: r.level,
                level_name: AlertLevel[r.level],
                enabled: r.enabled,
                params: r.params,
              }))
            )
          );
        } else {
          console.log('\n[告警规则]');
          console.log(`共 ${rules.length} 条规则\n`);
          for (const r of rules) {
            const status = r.enabled ? '\x1b[32m启用\x1b[0m' : '\x1b[31m禁用\x1b[0m';
            const level = r.level === AlertLevel.CRITICAL ? '\x1b[31mCRITICAL\x1b[0m' :
                          r.level === AlertLevel.WARNING ? '\x1b[33mWARNING\x1b[0m' : '\x1b[34mINFO\x1b[0m';
            console.log(`  ${r.id}`);
            console.log(`    名称: ${r.name}`);
            console.log(`    描述: ${r.description}`);
            console.log(`    级别: ${level}`);
            console.log(`    状态: ${status}`);
            console.log('');
          }
        }
      } catch (error) {
        console.error('[错误]', error instanceof Error ? error.message : error);
        process.exit(1);
      }
    });

  // 解析命令行参数
  await program.parseAsync(process.argv);

  // 如果没有提供任何命令，显示帮助
  if (process.argv.length === 2) {
    program.help();
  }
}

// 导出供测试使用
export { main, initStateStore };

// 运行主程序
main().catch((error) => {
  logger.error('CLI execution failed', { error: error instanceof Error ? error.message : String(error) });
  process.exit(1);
});
