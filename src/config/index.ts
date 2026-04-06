/**
 * 配置管理系统
 * Configuration Management System
 *
 * 负责加载和合并来自 YAML 配置文件、环境变量和 CLI 参数的配置
 * Loads and merges configuration from YAML files, environment variables, and CLI arguments
 */

import * as yaml from 'js-yaml';
import * as fs from 'fs';
import * as path from 'path';
import { FSMConfig, DEFAULT_CONFIG } from '../engine/types.js';
import { AlertingConfig, DEFAULT_ALERTING_CONFIG } from '../alerting/types.js';

// Config file structure
export interface Config {
  thresholds: FSMConfig['thresholds'];
  alerting: AlertingConfig;
  departments: Record<string, string>;
  logging: {
    level: string;
    format: string;
    output: {
      console: boolean;
      file: string;
    };
    rotation?: {
      max_files: number;
      max_size_mb: number;
    };
  };
  server: {
    port: number;
    host: string;
  };
  data: {
    sync_interval_seconds: number;
    csv_dir: string;
  };
}

export interface RuntimeConfig {
  fsm: FSMConfig;
  alerting: AlertingConfig;
  departments: Record<string, string>;
  logging: Config['logging'];
  server: Config['server'];
  data: Config['data'];
  pythonPath: string;
  notificationChannels: string[];
  dryRun: boolean;
}

const DEFAULT_CONFIG_FILE = 'config.yaml';
const ENV_PREFIX = 'FSM_';

/**
 * 加载 YAML 配置文件
 */
function loadYamlConfig(configPath?: string): Partial<Config> {
  const filePath = configPath || path.resolve(process.cwd(), DEFAULT_CONFIG_FILE);

  if (!fs.existsSync(filePath)) {
    console.warn(`Config file not found: ${filePath}, using defaults`);
    return {};
  }

  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    return yaml.load(content) as Partial<Config>;
  } catch (error) {
    console.error(`Failed to load config from ${filePath}:`, error);
    return {};
  }
}

/**
 * 从环境变量覆盖配置
 */
function applyEnvOverrides(config: Partial<Config>): Partial<Config> {
  // LOG_LEVEL
  if (process.env.LOG_LEVEL) {
    if (!config.logging) config.logging = {} as Config['logging'];
    config.logging.level = process.env.LOG_LEVEL;
  }

  // PORT
  if (process.env.PORT) {
    const port = parseInt(process.env.PORT, 10);
    if (!isNaN(port)) {
      if (!config.server) config.server = {} as Config['server'];
      config.server.port = port;
    }
  }

  // HOST
  if (process.env.HOST) {
    if (!config.server) config.server = {} as Config['server'];
    config.server.host = process.env.HOST;
  }

  // PYTHON_PATH
  const pythonPath = process.env.PYTHON_PATH;

  // DATA_DIR
  if (process.env.DATA_DIR) {
    if (!config.data) config.data = {} as Config['data'];
    config.data.csv_dir = process.env.DATA_DIR;
  }

  // SYNC_INTERVAL
  if (process.env.SYNC_INTERVAL) {
    const interval = parseInt(process.env.SYNC_INTERVAL, 10);
    if (!isNaN(interval)) {
      if (!config.data) config.data = {} as Config['data'];
      config.data.sync_interval_seconds = interval;
    }
  }

  // NOTIFICATION_CHANNELS
  const notificationChannels = process.env.NOTIFICATION_CHANNELS?.split(',').map(s => s.trim());

  // DRY_RUN
  const dryRun = process.env.DRY_RUN === 'true';

  // Individual threshold overrides (FSM_THRESHOLD_*)
  const thresholdOverrides: Partial<Config['thresholds']> = {};
  const thresholdKeys = [
    'registered_to_verified_days',
    'verified_to_pending_confirm_days',
    'pending_confirm_to_timeout_days',
    'timeout_to_frozen_hours',
    'frozen_warning_hours_before'
  ];

  for (const key of thresholdKeys) {
    const envKey = `${ENV_PREFIX}THRESHOLD_${key.toUpperCase()}`;
    const envValue = process.env[envKey];
    if (envValue) {
      const numValue = parseFloat(envValue);
      if (!isNaN(numValue)) {
        (thresholdOverrides as any)[key] = numValue;
      }
    }
  }

  if (Object.keys(thresholdOverrides).length > 0) {
    if (!config.thresholds) config.thresholds = { ...DEFAULT_CONFIG.thresholds };
    config.thresholds = { ...config.thresholds, ...thresholdOverrides };
  }

  return { ...config, pythonPath, notificationChannels, dryRun } as any;
}

/**
 * 深度合并对象
 */
function deepMerge<T>(target: T, source: Partial<T>): T {
  const result = { ...target };

  for (const key in source) {
    if (source[key] !== undefined) {
      if (
        typeof source[key] === 'object' &&
        source[key] !== null &&
        !Array.isArray(source[key])
      ) {
        result[key] = deepMerge(
          (target[key] as any) || {},
          source[key] as any
        );
      } else {
        result[key] = source[key] as T[Extract<keyof T, string>];
      }
    }
  }

  return result;
}

