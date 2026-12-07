#!/usr/bin/env bash
# ==============================================================================
# pull-env.sh — Generate .env files from Infisical
# ==============================================================================
# Pulls secrets from the Infisical "LearnCard" project and writes them to the
# correct .env files throughout the monorepo.
#
# Prerequisites:
#   1. Install the Infisical CLI: https://infisical.com/docs/cli/overview
#   2. Log in:  infisical login
#   3. Run `infisical init` in the repo root (creates .infisical.json with the
#      LearnCard project ID), OR pass --projectId=<id> to this script.
#
# Usage:
#   bun run env:pull                      # Pull dev env for all services
#   bun run env:pull --env=staging        # Pull staging env overlays (*.env.staging)
#   bun run env:pull -- --only=brain      # Pull dev env for brain-service only
#   bun run env:pull -- --list            # Show available service targets
#   bun run env:pull -- --only=ai-passport  # AI Passport backend (secret-management project)
#
# Infisical folder structure (LearnCard project):
#   /LearnCard/brain-service       → brain-service secrets
#   /LearnCard/cloud-service       → learn-cloud-service secrets
#   /learn-card-app                → learn-card-app secrets
#   /LearnCard/lca-api             → lca-api secrets
#
# AI Passport backend (services/ai-passport-backend) is the exception: its shared
# secrets (for example AWS_BEARER_TOKEN_BEDROCK) live in the separate Infisical
# "secret-management" project, so that target carries its own project ID and is
# limited to the keys declared in the service's .env.example (and never writes the
# container-only AI_PRIVACY_PYTHON / AI_PRIVACY_ASSET_DIR paths). You need access to
# that project; `.infisical.json` is not used for it.
#
# Non-dev pulls write `<target .env>.<env>` overlays (for example `.env.staging`,
# `.env.prod`). Every one of them is gitignored; the script refuses to write a
# secret file that git would not ignore.
# ==============================================================================

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# ---------------------------------------------------------------------------
# Configuration: mapping of service key → (infisical_path, local_env_file)
#
# Each entry can specify multiple Infisical paths separated by "|". Secrets
# from all listed paths are merged into one .env file (later paths win on
# conflicts). Use this when a service needs root-level vars combined with its
# own folder.
#
# To add a new service, add an entry to every array below.
# ---------------------------------------------------------------------------

SERVICE_KEYS=(
  brain
  cloud
  app
  lca-api
  vc-api
  ai-passport
)

# Infisical folder paths — use "|" to merge multiple paths into one export.
# Paths are exported in order; later paths overwrite earlier keys.
INFISICAL_PATHS=(
  "/LearnCard/brain-service"                  # brain
  "/LearnCard/cloud-service"                  # cloud
  "/learn-card-app"                           # app
  "/LearnCard/lca-api"                        # lca-api
  "/LearnCard/vc-api-service"                 # vc-api
  "/"                                         # ai-passport (secret-management project root)
)

# Infisical project ID per service. Empty means the project from .infisical.json
# (or --projectId). A --projectId argument overrides every entry.
SECRET_MANAGEMENT_PROJECT_ID="d9fdd58f-d499-4644-8cb4-55faf414af68"
INFISICAL_PROJECT_IDS=(
  ""                                          # brain
  ""                                          # cloud
  ""                                          # app
  ""                                          # lca-api
  ""                                          # vc-api
  "$SECRET_MANAGEMENT_PROJECT_ID"             # ai-passport
)

# Optional per-service allowlist: a .env.example (relative to repo root) whose
# declared keys (including commented-out ones) are the only keys written. Empty
# means every secret in the path is written. Use this for shared projects so
# unrelated secrets never land in a service's .env.
KEY_FILTER_FILES=(
  ""                                          # brain
  ""                                          # cloud
  ""                                          # app
  ""                                          # lca-api
  ""                                          # vc-api
  "services/ai-passport-backend/.env.example" # ai-passport
)

# Optional per-service host-only keys (space separated). They are never copied from
# Infisical. A value already present in the existing target file is kept, unless
# it is a container path (/opt/ai-privacy/...), which is dropped. ai-passport:
# these two point at the Docker image's Python and assets; a host that runs the
# backend directly can override them in .env (or .env.local).
KEY_EXCLUDES=(
  ""                                          # brain
  ""                                          # cloud
  ""                                          # app
  ""                                          # lca-api
  ""                                          # vc-api
  "AI_PRIVACY_PYTHON AI_PRIVACY_ASSET_DIR"    # ai-passport
)

