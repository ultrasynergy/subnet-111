#!/usr/bin/env python3
"""
simulate_dataapi_synapse_contract.py
─────────────────────────────────────────────────────────────────────────────
Manual simulation: validator → miner /fetch → data-api-service → responses[]

Tests the full conversion boundary for the x-tweets job path:

  validator synapse (type_id + metadata + timeout)
    → POST {MINER_NODE}/fetch
      → miner Node internally calls data-api-service POST /v1/data/query
        → raw DataQueryResponse (id, author string, extra.raw_ref, …)
          → response-mapper converts to subnet-111 shape
            → responses[] returned in /fetch JSON
              → Python miner sets synapse.responses = data["responses"]
                → validator scores with prepare-responses.js field check

REQUIRED FIELDS (derived from node/utils/validator/types/x-tweets/score/prepare-responses.js):
  • tweetId        string
  • username       string
  • text           string
  • createdAt      string
  • tweetUrl       string
  • hashtags       array
  • userId         string
  • displayName    string
  • followersCount number
  • followingCount number
  • verified       boolean
  (userDescription is optional — not validated by prepare-responses.js)

USAGE
─────
  # Minimum (Node miner must be running on port 3001):
  python scripts/simulate_dataapi_synapse_contract.py --keyword bitcoin

  # Full options:
  python scripts/simulate_dataapi_synapse_contract.py \\
      --keyword "bitcoin" \\
      --count 10 \\
      --timeout 120 \\
      --miner-node-base-url http://localhost:3001 \\
      --data-api-base-url http://localhost:8080 \\
      --since 2024-01-01 \\
      --until 2024-12-31 \\
      --lang en \\
      --output result.json

NOTE ON APIFY_TOKEN
───────────────────
  The miner Node /fetch route validates that APIFY_TOKEN is set (legacy check).
  When using data-api-service (USE_DATA_API_SERVICE=1), the token is not actually
  used for tweets, but the route still requires it to be present.
  Set APIFY_TOKEN=dummy in node/.env if running data-api-service-only mode.

NOTE ON COUNT
─────────────
  --count only affects the outbound-request preview (step [3]).
  The actual count sent to data-api-service is controlled by
  DATA_API_SERVICE_TWEET_LIMIT (or GRAVITY_TWEET_LIMIT fallback) in node/.env.
"""

import argparse
import json
import sys
import textwrap
import time
from typing import Any, Dict, List, Optional

try:
    import requests
except ImportError:
    print("ERROR: 'requests' is not installed. Run: pip install requests")
    sys.exit(1)


# ── Required fields as declared in prepare-responses.js ──────────────────────

REQUIRED_FIELDS: List[Dict[str, Any]] = [
    {"name": "tweetId",        "type": str,   "js_type": "string"},
    {"name": "username",       "type": str,   "js_type": "string"},
    {"name": "text",           "type": str,   "js_type": "string"},
    {"name": "createdAt",      "type": str,   "js_type": "string"},
    {"name": "tweetUrl",       "type": str,   "js_type": "string"},
    {"name": "hashtags",       "type": list,  "js_type": "array"},
    {"name": "userId",         "type": str,   "js_type": "string"},
    {"name": "displayName",    "type": str,   "js_type": "string"},
    {"name": "followersCount", "type": (int, float), "js_type": "number"},
    {"name": "followingCount", "type": (int, float), "js_type": "number"},
    {"name": "verified",       "type": bool,  "js_type": "boolean"},
]

OPTIONAL_FIELDS = ["userDescription"]

TYPE_ID = "x-tweets"  # node/utils/miner/types/x-tweets/index.js → id: 'x-tweets'

# ── ANSI colour helpers ───────────────────────────────────────────────────────

GREEN  = "\033[92m"
RED    = "\033[91m"
YELLOW = "\033[93m"
CYAN   = "\033[96m"
BOLD   = "\033[1m"
RESET  = "\033[0m"

def ok(msg):    return f"{GREEN}✔ {msg}{RESET}"
def fail(msg):  return f"{RED}✘ {msg}{RESET}"
def warn(msg):  return f"{YELLOW}⚠ {msg}{RESET}"
def info(msg):  return f"{CYAN}{msg}{RESET}"
def bold(msg):  return f"{BOLD}{msg}{RESET}"

