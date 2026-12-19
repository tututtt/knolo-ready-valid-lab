"""Check evidence selection in a host which must abstain on ambiguity."""

import asyncio
import json
import subprocess
import sys
from pathlib import Path

if not __debug__:
    raise SystemExit("Run the checks with Python assertions enabled")

demo = Path(sys.argv[1]) / "examples" / "magentic"
config = Path(sys.argv[2])
sys.path.insert(0, str(demo))
from knolo_chat import KnoloChat, local_client

transcript = Path(__file__).resolve().parents[1] / "evidence" / "transcript.json"
record = json.loads(transcript.read_text(encoding="utf8"))
cases = record["cases"]


async def check():
    async with local_client(config) as client:
        host = KnoloChat(client, image_id="files", state_root=record["pin"]["stateRoot"])
        results = await asyncio.gather(
            *(host.lookup(item["decision"]["query"]) for item in cases.values())
        )
        ids = set()
        for (name, item), answer in zip(cases.items(), results, strict=True):
            proof = item["decision"]
            assert answer["receiptId"] not in ids
            ids.add(answer["receiptId"])
            if len(proof["shortlist"]) > 1:
                assert answer["status"] == "ambiguous" and "excerpt" not in answer
            else:
                assert answer["status"] == "excerpt"
                assert answer["objectId"] == proof["objectId"]
                assert answer["excerpt"].startswith("source: " + proof["source"] + "\n")
            print(name, answer["status"])
        assert len(ids) == 9
        return sorted(ids)


if __name__ == "__main__":
    receipts = asyncio.run(check())
    subprocess.run(["node", demo / "replay.mjs", config, *receipts], check=True)
