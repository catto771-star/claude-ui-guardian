#!/usr/bin/env bash
# install.sh — Instala o UI Guardian globalmente no Claude Code (~/.claude)
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLAUDE_DIR="${HOME}/.claude"

mkdir -p "${CLAUDE_DIR}/skills/ui-guardian/scripts"
mkdir -p "${CLAUDE_DIR}/hooks"
mkdir -p "${CLAUDE_DIR}/agents"

cp "${SCRIPT_DIR}/skills/ui-guardian/SKILL.md" "${CLAUDE_DIR}/skills/ui-guardian/SKILL.md"
cp "${SCRIPT_DIR}/skills/ui-guardian/scripts/dom-layout-audit.mjs" "${CLAUDE_DIR}/skills/ui-guardian/scripts/dom-layout-audit.mjs"
cp "${SCRIPT_DIR}/hooks/ui-review-gate.sh" "${CLAUDE_DIR}/hooks/ui-review-gate.sh"
cp "${SCRIPT_DIR}/agents/ui-reviewer.md" "${CLAUDE_DIR}/agents/ui-reviewer.md"

chmod +x "${CLAUDE_DIR}/hooks/ui-review-gate.sh"
chmod +x "${CLAUDE_DIR}/skills/ui-guardian/scripts/dom-layout-audit.mjs"

SETTINGS_FILE="${CLAUDE_DIR}/settings.json"
HOOK_CMD='"$HOME"/.claude/hooks/ui-review-gate.sh'

if command -v jq >/dev/null 2>&1; then
  if [[ ! -f "${SETTINGS_FILE}" ]]; then
    cp "${SCRIPT_DIR}/settings.snippet.json" "${SETTINGS_FILE}"
  else
    TMP_FILE="$(mktemp)"
    jq --arg cmd "${HOOK_CMD}" '
      .hooks //= {} |
      .hooks.Stop //= [] |
      if ([.hooks.Stop[]?.hooks[]?.command] | index($cmd)) == null then
        .hooks.Stop += [{"hooks": [{"type": "command", "command": $cmd}]}]
      else
        .
      end
    ' "${SETTINGS_FILE}" > "${TMP_FILE}" && mv "${TMP_FILE}" "${SETTINGS_FILE}"
  fi
  echo "OK: Stop hook registrado em ${SETTINGS_FILE}"
else
  echo "AVISO: jq nao encontrado. Mescle settings.snippet.json manualmente em ${SETTINGS_FILE} (e instale jq para o hook funcionar)."
fi

echo "OK: Skill /ui-guardian, subagent ui-reviewer e Stop hook instalados em ${CLAUDE_DIR}!"
