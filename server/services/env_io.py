from __future__ import annotations
import re
from typing import Dict, List, Tuple
from ..config import ENV_PATH, SECRET_KEYS


def read_env_raw() -> List[Tuple[str, str, str]]:
    """Return list of (key, value, raw_line) preserving order. Comments/blank lines have key=''."""
    if not ENV_PATH.exists():
        return []
    out: List[Tuple[str, str, str]] = []
    for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            out.append(("", "", line))
            continue
        k, v = stripped.split("=", 1)
        k = k.strip()
        v = v.strip().strip('"').strip("'")
        out.append((k, v, line))
    return out


def read_env_dict() -> Dict[str, str]:
    return {k: v for (k, v, _) in read_env_raw() if k}


def read_env_masked() -> List[Dict[str, object]]:
    """Return list of {key, value, is_secret, is_set} for the UI. Secrets never leak."""
    items: List[Dict[str, object]] = []
    seen = set()
    for k, v, _ in read_env_raw():
        if not k or k in seen:
            continue
        seen.add(k)
        is_secret = k in SECRET_KEYS
        is_set = bool(v) and v not in ("AUTO_POPULATED", "")
        items.append({
            "key": k,
            "value": "" if is_secret else v,
            "is_secret": is_secret,
            "is_set": is_set,
        })
    return items


def upsert_env(updates: Dict[str, str]) -> None:
    """Update or append KEY="value" lines in .env. Empty string clears the value."""
    text = ENV_PATH.read_text(encoding="utf-8") if ENV_PATH.exists() else ""
    for key, value in updates.items():
        if not key:
            continue
        line = f'{key}="{value}"'
        pattern = re.compile(rf"^{re.escape(key)}=.*$", re.MULTILINE)
        if pattern.search(text):
            text = pattern.sub(line, text)
        else:
            if text and not text.endswith("\n"):
                text += "\n"
            text += line + "\n"
    ENV_PATH.write_text(text, encoding="utf-8")
