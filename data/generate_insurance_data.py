#!/usr/bin/env python3
"""Generate simulated insurance platform verification status data.

Generates 50 insurance status records covering various states:
- VERIFIED: Verified status (most common)
- PENDING: Pending verification
- TIMEOUT: Verification timeout (超过规定时间未核查)
- FROZEN: Account frozen (冻结)

Usage:
    python generate_insurance_data.py
"""

import csv
import random
import sys
from datetime import datetime, timedelta
from pathlib import Path


# Insurance verification statuses
CHECK_STATUSES = ["VERIFIED", "PENDING", "TIMEOUT", "FROZEN"]

# Status weights (to simulate realistic distribution)
STATUS_WEIGHTS = {
    "VERIFIED": 50,   # Most common
    "PENDING": 25,   # Second most common
    "TIMEOUT": 15,   # Less common
    "FROZEN": 10     # Least common
}

# Checkers (医保办工作人员)
CHECKERS = [
    "李核查", "王核查", "张核查", "赵核查", "刘核查",
    None  # Some records may not have a checker assigned
]

# Remarks templates
REMARKS_TEMPLATES = {
    "VERIFIED": [
        "核查通过，符合医保报销条件",
        "身份核实无误，医保资格有效",
        "核查完成，信息一致",
        "资格确认，同意医保记账",
        "验证通过，手续齐全"
    ],
    "PENDING": [
        "待进一步核实住院信息",
        "需要补充病历资料",
        "等待科室提交补充材料",
        "材料审核中",
        "待核对费用明细"
    ],
    "TIMEOUT": [
        "超过72小时未完成核查",
        "住院超过3天未进行资格核查",
        "催办多次未响应",
        "科室未及时提交核查申请",
        "信息不完整导致核查超时"
    ],
    "FROZEN": [
        "经查实存在违规就医行为",
        "医保卡出借他人使用",
        "存在骗保嫌疑",
        "账户异常，已冻结",
        "违反医保管理规定，冻结账户"
    ]
}


def generate_patient_ids(count: int = 50) -> list[str]:
    """Generate list of patient IDs in format P followed by 6 digits.

    Args:
        count: Number of patient IDs to generate.

    Returns:
        List of patient ID strings.
    """
    return [f"P{i:06d}" for i in range(1, count + 1)]


def weighted_choice(choices: list, weights: list) -> str:
    """Select a random item based on weights.

    Args:
        choices: List of choices.
        weights: Corresponding weights.

    Returns:
        Selected choice.
    """
    return random.choices(choices, weights=weights, k=1)[0]


def generate_check_date(status: str, admission_date_str: str) -> str:
    """Generate check date based on status and admission date.

    Args:
        status: The verification status.
        admission_date_str: Patient admission date in YYYY-MM-DD format.

    Returns:
        Check date in YYYY-MM-DD format.
    """
    admission_date = datetime.strptime(admission_date_str, "%Y-%m-%d")

    if status == "VERIFIED":
        # Check date is usually within 1-3 days after admission
        days_after = random.randint(1, 3)
        check_date = admission_date + timedelta(days=days_after)
    elif status == "PENDING":
        # Pending could be today or recently (within 1-2 days after admission)
        days_after = random.randint(0, 2)
        check_date = admission_date + timedelta(days=days_after)
    elif status == "TIMEOUT":
        # Timeout is typically 4+ days after admission (超过3天)
        days_after = random.randint(4, 10)
        check_date = admission_date + timedelta(days=days_after)
    elif status == "FROZEN":
        # Frozen could happen anytime
        days_after = random.randint(3, 15)
        check_date = admission_date + timedelta(days=days_after)

    return check_date.strftime("%Y-%m-%d")


def generate_insurance_statuses(patient_ids: list[str], admission_dates: list[str]) -> list[dict]:
    """Generate insurance status records for patients.

    Args:
        patient_ids: List of patient IDs.
        admission_dates: Corresponding admission dates.

    Returns:
        List of insurance status dictionaries.
    """
    statuses = []
    status_choices = list(STATUS_WEIGHTS.keys())
    status_weight_values = list(STATUS_WEIGHTS.values())

    for patient_id, admission_date in zip(patient_ids, admission_dates):
        status = weighted_choice(status_choices, status_weight_values)

        record = {
            "patient_id": patient_id,
            "check_status": status,
            "check_date": generate_check_date(status, admission_date),
            "checker": random.choice(CHECKERS) if status != "PENDING" else None,
            "remarks": random.choice(REMARKS_TEMPLATES[status]) if random.random() > 0.3 else None
        }
        statuses.append(record)

    return statuses


def write_csv(statuses: list[dict], output_path: str) -> None:
    """Write insurance statuses to CSV file.

    Args:
        statuses: List of status dictionaries.
        output_path: Path to output CSV file.
    """
    fieldnames = ["patient_id", "check_status", "check_date", "checker", "remarks"]

    with open(output_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(statuses)

    print(f"Generated {len(statuses)} insurance status records to {output_path}")


def main() -> int:
    """Main entry point."""
    script_dir = Path(__file__).parent

    # First, read admission dates from his_patients.csv to ensure consistency
    his_csv_path = script_dir / "his_patients.csv"

    if his_csv_path.exists():
        # Read admission dates from existing HIS data
        import csv as csv_module
        admission_dates = []
        with open(his_csv_path, "r", encoding="utf-8") as f:
            reader = csv_module.DictReader(f)
            for row in reader:
                admission_dates.append(row["admission_date"])
        patient_ids = [f"P{i:06d}" for i in range(1, len(admission_dates) + 1)]
        print(f"Read {len(admission_dates)} admission dates from {his_csv_path}")
    else:
        # Generate random admission dates if HIS data doesn't exist
        print("Warning: his_patients.csv not found, generating random admission dates")
        patient_ids = generate_patient_ids(50)
        admission_dates = []
        for _ in range(50):
            days_ago = random.randint(7, 30)
            admission_date = datetime.now() - timedelta(days=days_ago)
            admission_dates.append(admission_date.strftime("%Y-%m-%d"))

    # Generate insurance statuses
    statuses = generate_insurance_statuses(patient_ids, admission_dates)

    # Write to CSV
    output_path = script_dir / "insurance_status.csv"
    write_csv(statuses, str(output_path))

    # Print statistics
    status_counts = {}
    for s in statuses:
        status_counts[s["check_status"]] = status_counts.get(s["check_status"], 0) + 1

    print("\nStatus distribution:")
    for status, count in sorted(status_counts.items()):
        print(f"  {status}: {count}")

    # Print sample data
    print("\nSample data (first 3 records):")
    for status in statuses[:3]:
        print(f"  {status['patient_id']}: {status['check_status']}, "
              f"checked on {status['check_date']}, by {status['checker']}")

    return 0


if __name__ == "__main__":
    sys.exit(main())