# Local .env file paths (relative to repo root). Staging/prod pulls write
# overlay files next to these targets (for example, `.env.staging`).
LOCAL_ENV_FILES=(
  "services/learn-card-network/brain-service/.env"          # brain
  "services/learn-card-network/learn-cloud-service/.env"    # cloud
  "apps/learn-card-app/.env"                                # app
  "services/learn-card-network/lca-api/.env"                # lca-api
  "services/learn-card-network/vc-api-service/.env"         # vc-api
  "services/ai-passport-backend/.env"                       # ai-passport
)

# Human-readable labels for --list output
SERVICE_LABELS=(
  "Brain Service"
  "LearnCloud Service"
  "LearnCard App"
  "LCA API"
  "VC-API Service"
  "AI Passport Backend"
)

# ---------------------------------------------------------------------------
# Defaults
# ---------------------------------------------------------------------------
ENV_SLUG="dev"
ONLY=""
PROJECT_ID_FLAG=""
LIST_MODE=false

# ---------------------------------------------------------------------------
# Parse arguments
# ---------------------------------------------------------------------------
for arg in "$@"; do
  case "$arg" in
    --env=*)      ENV_SLUG="${arg#*=}" ;;
    --only=*)     ONLY="${arg#*=}" ;;
    --projectId=*) PROJECT_ID_FLAG="--projectId=${arg#*=}" ;;
    --list)       LIST_MODE=true ;;
    --help|-h)
      sed -n '2,/^# ====/p' "$0" | head -n -1 | sed 's/^# \?//'
      exit 0
      ;;
    *)
      echo "Unknown argument: $arg" >&2
      echo "Run with --help for usage." >&2
      exit 1
      ;;
  esac
done

# ---------------------------------------------------------------------------
# --list: print available targets and exit
# ---------------------------------------------------------------------------
if $LIST_MODE; then
  echo "Available service targets (use with --only=<key>):"
  echo ""
  for i in "${!SERVICE_KEYS[@]}"; do
    printf "  %-12s → %s\n" "${SERVICE_KEYS[$i]}" "${SERVICE_LABELS[$i]}"
    printf "  %-12s   Infisical: %s" "" "${INFISICAL_PATHS[$i]}"
    if [[ -n "${INFISICAL_PROJECT_IDS[$i]}" ]]; then
      printf " (project %s)" "${INFISICAL_PROJECT_IDS[$i]}"
    fi
    printf "\n"
    printf "  %-12s   Local:     %s\n" "" "${LOCAL_ENV_FILES[$i]}"
    echo ""
  done
  exit 0
fi

# ---------------------------------------------------------------------------
# Pre-flight checks
# ---------------------------------------------------------------------------
if ! command -v infisical &>/dev/null; then
  echo "Error: 'infisical' CLI not found." >&2
  echo "Install it: https://infisical.com/docs/cli/overview" >&2
  exit 1
fi

echo "Pulling secrets from Infisical (env=${ENV_SLUG})..."
echo ""

# ---------------------------------------------------------------------------
# Helper functions
# ---------------------------------------------------------------------------
output_env_file_for_slug() {
  local env_file="$1"

  if [[ "$ENV_SLUG" == "dev" ]]; then
    printf '%s\n' "$env_file"
  else
    printf '%s.%s\n' "$env_file" "$ENV_SLUG"
  fi
}

base_template_for_env_file() {
  local env_file="$1"
  local output_file="$2"
  local example_env="${env_file}.example"

  if [[ -f "$output_file" ]]; then
    printf '%s\n' "$output_file"
  elif [[ "$ENV_SLUG" != "dev" && -f "$example_env" ]]; then
    printf '%s\n' "$example_env"
  elif [[ "$ENV_SLUG" == "dev" && -f "$env_file" ]]; then
    printf '%s\n' "$env_file"
  elif [[ -f "$example_env" ]]; then
    printf '%s\n' "$example_env"
  else
    printf '%s\n' ""
  fi
}

export_path_to_json() {
  local path="$1"
  local output_file="$2"
  local project_id="$3"
  local project_flag="$PROJECT_ID_FLAG"

  if [[ -z "$project_flag" && -n "$project_id" ]]; then
    project_flag="--projectId=${project_id}"
  fi

  # shellcheck disable=SC2086
  infisical export \
    --env="$ENV_SLUG" \
    --path="$path" \
    --format=json \
    --include-imports \
    --output-file="$output_file" \
    $project_flag >/dev/null
}

# ---------------------------------------------------------------------------
# Main loop
# ---------------------------------------------------------------------------
pulled=0
skipped=0

