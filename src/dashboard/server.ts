/**
 * Dashboard Server - Express REST API for Web Dashboard
 * 仪表盘服务 - Web 仪表盘的 Express REST API
 */

import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { DashboardStateStore } from './stateStore.js';
import { loadAllData } from '../cli/dataLoader.js';
import { PatientStatus, PatientSnapshot } from '../engine/types.js';
import { AlertLevel } from '../alerting/types.js';
import { getAlertingManager } from '../alerting/AlertingManager.js';
import { getLogger } from '../utils/logger.js';

const logger = getLogger();
const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());

// Serve static files from public directory
app.use(express.static('public'));

// Initialize state store
const stateStore = DashboardStateStore.getInstance();

// Initialize alerting manager and register channels
const alertingManager = getAlertingManager();
logger.info('Notification channels registered', {
  channels: alertingManager.getEnabledChannels(),
});

// Load data on startup
function initializeData(): void {
  try {
    const { contexts } = loadAllData();
    if (contexts.length > 0) {
      stateStore.loadContexts(contexts);
      stateStore.evaluateAllAlerts();
      logger.info('Patient data loaded', { count: contexts.length });
    } else {
      logger.warn('No patient data found, please run data generator first');
    }
  } catch (error) {
    logger.error('Data loading failed', { error: error instanceof Error ? error.message : String(error) });
  }
}

// Initialize on module load
initializeData();

// Health check endpoint
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

/**
 * GET /api/patients
 * List patients with optional filters and pagination
 * Query params:
 *   - status: Filter by patient status
 *   - department: Filter by department
 *   - page: Page number (default: 1)
 *   - pageSize: Items per page (default: 50, max: 100)
 */
