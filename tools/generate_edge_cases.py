#!/usr/bin/env python3
"""Generate edge case test data for FSM state transitions.

Generates patients at exact boundary conditions:
1. REGISTERED at exactly 3-day threshold (2d23h59m - just under, 3d0h1s - just over)
2. TIMEOUT at exactly 24-hour threshold (23h59m - just under, 24h1s - just over)
3. Patients about to freeze (TIMEOUT for 23h, 24h exactly, 24h+1s)
4. Patients with multiple consecutive transitions
5. PENDING_CONFIRM at 2-day threshold

Usage:
    python tools/generate_edge_cases.py [--count N] [--output-dir DIR]
"""

import argparse
import csv
import random
import sys
from datetime import datetime, timedelta
from pathlib import Path

# Thresholds matching config.yaml
THRESHOLDS = {
    "registered_to_verified_days": 3,
    "verified_to_pending_confirm_days": 1,
    "pending_confirm_to_timeout_days": 2,
    "timeout_to_frozen_hours": 24,
}

# Chinese names
SURNAMES = ["王", "李", "张", "刘", "陈", "杨", "黄", "赵", "周", "吴"]
GIVEN_NAMES = ["伟", "芳", "娜", "敏", "静", "丽", "强", "磊", "军", "勇"]
DEPARTMENTS = ["内科", "外科", "儿科", "妇产科", "骨科", "神经科", "心内科", "呼吸科", "消化科", "肿瘤科"]
INSURANCE_TYPES = ["城镇职工基本医疗保险", "城镇居民基本医疗保险", "新型农村合作医疗", "自费"]
DIAGNOSES = ["急性上呼吸道感染", "支气管肺炎", "胃炎", "高血压", "冠心病", "糖尿病", "急性阑尾炎", "骨折", "脑梗死", "肺癌"]
PHYSICIANS = ["张医生", "李医生", "王医生", "刘医生", "陈医生"]


def generate_name() -> str:
    return random.choice(SURNAMES) + random.choice(GIVEN_NAMES)


def generate_patient_id(index: int) -> str:
    return f"E{index:06d}"


def generate_bed_number() -> str:
    floor = random.randint(1, 5)
    room = random.randint(1, 20)
    bed = random.randint(1, 4)
    return f"{floor}{room:02d}-{bed}"


