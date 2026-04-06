/**
 * Winston Logger Configuration - Structured JSON Logging with Rotation
 * 日志系统配置 - 结构化JSON日志，支持日志轮转和敏感信息脱敏
 */

import winston from 'winston';
import path from 'path';

// Sensitive fields that should be masked in logs
const SENSITIVE_FIELDS = ['patient_name', 'name', 'patientId', 'patient_id'];

// Load environment-based config or use defaults
const LOG_LEVEL = process.env.LOG_LEVEL || 'info';
const LOG_DIR = process.env.LOG_DIR || 'logs';
const MAX_FILE_SIZE_MB = parseInt(process.env.LOG_MAX_SIZE_MB || '10', 10);
const MAX_FILES = parseInt(process.env.LOG_MAX_FILES || '5', 10);

/**
 * Mask sensitive field values in log objects
 */
function maskSensitiveData(obj: Record<string, unknown>): Record<string, unknown> {
  if (!obj || typeof obj !== 'object') return obj;

  const masked = { ...obj };

  for (const key of Object.keys(masked)) {
    if (SENSITIVE_FIELDS.includes(key)) {
      const value = masked[key];
      if (typeof value === 'string' && value.length > 0) {
        masked[key] = value[0] + '*'.repeat(Math.min(value.length - 1, 3));
      }
    } else if (typeof masked[key] === 'object' && masked[key] !== null) {
      masked[key] = maskSensitiveData(masked[key] as Record<string, unknown>);
    }
  }

  return masked;
}

/**
 * Create and configure the winston logger instance
 */
function createLogger() {
  const logFormat = winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss.SSS' }),
    winston.format.errors({ stack: true }),
    winston.format.printf(({ level, message, timestamp, ...metadata }) => {
      const maskedMetadata = maskSensitiveData(metadata as Record<string, unknown>);
      const logEntry = {
        timestamp,
        level,
        message,
        ...maskedMetadata,
      };
      return JSON.stringify(logEntry);
    })
  );

  const consoleFormat = winston.format.combine(
    winston.format.colorize({ all: true }),
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.printf(({ level, message, timestamp, ...metadata }) => {
      const maskedMetadata = maskSensitiveData(metadata as Record<string, unknown>);
      const metaStr = Object.keys(maskedMetadata).length > 0
        ? ` ${JSON.stringify(maskedMetadata)}`
        : '';
      return `${timestamp} [${level}]: ${message}${metaStr}`;
    })
  );

  const logger = winston.createLogger({
    level: LOG_LEVEL,
    format: logFormat,
    defaultMeta: { service: 'insurance-eligibility-fsm' },
    transports: [
      // Console transport - human-readable colored output to stderr to avoid corrupting stdout
      new winston.transports.Console({
        format: consoleFormat,
        handleExceptions: true,
        handleRejections: true,
        stderrLevels: ['error', 'warn', 'info', 'debug'], // Write all levels to stderr
      }),
    ],
    exitOnError: false,
  });

  // Add file transports with rotation
  const logFiles = [
    { filename: path.join(LOG_DIR, 'error.log'), level: 'error' },
    { filename: path.join(LOG_DIR, 'warning.log'), level: 'warn' },
    { filename: path.join(LOG_DIR, 'info.log'), level: 'info' },
    { filename: path.join(LOG_DIR, 'app.log'), level: 'info' },
  ];

  for (const file of logFiles) {
    logger.add(
      new winston.transports.File({
        filename: file.filename,
        level: file.level,
        maxsize: MAX_FILE_SIZE_MB * 1024 * 1024, // Convert MB to bytes
        maxFiles: MAX_FILES,
        tailable: true, // Keep same name when rotating
        handleExceptions: true,
        handleRejections: true,
        format: logFormat, // JSON format for files
      })
    );
  }

  return logger;
}

// Create singleton logger instance
const logger = createLogger();

/**
 * Get the configured logger instance
 */
export function getLogger(): winston.Logger {
  return logger;
}

/**
 * Mask patient name for logging purposes
 * Returns first character + asterisks for remaining chars (max 3 asterisks)
 * Example: "张三" -> "张**"
 */
export function maskPatientName(name: string | undefined | null): string {
  if (!name || name.length === 0) {
    return '***';
  }
  if (name.length === 1) {
    return '*';
  }
  return name[0] + '*'.repeat(Math.min(name.length - 1, 3));
}

/**
 * Create a child logger with additional context
 */
export function createChildLogger(context: Record<string, unknown>): winston.Logger {
  return logger.child(context);
}

export default logger;
