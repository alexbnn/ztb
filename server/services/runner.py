from __future__ import annotations
import asyncio
import os
import sys
from typing import AsyncIterator, List, Optional
from ..config import ROOT


async def run_script(args: List[str], extra_env: Optional[dict] = None) -> AsyncIterator[str]:
    """Run a python script in ROOT, yield combined stdout/stderr lines as they arrive."""
    env = os.environ.copy()
    env["PYTHONUNBUFFERED"] = "1"
    if extra_env:
        env.update(extra_env)

    proc = await asyncio.create_subprocess_exec(
        sys.executable, "-u", *args,
        cwd=str(ROOT),
        env=env,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.STDOUT,
    )

    assert proc.stdout is not None
    try:
        while True:
            line = await proc.stdout.readline()
            if not line:
                break
            yield line.decode("utf-8", errors="replace").rstrip("\n")
    finally:
        rc = await proc.wait()
        yield f"\n[process exited with code {rc}]"