# ── Argument parsing ──────────────────────────────────────────────────────────

def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Simulate the validator→miner synapse contract for x-tweets via data-api-service.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=textwrap.dedent("""
        Examples:
          python scripts/simulate_dataapi_synapse_contract.py --keyword bitcoin
          python scripts/simulate_dataapi_synapse_contract.py \\
              --keyword "ethereum" --count 10 --timeout 120 --output result.json
        """),
    )
    p.add_argument("--keyword",             default="bitcoin",
                   help='Search keyword (default: bitcoin). Validator wraps it in quotes internally.')
    p.add_argument("--count",               type=int, default=10,
                   help="Preview only — actual count set by DATA_API_SERVICE_TWEET_LIMIT in node/.env.")
    p.add_argument("--timeout",             type=int, default=120,
                   help="Synapse timeout in seconds (default: 120).")
    p.add_argument("--type-id",             default=TYPE_ID,
                   help=f'Miner type ID (default: {TYPE_ID}).')
    p.add_argument("--miner-node-base-url", default="http://localhost:3001",
                   help="Miner Node API base URL (default: http://localhost:3001).")
    p.add_argument("--data-api-base-url",   default=None,
                   help="data-api-service base URL — used in the outbound-request preview only.")
    p.add_argument("--since",               default=None,
                   help="ISO date filter preview (e.g. 2024-01-01). Not forwarded by current miner code.")
    p.add_argument("--until",               default=None,
                   help="ISO date filter preview (e.g. 2024-12-31). Not forwarded by current miner code.")
    p.add_argument("--lang",                default=None,
                   help="Language filter preview (e.g. en). Not forwarded by current miner code.")
    p.add_argument("--live-scrape",         action="store_true", default=True,
                   help="Preview: live_scrape=true (default: true).")
    p.add_argument("--indexed-search",      action="store_true", default=False,
                   help="Preview: indexed_search=true (default: false).")
    p.add_argument("--show-all-items",      action="store_true", default=False,
                   help="Pretty-print every returned response item (default: show only first).")
    p.add_argument("--http-timeout",        type=int, default=120,
                   help="HTTP connection timeout for this script in seconds (default: 120).")
    p.add_argument("--output",              default=None, metavar="FILE",
                   help="Save the full result as JSON to this file (e.g. --output result.json).")
    return p.parse_args()


# ── Request builders ──────────────────────────────────────────────────────────

def build_synapse_body(args: argparse.Namespace) -> Dict[str, Any]:
    """Build the JSON body that miner.py sends to POST /fetch."""
    quoted_keyword = f'"{args.keyword}"'
    metadata: Dict[str, Any] = {"keyword": quoted_keyword}
    if args.since:
        metadata["since"] = args.since
    if args.until:
        metadata["until"] = args.until
    if args.lang:
        metadata["lang"] = args.lang
    return {"typeId": args.type_id, "metadata": metadata, "timeout": args.timeout}


def build_data_api_request_preview(args: argparse.Namespace, metadata: Dict[str, Any]) -> Dict[str, Any]:
    """Build the DataQuery payload preview (node/services/data-api-service/request-mapper.js)."""
    keyword = metadata.get("keyword", "").strip('"')
    filters: Dict[str, str] = {}
    if args.lang:
        filters["lang"] = args.lang
    if args.since:
        filters["since"] = args.since
    if args.until:
        filters["until"] = args.until
    return {
        "source":         "x_posts",
        "keyword":        keyword,
        "count":          args.count,
        "timeout":        args.timeout,
        "sort_by":        "created_at",
        "sort_order":     "desc",
        "live_scrape":    args.live_scrape,
        "indexed_search": args.indexed_search,
        "filters":        filters,
        "options":        {"cache_bypass": True},
    }


# ── Validation ────────────────────────────────────────────────────────────────

