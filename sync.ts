/**
 * Sync Script - 定时同步 HIS 和医保平台数据到 FSM 引擎
 * Sync Script - Periodically sync HIS and insurance platform data to FSM engine
 */

import * as path from 'path';
import { IntegrationBridge, createIntegrationBridge } from './src/adapters/IntegrationBridge.js';
import { FSMEngine } from './src/engine/FSMEngine.js';
import { AlertingEngine } from './src/alerting/AlertingEngine.js';
import { PatientSnapshot, DEFAULT_CONFIG } from './src/engine/types.js';
import { Alert } from './src/alerting/types.js';
import { getDefaultRules } from './src/alerting/rules.js';

// State storage for sync
class SyncState {
  private patients: Map<string, PatientSnapshot> = new Map();
  private alerts: Map<string, Alert> = new Map();
  private lastSyncTime: Date | null = null;
  private syncInterval: NodeJS.Timeout | null = null;

  addPatient(snapshot: PatientSnapshot): void {
    this.patients.set(snapshot.patient_id, snapshot);
  }

  getPatient(patientId: string): PatientSnapshot | undefined {
    return this.patients.get(patientId);
  }

  getAllPatients(): PatientSnapshot[] {
    return Array.from(this.patients.values());
  }

  addAlert(alert: Alert): void {
    this.alerts.set(alert.id, alert);
  }

  getAllAlerts(): Alert[] {
    return Array.from(this.alerts.values());
  }

  getUnacknowledgedAlerts(): Alert[] {
    return Array.from(this.alerts.values()).filter((a) => !a.acknowledged);
  }

  setLastSyncTime(time: Date): void {
    this.lastSyncTime = time;
  }

  getLastSyncTime(): Date | null {
    return this.lastSyncTime;
  }

  startSyncInterval(intervalMs: number, callback: () => void): void {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
    }
    this.syncInterval = setInterval(callback, intervalMs);
  }

  stopSyncInterval(): void {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
  }

  clear(): void {
    this.patients.clear();
    this.alerts.clear();
    this.lastSyncTime = null;
  }
}

// Global state
const syncState = new SyncState();

/**
 * 执行单次同步
 */
async function performSync(bridge: IntegrationBridge, fsmEngine: FSMEngine, alertingEngine: AlertingEngine): Promise<{
  patientCount: number;
  alertCount: number;
}> {
  console.log(`[${new Date().toISOString()}] Starting sync...`);

  try {
    // Get all patient contexts from Python adapter
    const contexts = await bridge.getAllPatientContexts();
    console.log(`[${new Date().toISOString()}] Loaded ${contexts.length} patients from adapters`);

    // Load patients into FSM engine and state store
    let loadedCount = 0;
    for (const context of contexts) {
      const snapshot = fsmEngine.loadPatient(context);
      syncState.addPatient(snapshot);
      loadedCount++;
    }

    console.log(`[${new Date().toISOString()}] Loaded ${loadedCount} patients into FSM engine`);

    // Evaluate alerts
    const allSnapshots = syncState.getAllPatients();
    const newAlerts = alertingEngine.evaluateAll(allSnapshots);

    for (const alert of newAlerts) {
      syncState.addAlert(alert);
    }

    console.log(`[${new Date().toISOString()}] Generated ${newAlerts.length} alerts`);

    // Update last sync time
    syncState.setLastSyncTime(new Date());

    return {
      patientCount: loadedCount,
      alertCount: newAlerts.length,
    };
  } catch (error) {
    console.error(`[${new Date().toISOString()}] Sync error:`, error);
    throw error;
  }
}

/**
 * 打印状态摘要
 */
function printSummary(): void {
  const patients = syncState.getAllPatients();
  const alerts = syncState.getAllAlerts();
  const unackAlerts = syncState.getUnacknowledgedAlerts();
  const lastSync = syncState.getLastSyncTime();

  console.log('\n=== Current State ===');
  console.log(`Patients: ${patients.length}`);
  console.log(`Total Alerts: ${alerts.length}`);
  console.log(`Unacknowledged Alerts: ${unackAlerts.length}`);
  console.log(`Last Sync: ${lastSync ? lastSync.toISOString() : 'Never'}`);

  // Count by status
  const statusCounts: Record<string, number> = {};
  for (const patient of patients) {
    const status = patient.current_status;
    statusCounts[status] = (statusCounts[status] || 0) + 1;
  }
  console.log('\nBy Status:');
  for (const [status, count] of Object.entries(statusCounts)) {
    console.log(`  ${status}: ${count}`);
  }

  // Count alerts by level
  const alertLevels: Record<string, number> = {};
  for (const alert of unackAlerts) {
    const level = alert.level;
    alertLevels[level] = (alertLevels[level] || 0) + 1;
  }
  console.log('\nUnacknowledged Alerts by Level:');
  for (const [level, count] of Object.entries(alertLevels)) {
    console.log(`  ${level}: ${count}`);
  }
}

