/**
 * Integration Bridge - 连接 Python 适配器与 Node.js FSM 引擎
 * IntegrationBridge - Connects Python Adapters with Node.js FSM Engine
 */

import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { PatientContext } from '../engine/types.js';

export interface MergedPatientData {
  patient_id: string;
  name: string;
  admission_date: string;
  department: string;
  insurance_type: string;
  bed_number: string | null;
  diagnosis: string | null;
  attending_physician: string | null;
  insurance_status: string;
  insurance_check_date: string | null;
  insurance_checker: string | null;
  insurance_remarks: string | null;
}

export interface MergeOutput {
  source: string;
  timestamp: string;
  count: number;
  patients: MergedPatientData[];
}

export interface IntegrationBridgeConfig {
  pythonPath: string;
  dataDir: string;
  hisDataFile: string;
  insuranceDataFile: string;
  outputFile: string;
  timeoutMs: number;
}

const DEFAULT_CONFIG: IntegrationBridgeConfig = {
  pythonPath: 'python',
  dataDir: 'data',
  hisDataFile: 'his_patients.csv',
  insuranceDataFile: 'insurance_status.csv',
  outputFile: 'data/output.json',
  timeoutMs: 30000,
};

/**
 * 将保险状态字符串转换为对应的日期字段
 */
function mapInsuranceStatusToContext(
  patient: MergedPatientData
): Partial<PatientContext> {
  const status = patient.insurance_status?.toUpperCase();
  const checkDate = patient.insurance_check_date
    ? new Date(patient.insurance_check_date)
    : undefined;

  const result: Partial<PatientContext> = {
    last_check_date: checkDate,
  };

  switch (status) {
    case 'VERIFIED':
      result.verified_date = checkDate;
      break;
    case 'PENDING':
    case 'PENDING_CONFIRM':
      result.pending_confirm_date = checkDate;
      break;
    case 'TIMEOUT':
      result.timeout_date = checkDate;
      break;
    case 'FROZEN':
      result.frozen_date = checkDate;
      break;
    case 'DISCHARGED':
      result.discharged_date = checkDate;
      break;
    case 'REGISTERED':
      result.registered_date = checkDate;
      break;
    case 'UNKNOWN':
    default:
      // No specific date field set - will use admission_date as registered_date
      break;
  }

  return result;
}

/**
 * 将合并后的患者数据转换为 PatientContext
 */
function convertToPatientContext(patient: MergedPatientData): PatientContext {
  const admissionDate = new Date(patient.admission_date);
  const statusMapping = mapInsuranceStatusToContext(patient);

  return {
    patient_id: patient.patient_id,
    name: patient.name,
    department: patient.department,
    admission_date: admissionDate,
    insurance_type: patient.insurance_type,
    registered_date: admissionDate, // Default to admission date
    ...statusMapping,
  };
}

export class IntegrationBridge {
  private config: IntegrationBridgeConfig;

  constructor(config: Partial<IntegrationBridgeConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * 更新配置
   */
  updateConfig(config: Partial<IntegrationBridgeConfig>): void {
    this.config = { ...this.config, ...config };
  }

  /**
   * 获取当前配置
   */
  getConfig(): IntegrationBridgeConfig {
    return { ...this.config };
  }

  /**
   * 执行 Python 适配器脚本并返回合并后的数据
   */
  async runPythonAdapter(): Promise<MergeOutput> {
    const { pythonPath, dataDir, hisDataFile, outputFile, timeoutMs } =
      this.config;

    const hisPath = path.join(dataDir, hisDataFile);

    // 确保输出目录存在
    const outputDir = path.dirname(outputFile);
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    return new Promise((resolve, reject) => {
      const args = [
        path.join('src', 'adapters', 'adapter_main.py'),
        '--input', hisPath,
        '--output', outputFile,
        '--type', 'both',
      ];

      const proc = spawn(pythonPath, args, {
        cwd: process.cwd(),
        env: { ...process.env },
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';
      let timedOut = false;

      const timer = setTimeout(() => {
        timedOut = true;
        proc.kill('SIGTERM');
        reject(new Error(`Python adapter timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      proc.stdout.on('data', (data) => {
        stdout += data.toString();
      });

      proc.stderr.on('data', (data) => {
        stderr += data.toString();
      });

      proc.on('close', (code) => {
        clearTimeout(timer);

        if (timedOut) {
          return; // Already rejected via timer
        }

        if (code !== 0) {
          reject(new Error(`Python adapter exited with code ${code}: ${stderr}`));
          return;
        }

        // 读取输出文件
        try {
          if (fs.existsSync(outputFile)) {
            const content = fs.readFileSync(outputFile, 'utf-8');
            const data = JSON.parse(content) as MergeOutput;
            resolve(data);
          } else {
            reject(new Error(`Output file not found: ${outputFile}`));
          }
        } catch (err) {
          reject(new Error(`Failed to parse adapter output: ${err}`));
        }
      });

      proc.on('error', (err) => {
        clearTimeout(timer);
        if (!timedOut) {
          reject(new Error(`Failed to spawn Python process: ${err.message}`));
        }
      });
    });
  }

  /**
   * 获取所有患者的 PatientContext 数组
   */
  async getAllPatientContexts(): Promise<PatientContext[]> {
    const mergeOutput = await this.runPythonAdapter();
    return mergeOutput.patients.map(convertToPatientContext);
  }

  /**
   * 获取单个患者的 PatientContext
   */
  async getPatientContext(patientId: string): Promise<PatientContext | null> {
    const contexts = await this.getAllPatientContexts();
    return contexts.find((c) => c.patient_id === patientId) || null;
  }

  /**
   * 检查 Python 环境是否可用
   */
  async checkPythonEnvironment(): Promise<{ available: boolean; version?: string; error?: string }> {
    return new Promise((resolve) => {
      const proc = spawn(this.config.pythonPath, ['--version'], {
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';

      proc.stdout.on('data', (data) => {
        stdout += data.toString();
      });

      proc.stderr.on('data', (data) => {
        stderr += data.toString();
      });

      proc.on('close', (code) => {
        if (code === 0) {
          resolve({ available: true, version: stdout.trim() || stderr.trim() });
        } else {
          resolve({
            available: false,
            error: stderr || 'Python not found',
          });
        }
      });

      proc.on('error', (err) => {
        resolve({ available: false, error: err.message });
      });

      // Timeout after 5 seconds
      setTimeout(() => {
        proc.kill('SIGTERM');
        resolve({ available: false, error: 'Timeout checking Python version' });
      }, 5000);
    });
  }
}

/**
 * 创建默认配置的 IntegrationBridge 实例
 */
export function createIntegrationBridge(
  config?: Partial<IntegrationBridgeConfig>
): IntegrationBridge {
  return new IntegrationBridge(config);
}

export default IntegrationBridge;