def validate_item(item: Dict[str, Any], index: int) -> Dict[str, Any]:
    """Check a single response item against REQUIRED_FIELDS."""
    missing = []
    wrong_type = []
    empty_critical = []

    for field in REQUIRED_FIELDS:
        name = field["name"]
        expected_type = field["type"]
        js_type = field["js_type"]

        if name not in item:
            missing.append(name)
            continue

        value = item[name]
        if not isinstance(value, expected_type):
            wrong_type.append(f"{name}: got {type(value).__name__}, expected {js_type}")
            continue

        if isinstance(value, str) and value.strip() == "":
            empty_critical.append(f"{name} (empty string)")

    return {
        "index":          index,
        "missing":        missing,
        "wrong_type":     wrong_type,
        "empty_critical": empty_critical,
        "passed":         not missing and not wrong_type and not empty_critical,
    }


def validate_responses(responses: List[Dict[str, Any]]) -> Dict[str, Any]:
    item_results = [validate_item(item, i) for i, item in enumerate(responses)]
    all_passed = all(r["passed"] for r in item_results)
    return {
        "total":      len(responses),
        "passed":     sum(1 for r in item_results if r["passed"]),
        "failed":     sum(1 for r in item_results if not r["passed"]),
        "items":      item_results,
        "all_passed": all_passed,
    }


# ── Printing helpers ──────────────────────────────────────────────────────────

def section(title: str) -> None:
    width = 72
    print(f"\n{BOLD}{'─' * width}{RESET}")
    print(f"{BOLD}  {title}{RESET}")
    print(f"{BOLD}{'─' * width}{RESET}")


def print_required_fields() -> None:
    section("VALIDATOR-REQUIRED FIELDS")
    print(f"  Source: {info('node/utils/validator/types/x-tweets/score/prepare-responses.js')}")
    print(f"  Lines:  {info('139–155 (requiredFields array)')}\n")
    print(f"  {'Field':<20} {'Type':<12} {'Notes'}")
    print(f"  {'─'*20} {'─'*12} {'─'*30}")
    notes = {
        "hashtags":      "array — empty [] is valid",
        "followersCount":"number — 0 is valid",
        "followingCount":"number — 0 is valid",
        "verified":      "boolean — false is valid",
    }
    for f in REQUIRED_FIELDS:
        note = notes.get(f["name"], "required, non-empty")
        print(f"  {f['name']:<20} {f['js_type']:<12} {note}")
    print(f"\n  {'userDescription':<20} {'string':<12} optional — omitted when null")


def print_request_section(synapse_body: Dict, data_api_preview: Dict, miner_url: str, data_api_url: Optional[str]) -> None:
    section("OUTBOUND REQUEST CHAIN")

    print(f"\n  [1] validator → miner.py (GenericSynapse fields)")
    print(f"      type_id  : {bold(synapse_body['typeId'])}")
    print(f"      metadata : {json.dumps(synapse_body['metadata'])}")
    print(f"      timeout  : {synapse_body['timeout']}s")

    print(f"\n  [2] miner.py → POST {bold(miner_url + '/fetch')}")
    print(f"      {json.dumps(synapse_body, indent=6).strip()}")

    endpoint = (data_api_url or "{DATA_API_SERVICE_BASE_URL}") + "/v1/data/query"
    print(f"\n  [3] Node miner → POST {bold(endpoint)}  (preview only)")
    print(f"      NOTE: actual call is made inside the Node process.")
    print(f"            count   → DATA_API_SERVICE_TWEET_LIMIT in node/.env  (not --count)")
    print(f"            timeout → DATA_API_SERVICE_TIMEOUT_SECONDS in node/.env (not --timeout)")
    print(f"            filters (since/until/lang) → NOT forwarded by current miner fetch code")
    print(f"      {json.dumps(data_api_preview, indent=6).strip()}")


def print_response_section(raw_response: Dict, responses: List[Dict], elapsed: float) -> None:
    section("RAW /fetch RESPONSE SUMMARY")
    print(f"  status    : {raw_response.get('status', 'N/A')}")
    print(f"  typeId    : {raw_response.get('typeId', 'N/A')}")
    print(f"  timestamp : {raw_response.get('timestamp', 'N/A')}")
    print(f"  responses : {len(responses)} item(s)")
    print(f"  elapsed   : {elapsed:.2f}s")


def print_sample_item(item: Dict, index: int = 0) -> None:
    section(f"SAMPLE RESPONSE ITEM [index={index}] (mapped to subnet-111 shape)")
    print(json.dumps(item, indent=4, default=str))


