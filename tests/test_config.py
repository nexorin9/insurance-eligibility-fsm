"""Tests for config module YAML loading error handling."""
import os
import sys
import tempfile
from pathlib import Path

import pytest
import yaml

# Add src/adapters to path for imports
sys.path.insert(0, str(Path(__file__).parent.parent / "src" / "adapters"))

from config import Config


class TestConfigYAMLLoading:
    """Test YAML configuration loading error handling."""

    def test_load_nonexistent_file_raises(self):
        """Test that loading non-existent config file raises FileNotFoundError."""
        with pytest.raises(FileNotFoundError) as exc_info:
            Config("/nonexistent/path/config.yaml")
        assert "Configuration file not found" in str(exc_info.value)

    def test_load_invalid_yaml_raises(self):
        """Test that loading invalid YAML raises ValueError."""
        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".yaml", delete=False, encoding="utf-8"
        ) as f:
            f.write("invalid: yaml: content: [")
            temp_path = f.name

        try:
            with pytest.raises(ValueError) as exc_info:
                Config(temp_path)
            assert "Invalid YAML" in str(exc_info.value)
        finally:
            os.unlink(temp_path)

    def test_load_valid_yaml(self):
        """Test that loading valid YAML succeeds."""
        valid_config = {
            "data_dir": "test_data",
            "his_data_file": "test_his.csv",
            "insurance_data_file": "test_insurance.csv",
            "output_format": "json",
        }

        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".yaml", delete=False, encoding="utf-8"
        ) as f:
            yaml.dump(valid_config, f)
            temp_path = f.name

        try:
            config = Config(temp_path)
            assert config.get("data_dir") == "test_data"
            assert config.get("his_data_file") == "test_his.csv"
        finally:
            os.unlink(temp_path)

    def test_load_yaml_with_dot_notation(self):
        """Test config get with dot notation."""
        valid_config = {
            "nested": {
                "key": "nested_value",
                "deep": {
                    "value": "deep_value"
                }
            }
        }

        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".yaml", delete=False, encoding="utf-8"
        ) as f:
            yaml.dump(valid_config, f)
            temp_path = f.name

        try:
            config = Config(temp_path)
            assert config.get("nested.key") == "nested_value"
            assert config.get("nested.deep.value") == "deep_value"
        finally:
            os.unlink(temp_path)


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