/**
 * 配置加载器类
 */
export class ConfigLoader {
  private yamlConfig: Partial<Config>;
  private runtimeConfig: RuntimeConfig;

  constructor(configPath?: string) {
    // Load YAML config
    this.yamlConfig = loadYamlConfig(configPath);

    // Apply environment overrides
    const envConfig = applyEnvOverrides(this.yamlConfig);

    // Build runtime config with proper defaults
    this.runtimeConfig = this.buildRuntimeConfig(envConfig);
  }

  /**
   * 构建运行时配置
   */
  private buildRuntimeConfig(envConfig: Partial<Config> & { pythonPath?: string; notificationChannels?: string[]; dryRun?: boolean }): RuntimeConfig {
    // Merge thresholds
    const thresholds = deepMerge(DEFAULT_CONFIG.thresholds, envConfig.thresholds || {});

    // Build FSM config
    const fsm: FSMConfig = {
      thresholds,
      departments: envConfig.departments,
    };

    // Merge alerting config
    const alerting = deepMerge(
      DEFAULT_ALERTING_CONFIG,
      envConfig.alerting || {}
    );

    // Logging config
    const logging = deepMerge(
      {
        level: 'info',
        format: 'json',
        output: { console: true, file: 'logs/app.log' },
        rotation: { max_files: 5, max_size_mb: 10 },
      },
      envConfig.logging || {}
    );

    // Server config
    const server = deepMerge(
      { port: 3000, host: '0.0.0.0' },
      envConfig.server || {}
    );

    // Data config
    const data = deepMerge(
      { sync_interval_seconds: 60, csv_dir: 'data' },
      envConfig.data || {}
    );

    return {
      fsm,
      alerting,
      departments: envConfig.departments || {},
      logging,
      server,
      data,
      pythonPath: envConfig.pythonPath || 'python3',
      notificationChannels: envConfig.notificationChannels || ['console', 'file', 'api'],
      dryRun: envConfig.dryRun || false,
    };
  }

  /**
   * 获取运行时配置
   */
  getConfig(): RuntimeConfig {
    return this.runtimeConfig;
  }

  /**
   * 获取 FSM 配置
   */
  getFSMConfig(): FSMConfig {
    return this.runtimeConfig.fsm;
  }

  /**
   * 获取告警配置
   */
  getAlertingConfig(): AlertingConfig {
    return this.runtimeConfig.alerting;
  }

  /**
   * 获取部门映射
   */
  getDepartments(): Record<string, string> {
    return this.runtimeConfig.departments;
  }

  /**
   * 获取日志配置
   */
  getLoggingConfig(): Config['logging'] {
    return this.runtimeConfig.logging;
  }

  /**
   * 获取服务器配置
   */
  getServerConfig(): Config['server'] {
    return this.runtimeConfig.server;
  }

  /**
   * 获取数据配置
   */
  getDataConfig(): Config['data'] {
    return this.runtimeConfig.data;
  }

  /**
   * 获取 Python 路径
   */
  getPythonPath(): string {
    return this.runtimeConfig.pythonPath;
  }

  /**
   * 获取通知渠道
   */
  getNotificationChannels(): string[] {
    return this.runtimeConfig.notificationChannels;
  }

  /**
   * 是否为 dry-run 模式
   */
  isDryRun(): boolean {
    return this.runtimeConfig.dryRun;
  }

  /**
   * 运行时更新配置（CLI set 命令使用）
   */
  updateConfig(updates: Partial<RuntimeConfig>): void {
    this.runtimeConfig = deepMerge(this.runtimeConfig, updates);
  }

  /**
   * 获取配置值（支持点号路径，如 'fsm.thresholds.registered_to_verified_days'）
   */
  get(key: string): any {
    const parts = key.split('.');
    let value: any = this.runtimeConfig;

    for (const part of parts) {
      if (value === undefined || value === null) {
        return undefined;
      }
      value = (value as any)[part];
    }

    return value;
  }

  /**
   * 设置配置值（运行时）
   */
  set(key: string, value: any): void {
    const parts = key.split('.');
    let target: any = this.runtimeConfig;

    for (let i = 0; i < parts.length - 1; i++) {
      const part = parts[i];
      if ((target as any)[part] === undefined) {
        (target as any)[part] = {};
      }
      target = (target as any)[part];
    }

    target[parts[parts.length - 1]] = value;
  }

  /**
   * 导出当前配置为 JSON 对象
   */
  toJSON(): Record<string, any> {
    return JSON.parse(JSON.stringify(this.runtimeConfig));
  }
}

// Singleton instance
let configInstance: ConfigLoader | null = null;

/**
 * 获取配置加载器单例
 */
export function getConfigLoader(configPath?: string): ConfigLoader {
  if (!configInstance) {
    configInstance = new ConfigLoader(configPath);
  }
  return configInstance;
}

/**
 * 重置配置加载器（用于测试）
 */
export function resetConfigLoader(): void {
  configInstance = null;
}

export default ConfigLoader;
