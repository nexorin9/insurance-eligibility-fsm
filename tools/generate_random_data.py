#!/usr/bin/env python3
"""Generate random test data for FSM testing.

Generates configurable number of patient records (50-200) with varied
state combinations for comprehensive FSM testing.

Usage:
    python tools/generate_random_data.py [--count N] [--output-dir DIR]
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

# Data pools
SURNAMES = [
    "王", "李", "张", "刘", "陈", "杨", "黄", "赵", "周", "吴",
    "徐", "孙", "马", "朱", "胡", "郭", "何", "高", "林", "罗"
]
GIVEN_NAMES = [
    "伟", "芳", "娜", "敏", "静", "丽", "强", "磊", "军", "洋",
    "勇", "艳", "杰", "涛", "明", "超", "秀英", "桂英", "丹", "萍",
    "华", "红", "玉兰", "玉珍", "莉", "兰", "秀兰", "秀珍", "英", "敏敏"
]
DEPARTMENTS = [
    "内科", "外科", "儿科", "妇产科", "骨科",
    "神经科", "心内科", "呼吸科", "消化科", "肿瘤科",
    "急诊科", "皮肤科", "眼科", "耳鼻喉科", "麻醉科"
]
INSURANCE_TYPES = [
    "城镇职工基本医疗保险",
    "城镇居民基本医疗保险",
    "新型农村合作医疗",
    "自费"
]
DIAGNOSES = [
    "急性上呼吸道感染", "支气管肺炎", "胃炎", "消化性溃疡", "高血压",
    "冠心病", "糖尿病", "急性阑尾炎", "胆囊炎", "输尿管结石",
    "正常分娩", "剖宫产", "新生儿黄疸", "骨折", "脑梗死",
    "脑出血", "肺癌", "胃癌", "乳腺癌", "宫颈癌",
    "急性心肌梗死", "慢性阻塞性肺疾病", "肝硬化", "急性胰腺炎", "阑尾炎"
]
PHYSICIANS = [
    "张医生", "李医生", "王医生", "刘医生", "陈医生",
    "杨医生", "赵医生", "黄医生", "周医生", "吴医生",
    "徐医生", "孙医生", "马医生", "朱医生", "胡医生"
]
CHECKERS = ["李核查", "王核查", "张核查", "赵核查", "刘核查", "陈核查", "杨核查", None]
CHECKERS_WITH_NONE = ["李核查", "王核查", "张核查", "赵核查", "刘核查", "陈核查", "杨核查"]

REMARKS = {
    "VERIFIED": [
        "核查通过，符合医保报销条件",
        "身份核实无误，医保资格有效",
        "核查完成，信息一致",
        "资格确认，同意医保记账",
        "验证通过，手续齐全",
        "核查通过，电子凭证核验成功",
    ],
    "PENDING": [
        "待进一步核实住院信息",
        "需要补充病历资料",
        "等待科室提交补充材料",
        "材料审核中",
        "待核对费用明细",
        "正在核实参保状态",
        "等待患者提供身份证明",
    ],
    "TIMEOUT": [
        "超过72小时未完成核查",
        "住院超过3天未进行资格核查",
        "催办多次未响应",
        "科室未及时提交核查申请",
        "信息不完整导致核查超时",
        "反复联系患者未果",
        "因系统故障导致超时",
    ],
    "FROZEN": [
        "经查实存在违规就医行为",
        "医保卡出借他人使用",
        "存在骗保嫌疑",
        "账户异常，已冻结",
        "违反医保管理规定，冻结账户",
        "恶意逃费，账户冻结",
        "经核实为冒名就医",
    ],
}


def generate_name() -> str:
    return random.choice(SURNAMES) + random.choice(GIVEN_NAMES)


def generate_patient_id(index: int) -> str:
    return f"R{index:06d}"


def generate_bed_number() -> str:
    floor = random.randint(1, 5)
    room = random.randint(1, 30)
    bed = random.randint(1, 4)
    return f"{floor}{room:02d}-{bed}"


def dtostr(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%d")


def weighted_choice(choices: list, weights: list):
    return random.choices(choices, weights=weights, k=1)[0]


def generate_admission_date() -> tuple[datetime, str]:
    """Generate admission date and return both datetime and string."""
    days_ago = random.randint(0, 35)
    hours_ago = random.randint(0, 23)
    admission = datetime.now() - timedelta(days=days_ago, hours=hours_ago)
    return admission, dtostr(admission)


def generate_insurance_status(patient_id: str, admission_dt: datetime) -> dict:
    """Generate insurance status based on admission date.

    Simulates realistic state distribution:
    - VERIFIED: ~56% (most common, admitted 1-3 days ago with timely verification)
    - PENDING: ~20% (recent admissions without check yet)
    - TIMEOUT: ~15% (missed the 3-day window)
    - FROZEN: ~9% (serious issues)
    """
    now = datetime.now()

    status_weights = [56, 20, 15, 9]
    status = weighted_choice(["VERIFIED", "PENDING", "TIMEOUT", "FROZEN"], status_weights)

    if status == "VERIFIED":
        # Verified within 1-3 days of admission
        days_after_admission = random.randint(1, 3)
        check_date = admission_dt + timedelta(days=days_after_admission)
        checker = random.choice(CHECKERS_WITH_NONE)
    elif status == "PENDING":
        # No check yet, or check in progress
        check_date = admission_dt + timedelta(hours=random.randint(0, 48))
        checker = None
    elif status == "TIMEOUT":
        # Check took 4+ days
        days_after_admission = random.randint(4, 15)
        check_date = admission_dt + timedelta(days=days_after_admission)
        checker = random.choice(CHECKERS_WITH_NONE)
    else:  # FROZEN
        # Frozen anytime after verification attempt
        days_after_admission = random.randint(3, 20)
        check_date = admission_dt + timedelta(days=days_after_admission)
        checker = random.choice(CHECKERS_WITH_NONE)

    remarks = random.choice(REMARKS[status]) if random.random() > 0.2 else None

    return {
        "patient_id": patient_id,
        "check_status": status,
        "check_date": dtostr(check_date),
        "checker": checker,
        "remarks": remarks,
    }


def generate_his_patient(patient_index: int) -> dict:
    """Generate a single HIS patient record."""
    admission_dt, admission_str = generate_admission_date()
    return {
        "patient_id": generate_patient_id(patient_index),
        "name": generate_name(),
        "admission_date": admission_str,
        "department": random.choice(DEPARTMENTS),
        "insurance_type": random.choice(INSURANCE_TYPES),
        "bed_number": generate_bed_number(),
        "diagnosis": random.choice(DIAGNOSES),
        "attending_physician": random.choice(PHYSICIANS),
        "_admission_dt": admission_dt,  # Hidden field for insurance generation
    }


def write_csv(records: list[dict], output_path: str, fieldnames: list[str]) -> None:
    with open(output_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(records)


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate random test data for FSM")
    parser.add_argument(
        "--count",
        type=int,
        default=100,
        help="Number of patients to generate (50-200, default: 100)"
    )
    parser.add_argument(
        "--output-dir",
        type=str,
        default=None,
        help="Output directory (default: data/)"
    )
    args = parser.parse_args()

    count = max(50, min(200, args.count))  # Clamp to 50-200

    # Determine output directory
    if args.output_dir:
        output_dir = Path(args.output_dir)
    else:
        script_dir = Path(__file__).parent
        project_dir = script_dir.parent
        output_dir = project_dir / "data"

    output_dir.mkdir(parents=True, exist_ok=True)

    print(f"Generating {count} random patient records...")

    # Generate HIS patients
    patients = [generate_his_patient(i + 1) for i in range(count)]

    # Generate insurance statuses
    insurance_statuses = []
    for p in patients:
        ins = generate_insurance_status(p["patient_id"], p["_admission_dt"])
        insurance_statuses.append(ins)

    # Write outputs
    his_fieldnames = [
        "patient_id", "name", "admission_date", "department",
        "insurance_type", "bed_number", "diagnosis", "attending_physician"
    ]
    ins_fieldnames = ["patient_id", "check_status", "check_date", "checker", "remarks"]

    his_output = output_dir / f"his_random_{count}.csv"
    ins_output = output_dir / f"insurance_random_{count}.csv"

    write_csv(patients, str(his_output), his_fieldnames)
    write_csv(insurance_statuses, str(ins_output), ins_fieldnames)

    # Statistics
    status_counts: dict[str, int] = {}
    dept_counts: dict[str, int] = {}
    insurance_counts: dict[str, int] = {}

    for ins in insurance_statuses:
        status_counts[ins["check_status"]] = status_counts.get(ins["check_status"], 0) + 1
    for p in patients:
        dept_counts[p["department"]] = dept_counts.get(p["department"], 0) + 1
        insurance_counts[p["insurance_type"]] = insurance_counts.get(p["insurance_type"], 0) + 1

    print(f"\n[随机数据生成完成]")
    print(f"  HIS病人数据: {his_output} ({count} 条)")
    print(f"  医保状态数据: {ins_output} ({count} 条)")

    print(f"\n医保状态分布:")
    for status, cnt in sorted(status_counts.items()):
        pct = cnt / count * 100
        print(f"  {status}: {cnt} ({pct:.1f}%)")

    print(f"\n科室分布 (Top 5):")
    sorted_depts = sorted(dept_counts.items(), key=lambda x: -x[1])[:5]
    for dept, cnt in sorted_depts:
        print(f"  {dept}: {cnt}")

    print(f"\n医保类型分布:")
    for ins_type, cnt in sorted(insurance_counts.items()):
        pct = cnt / count * 100
        print(f"  {ins_type}: {cnt} ({pct:.1f}%)")

    print(f"\n使用示例:")
    print(f"  # 使用默认数据（50条）")
    print(f"  npm run cli -- list")
    print(f"  ")
    print(f"  # 使用随机数据测试")
    print(f"  npm run cli -- list --dry-run --data-dir {output_dir}")
    print(f"  npm run cli -- alert --dry-run --data-dir {output_dir}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