def dtostr(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%d")


def generate_edge_case_his(patient_index: int, admission_date: datetime, department: str) -> dict:
    """Generate a HIS patient record for edge case testing."""
    return {
        "patient_id": generate_patient_id(patient_index),
        "name": generate_name(),
        "admission_date": dtostr(admission_date),
        "department": department,
        "insurance_type": random.choice(INSURANCE_TYPES),
        "bed_number": generate_bed_number(),
        "diagnosis": random.choice(DIAGNOSES),
        "attending_physician": random.choice(PHYSICIANS),
    }


def generate_edge_case_insurance(patient_id: str, check_status: str, check_date: datetime) -> dict:
    """Generate an insurance status record for edge case testing."""
    remarks_map = {
        "VERIFIED": ["核查通过，符合医保报销条件", "身份核实无误，医保资格有效"],
        "PENDING": ["待进一步核实住院信息", "需要补充病历资料"],
        "TIMEOUT": ["超过72小时未完成核查", "住院超过3天未进行资格核查"],
        "FROZEN": ["经查实存在违规就医行为", "医保卡出借他人使用"],
    }
    return {
        "patient_id": patient_id,
        "check_status": check_status,
        "check_date": dtostr(check_date),
        "checker": "李核查" if check_status != "PENDING" else None,
        "remarks": random.choice(remarks_map.get(check_status, [""])) if random.random() > 0.3 else None,
    }


def write_csv(records: list[dict], output_path: str, fieldnames: list[str]) -> None:
    with open(output_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(records)


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate edge case test data for FSM")
    parser.add_argument("--count", type=int, default=20, help="Number of edge case patients to generate")
    parser.add_argument("--output-dir", type=str, default=None, help="Output directory (default: data/)")
    args = parser.parse_args()

    # Determine output directory
    if args.output_dir:
        output_dir = Path(args.output_dir)
    else:
        # Try to find data/ relative to tools/
        script_dir = Path(__file__).parent
        project_dir = script_dir.parent
        output_dir = project_dir / "data"

    output_dir.mkdir(parents=True, exist_ok=True)

    now = datetime.now()

    his_records: list[dict] = []
    insurance_records: list[dict] = []
    patient_index = 1

    # Edge case 1: REGISTERED at exactly 3-day threshold boundary
    # Case 1a: Just under 3 days (2d23h59m)
    admission = now - timedelta(days=2, hours=23, minutes=59)
    dept = random.choice(DEPARTMENTS)
    his = generate_edge_case_his(patient_index, admission, dept)
    his_records.append(his)
    # No insurance check yet - stays REGISTERED
    insurance_records.append({
        "patient_id": his["patient_id"],
        "check_status": "PENDING",
        "check_date": dtostr(now - timedelta(days=10)),  # Never actually checked
        "checker": None,
        "remarks": "未发起核查",
    })
    patient_index += 1

    # Case 1b: Just over 3 days (3d0h1s)
    admission = now - timedelta(days=3, seconds=1)
    dept = random.choice(DEPARTMENTS)
    his = generate_edge_case_his(patient_index, admission, dept)
    his_records.append(his)
    insurance_records.append({
        "patient_id": his["patient_id"],
        "check_status": "TIMEOUT",
        "check_date": dtostr(now - timedelta(days=10)),
        "checker": None,
        "remarks": "超过72小时未完成核查",
    })
    patient_index += 1

    # Edge case 2: TIMEOUT at exactly 24-hour threshold boundary
    # Case 2a: Just under 24h in TIMEOUT (23h59m since verified_date)
    # This means: admitted 4+ days ago, verified 23h59m ago -> current state TIMEOUT but not yet frozen
    admission = now - timedelta(days=5)
    verified_date = now - timedelta(hours=23, minutes=59)
    dept = random.choice(DEPARTMENTS)
    his = generate_edge_case_his(patient_index, admission, dept)
    his_records.append(his)
    insurance_records.append({
        "patient_id": his["patient_id"],
        "check_status": "TIMEOUT",
        "check_date": dtostr(verified_date),
        "checker": "王核查",
        "remarks": "刚超时限，接近冻结边界",
    })
    patient_index += 1

    # Case 2b: Just over 24h in TIMEOUT (24h1s since verified_date) -> FROZEN
    admission = now - timedelta(days=5)
    verified_date = now - timedelta(hours=24, seconds=1)
    dept = random.choice(DEPARTMENTS)
    his = generate_edge_case_his(patient_index, admission, dept)
    his_records.append(his)
    insurance_records.append({
        "patient_id": his["patient_id"],
        "check_status": "FROZEN",
        "check_date": dtostr(verified_date),
        "checker": "赵核查",
        "remarks": "已冻结，医保账户暂停使用",
    })
    patient_index += 1

    # Edge case 3: About to freeze (exactly 24h in TIMEOUT)
    admission = now - timedelta(days=4)
    verified_date = now - timedelta(hours=24)
    dept = random.choice(DEPARTMENTS)
    his = generate_edge_case_his(patient_index, admission, dept)
    his_records.append(his)
    insurance_records.append({
        "patient_id": his["patient_id"],
        "check_status": "TIMEOUT",
        "check_date": dtostr(verified_date),
        "checker": "刘核查",
        "remarks": "即将冻结（刚好24小时）",
    })
    patient_index += 1

    # Edge case 4: About to freeze (23h in TIMEOUT - frozen warning should fire)
    admission = now - timedelta(days=4)
    verified_date = now - timedelta(hours=23)
    dept = random.choice(DEPARTMENTS)
    his = generate_edge_case_his(patient_index, admission, dept)
    his_records.append(his)
    insurance_records.append({
        "patient_id": his["patient_id"],
        "check_status": "TIMEOUT",
        "check_date": dtostr(verified_date),
        "checker": "陈核查",
        "remarks": "冻结预警，接近24小时阈值",
    })
    patient_index += 1

    # Edge case 5: PENDING_CONFIRM at 2-day threshold
    # Case 5a: Just under 2 days
    admission = now - timedelta(days=4)
    verified_date = now - timedelta(days=1, hours=23, minutes=59)
    dept = random.choice(DEPARTMENTS)
    his = generate_edge_case_his(patient_index, admission, dept)
    his_records.append(his)
    insurance_records.append({
        "patient_id": his["patient_id"],
        "check_status": "VERIFIED",
        "check_date": dtostr(verified_date),
        "checker": "张核查",
        "remarks": "核查通过，但接近待确认阈值",
    })
    patient_index += 1

    # Case 5b: Just over 2 days (should be TIMEOUT)
    admission = now - timedelta(days=5)
    verified_date = now - timedelta(days=2, seconds=1)
    dept = random.choice(DEPARTMENTS)
    his = generate_edge_case_his(patient_index, admission, dept)
    his_records.append(his)
    insurance_records.append({
        "patient_id": his["patient_id"],
        "check_status": "TIMEOUT",
        "check_date": dtostr(verified_date),
        "checker": "周核查",
        "remarks": "待确认超时",
    })
    patient_index += 1

    # Edge case 6: Multiple consecutive transitions - VERIFIED -> PENDING_CONFIRM -> TIMEOUT -> FROZEN
    # Full chain with timestamps showing rapid transitions
    admission = now - timedelta(days=10)
    # No insurance check for 8 days -> TIMEOUT at day 8
    timeout_date = admission + timedelta(days=8)
    # Then re-verified (day 8) -> PENDING_CONFIRM -> TIMEOUT again (day 9) -> FROZEN (day 10)
    dept = random.choice(DEPARTMENTS)
    his = generate_edge_case_his(patient_index, admission, dept)
    his_records.append(his)
    insurance_records.append({
        "patient_id": his["patient_id"],
        "check_status": "FROZEN",
        "check_date": dtostr(now - timedelta(hours=2)),  # Just frozen
        "checker": "吴核查",
        "remarks": "多次转移：已冻结，经历多次状态变更",
    })
    patient_index += 1

    # Edge case 7: Normal VERIFIED (well within threshold)
    admission = now - timedelta(days=1)
    verified_date = now - timedelta(hours=12)
    dept = random.choice(DEPARTMENTS)
    his = generate_edge_case_his(patient_index, admission, dept)
    his_records.append(his)
    insurance_records.append({
        "patient_id": his["patient_id"],
        "check_status": "VERIFIED",
        "check_date": dtostr(verified_date),
        "checker": "李核查",
        "remarks": "核查通过，状态正常",
    })
    patient_index += 1

    # Edge case 8: PENDING (just registered, no check yet)
    admission = now - timedelta(hours=12)
    dept = random.choice(DEPARTMENTS)
    his = generate_edge_case_his(patient_index, admission, dept)
    his_records.append(his)
    insurance_records.append({
        "patient_id": his["patient_id"],
        "check_status": "PENDING",
        "check_date": dtostr(now - timedelta(hours=10)),
        "checker": None,
        "remarks": "刚入院，尚未发起核查",
    })
    patient_index += 1

    # Generate remaining edge cases with slight variations
    # Mix of boundary conditions and edge states
    extra_count = max(0, args.count - (patient_index - 1))
    for i in range(extra_count):
        edge_type = i % 6
        if edge_type == 0:
            # Just under each major threshold
            offset = timedelta(days=2, hours=23, minutes=59)
        elif edge_type == 1:
            # Just over each major threshold
            offset = timedelta(days=3, seconds=1)
        elif edge_type == 2:
            # Half of threshold
            offset = timedelta(days=1, hours=12)
        elif edge_type == 3:
            # Near-frozen state
            offset = timedelta(hours=23, minutes=30)
        elif edge_type == 4:
            # Fresh registration
            offset = timedelta(hours=6)
        else:
            # Random but valid
            offset = timedelta(days=random.randint(0, 4), hours=random.randint(0, 23))

        admission = now - offset
        statuses = ["VERIFIED", "PENDING", "TIMEOUT", "FROZEN"]
        status = random.choice(statuses)
        check_date = admission + timedelta(days=random.randint(0, 2)) if status == "VERIFIED" else admission

        dept = random.choice(DEPARTMENTS)
        his = generate_edge_case_his(patient_index, admission, dept)
        his_records.append(his)

        ins = generate_edge_case_insurance(his["patient_id"], status, check_date)
        insurance_records.append(ins)
        patient_index += 1

    # Write output files
    his_fieldnames = ["patient_id", "name", "admission_date", "department", "insurance_type", "bed_number", "diagnosis", "attending_physician"]
    ins_fieldnames = ["patient_id", "check_status", "check_date", "checker", "remarks"]

    his_output = output_dir / "his_edge_cases.csv"
    ins_output = output_dir / "insurance_edge_cases.csv"

    write_csv(his_records, str(his_output), his_fieldnames)
    write_csv(insurance_records, str(ins_output), ins_fieldnames)

    print(f"\n[边缘场景数据生成完成]")
    print(f"  HIS病人数据: {his_output} ({len(his_records)} 条)")
    print(f"  医保状态数据: {ins_output} ({len(insurance_records)} 条)")
    print(f"\n边缘场景覆盖:")
    print(f"  - REGISTERED 3天阈值边界 (2d23h59m / 3d0h1s)")
    print(f"  - TIMEOUT 24小时冻结边界 (23h59m / 24h1s)")
    print(f"  - PENDING_CONFIRM 2天阈值边界")
    print(f"  - 即将冻结预警 (23h / 24h)")
    print(f"  - 多次连续状态转移")
    print(f"  - 正常/待核查状态")
    print(f"\n使用 --dry-run 测试边缘场景:")
    print(f"  npm run cli -- list --dry-run --data-dir {output_dir}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
