# Medical Insurance Eligibility FSM Real-Time Tracking System

## Project Overview

A real-time tracking system that models medical insurance eligibility verification rules as a finite state machine (FSM), calculates state transitions for in-hospital patients in real time, triggers threshold alerts, and pushes notifications to nurse station dashboards and CLI tools.

## Core Features

- **FSM Engine**: Models medical insurance eligibility verification rules as a finite state machine, supporting transitions such as REGISTERED → VERIFIED → PENDING_CONFIRM → TIMEOUT → FROZEN → DISCHARGED
- **Multi-Source Data Adapters**: Python data adapter layer connects HIS systems and insurance platforms, aggregating patient eligibility statuses
- **Alert Rule Engine**: Implements timeout unverified alerts, status freeze alerts, and upcoming freeze warnings (24h in advance) based on a rule engine
- **CLI Management Tool**: Supports commands like status, list, alert, and export for daily queries by medical insurance office staff
- **Web Dashboard**: Real-time status overview screen, patient list color-coded by status, alert panel categorized by severity

## Tech Stack

- **TypeScript/Node.js**: Core engine, CLI, API service
- **Python**: Data adapter layer (HIS, insurance platform data reading)
- **Express**: REST API service
- **Winston**: Structured logging

## System Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│              Medical Insurance Eligibility FSM Real-Time Tracking System      │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  ┌──────────────┐     ┌──────────────┐     ┌──────────────────────────┐   │
│  │   HIS System │     │ Insurance    │     │   External Data Sources   │   │
│  │  (Inpatient) │     │ Platform     │     │   (Simulated/Test Data)  │   │
│  └──────┬───────┘     └──────┬───────┘     └──────────┬───────────────┘   │
│         │                     │                        │                   │
│         └─────────────────────┼────────────────────────┘                   │
│                               ▼                                            │
│                    ┌─────────────────────┐                                │
│                    │  Python Data       │                                │
│                    │  Adapter Layer     │                                │
│                    │  his_adapter.py    │                                │
│                    │  insurance_adapter │                                │
│                    └──────────┬──────────┘                                │
│                               │                                            │
│                               ▼                                            │
│                    ┌─────────────────────┐                                │
│                    │  IntegrationBridge │                                │
│                    │  (Node.js/Python   │                                │
│                    │   IPC)             │                                │
│                    └──────────┬──────────┘                                │
│                               │                                            │
│         ┌─────────────────────┼─────────────────────┐                      │
│         ▼                     ▼                     ▼                      │
│  ┌─────────────┐      ┌─────────────┐      ┌─────────────┐              │
│  │ FSM Engine  │      │ Alert      │      │ Config      │              │
│  │             │      │ Engine     │      │ Management  │              │
│  │ State       │─────▶│ Rule       │      │ YAML+ENV    │              │
│  │ Calculation │      │ Evaluation  │      │ Threshold   │              │
│  │ State       │      │ Alert       │      │ Config      │              │
│  │ Transition  │      │ Generation  │      │             │              │
│  └──────┬──────┘      └──────┬──────┘      └─────────────┘              │
│         │                     │                                           │
│         └─────────────────────┼───────────────────────────────────────────┤
│                               ▼                                           │
│  ┌─────────────────────────────────────────────────────────────────────┐  │
│  │                        Data Presentation Layer                        │  │
│  ├─────────────────────────────────────────────────────────────────────┤  │
│  │  ┌─────────────────┐                    ┌─────────────────────────┐ │  │
│  │  │   CLI Tool       │                    │   Web Dashboard          │ │  │
│  │  │                 │                    │                          │ │  │
│  │  │ status/list     │                    │  Real-time Dashboard     │ │  │
│  │  │ alert/export    │                    │  Patient List/Alert Panel │ │  │
│  │  │ config/rules    │                    │  Auto Refresh (60s)      │ │  │
│  │  └─────────────────┘                    └─────────────────────────┘ │  │
│  └─────────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────┘
```

## Core Concepts

### State Machine Model

The system models medical insurance eligibility verification as a finite state machine (FSM), where each patient is in one of the following states at any given time:

| State | Description | Notes |
|------|-------------|-------|
| `REGISTERED` | Registered | Patient admitted, insurance eligibility pending verification |
| `VERIFIED` | Verified | Insurance eligibility confirmed, valid |
| `PENDING_CONFIRM` | Pending Confirmation | Insurance eligibility in question, requires manual confirmation |
| `TIMEOUT` | Timeout | Verification timed out (default: 3 days without verification) |
| `FROZEN` | Frozen | Long-term unconfirmed, eligibility frozen |
| `DISCHARGED` | Discharged | Patient discharged |

### State Transition Rules

```
                              ┌───────────────────────────────┐
                              │                               │
                              ▼                               │
┌───────────┐    Verified    ┌───────────┐   Needs Manual    ┌───────────────────┐
│ REGISTERED│───────────────▶│  VERIFIED │◀───────────────│ PENDING_CONFIRM   │
│           │                │           │  Confirmed      │                   │
└───────────┘                └───────────┘───────────────────┴───────────────────┘
      │                            │                              │
      │ Timeout (default 3 days)   │ Re-requires Verification     │
      ▼                            ▼                              │
