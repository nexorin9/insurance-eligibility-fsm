/**
 * IntegrationBridge Tests
 * Tests for the IntegrationBridge module
 */

import {
  IntegrationBridge,
  MergedPatientData,
  MergeOutput,
} from '../IntegrationBridge';

describe('IntegrationBridge', () => {
  let bridge: IntegrationBridge;
  let mockSpawn: jest.Mock;
  let mockFsExistsSync: jest.Mock;
  let mockFsReadFileSync: jest.Mock;
  let mockFsMkdirSync: jest.Mock;

  const mockPatientData: MergedPatientData = {
    patient_id: 'P001',
    name: '张三',
    admission_date: '2024-01-01',
    department: '心内科',
    insurance_type: '城镇职工',
    bed_number: '301-1',
    diagnosis: '高血压',
    attending_physician: '李医生',
    insurance_status: 'VERIFIED',
    insurance_check_date: '2024-01-02',
    insurance_checker: '王护士',
    insurance_remarks: '',
  };

  const mockMergeOutput: MergeOutput = {
    source: 'Merged',
    timestamp: '2024-01-01 12:00:00',
    count: 1,
    patients: [mockPatientData],
  };

  beforeEach(() => {
    jest.resetModules();

    // Set up mocks before importing the module
    mockSpawn = jest.fn();
    mockFsExistsSync = jest.fn();
    mockFsReadFileSync = jest.fn();
    mockFsMkdirSync = jest.fn();

    jest.doMock('child_process', () => ({
      spawn: mockSpawn,
    }));

    jest.doMock('fs', () => ({
      existsSync: mockFsExistsSync,
      readFileSync: mockFsReadFileSync,
      mkdirSync: mockFsMkdirSync,
    }));

    // Re-import to get fresh instance with mocked dependencies
    const { IntegrationBridge: IntegrationBridgeClass } = require('../IntegrationBridge');
    bridge = new IntegrationBridgeClass({
      pythonPath: 'python',
      dataDir: 'data',
      hisDataFile: 'his_patients.csv',
      insuranceDataFile: 'insurance_status.csv',
      outputFile: 'data/output.json',
      timeoutMs: 5000,
    });
  });

  afterEach(() => {
    jest.resetModules();
  });

  describe('constructor', () => {
    it('should create bridge with default config', () => {
      const { IntegrationBridge: DefaultBridgeClass } = require('../IntegrationBridge');
      const defaultBridge = new DefaultBridgeClass();
      const config = defaultBridge.getConfig();
      expect(config.pythonPath).toBe('python');
      expect(config.dataDir).toBe('data');
      expect(config.timeoutMs).toBe(30000);
    });

    it('should create bridge with custom config', () => {
      const { IntegrationBridge: CustomBridgeClass } = require('../IntegrationBridge');
      const customBridge = new CustomBridgeClass({
        pythonPath: '/usr/bin/python3',
        dataDir: '/custom/data',
        timeoutMs: 10000,
      });
      const config = customBridge.getConfig();
      expect(config.pythonPath).toBe('/usr/bin/python3');
      expect(config.dataDir).toBe('/custom/data');
      expect(config.timeoutMs).toBe(10000);
    });
  });

  describe('updateConfig', () => {
    it('should update config partially', () => {
      bridge.updateConfig({ pythonPath: '/new/path/python' });
      const config = bridge.getConfig();
      expect(config.pythonPath).toBe('/new/path/python');
      expect(config.dataDir).toBe('data'); // unchanged
    });
  });

  describe('checkPythonEnvironment', () => {
    it('should return available true when python exists', async () => {
      const mockProc = {
        stdout: { on: jest.fn((_event: string, cb: (data: Buffer) => void) => cb(Buffer.from('Python 3.11.0'))) },
        stderr: { on: jest.fn() },
        on: jest.fn((event: string, cb: (code: number) => void) => {
          if (event === 'close') cb(0);
        }),
        kill: jest.fn(),
      };
      mockSpawn.mockReturnValue(mockProc as any);

      const result = await bridge.checkPythonEnvironment();
      expect(result.available).toBe(true);
      expect(result.version).toBe('Python 3.11.0');
    });

    it('should return available false when python does not exist', async () => {
      const mockProc = {
        stdout: { on: jest.fn() },
        stderr: { on: jest.fn((_event: string, cb: (data: Buffer) => void) => cb(Buffer.from('python: command not found'))) },
        on: jest.fn((event: string, cb: (code: number) => void) => {
          if (event === 'close') cb(1);
        }),
        kill: jest.fn(),
      };
      mockSpawn.mockReturnValue(mockProc as any);

      const result = await bridge.checkPythonEnvironment();
      expect(result.available).toBe(false);
      expect(result.error).toBeDefined();
    });
  });

  describe('runPythonAdapter', () => {
    it('should run adapter and parse output successfully', async () => {
      const mockProc = {
        stdout: { on: jest.fn() },
        stderr: { on: jest.fn() },
        on: jest.fn((event: string, cb: (code: number) => void) => {
          if (event === 'close') cb(0);
        }),
        kill: jest.fn(),
      };
      mockSpawn.mockReturnValue(mockProc as any);
      mockFsExistsSync.mockReturnValue(true);
      mockFsReadFileSync.mockReturnValue(JSON.stringify(mockMergeOutput));

      const result = await bridge.runPythonAdapter();

      expect(result.count).toBe(1);
      expect(result.patients[0].patient_id).toBe('P001');
      expect(mockSpawn).toHaveBeenCalled();
    });

    it('should reject when adapter exits with non-zero code', async () => {
      const mockProc = {
        stdout: { on: jest.fn() },
        stderr: { on: jest.fn((_event: string, cb: (data: Buffer) => void) => cb(Buffer.from('Error: file not found'))) },
        on: jest.fn((event: string, cb: (code: number) => void) => {
          if (event === 'close') cb(1);
        }),
        kill: jest.fn(),
      };
      mockSpawn.mockReturnValue(mockProc as any);

      await expect(bridge.runPythonAdapter()).rejects.toThrow('exited with code 1');
    });

    it('should reject when output file is not found', async () => {
      const mockProc = {
        stdout: { on: jest.fn() },
        stderr: { on: jest.fn() },
        on: jest.fn((event: string, cb: (code: number) => void) => {
          if (event === 'close') cb(0);
        }),
        kill: jest.fn(),
      };
      mockSpawn.mockReturnValue(mockProc as any);
      mockFsExistsSync.mockReturnValue(false);

      await expect(bridge.runPythonAdapter()).rejects.toThrow('Output file not found');
    });

    it('should timeout when adapter takes too long', async () => {
      const mockProc = {
        stdout: { on: jest.fn() },
        stderr: { on: jest.fn() },
        on: jest.fn(),
        kill: jest.fn(),
      };
      mockSpawn.mockReturnValue(mockProc as any);

      // Create bridge with very short timeout
      const { IntegrationBridge: ShortTimeoutBridge } = require('../IntegrationBridge');
      const shortTimeoutBridge = new ShortTimeoutBridge({ timeoutMs: 100 });

      await expect(shortTimeoutBridge.runPythonAdapter()).rejects.toThrow('timed out');
      expect(mockProc.kill).toHaveBeenCalledWith('SIGTERM');
    });
  });

  describe('getAllPatientContexts', () => {
    it('should convert merged data to PatientContext array', async () => {
      const mockProc = {
        stdout: { on: jest.fn() },
        stderr: { on: jest.fn() },
        on: jest.fn((event: string, cb: (code: number) => void) => {
          if (event === 'close') cb(0);
        }),
        kill: jest.fn(),
      };
      mockSpawn.mockReturnValue(mockProc as any);
      mockFsExistsSync.mockReturnValue(true);
      mockFsReadFileSync.mockReturnValue(JSON.stringify(mockMergeOutput));

      const contexts = await bridge.getAllPatientContexts();

      expect(contexts).toHaveLength(1);
      expect(contexts[0].patient_id).toBe('P001');
      expect(contexts[0].name).toBe('张三');
      expect(contexts[0].department).toBe('心内科');
      expect(contexts[0].verified_date).toBeInstanceOf(Date);
    });

    it('should handle different insurance statuses', async () => {
      const timeoutPatient: MergedPatientData = {
        ...mockPatientData,
        patient_id: 'P002',
        insurance_status: 'TIMEOUT',
        insurance_check_date: '2024-01-03',
      };
      const frozenPatient: MergedPatientData = {
        ...mockPatientData,
        patient_id: 'P003',
        insurance_status: 'FROZEN',
        insurance_check_date: '2024-01-04',
      };

      const mixedOutput: MergeOutput = {
        ...mockMergeOutput,
        count: 3,
        patients: [mockPatientData, timeoutPatient, frozenPatient],
      };

      const mockProc = {
        stdout: { on: jest.fn() },
        stderr: { on: jest.fn() },
        on: jest.fn((event: string, cb: (code: number) => void) => {
          if (event === 'close') cb(0);
        }),
        kill: jest.fn(),
      };
      mockSpawn.mockReturnValue(mockProc as any);
      mockFsExistsSync.mockReturnValue(true);
      mockFsReadFileSync.mockReturnValue(JSON.stringify(mixedOutput));

      const contexts = await bridge.getAllPatientContexts();

      const p1 = contexts.find((c) => c.patient_id === 'P001');
      const p2 = contexts.find((c) => c.patient_id === 'P002');
      const p3 = contexts.find((c) => c.patient_id === 'P003');

      expect(p1?.verified_date).toBeInstanceOf(Date);
      expect(p2?.timeout_date).toBeInstanceOf(Date);
      expect(p3?.frozen_date).toBeInstanceOf(Date);
    });
  });

  describe('getPatientContext', () => {
    it('should return specific patient context', async () => {
      const mockProc = {
        stdout: { on: jest.fn() },
        stderr: { on: jest.fn() },
        on: jest.fn((event: string, cb: (code: number) => void) => {
          if (event === 'close') cb(0);
        }),
        kill: jest.fn(),
      };
      mockSpawn.mockReturnValue(mockProc as any);
      mockFsExistsSync.mockReturnValue(true);
      mockFsReadFileSync.mockReturnValue(JSON.stringify(mockMergeOutput));

      const context = await bridge.getPatientContext('P001');

      expect(context).not.toBeNull();
      expect(context?.patient_id).toBe('P001');
    });

    it('should return null when patient not found', async () => {
      const mockProc = {
        stdout: { on: jest.fn() },
        stderr: { on: jest.fn() },
        on: jest.fn((event: string, cb: (code: number) => void) => {
          if (event === 'close') cb(0);
        }),
        kill: jest.fn(),
      };
      mockSpawn.mockReturnValue(mockProc as any);
      mockFsExistsSync.mockReturnValue(true);
      mockFsReadFileSync.mockReturnValue(JSON.stringify(mockMergeOutput));

      const context = await bridge.getPatientContext('NONEXISTENT');

      expect(context).toBeNull();
    });
  });
});

describe('createIntegrationBridge', () => {
  it('should create bridge with partial config', () => {
    const { createIntegrationBridge: createBridge } = require('../IntegrationBridge');
    const bridge = createBridge({ dataDir: '/custom' });
    expect(bridge.getConfig().dataDir).toBe('/custom');
  });
});