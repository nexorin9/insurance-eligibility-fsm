/**
 * 告警通知管理器 - 多通道告警调度
 * Alert Notification Manager - Multi-channel Alert Dispatch
 */

import { Alert, AlertLevel } from './types';
import { getLogger } from '../utils/logger';

const logger = getLogger();

// Notification channel interface
export interface NotificationChannel {
  readonly name: string;
  send(alert: Alert): void;
  flush?(): void;
}

// Console channel with color-coded output
export class ConsoleChannel implements NotificationChannel {
  readonly name = 'console';

  private colorMap: Record<AlertLevel, string> = {
    [AlertLevel.INFO]: '\x1b[36m',    // cyan
    [AlertLevel.WARNING]: '\x1b[33m', // yellow
    [AlertLevel.CRITICAL]: '\x1b[31m', // red
  };
  private reset = '\x1b[0m';

  send(alert: Alert): void {
    const color = this.colorMap[alert.level] || '';
    const levelName = AlertLevel[alert.level].padEnd(8);
    const timestamp = alert.timestamp.toISOString();
    const maskedName = this.maskName(alert.patient_name);

    const message =
      `${color}[${timestamp}] [${levelName}]${this.reset} ` +
      `${maskedName}(${alert.patient_id}) - ${alert.message}\n`;

    // Write to stderr to avoid corrupting stdout (JSON output)
    process.stderr.write(message);
  }

  private maskName(name: string): string {
    if (!name || name.length === 0) return '***';
    return name[0] + '*'.repeat(name.length - 1);
  }
}

// File channel using winston logger
export class FileChannel implements NotificationChannel {
  readonly name = 'file';

  private logEntries: Alert[] = [];
  private fs: typeof import('fs');
  private logPath: string;
  private initialized = false;

  constructor(logPath = 'logs/alerts.log') {
    this.logPath = logPath;
    this.fs = require('fs');
    this.ensureDirectory();
  }

  private ensureDirectory(): void {
    if (this.initialized) return;
    const dir = this.logPath.substring(0, this.logPath.lastIndexOf('/'));
    if (dir && !this.fs.existsSync(dir)) {
      this.fs.mkdirSync(dir, { recursive: true });
    }
    this.initialized = true;
  }

  send(alert: Alert): void {
    this.logEntries.push(alert);
    this.writeToFile(alert);
  }

  private writeToFile(alert: Alert): void {
    try {
      const entry = JSON.stringify({
        timestamp: alert.timestamp.toISOString(),
        id: alert.id,
        patient_id: alert.patient_id,
        patient_name: this.maskName(alert.patient_name),
        department: alert.department,
        level: AlertLevel[alert.level],
        rule_type: alert.rule_type,
        message: alert.message,
        acknowledged: alert.acknowledged,
      }) + '\n';

      this.fs.appendFileSync(this.logPath, entry, 'utf-8');
    } catch (error) {
      logger.error('Failed to write alert to file', { error: error instanceof Error ? error.message : String(error) });
    }
  }

  private maskName(name: string): string {
    if (!name || name.length === 0) return '***';
    return name[0] + '*'.repeat(name.length - 1);
  }

  flush(): void {
    // File channel writes immediately, nothing to flush
  }

  // Get all logged alerts (for API channel)
  getLoggedAlerts(): Alert[] {
    return [...this.logEntries];
  }
}

// API Channel for real-time dashboard push
// This channel stores alerts in-memory for the Dashboard API
export class ApiChannel implements NotificationChannel {
  readonly name = 'api';

  private recentAlerts: Alert[] = [];
  private maxStoredAlerts = 1000;

  send(alert: Alert): void {
    this.recentAlerts.unshift(alert);
    // Keep only recent alerts to prevent memory bloat
    if (this.recentAlerts.length > this.maxStoredAlerts) {
      this.recentAlerts = this.recentAlerts.slice(0, this.maxStoredAlerts);
    }
  }

  getRecentAlerts(): Alert[] {
    return [...this.recentAlerts];
  }

  flush(): void {
    // In-memory, nothing to flush
  }

  clear(): void {
    this.recentAlerts = [];
  }
}

// Alert notification manager - dispatches alerts to all registered channels
export class AlertingManager {
  private channels: Map<string, NotificationChannel> = new Map();
  private enabledChannels: Set<string> = new Set();

  constructor(initialChannels?: NotificationChannel[]) {
    if (initialChannels) {
      for (const channel of initialChannels) {
        this.registerChannel(channel);
      }
    }
  }

  /**
   * Register a notification channel
   */
  registerChannel(channel: NotificationChannel): void {
    this.channels.set(channel.name, channel);
    this.enabledChannels.add(channel.name);
  }

  /**
   * Enable a channel by name
   */
  enableChannel(name: string): void {
    if (this.channels.has(name)) {
      this.enabledChannels.add(name);
    }
  }

  /**
   * Disable a channel by name
   */
  disableChannel(name: string): void {
    this.enabledChannels.delete(name);
  }

  /**
   * Get all registered channel names
   */
  getChannelNames(): string[] {
    return Array.from(this.channels.keys());
  }

  /**
   * Get enabled channel names
   */
  getEnabledChannels(): string[] {
    return Array.from(this.enabledChannels);
  }

  /**
   * Check if a channel is enabled
   */
  isChannelEnabled(name: string): boolean {
    return this.enabledChannels.has(name);
  }

  /**
   * Dispatch an alert to all enabled channels
   */
  dispatch(alert: Alert): void {
    for (const channelName of this.enabledChannels) {
      const channel = this.channels.get(channelName);
      if (channel) {
        try {
          channel.send(alert);
        } catch (error) {
          logger.error('Channel dispatch failed', {
            channel: channelName,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }
  }

  /**
   * Dispatch multiple alerts
   */
  dispatchBatch(alerts: Alert[]): void {
    for (const alert of alerts) {
      this.dispatch(alert);
    }
  }

  /**
   * Flush all channels
   */
  flush(): void {
    for (const channel of this.channels.values()) {
      if (this.enabledChannels.has(channel.name) && channel.flush) {
        try {
          channel.flush();
        } catch (error) {
          logger.error('Channel flush failed', {
            channel: channel.name,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }
  }

  /**
   * Get the API channel for dashboard access
   */
  getApiChannel(): ApiChannel | undefined {
    return this.channels.get('api') as ApiChannel | undefined;
  }

  /**
   * Get the file channel for accessing logged alerts
   */
  getFileChannel(): FileChannel | undefined {
    return this.channels.get('file') as FileChannel | undefined;
  }
}

// Singleton instance
let alertingManagerInstance: AlertingManager | null = null;

/**
 * Get or create the singleton AlertingManager instance
 */
export function getAlertingManager(): AlertingManager {
  if (!alertingManagerInstance) {
    alertingManagerInstance = new AlertingManager([
      new ConsoleChannel(),
      new FileChannel('logs/alerts.log'),
      new ApiChannel(),
    ]);
  }
  return alertingManagerInstance;
}

/**
 * Reset the singleton instance (for testing)
 */
export function resetAlertingManager(): void {
  if (alertingManagerInstance) {
    const apiChannel = alertingManagerInstance.getApiChannel();
    if (apiChannel) {
      apiChannel.clear();
    }
    alertingManagerInstance = null;
  }
}

export default AlertingManager;
