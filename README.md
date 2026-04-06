# 医保资格状态机实时追踪系统

## 项目概述

医保资格状态机实时追踪系统 — 将医保资格核查规则建模为有限状态机，对在院病人实时计算状态转移，触发阈值告警并推送至护士站大屏和CLI工具。

## 核心功能

- **FSM 状态机引擎**：将医保资格核查规则建模为有限状态机，支持 REGISTERED → VERIFIED → PENDING_CONFIRM → TIMEOUT → FROZEN → DISCHARGED 等状态转换
- **多源数据适配**：Python 数据适配层连接 HIS 系统与医保平台，聚合病人资格状态
- **告警规则引擎**：基于规则引擎实现超时未核查告警、状态冻结告警、即将冻结预警（提前24h）
- **CLI 管理工具**：支持 status、list、alert、export 等命令，方便医保办人员日常查询
- **Web Dashboard**：实时状态概览大屏，病人列表按状态分色，告警面板按级别区分

## 技术栈

- **TypeScript/Node.js**：核心引擎、CLI、API 服务
- **Python**：数据适配层（HIS、医保平台数据读取）
- **Express**：REST API 服务
- **Winston**：结构化日志

## 系统架构

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           医保资格状态机实时追踪系统                              │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  ┌──────────────┐     ┌──────────────┐     ┌──────────────────────────┐   │
│  │   HIS 系统    │     │  医保平台     │     │   外部数据源              │   │
│  │  (住院病人)   │     │  (资格核查)   │     │   (模拟/测试数据)         │   │
│  └──────┬───────┘     └──────┬───────┘     └──────────┬───────────────┘   │
│         │                     │                        │                   │
│         └─────────────────────┼────────────────────────┘                   │
│                               ▼                                            │
│                    ┌─────────────────────┐                                │
│                    │  Python 数据适配层   │                                │
│                    │  his_adapter.py     │                                │
│                    │  insurance_adapter  │                                │
│                    └──────────┬──────────┘                                │
│                               │                                            │
│                               ▼                                            │
│                    ┌─────────────────────┐                                │
│                    │  IntegrationBridge  │                                │
│                    │  (Node.js/Python    │                                │
│                    │   进程通信)          │                                │
│                    └──────────┬──────────┘                                │
│                               │                                            │
│         ┌─────────────────────┼─────────────────────┐                      │
│         ▼                     ▼                     ▼                      │
│  ┌─────────────┐      ┌─────────────┐      ┌─────────────┐              │
│  │ FSM 引擎    │      │ 告警引擎     │      │ 配置管理     │              │
│  │             │      │             │      │             │              │
│  │ 状态计算     │─────▶│ 规则评估     │      │ YAML+ENV   │              │
│  │ 状态转移     │      │ 告警生成     │      │ 阈值配置     │              │
│  └──────┬──────┘      └──────┬──────┘      └─────────────┘              │
│         │                     │                                           │
│         └─────────────────────┼───────────────────────────────────────────┤
│                               ▼                                           │
│  ┌─────────────────────────────────────────────────────────────────────┐  │
│  │                        数据展示层                                     │  │
│  ├─────────────────────────────────────────────────────────────────────┤  │
│  │  ┌─────────────────┐                    ┌─────────────────────────┐ │  │
│  │  │   CLI 工具       │                    │   Web Dashboard          │ │  │
│  │  │                 │                    │                          │ │  │
│  │  │ status/list     │                    │  实时状态大屏             │ │  │
│  │  │ alert/export    │                    │  病人列表/告警面板         │ │  │
│  │  │ config/rules    │                    │  自动刷新(60秒)           │ │  │
│  │  └─────────────────┘                    └─────────────────────────┘ │  │
│  └─────────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────┘
```

## 核心概念

### 状态机模型

系统将医保资格核查建模为有限状态机（FSM），每个病人在任意时刻处于以下状态之一：

| 状态 | 中文含义 | 说明 |
|------|---------|------|
| `REGISTERED` | 已登记 | 病人入院登记，医保资格待核查 |
| `VERIFIED` | 已核查 | 医保资格已核实，有效 |
| `PENDING_CONFIRM` | 待确认 | 医保资格存疑，需人工确认 |
| `TIMEOUT` | 已超时 | 核查超时（默认3天未核查） |
| `FROZEN` | 已冻结 | 长期未确认，资格冻结 |
| `DISCHARGED` | 已出院 | 病人已出院 |

### 状态转移规则

```
                              ┌───────────────────────────────┐
                              │                               │
                              ▼                               │
┌───────────┐    核查完成     ┌───────────┐    需人工确认     ┌───────────────────┐
│ REGISTERED│───────────────▶│  VERIFIED │◀───────────────│ PENDING_CONFIRM   │
│  (已登记)  │                │  (已核查)  │    人工确认通过  │    (待确认)        │
└───────────┘                └───────────┘───────────────────┴───────────────────┘
      │                            │                              │
      │ 超时未核查(默认3天)          │ 重新需核查                   │
      ▼                            ▼                              │