┌───────────┐                ┌───────────┐                       │
│  TIMEOUT  │────────────────▶│ REGISTERED│                       │
│           │    Re-register  │           │                       │
└───────────┘                └───────────┘                       │
      │                                                         │
      │ Long-term inaction (default 1 day after timeout)         │
      ▼                                                         │
┌───────────┐                                                   │
│  FROZEN   │◀──────────────────────────────────────────────────┘
│           │              Requires Thaw Processing
└───────────┘
      │
      │ Discharged
      ▼
┌───────────┐
│ DISCHARGED│
└───────────┘
```

### State Threshold Configuration

| Transition Path | Default Threshold | Description |
|-----------------|-------------------|-------------|
| REGISTERED → VERIFIED | 3 days | Timeout for unverified after registration |
| VERIFIED → PENDING_CONFIRM | 1 day | Grace period for manual confirmation |
| TIMEOUT → FROZEN | 1 day | Grace period before freezing after timeout |

### Alert Rules

| Rule Type | Trigger Condition | Severity |
|-----------|-------------------|----------|
| Timeout Alert | REGISTERED state exceeds threshold without verification | WARNING |
| Freeze Alert | Status changes to FROZEN | CRITICAL |
| Upcoming Freeze Warning | TIMEOUT state approaching freeze threshold (24h in advance) | INFO |

## Core Modules

```
src/
├── engine/          # FSM core engine
├── adapters/        # Python data adapter layer (integration bridge)
├── alerting/         # Alert rule engine
├── cli/             # Commander.js CLI tool
├── dashboard/        # Express API + frontend dashboard
└── utils/           # Common utilities (logging, etc.)
```

## Quick Start

### Environment Requirements

- Node.js 18+
- Python 3.11+
- npm or yarn

### Install Dependencies

```bash
# Node.js dependencies
npm install

# Python dependencies
pip install -r requirements.txt
```

### Generate Simulated Data

```bash
python -m src.adapters.adapter_main --input data --output data/output.json
```

### Run CLI

```bash
# Query single patient status
npm run cli -- status <patient_id>

# List all patients
npm run cli -- list

# View alerts
npm run cli -- alert

# dry-run mode (no data write, alert preview only)
npm run cli -- alert --dry-run

# Specify data directory (use other dataset)
npm run cli -- list --dry-run --data-dir data
```

### Sample Data Generators

The project provides two data generators for testing FSM edge cases and random data:

```bash
# Generate edge case data (just-in-time timeout, about-to-freeze, consecutive multiple transitions, etc.)
python tools/generate_edge_cases.py

# Generate random data (50-200 records with different state combinations)
python tools/generate_random_data.py --count 100
```

Generated data files are located in the `data/` directory:
- `his_edge_cases.csv` / `insurance_edge_cases.csv` — Edge case data (20 records)
- `his_random_100.csv` / `insurance_random_100.csv` — Random test data (100 records)

Use generated data for dry-run testing:
```bash
# Backup current data
cp data/his_patients.csv data/his_patients.csv.bak
cp data/insurance_status.csv data/insurance_status.csv.bak

# Use edge case data
cp data/his_edge_cases.csv data/his_patients.csv
cp data/insurance_edge_cases.csv data/insurance_status.csv
npm run cli -- alert --dry-run

# Use random data
cp data/his_random_100.csv data/his_patients.csv
cp data/insurance_random_100.csv data/insurance_status.csv
npm run cli -- list --dry-run

# Restore original data
mv data/his_patients.csv.bak data/his_patients.csv
mv data/insurance_status.csv.bak data/insurance_status.csv
```

### Start Dashboard

```bash
npm run dashboard
```

Visit http://localhost:3000 to view the real-time status dashboard.

## CLI Command Reference

| Command | Description |
|---------|-------------|
| `status <patient_id>` | Query current status and history of a single patient |
| `list [--status=<status>]` | List all patients with a specific status |
| `alert` | Display all active alerts |
| `export --format json\|csv` | Export alert report |
| `config get/set/show` | Configuration management |
| `rules` | List all alert rules |

## API Endpoints

For complete API documentation, refer to [docs/openapi.yaml](docs/openapi.yaml), which can be rendered using [Redoc](https://redocly.github.io/redoc/) or [Swagger UI](https://swagger.io/tools/swagger-ui/).

| Endpoint | Description |
|----------|-------------|
| `GET /api/patients` | Patient list (supports status filtering) |
| `GET /api/patients/:id` | Single patient details (with status history) |
| `GET /api/alerts` | All alerts (with multi-dimensional filtering) |
| `GET /api/stats` | Statistics summary |
| `GET /api/statuses` | All possible statuses with Chinese labels |
| `GET /api/health` | Health check |
| `POST /api/alerts/:id/acknowledge` | Acknowledge alert |

## Configuration

Configuration file: `config.yaml`

Main configuration items:
- State transition timeout thresholds
- Alert rule parameters
- Department mapping table

Environment variable template: `.env.example`

## Project Structure

```
insurance-eligibility-fsm/
├── src/
│   ├── engine/       # FSM core engine
│   ├── adapters/     # Data adapter layer
│   ├── alerting/     # Alert engine
│   ├── cli/          # CLI tool
│   ├── dashboard/    # Web service
│   └── utils/        # Common utilities
├── data/             # Simulated data
├── tests/            # Test cases
├── public/           # Frontend static assets
├── README.md
├── package.json
└── requirements.txt
```

## Use Cases

This system is suitable for:

- **Medical Insurance Office**: Daily verification of patient insurance eligibility status, handling timeout and freeze alerts
- **Nurse Station**: Real-time viewing of departmental patient eligibility status, timely handling of issues
- **IT Department**: System integration, monitoring data synchronization status

## FAQ

### Q: How to modify state transition time thresholds?

Edit the `thresholds` section in `config.yaml`:

```yaml
thresholds:
  registered_to_verified_days: 3    # Days for REGISTERED → VERIFIED
  verified_to_pending_confirm_days: 1  # Days for VERIFIED → PENDING_CONFIRM
  timeout_to_frozen_hours: 24       # Hours for TIMEOUT → FROZEN