for i in "${!SERVICE_KEYS[@]}"; do
  key="${SERVICE_KEYS[$i]}"
  label="${SERVICE_LABELS[$i]}"
  paths_str="${INFISICAL_PATHS[$i]}"
  project_id="${INFISICAL_PROJECT_IDS[$i]}"
  key_filter_file="${KEY_FILTER_FILES[$i]:+${REPO_ROOT}/${KEY_FILTER_FILES[$i]}}"
  key_excludes="${KEY_EXCLUDES[$i]}"
  env_file="${REPO_ROOT}/${LOCAL_ENV_FILES[$i]}"
  output_file="$(output_env_file_for_slug "$env_file")"
  base_template_file="$(base_template_for_env_file "$env_file" "$output_file")"

  # Filter by --only if set
  if [[ -n "$ONLY" && "$key" != "$ONLY" ]]; then
    continue
  fi

  echo "  ▸ ${label} (${key})"

  # A configured allowlist file must exist; an empty allowlist would silently
  # write nothing useful.
  if [[ -n "$key_filter_file" && ! -f "$key_filter_file" ]]; then
    echo "    ✖ Error: key filter file not found: ${key_filter_file#${REPO_ROOT}/}" >&2
    exit 1
  fi

  # Never write secrets to a path git would not ignore (for example a
  # `.env.prod` overlay that no .gitignore rule covers).
  if git -C "$REPO_ROOT" rev-parse --is-inside-work-tree &>/dev/null \
    && ! git -C "$REPO_ROOT" check-ignore -q -- "${output_file#${REPO_ROOT}/}"; then
    echo "    ✖ Error: ${output_file#${REPO_ROOT}/} is not gitignored — refusing to write secrets there." >&2
    echo "       Add an ignore rule for it, then re-run." >&2
    exit 1
  fi

  # Split paths on "|"
  IFS='|' read -ra paths <<< "$paths_str"

  # Create a temp directory to hold JSON exports
  tmp_dir="$(mktemp -d)"
  trap 'rm -rf "$tmp_dir"' EXIT

  export_json_files=()
  for p in "${paths[@]}"; do
    export_name="$(printf '%s' "$p" | tr '/:' '__' | tr -cd '[:alnum:]_')"
    export_file="${tmp_dir}/${export_name:-root}.json"
    echo "    pulling from ${p} ..."
    if export_path_to_json "$p" "$export_file" "$project_id"; then
      export_json_files+=("$export_file")
    else
      echo "    ⚠  Warning: failed to export path '${p}'${project_id:+ (project ${project_id})} — skipping" >&2
      if [[ -n "$project_id" ]]; then
        echo "       Check that you are logged in (infisical login) and have access to that project." >&2
      fi
    fi
  done

  if [[ ${#export_json_files[@]} -gt 0 ]]; then
    # Ensure parent directory exists
    mkdir -p "$(dirname "$output_file")"

    python3 - "$base_template_file" "$output_file" "$ENV_SLUG" "$key_filter_file" "$key_excludes" "${export_json_files[@]}" <<'PY'
import json
import re
import sys
from collections import OrderedDict
from pathlib import Path

base_template = Path(sys.argv[1])
output_file = Path(sys.argv[2])
env_slug = sys.argv[3]
key_filter_file = Path(sys.argv[4]) if sys.argv[4] else None
excluded_keys = set(sys.argv[5].split())
export_files = [Path(p) for p in sys.argv[6:]]


def parse_env_file(path: Path) -> OrderedDict[str, str]:
    values: OrderedDict[str, str] = OrderedDict()
    if not path.exists():
        return values

    lines = path.read_text(encoding="utf-8").splitlines()
    i = 0
    while i < len(lines):
        line = lines[i]
        if not line or line.lstrip().startswith("#"):
            i += 1
            continue

        match = re.match(r"^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$", line)
        if not match:
            i += 1
            continue

        key, raw_value = match.groups()
        if raw_value.startswith(("'", '"')):
            quote = raw_value[0]
            if len(raw_value) > 1 and raw_value.endswith(quote) and not raw_value.endswith("\\" + quote):
                value = raw_value[1:-1]
                i += 1
            else:
                value_lines = [raw_value[1:]]
                i += 1
                while i < len(lines):
                    part = lines[i]
                    if part.endswith(quote) and not part.endswith("\\" + quote):
                        value_lines.append(part[:-1])
                        i += 1
                        break
                    value_lines.append(part)
                    i += 1
                value = "\n".join(value_lines)
        else:
            value = raw_value
            i += 1

        values[key] = value

    return values


def declared_keys(path: Path) -> set[str]:
    # Every KEY= line, including commented-out ones (for example "# KEY=").
    keys: set[str] = set()
    for line in path.read_text(encoding="utf-8").splitlines():
        match = re.match(r"^#?\s*(?:export\s+)?([A-Z][A-Z0-9_]*)=", line)
        if match:
            keys.add(match.group(1))
    return keys


allowed_keys = None
if key_filter_file is not None:
    if not key_filter_file.exists():
        print(f"Error: key filter file not found: {key_filter_file}", file=sys.stderr)
        sys.exit(1)
    allowed_keys = declared_keys(key_filter_file)

merged: OrderedDict[str, str] = parse_env_file(base_template)
base_order = list(merged.keys())
from_infisical: set[str] = set()


def normalize_export_data(data) -> dict[str, str]:
    if isinstance(data, dict):
        if "secrets" in data and isinstance(data["secrets"], list):
            return normalize_export_data(data["secrets"])
        return {str(key): "" if value is None else str(value) for key, value in data.items()}

    if isinstance(data, list):
        normalized: dict[str, str] = {}
        for item in data:
            if isinstance(item, dict):
                key = (
                    item.get("Key")
                    or item.get("key")
                    or item.get("name")
                    or item.get("secretKey")
                    or item.get("secret_name")
                )
                value = (
                    item.get("Value")
                    or item.get("value")
                    or item.get("secretValue")
                    or item.get("secret_value")
                )
                if key is not None:
                    normalized[str(key)] = "" if value is None else str(value)
            elif isinstance(item, list) and len(item) == 2:
                normalized[str(item[0])] = "" if item[1] is None else str(item[1])
        return normalized

    return {}


for export_file in export_files:
    if not export_file.exists():
        continue
    data = json.loads(export_file.read_text(encoding="utf-8") or "{}")
    for key, value in normalize_export_data(data).items():
        if key in excluded_keys:
            continue
        if allowed_keys is not None and (key not in allowed_keys or not value):
            # Filtered targets skip undeclared keys and blank values (a blank
            # AWS_BEARER_TOKEN_BEDROCK= line is treated as an empty token).
            # Keep CareerOneStop split keys so they can be composed below.
            if key not in {"CAREER_ONE_STOP_USER_ID", "CAREER_ONE_STOP_API_KEY"} or not value:
                continue
        merged[key] = "" if value is None else str(value)
        from_infisical.add(key)


# The backend reads CAREER_ONE_STOP_CONFIG as USER_ID:API_KEY and throws at
# startup on any other nonempty value. Infisical stores the two parts separately,
# so compose the combined key when Infisical does not already provide it. This
# only applies to filtered targets whose allowlist declares the key.
if allowed_keys is not None and "CAREER_ONE_STOP_CONFIG" in allowed_keys:
    user_id = merged.get("CAREER_ONE_STOP_USER_ID") or ""
    api_key = merged.get("CAREER_ONE_STOP_API_KEY") or ""
    if "CAREER_ONE_STOP_CONFIG" not in from_infisical:
        if user_id and api_key:
            merged["CAREER_ONE_STOP_CONFIG"] = f"{user_id}:{api_key}"
        elif not re.fullmatch(r"[^:\s]+:[^:\s]+", merged.get("CAREER_ONE_STOP_CONFIG", "")):
            # No complete configuration anywhere: drop the .env.example
            # placeholder (CAREER_ONE_STOP_CONFIG=CAREER_ONE_STOP_CONFIG) so the
            # backend treats CareerOneStop as not configured instead of throwing.
            # A hand-set valid USER_ID:API_KEY value is kept.
            merged["CAREER_ONE_STOP_CONFIG"] = ""
    merged.pop("CAREER_ONE_STOP_USER_ID", None)
    merged.pop("CAREER_ONE_STOP_API_KEY", None)

# Host-only keys: keep an override that was already in the existing target file,
# but never a container path (the Docker image provides those itself; they come
# from .env.example on a fresh pull).
for excluded in excluded_keys:
    value = merged.get(excluded, "")
    if not value or value.startswith("/opt/ai-privacy"):
        merged.pop(excluded, None)


def quote_value(value: str) -> str:
    return json.dumps(value, ensure_ascii=False)


lines = [
    f"# Auto-generated by pull-env.sh from Infisical (env={env_slug})",
    "# Do not edit manually — changes will be overwritten on next pull.",
    "",
]

for key in base_order:
    if key in merged:
        lines.append(f"{key}={quote_value(merged[key])}")

for key, value in merged.items():
    if key not in base_order:
        lines.append(f"{key}={quote_value(value)}")

output_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
PY

    echo "    ✔ wrote ${output_file#${REPO_ROOT}/}"
    pulled=$((pulled + 1))
  else
    echo "    ⚠  No secrets found — skipped" >&2
    skipped=$((skipped + 1))
  fi

  rm -rf "$tmp_dir"
  trap - EXIT

  echo ""
done

# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------
if [[ -n "$ONLY" && $pulled -eq 0 && $skipped -eq 0 ]]; then
  echo "Error: unknown target '${ONLY}'. Run with --list to see options." >&2
  exit 1
fi

echo "Done. ${pulled} env file(s) written, ${skipped} skipped."