┌───────────┐                ┌───────────┐                       │
│  TIMEOUT  │────────────────▶│ REGISTERED│                       │
│  (已超时)  │    再次登记      │  (重新登记)│                       │
└───────────┘                └───────────┘                       │
      │                                                         │
      │ 长期未处理(超时后默认1天)                                  │
      ▼                                                         │
┌───────────┐                                                   │
│  FROZEN   │◀──────────────────────────────────────────────────┘
│  (已冻结)  │              需解冻处理
└───────────┘
      │
      │ 出院
      ▼
┌───────────┐
│ DISCHARGED│
│  (已出院)  │
└───────────┘
```

### 状态阈值配置

| 转移路径 | 默认阈值 | 说明 |
|---------|---------|------|
| REGISTERED → VERIFIED | 3天 | 登记后未核查的超时时间 |
| VERIFIED → PENDING_CONFIRM | 1天 | 需人工确认的宽限期 |
| TIMEOUT → FROZEN | 1天 | 超时后冻结的宽限期 |

### 告警规则

| 规则类型 | 触发条件 | 级别 |
|---------|---------|------|
| 超时告警 | REGISTERED 状态超过阈值未核查 | WARNING |
| 冻结告警 | 状态变为 FROZEN | CRITICAL |
| 即将冻结预警 | TIMEOUT 状态即将达到冻结阈值（提前24h） | INFO |

## 核心模块

```
src/
├── engine/          # FSM 状态机核心引擎
├── adapters/        # Python 数据适配层（集成桥接）
├── alerting/         # 告警规则引擎
├── cli/             # Commander.js CLI 工具
├── dashboard/        # Express API + 前端大屏
└── utils/           # 公共工具（日志等）
```

## 快速开始

### 环境要求

- Node.js 18+
- Python 3.11+
- npm 或 yarn

### 安装依赖

```bash
# Node.js 依赖
npm install

# Python 依赖
pip install -r requirements.txt
```

### 生成模拟数据

```bash
python -m src.adapters.adapter_main --input data --output data/output.json
```

### 运行 CLI

```bash
# 查询单个病人状态
npm run cli -- status <patient_id>

# 列出所有病人
npm run cli -- list

# 查看告警
npm run cli -- alert

# dry-run 模式（不写数据只输出告警预览）
npm run cli -- alert --dry-run

# 指定数据目录（使用其他数据集）
npm run cli -- list --dry-run --data-dir data
```

### 示例数据生成器

项目提供了两个数据生成器，用于测试 FSM 边界场景和随机数据：

```bash
# 生成边缘场景数据（刚好超时、即将冻结、连续多次转移等）
python tools/generate_edge_cases.py

# 生成随机数据（50-200条不同状态组合）
python tools/generate_random_data.py --count 100
```

生成的数据文件位于 `data/` 目录：
- `his_edge_cases.csv` / `insurance_edge_cases.csv` — 边缘场景数据（20条）
- `his_random_100.csv` / `insurance_random_100.csv` — 随机测试数据（100条）

使用生成的数据进行 dry-run 测试：
```bash
# 备份当前数据
cp data/his_patients.csv data/his_patients.csv.bak
cp data/insurance_status.csv data/insurance_status.csv.bak

# 使用边缘场景数据
cp data/his_edge_cases.csv data/his_patients.csv
cp data/insurance_edge_cases.csv data/insurance_status.csv
npm run cli -- alert --dry-run

# 使用随机数据
cp data/his_random_100.csv data/his_patients.csv
cp data/insurance_random_100.csv data/insurance_status.csv
npm run cli -- list --dry-run

# 恢复原始数据
mv data/his_patients.csv.bak data/his_patients.csv
mv data/insurance_status.csv.bak data/insurance_status.csv
```

### 启动 Dashboard

```bash
npm run dashboard
```

访问 http://localhost:3000 查看实时状态大屏。

## CLI 命令参考

| 命令 | 说明 |
|------|------|
| `status <patient_id>` | 查询单个病人当前状态和历史 |
| `list [--status=<status>]` | 列出某状态所有病人 |
| `alert` | 显示所有活跃告警 |
| `export --format json\|csv` | 导出告警报告 |
| `config get/set/show` | 配置管理 |
| `rules` | 列出所有告警规则 |

## API 接口

完整 API 文档请参考 [docs/openapi.yaml](docs/openapi.yaml)，可使用 [Redoc](https://redocly.github.io/redoc/) 或 [Swagger UI](https://swagger.io/tools/swagger-ui/) 渲染。

| 端点 | 说明 |
|------|------|
| `GET /api/patients` | 病人列表（支持 status 过滤） |
| `GET /api/patients/:id` | 单个病人详情（含状态历史） |
| `GET /api/alerts` | 所有告警（含多维度过滤） |
| `GET /api/stats` | 统计摘要 |
| `GET /api/statuses` | 所有可能的状态及中文标签 |
| `GET /api/health` | 健康检查 |
| `POST /api/alerts/:id/acknowledge` | 确认告警 |

## 配置说明

配置文件：`config.yaml`

主要配置项：
- 状态转移超时阈值
- 告警规则参数
- 科室映射表

环境变量模板：`.env.example`

## 项目结构

```
insurance-eligibility-fsm/
├── src/
│   ├── engine/       # FSM 核心引擎
│   ├── adapters/     # 数据适配层
│   ├── alerting/     # 告警引擎
│   ├── cli/          # CLI 工具
│   ├── dashboard/    # Web 服务
│   └── utils/        # 公共工具
├── data/             # 模拟数据
├── tests/            # 测试用例
├── public/           # 前端静态资源
├── README.md
├── package.json
└── requirements.txt
```

## 使用场景

本系统适用于：

- **医保办**：日常核查病人医保资格状态，处理超时和冻结告警
- **护士站**：实时查看本科室病人资格状态，发现问题及时处理
- **信息科**：系统集成，监控数据同步状态

## 常见问题

### Q: 如何修改状态转移的时间阈值？

编辑 `config.yaml` 中的 `thresholds` 部分：

```yaml
thresholds:
  registered_to_verified_days: 3    # 登记→已核查的默认天数
  verified_to_pending_confirm_days: 1  # 已核查→待确认的默认天数
  timeout_to_frozen_hours: 24       # 超时→冻结的小时数