/**
 * 显示帮助信息
 */
function showHelp(): void {
  console.log(`
Usage: ts-node sync.ts [options]

Options:
  --once           Run sync once and exit (default: false)
  --interval <ms>   Sync interval in milliseconds (default: 60000)
  --dry-run        Run without starting interval (for testing)
  --summary        Print current state summary
  --help           Show this help message

Examples:
  ts-node sync.ts --once              # Run single sync
  ts-node sync.ts --interval 30000    # Sync every 30 seconds
  ts-node sync.ts --summary           # Print current state
  `);
}

/**
 * 主函数
 */
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const options: {
    once: boolean;
    interval: number;
    dryRun: boolean;
    summary: boolean;
    help: boolean;
  } = {
    once: false,
    interval: 60000,
    dryRun: false,
    summary: false,
    help: false,
  };

  // Parse arguments
  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--once':
        options.once = true;
        break;
      case '--interval':
        options.interval = parseInt(args[++i], 10);
        if (isNaN(options.interval)) {
          console.error('Error: --interval requires a number');
          process.exit(1);
        }
        break;
      case '--dry-run':
        options.dryRun = true;
        break;
      case '--summary':
        options.summary = true;
        break;
      case '--help':
        options.help = true;
        break;
      default:
        console.error(`Unknown option: ${args[i]}`);
        showHelp();
        process.exit(1);
    }
  }

  if (options.help) {
    showHelp();
    process.exit(0);
  }

  // Get data directory from environment or use default
  const dataDir = process.env.DATA_DIR || path.join(process.cwd(), 'data');

  // Create bridge with config
  const bridge = createIntegrationBridge({
    dataDir,
    pythonPath: process.env.PYTHON_PATH || 'python',
    timeoutMs: parseInt(process.env.SYNC_TIMEOUT_MS || '30000', 10),
  });

  // Check Python environment
  console.log('Checking Python environment...');
  const pythonStatus = await bridge.checkPythonEnvironment();
  if (!pythonStatus.available) {
    console.error(`Error: Python not available - ${pythonStatus.error}`);
    console.error('Please ensure Python is installed and in PATH.');
    process.exit(1);
  }
  console.log(`Python version: ${pythonStatus.version}`);

  // Create FSM engine and alerting engine
  const fsmEngine = new FSMEngine(DEFAULT_CONFIG);
  const alertingEngine = new AlertingEngine({
    rules: getDefaultRules(DEFAULT_CONFIG.thresholds)
  });

  // Show summary only
  if (options.summary) {
    await performSync(bridge, fsmEngine, alertingEngine);
    printSummary();
    return;
  }

  // Dry run - single sync and exit
  if (options.dryRun || options.once) {
    console.log('Running in dry-run/once mode...');
    const result = await performSync(bridge, fsmEngine, alertingEngine);
    console.log(`\nSync completed: ${result.patientCount} patients, ${result.alertCount} alerts`);
    printSummary();
    return;
  }

  // Continuous sync mode
  console.log(`Starting continuous sync with interval ${options.interval}ms...`);

  // Initial sync
  await performSync(bridge, fsmEngine, alertingEngine);
  printSummary();

  // Set up interval
  syncState.startSyncInterval(options.interval, async () => {
    try {
      await performSync(bridge, fsmEngine, alertingEngine);
    } catch (error) {
      console.error('Sync interval error:', error);
    }
  });

  // Handle shutdown
  process.on('SIGINT', () => {
    console.log('\nShutting down...');
    syncState.stopSyncInterval();
    process.exit(0);
  });

  process.on('SIGTERM', () => {
    console.log('\nShutting down...');
    syncState.stopSyncInterval();
    process.exit(0);
  });
}

// Run main function
main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});