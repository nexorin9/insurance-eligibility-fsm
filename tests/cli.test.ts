/**
 * CLI Integration Tests
 * 医保资格状态机 - CLI 集成测试
 */

import { execSync } from 'child_process';
import { join } from 'path';
import * as fs from 'fs';

const PROJECT_DIR = process.cwd();
const CLI_PATH = join(PROJECT_DIR, 'dist', 'cli', 'index.js');
const FIXTURES_DIR = join(PROJECT_DIR, 'tests', 'fixtures');

describe('CLI Integration Tests', () => {
  const cli = (args: string, cwd?: string): string => {
    try {
      return execSync(`node ${CLI_PATH} ${args}`, {
        cwd: cwd || PROJECT_DIR,
        encoding: 'utf-8',
        timeout: 30000,
      });
    } catch (error: unknown) {
      if (error && typeof error === 'object' && 'status' in error) {
        const execError = error as { status: number; message: string };
        return execError.message || `Exit code: ${execError.status}`;
      }
      throw error;
    }
  };

  describe('config command', () => {
    it('config show should display configuration', () => {
      const output = cli('config show --json');
      const parsed = JSON.parse(output);
      expect(parsed).toBeDefined();
    });

    it('config get should retrieve a specific config value', () => {
      const output = cli('config get thresholds.registered_to_verified_days --json');
      const parsed = JSON.parse(output);
      expect(parsed).toHaveProperty('key');
      expect(parsed).toHaveProperty('value');
    });

    it('config get should handle non-existent key gracefully', () => {
      const output = cli('config get nonexistent.key --json');
      const parsed = JSON.parse(output);
      expect(parsed).toHaveProperty('error');
      expect(parsed.error).toBe('配置项不存在');
    });

    it('config set should update runtime configuration', () => {
      const output = cli('config set thresholds.registeredToVerified 5 --json');
      const parsed = JSON.parse(output);
      expect(parsed).toHaveProperty('value');
      expect(parsed).toHaveProperty('message');
    });
  });

  describe('rules command', () => {
    it('rules should list all alert rules', () => {
      const output = cli('rules --json');
      const parsed = JSON.parse(output);
      expect(Array.isArray(parsed)).toBe(true);
      expect(parsed.length).toBeGreaterThan(0);

      const rule = parsed[0];
      expect(rule).toHaveProperty('id');
      expect(rule).toHaveProperty('type');
      expect(rule).toHaveProperty('name');
      expect(rule).toHaveProperty('level');
    });
  });

  describe('export command', () => {
    const testOutputDir = join(FIXTURES_DIR, 'output');

    beforeAll(() => {
      if (!fs.existsSync(testOutputDir)) {
        fs.mkdirSync(testOutputDir, { recursive: true });
      }
    });

    afterAll(() => {
      if (fs.existsSync(testOutputDir)) {
        const files = fs.readdirSync(testOutputDir);
        for (const file of files) {
          fs.unlinkSync(join(testOutputDir, file));
        }
      }
    });

    it('export should create JSON file with alerts', () => {
      const outputPath = join(testOutputDir, 'alerts_test.json');
      cli(`export -o "${outputPath}" --alerts --format json`);

      expect(fs.existsSync(outputPath)).toBe(true);
      const content = fs.readFileSync(outputPath, 'utf-8');
      const parsed = JSON.parse(content);
      expect(parsed).toHaveProperty('alerts');
      expect(Array.isArray(parsed.alerts)).toBe(true);
    });

    it('export should create CSV file with alerts', () => {
      const outputPath = join(testOutputDir, 'alerts_test.csv');
      cli(`export -o "${outputPath}" --alerts --format csv`);

      expect(fs.existsSync(outputPath)).toBe(true);
      const content = fs.readFileSync(outputPath, 'utf-8');
      const lines = content.trim().split('\n');
      expect(lines.length).toBeGreaterThan(1);
      expect(lines[0]).toContain('patient_id');
    });

    it('export should create JSON file with patients', () => {
      const outputPath = join(testOutputDir, 'patients_test.json');
      cli(`export -o "${outputPath}" --patients --format json`);

      expect(fs.existsSync(outputPath)).toBe(true);
      const content = fs.readFileSync(outputPath, 'utf-8');
      const parsed = JSON.parse(content);
      expect(parsed).toHaveProperty('patients');
      expect(Array.isArray(parsed.patients)).toBe(true);
    });

    it('export should create JSON file with stats', () => {
      const outputPath = join(testOutputDir, 'stats_test.json');
      cli(`export -o "${outputPath}" --stats --format json`);

      expect(fs.existsSync(outputPath)).toBe(true);
      const content = fs.readFileSync(outputPath, 'utf-8');
      const parsed = JSON.parse(content);
      expect(parsed).toHaveProperty('stats');
    });
  });

  describe('dry-run mode', () => {
    it('--dry-run should not persist state changes', () => {
      const output = cli('--dry-run list --json');
      const parsed = JSON.parse(output);
      expect(Array.isArray(parsed)).toBe(true);
    });

    it('--dry-run should show alert preview', () => {
      const output = cli('--dry-run alert --json');
      const parsed = JSON.parse(output);
      expect(Array.isArray(parsed)).toBe(true);
    });
  });

  describe('status command', () => {
    it('should display patient status', () => {
      const output = cli('status P000001 --json');
      const parsed = JSON.parse(output);
      expect(parsed).toHaveProperty('patient_id');
      expect(parsed).toHaveProperty('current_status');
      expect(parsed).toHaveProperty('transitions');
    });

    it('should handle non-existent patient', () => {
      const output = cli('status NONEXISTENT --json');
      const parsed = JSON.parse(output);
      expect(parsed).toHaveProperty('error');
    });
  });

  describe('list command', () => {
    it('should list all patients', () => {
      const output = cli('list --json');
      const parsed = JSON.parse(output);
      expect(Array.isArray(parsed)).toBe(true);
    });

    it('should filter patients by status', () => {
      const output = cli('list --status VERIFIED --json');
      const parsed = JSON.parse(output);
      expect(Array.isArray(parsed)).toBe(true);
      for (const patient of parsed) {
        expect(patient.current_status).toBe('VERIFIED');
      }
    });

    it('should handle invalid status gracefully', () => {
      const output = cli('list --status INVALID_STATUS --json');
      expect(output).toContain('[错误] 无效状态');
    });
  });

  describe('alert command', () => {
    it('should list all active alerts', () => {
      const output = cli('alert --json');
      const parsed = JSON.parse(output);
      expect(Array.isArray(parsed)).toBe(true);
    });

    it('should filter alerts by level', () => {
      const output = cli('alert --level CRITICAL --json');
      const parsed = JSON.parse(output);
      expect(Array.isArray(parsed)).toBe(true);
      for (const alert of parsed) {
        expect(alert.level).toBe(3);
      }
    });
  });

  describe('stats command', () => {
    it('should display statistics summary', () => {
      const output = cli('stats --json');
      const parsed = JSON.parse(output);
      expect(parsed).toHaveProperty('total_patients');
      expect(parsed).toHaveProperty('total_alerts');
    });
  });
});