```

### Q: How to add a new alert rule?

Add a new rule in `config.yaml`:

```yaml
alerting:
  rules:
    - type: CUSTOM_RULE
      threshold: 72  # Custom threshold (hours)
      level: WARNING
      message: "Custom alert: Unprocessed for over 72 hours"
```

### Q: How to connect to a real HIS system?

1. Modify `src/adapters/his_adapter.py` to implement logic for reading real HIS data sources
2. Modify `src/adapters/insurance_platform_adapter.py` to implement reading from real insurance platform API
3. Configure data synchronization (refer to `sync.ts`)

### Q: CLI outputs JSON format, how to parse?

```bash
# Export as JSON file
npm run cli -- alert --json > alerts.json

# Or use the export command
npm run cli -- export --format json --output alerts.json --alerts
```

### Q: Can the Dashboard refresh frequency be adjusted?

Yes. Modify the refresh interval in `public/dashboard.js`:

```javascript
// Default 60 seconds
const AUTO_REFRESH_INTERVAL = 60000;
```

### Q: How to view historical alerts?

Alert history is stored in `logs/alerts.log` (JSON format). Use the `export` command to export historical alerts:

```bash
npm run cli -- export --format json --output history.json --alerts
```

### Q: Is the FSM engine coverage high?

Yes. The FSM engine test coverage exceeds 96%, including all state transition paths and boundary conditions.

### Q: How to use dry-run mode in Docker?

```bash
docker-compose run --rm -e DRY_RUN=true insurance-eligibility-fsm node dist/index.js alert
```

### Q: Does it support multilingual output?

Currently supports Chinese and English interfaces. CLI uses Chinese by default, and the Web Dashboard supports automatic language switching via browser Accept-Language header.

## Docker Deployment

### Prerequisites

- Docker 20.10+
- Docker Compose 2.0+

### Quick Start

```bash
# Build and start services (background)
docker-compose up -d

# View service status
docker-compose ps

# View logs
docker-compose logs -f

# Stop services
docker-compose down
```

### Access Dashboard

After services start, visit http://localhost:3000 to view the real-time status dashboard.

### Using CLI Tools

```bash
# Run CLI container (one-time command)
docker-compose run --rm insurance-eligibility-cli list

# Or execute inside running container
docker-compose exec insurance-eligibility-fsm node dist/index.js status P000001

# dry-run mode (no data write, alert preview only)
docker-compose run --rm -e DRY_RUN=true insurance-eligibility-fsm node dist/index.js alert
```

### Data Persistence

Docker Compose uses named volumes `fsm-data` and `fsm-logs` for data persistence:

- `/app/data` - Patient data and simulated data
- `/app/logs` - Application logs

### Environment Variable Configuration

You can modify environment variables in `docker-compose.yml` or create a `.env` file:

```env
PYTHON_PATH=python3
DATA_DIR=/app/data
LOG_LEVEL=info
PORT=3000
HOST=0.0.0.0
SYNC_INTERVAL=60
CONFIG_PATH=/app/config.yaml
NOTIFICATION_CHANNELS=console,file,api
DRY_RUN=false
```

### Build Custom Image

```bash
# Build image
docker build -t insurance-eligibility-fsm:latest .

# Run custom image
docker run -d \
  -p 3000:3000 \
  -v $(pwd)/data:/app/data \
  -v $(pwd)/logs:/app/logs \
  --name insurance-fsm \
  insurance-eligibility-fsm:latest
```

---

## Support the Author

If you find this project helpful, feel free to buy me a coffee! ☕

![Buy Me a Coffee](buymeacoffee.png)

**Buy me a coffee (crypto)**

| Chain | Address |
|-------|---------|
| BTC | `bc1qc0f5tv577z7yt59tw8sqaq3tey98xehy32frzd` |
| ETH / USDT | `0x3b7b6c47491e4778157f0756102f134d05070704` |
| SOL | `6Xuk373zc6x6XWcAAuqvbWW92zabJdCmN3CSwpsVM6sd` |