```

### Q: 如何添加新的告警规则？

在 `config.yaml` 中添加新的规则：

```yaml
alerting:
  rules:
    - type: CUSTOM_RULE
      threshold: 72  # 自定义阈值（小时）
      level: WARNING
      message: "自定义告警：超过72小时未处理"
```

### Q: 如何连接真实的 HIS 系统？

1. 修改 `src/adapters/his_adapter.py`，实现读取真实 HIS 数据源的逻辑
2. 修改 `src/adapters/insurance_platform_adapter.py`，实现读取真实医保平台 API
3. 配置数据同步（参考 `sync.ts`）

### Q: CLI 输出是 JSON 格式，如何解析？

```bash
# 导出为 JSON 文件
npm run cli -- alert --json > alerts.json

# 或使用 export 命令
npm run cli -- export --format json --output alerts.json --alerts
```

### Q: Dashboard 刷新频率可以调整吗？

可以。修改 `public/dashboard.js` 中的刷新间隔：

```javascript
// 默认 60 秒
const AUTO_REFRESH_INTERVAL = 60000;
```

### Q: 如何查看历史告警？

告警历史存储在 `logs/alerts.log`（JSON 格式）。使用 `export` 命令可以导出历史告警：

```bash
npm run cli -- export --format json --output history.json --alerts
```

### Q: 状态机引擎覆盖率高吗？

是的。FSM 引擎测试覆盖率超过 96%，包括所有状态转移路径和边界条件。

### Q: 如何在 Docker 中使用 dry-run 模式？

```bash
docker-compose run --rm -e DRY_RUN=true insurance-eligibility-fsm node dist/index.js alert
```

### Q: 支持多语言输出吗？

目前支持中文和英文界面。CLI 默认使用中文，Web Dashboard 支持通过浏览器 Accept-Language 自动切换。

## Docker 部署

### 前置要求

- Docker 20.10+
- Docker Compose 2.0+

### 快速启动

```bash
# 构建并启动服务（后台运行）
docker-compose up -d

# 查看服务状态
docker-compose ps

# 查看日志
docker-compose logs -f

# 停止服务
docker-compose down
```

### 访问 Dashboard

服务启动后，访问 http://localhost:3000 查看实时状态大屏。

### 使用 CLI 工具

```bash
# 进入 CLI 容器（一次性命令）
docker-compose run --rm insurance-eligibility-cli list

# 或在运行中的容器内执行
docker-compose exec insurance-eligibility-fsm node dist/index.js status P000001

# dry-run 模式（不写数据，只输出告警预览）
docker-compose run --rm -e DRY_RUN=true insurance-eligibility-fsm node dist/index.js alert
```

### 数据持久化

Docker Compose 使用命名卷 `fsm-data` 和 `fsm-logs` 持久化数据：

- `/app/data` - 病人数据和模拟数据
- `/app/logs` - 应用日志

### 环境变量配置

可以在 `docker-compose.yml` 中修改环境变量，或创建 `.env` 文件：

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

### 构建自定义镜像

```bash
# 构建镜像
docker build -t insurance-eligibility-fsm:latest .

# 运行自定义镜像
docker run -d \
  -p 3000:3000 \
  -v $(pwd)/data:/app/data \
  -v $(pwd)/logs:/app/logs \
  --name insurance-fsm \
  insurance-eligibility-fsm:latest
```

---

## 支持作者

如果您觉得这个项目对您有帮助，欢迎打赏支持！
Wechat:gdgdmp
![Buy Me a Coffee](buymeacoffee.png)

**Buy me a coffee (crypto)**

| 币种 | 地址 |
|------|------|
| BTC | `bc1qc0f5tv577z7yt59tw8sqaq3tey98xehy32frzd` |
| ETH / USDT | `0x3b7b6c47491e4778157f0756102f134d05070704` |
| SOL | `6Xuk373zc6x6XWcAAuqvbWW92zabJdCmN3CSwpsVM6sd` |