def print_field_presence_table(responses: List[Dict]) -> None:
    if not responses:
        return
    section("FIELD PRESENCE TABLE")
    all_fields = [f["name"] for f in REQUIRED_FIELDS] + OPTIONAL_FIELDS
    idx_w = 5
    field_w = max(len(f) for f in all_fields) + 2

    header = f"  {'idx':<{idx_w}}" + "".join(f"{f:<{field_w}}" for f in all_fields)
    print(header)
    print(f"  {'─'*idx_w}" + "".join(f"{'─'*(field_w-1)} " for _ in all_fields))

    req_names = {f["name"] for f in REQUIRED_FIELDS}
    for i, item in enumerate(responses):
        row = f"  {i:<{idx_w}}"
        for fname in all_fields:
            present = fname in item
            val = item.get(fname)
            if fname in req_names:
                if not present:
                    cell = f"{RED}MISS{RESET}"
                elif val == "" or val is None:
                    cell = f"{YELLOW}EMPT{RESET}"
                else:
                    cell = f"{GREEN}OK  {RESET}"
            else:
                cell = f"{GREEN}OK  {RESET}" if present else f"{'─'*4}"
            row += f"{cell:<{field_w}}"
        print(row)


def print_validation_report(result: Dict) -> None:
    section("VALIDATION REPORT (per-item)")
    items = result["items"]

    if not items:
        print(f"  {warn('No response items to validate.')}")
        return

    for r in items:
        status = ok(f"item[{r['index']}] PASS") if r["passed"] else fail(f"item[{r['index']}] FAIL")
        print(f"\n  {status}")
        if r["missing"]:
            print(f"    Missing fields    : {RED}{', '.join(r['missing'])}{RESET}")
        if r["wrong_type"]:
            print(f"    Wrong type        : {RED}{'; '.join(r['wrong_type'])}{RESET}")
        if r["empty_critical"]:
            print(f"    Empty/null fields : {YELLOW}{', '.join(r['empty_critical'])}{RESET}")


def print_summary(result: Dict, keyword: str, type_id: str) -> None:
    section("SUMMARY")
    print(f"  type_id          : {bold(type_id)}")
    print(f"  keyword          : {bold(keyword)}")
    print(f"  total responses  : {result['total']}")
    print(f"  items passed     : {GREEN}{result['passed']}{RESET}")
    print(f"  items failed     : {RED if result['failed'] else RESET}{result['failed']}{RESET}")
    print()

    if result["total"] == 0:
        print(f"  {YELLOW}{BOLD}⚠  INCONCLUSIVE — no responses returned{RESET}")
        print(f"\n  Possible causes:")
        print(f"    • data-api-service returned empty data for keyword '{keyword}'")
        print(f"    • Node miner not running or USE_DATA_API_SERVICE not set in node/.env")
        print(f"    • DATA_API_SERVICE_TWEET_LIMIT is 0 or missing in node/.env")
        print(f"    • Live scrape timed out — increase DATA_API_SERVICE_TIMEOUT_SECONDS")
    elif result["all_passed"]:
        print(f"  {GREEN}{BOLD}✔  PASS — all {result['total']} item(s) satisfy validator-required fields{RESET}")
    else:
        print(f"  {RED}{BOLD}✘  FAIL — {result['failed']} of {result['total']} item(s) missing required fields{RESET}")
    print()


# ── Output file ───────────────────────────────────────────────────────────────

def save_output(
    path: str,
    args: argparse.Namespace,
    synapse_body: Dict,
    data_api_preview: Dict,
    raw_response: Dict,
    responses: List[Dict],
    validation_result: Dict,
    elapsed: float,
) -> None:
    clean_items = []
    for r in validation_result["items"]:
        clean_items.append({
            "index":                 r["index"],
            "passed":                r["passed"],
            "missing_fields":        r["missing"],
            "wrong_type_fields":     r["wrong_type"],
            "empty_critical_fields": r["empty_critical"],
        })

    doc = {
        "meta": {
            "tool":            "simulate_dataapi_synapse_contract.py",
            "keyword":         args.keyword,
            "type_id":         args.type_id,
            "elapsed_seconds": round(elapsed, 3),
        },
        "request": {
            "synapse_body":     synapse_body,
            "data_api_preview": data_api_preview,
        },
        "raw_fetch_response": raw_response,
        "responses": responses,
        "validation": {
            "total":           validation_result["total"],
            "passed":          validation_result["passed"],
            "failed":          validation_result["failed"],
            "all_passed":      validation_result["all_passed"],
            "verdict":         "PASS" if validation_result["all_passed"] and validation_result["total"] > 0 else "FAIL",
            "required_fields": [f["name"] for f in REQUIRED_FIELDS],
            "items":           clean_items,
        },
    }

    with open(path, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, indent=2, default=str)


