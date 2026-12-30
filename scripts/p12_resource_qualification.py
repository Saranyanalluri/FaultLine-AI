"""Qualify host RAM and an already resident CPU model, without model generation."""

import argparse
import json
from time import sleep

import httpx

from faultline_backend.adaptive import FROZEN_MODEL_DIGEST, FROZEN_MODEL_ID
from faultline_backend.adaptive_run import MAX_USED_RAM, MIN_AVAILABLE_RAM
from faultline_backend.pilot import SystemResourceProbe

ENDPOINT = "http://127.0.0.1:11434"


def loaded_profile():
    with httpx.Client(timeout=5, trust_env=False, follow_redirects=False) as client:
        reply = client.get(ENDPOINT + "/api/ps")
        reply.raise_for_status()
        loaded = reply.json()["models"]
    if len(loaded) != 1:
        raise RuntimeError("Expected exactly one resident model.")
    item = loaded[0]
    if (item.get("name"), item.get("digest"), item.get("context_length"), item.get("size_vram")) != (
        FROZEN_MODEL_ID, FROZEN_MODEL_DIGEST, 4096, 0,
    ):
        raise RuntimeError("Resident model identity, digest, CPU placement or context mismatch.")
    return {name: item[name] for name in ("name", "digest", "context_length", "size_vram")}


def qualify(mode, *, probe, profile=loaded_profile, wait=sleep):
    model = profile() if mode == "loaded" else None
    samples = []
    for index in range(11):
        if index:
            wait(0.5)
        _, used, available, total = probe()
        samples.append({"usedBytes": used, "availableBytes": available, "totalBytes": total})
    if mode == "loaded" and profile() != model:
        raise RuntimeError("Resident model profile changed during qualification.")
    passed = all(
        type(s["usedBytes"]) is int and type(s["availableBytes"]) is int
        and type(s["totalBytes"]) is int and s["totalBytes"] > 0
        and s["usedBytes"] + s["availableBytes"] == s["totalBytes"]
        and 0 <= s["usedBytes"] <= MAX_USED_RAM and s["availableBytes"] >= MIN_AVAILABLE_RAM
        for s in samples
    )
    return {"mode": mode, "model": model, "samples": samples, "ramLimitsMet": passed,
            "loadedQualificationPassed": passed and mode == "loaded",
            "peakUsedBytes": max((s["usedBytes"] for s in samples if s["usedBytes"] is not None), default=None),
            "minimumAvailableBytes": min((s["availableBytes"] for s in samples
                                          if s["availableBytes"] is not None), default=None)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("host", "loaded"))
    options = parser.parse_args()
    try:
        result = qualify(options.mode, probe=SystemResourceProbe().sample)
    except (httpx.HTTPError, OSError, ValueError, KeyError, TypeError, RuntimeError) as exc:
        print(json.dumps({"mode": options.mode, "loadedQualificationPassed": False, "error": str(exc)}))
        raise SystemExit(1) from None
    print(json.dumps(result, indent=2))
    raise SystemExit(0 if result["ramLimitsMet"] else 1)
