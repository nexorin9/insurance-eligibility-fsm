/**
 * CLI Data Loader - Load and merge HIS and insurance data
 * 数据加载器 - 加载并合并 HIS 和医保数据
 */

import { readFileSync } from 'fs';
import { join } from 'path';
import { PatientContext } from '../engine/types.js';

export interface HISPatientRecord {
  patient_id: string;
  name: string;
  admission_date: string;
  department: string;
  insurance_type: string;
  bed_number: string;
  diagnosis: string;
  attending_physician: string;
}

export interface InsuranceRecord {
  patient_id: string;
  check_status: string;
  check_date: string;
  checker: string;
  remarks: string;
}

/**
 * Parse a CSV line handling quoted fields
 */
function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * Read and parse a CSV file
 */
function readCSV(filePath: string): string[][] {
  const content = readFileSync(filePath, 'utf-8');
  const lines = content.trim().split('\n');
  return lines.map(parseCSVLine);
}

/**
 * Load HIS patient data from CSV
 */
export function loadHISData(csvPath: string): HISPatientRecord[] {
  try {
    const rows = readCSV(csvPath);
    if (rows.length < 2) return [];

    const headers = rows[0].map((h) => h.toLowerCase());
    const records: HISPatientRecord[] = [];

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const record: HISPatientRecord = {
        patient_id: row[headers.indexOf('patient_id')] || '',
        name: row[headers.indexOf('name')] || '',
        admission_date: row[headers.indexOf('admission_date')] || '',
        department: row[headers.indexOf('department')] || '',
        insurance_type: row[headers.indexOf('insurance_type')] || '',
        bed_number: row[headers.indexOf('bed_number')] || '',
        diagnosis: row[headers.indexOf('diagnosis')] || '',
        attending_physician: row[headers.indexOf('attending_physician')] || '',
      };
      records.push(record);
    }

    return records;
  } catch (error) {
    console.error(`[错误] 读取HIS数据失败: ${csvPath}`, error instanceof Error ? error.message : error);
    return [];
  }
}

/**
 * Load insurance status data from CSV
 */
export function loadInsuranceData(csvPath: string): InsuranceRecord[] {
  try {
    const rows = readCSV(csvPath);
    if (rows.length < 2) return [];

    const headers = rows[0].map((h) => h.toLowerCase());
    const records: InsuranceRecord[] = [];

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const record: InsuranceRecord = {
        patient_id: row[headers.indexOf('patient_id')] || '',
        check_status: row[headers.indexOf('check_status')] || '',
        check_date: row[headers.indexOf('check_date')] || '',
        checker: row[headers.indexOf('checker')] || '',
        remarks: row[headers.indexOf('remarks')] || '',
      };
      records.push(record);
    }

    return records;
  } catch (error) {
    console.error(`[错误] 读取医保数据失败: ${csvPath}`, error instanceof Error ? error.message : error);
    return [];
  }
}

/**
 * Merge HIS and insurance data into PatientContext
 */
export function mergeDataToContext(
  hisRecords: HISPatientRecord[],
  insuranceRecords: InsuranceRecord[]
): PatientContext[] {
  // Create a map of insurance records by patient_id
  const insuranceMap = new Map<string, InsuranceRecord>();
  for (const record of insuranceRecords) {
    insuranceMap.set(record.patient_id, record);
  }

  const contexts: PatientContext[] = [];

  for (const his of hisRecords) {
    const insurance = insuranceMap.get(his.patient_id);
    const checkDate = insurance?.check_date ? new Date(insurance.check_date) : undefined;
    const checkStatus = insurance?.check_status?.toUpperCase() || 'REGISTERED';

    // Determine which date field to set based on check status
    const context: PatientContext = {
      patient_id: his.patient_id,
      name: his.name,
      department: his.department,
      admission_date: new Date(his.admission_date),
      insurance_type: his.insurance_type,
    };

    // Set the appropriate status date based on check_status
    if (checkDate) {
      switch (checkStatus) {
        case 'VERIFIED':
          context.verified_date = checkDate;
          break;
        case 'PENDING':
          context.pending_confirm_date = checkDate;
          break;
        case 'TIMEOUT':
          context.timeout_date = checkDate;
          break;
        case 'FROZEN':
          context.frozen_date = checkDate;
          break;
      }
    }

    contexts.push(context);
  }

  return contexts;
}

/**
 * Load all data from default CSV files
 */
export function loadAllData(
  dataDir?: string
): { contexts: PatientContext[]; hisRecords: HISPatientRecord[]; insuranceRecords: InsuranceRecord[] } {
  const baseDir = dataDir || join(__dirname, '..', '..', 'data');

  const hisPath = join(baseDir, 'his_patients.csv');
  const insurancePath = join(baseDir, 'insurance_status.csv');

  const hisRecords = loadHISData(hisPath);
  const insuranceRecords = loadInsuranceData(insurancePath);
  const contexts = mergeDataToContext(hisRecords, insuranceRecords);

  return { contexts, hisRecords, insuranceRecords };
}