# ── Main ──────────────────────────────────────────────────────────────────────

def main() -> int:
    args = parse_args()

    print(f"\n{BOLD}{'═' * 72}{RESET}")
    print(f"{BOLD}  subnet-111 · data-api-service synapse contract simulation{RESET}")
    print(f"{BOLD}  x-tweets path{RESET}")
    print(f"{BOLD}{'═' * 72}{RESET}")

    print_required_fields()

    synapse_body = build_synapse_body(args)
    data_api_preview = build_data_api_request_preview(args, synapse_body["metadata"])
    miner_url = args.miner_node_base_url.rstrip("/")
    fetch_url = f"{miner_url}/fetch"

    print_request_section(synapse_body, data_api_preview, miner_url, args.data_api_base_url)

    section("CALLING MINER NODE /fetch")
    print(f"  POST {bold(fetch_url)}")
    print(f"  http_timeout : {args.http_timeout}s\n")

    try:
        t_start = time.monotonic()
        resp = requests.post(fetch_url, json=synapse_body, timeout=args.http_timeout)
        elapsed = time.monotonic() - t_start
    except requests.exceptions.ConnectionError:
        print(f"  {fail('Connection refused — is the Node miner running?')}")
        print(f"\n  Start it with:  cd node && npm run miner:start")
        print(f"  Make sure node/.env has:  USE_DATA_API_SERVICE=1")
        print(f"                            DATA_API_SERVICE_BASE_URL=http://127.0.0.1:8080")
        print(f"                            DATA_API_SERVICE_TWEET_LIMIT=100")
        print(f"                            APIFY_TOKEN=dummy")
        return 1
    except requests.exceptions.Timeout:
        print(f"  {fail(f'Request timed out after {args.http_timeout}s')}")
        return 1
    except Exception as exc:
        print(f"  {fail(f'Unexpected error: {exc}')}")
        return 1

    print(f"  HTTP status : {resp.status_code, resp}")

    if resp.status_code != 200:
        print(f"\n  {fail('Non-200 response from Node miner:')}")
        try:
            print(f"  {json.dumps(resp.json(), indent=4)}")
        except Exception:
            print(f"  {resp.text[:500]}")
        print(f"\n  Common causes:")
        print(f"    • APIFY_TOKEN not set in node/.env (set to any value)")
        print(f"    • USE_DATA_API_SERVICE=1 not set")
        print(f"    • DATA_API_SERVICE_BASE_URL not set")
        return 1

    try:
        raw_response = resp.json()
    except Exception as exc:
        print(f"  {fail(f'Could not parse JSON response: {exc}')}")
        return 1

    responses: List[Dict] = raw_response.get("responses", [])

    print_response_section(raw_response, responses, elapsed)

    if responses:
        print_sample_item(responses[0], index=0)
        if args.show_all_items and len(responses) > 1:
            for i, item in enumerate(responses[1:], start=1):
                print_sample_item(item, index=i)

    print_field_presence_table(responses)

    validation_result = validate_responses(responses)
    print_validation_report(validation_result)
    print_summary(validation_result, args.keyword, args.type_id)

    if args.output:
        save_output(
            path=args.output,
            args=args,
            synapse_body=synapse_body,
            data_api_preview=data_api_preview,
            raw_response=raw_response,
            responses=responses,
            validation_result=validation_result,
            elapsed=elapsed,
        )
        section("OUTPUT FILE")
        print(f"  Saved to: {bold(args.output)}")
        print()

    return 0 if (validation_result["total"] > 0 and validation_result["all_passed"]) else 1


if __name__ == "__main__":
    sys.exit(main())