app.get('/api/patients', (req: Request, res: Response) => {
  try {
    const { status, department, page, pageSize } = req.query;

    // Parse query parameters
    const statusFilter = status as string | undefined;
    const departmentFilter = department as string | undefined;
    const pageNum = Math.max(1, parseInt(page as string, 10) || 1);
    const pageSizeNum = Math.min(100, Math.max(1, parseInt(pageSize as string, 10) || 50));

    // Convert status string to PatientStatus enum
    let statusEnum: PatientStatus | undefined;
    if (statusFilter) {
      const upperStatus = statusFilter.toUpperCase();
      if (Object.values(PatientStatus).includes(upperStatus as PatientStatus)) {
        statusEnum = upperStatus as PatientStatus;
      }
    }

    const result = stateStore.getAllPatients({
      status: statusEnum,
      department: departmentFilter,
      page: pageNum,
      pageSize: pageSizeNum,
    });

    // Transform patients for API response
    const patientsResponse = result.patients.map((p) => ({
      patient_id: p.patient_id,
      name: p.name,
      department: p.department,
      current_status: p.current_status,
      days_in_current_state: Math.round(p.days_in_current_state * 10) / 10,
      state_entered_at: p.state_entered_at,
      insurance_type: p.insurance_type,
      admission_date: p.admission_date,
    }));

    res.json({
      patients: patientsResponse,
      pagination: {
        page: result.page,
        pageSize: result.pageSize,
        total: result.total,
        totalPages: Math.ceil(result.total / result.pageSize),
      },
    });
  } catch (error) {
    logger.error('API error', { endpoint: '/api/patients', error: error instanceof Error ? error.message : String(error) });
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /api/patients/:id
 * Get single patient details with state history timeline
 */
app.get('/api/patients/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const patient = stateStore.getPatient(id);

    if (!patient) {
      res.status(404).json({ error: 'Patient not found' });
      return;
    }

    // Get state history
    const fsmEngine = stateStore.getFSMEngine();
    const transitions = fsmEngine.getStateHistory(id);

    // Get alerts for this patient
    const alerts = stateStore.getAllAlerts({ patientId: id });

    // Build timeline
    const timeline = buildTimeline(patient, transitions);

    res.json({
      patient: {
        patient_id: patient.patient_id,
        name: patient.name,
        department: patient.department,
        current_status: patient.current_status,
        days_in_current_state: Math.round(patient.days_in_current_state * 10) / 10,
        state_entered_at: patient.state_entered_at,
        insurance_type: patient.insurance_type,
        admission_date: patient.admission_date,
      },
      timeline,
      alerts: alerts.map((a) => ({
        id: a.id,
        level: AlertLevel[a.level],
        message: a.message,
        timestamp: a.timestamp,
        acknowledged: a.acknowledged,
        acknowledged_by: a.acknowledged_by,
        acknowledged_at: a.acknowledged_at,
      })),
      context: {
        registered_date: patient.context.registered_date,
        verified_date: patient.context.verified_date,
        pending_confirm_date: patient.context.pending_confirm_date,
        timeout_date: patient.context.timeout_date,
        frozen_date: patient.context.frozen_date,
        discharged_date: patient.context.discharged_date,
        last_check_date: patient.context.last_check_date,
      },
    });
  } catch (error) {
    logger.error('API error', { endpoint: '/api/patients/:id', error: error instanceof Error ? error.message : String(error) });
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * Build patient timeline from transitions
 */
function buildTimeline(
  patient: PatientSnapshot,
  transitions: { from: PatientStatus; to: PatientStatus; timestamp: Date; reason?: string }[]
): Array<{
  status: PatientStatus;
  timestamp: Date;
  days_in_state: number;
  reason?: string;
}> {
  const timeline: Array<{
    status: PatientStatus;
    timestamp: Date;
    days_in_state: number;
    reason?: string;
  }> = [];

  // Add state history transitions
  for (const t of transitions) {
    timeline.push({
      status: t.to,
      timestamp: t.timestamp,
      days_in_state: 0,
      reason: t.reason,
    });
  }

  // Add current state at the end
  timeline.push({
    status: patient.current_status,
    timestamp: patient.state_entered_at,
    days_in_state: patient.days_in_current_state,
  });

  // Sort by timestamp
  timeline.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

  return timeline;
}

/**
 * GET /api/alerts
 * Get all alerts with optional filters
 * Query params:
 *   - level: Filter by alert level (INFO, WARNING, CRITICAL)
 *   - department: Filter by department
 *   - patient_id: Filter by patient ID
 *   - acknowledged: Filter by acknowledged status (true/false)
 */
app.get('/api/alerts', (req: Request, res: Response) => {
  try {
    const { level, department, patient_id, acknowledged } = req.query;

    // Parse level
    let levelEnum: AlertLevel | undefined;
    if (level) {
      const upperLevel = (level as string).toUpperCase();
      if (upperLevel === 'INFO') levelEnum = AlertLevel.INFO;
      else if (upperLevel === 'WARNING') levelEnum = AlertLevel.WARNING;
      else if (upperLevel === 'CRITICAL') levelEnum = AlertLevel.CRITICAL;
    }

    // Parse acknowledged
    let acknowledgedFilter: boolean | undefined;
    if (acknowledged !== undefined) {
      acknowledgedFilter = acknowledged === 'true';
    }

    const alerts = stateStore.getAllAlerts({
      level: levelEnum,
      department: department as string | undefined,
      patientId: patient_id as string | undefined,
      acknowledged: acknowledgedFilter,
    });

    res.json({
      alerts: alerts.map((a) => ({
        id: a.id,
        patient_id: a.patient_id,
        patient_name: a.patient_name,
        department: a.department,
        level: AlertLevel[a.level],
        rule_type: a.rule_type,
        message: a.message,
        timestamp: a.timestamp,
        acknowledged: a.acknowledged,
        acknowledged_by: a.acknowledged_by,
        acknowledged_at: a.acknowledged_at,
      })),
      total: alerts.length,
    });
  } catch (error) {
    logger.error('API error', { endpoint: '/api/alerts', error: error instanceof Error ? error.message : String(error) });
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * POST /api/alerts/:id/acknowledge
 * Acknowledge an alert
 * Body: { acknowledged_by?: string }
 */
app.post('/api/alerts/:id/acknowledge', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { acknowledged_by } = req.body;

    const success = stateStore.acknowledgeAlert(id, acknowledged_by);

    if (!success) {
      res.status(404).json({ error: 'Alert not found' });
      return;
    }

    res.json({ success: true, message: 'Alert acknowledged' });
  } catch (error) {
    logger.error('API error', { endpoint: '/api/alerts/:id/acknowledge', error: error instanceof Error ? error.message : String(error) });
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /api/stats
 * Get statistics summary
 */
app.get('/api/stats', (_req: Request, res: Response) => {
  try {
    const stats = stateStore.getStats();
    res.json(stats);
  } catch (error) {
    logger.error('API error', { endpoint: '/api/stats', error: error instanceof Error ? error.message : String(error) });
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /api/statuses
 * Get list of all possible patient statuses
 */
app.get('/api/statuses', (_req: Request, res: Response) => {
  const statuses = Object.values(PatientStatus).map((status) => ({
    value: status,
    label: getStatusLabel(status),
  }));
  res.json({ statuses });
});

/**
 * Get human-readable label for status
 */
function getStatusLabel(status: PatientStatus): string {
  switch (status) {
    case PatientStatus.REGISTERED:
      return '已登记';
    case PatientStatus.VERIFIED:
      return '已核查';
    case PatientStatus.PENDING_CONFIRM:
      return '待确认';
    case PatientStatus.TIMEOUT:
      return '已超时';
    case PatientStatus.FROZEN:
      return '已冻结';
    case PatientStatus.DISCHARGED:
      return '已出院';
    default:
      return status;
  }
}

// Error handling middleware
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  logger.error('Unhandled server error', { error: err.message, stack: err.stack });
  res.status(500).json({ error: 'Internal server error' });
});

// Start server
if (require.main === module) {
  app.listen(PORT, () => {
    logger.info('Dashboard server started', { port: PORT, api_url: `http://localhost:${PORT}/api` });
  });
}

export { app };
export default app;