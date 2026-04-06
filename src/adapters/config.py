"""Configuration management for Python data adapters."""
import os
from pathlib import Path
from typing import Any

import yaml


class Config:
    """Configuration manager that loads from YAML files."""

    def __init__(self, config_path: str | None = None):
        """Initialize configuration.

        Args:
            config_path: Path to YAML config file. If None, uses default paths.
        """
        self._config: dict[str, Any] = {}
        if config_path:
            self.load(config_path)
        else:
            self._load_default()

    def _load_default(self) -> None:
        """Load default configuration."""
        # Try to find config.yaml in common locations
        possible_paths = [
            Path(__file__).parent.parent.parent / "config.yaml",
            Path.cwd() / "config.yaml",
            Path.cwd() / "data" / "config.yaml",
        ]
        for path in possible_paths:
            if path.exists():
                self.load(str(path))
                return

        # Use defaults if no config file found
        self._config = self._default_config()

    def _default_config(self) -> dict[str, Any]:
        """Return default configuration values."""
        return {
            "data_dir": "data",
            "his_data_file": "his_patients.csv",
            "insurance_data_file": "insurance_status.csv",
            "output_format": "json",
            "encoding": "utf-8",
        }

    def load(self, config_path: str) -> None:
        """Load configuration from YAML file.

        Args:
            config_path: Path to YAML configuration file.
        """
        try:
            with open(config_path, "r", encoding="utf-8") as f:
                self._config = yaml.safe_load(f) or {}
        except FileNotFoundError:
            raise FileNotFoundError(f"Configuration file not found: {config_path}")
        except yaml.YAMLError as e:
            raise ValueError(f"Invalid YAML in configuration file: {e}")

    def get(self, key: str, default: Any = None) -> Any:
        """Get configuration value.

        Args:
            key: Configuration key (supports dot notation like 'data.output_format').
            default: Default value if key not found.

        Returns:
            Configuration value or default.
        """
        keys = key.split(".")
        value = self._config
        for k in keys:
            if isinstance(value, dict):
                value = value.get(k)
            else:
                return default
            if value is None:
                return default
        return value

    def set(self, key: str, value: Any) -> None:
        """Set configuration value.

        Args:
            key: Configuration key (supports dot notation).
            value: Value to set.
        """
        keys = key.split(".")
        config = self._config
        for k in keys[:-1]:
            if k not in config:
                config[k] = {}
            config = config[k]
        config[keys[-1]] = value

    def to_dict(self) -> dict[str, Any]:
        """Return configuration as dictionary."""
        return self._config.copy()
