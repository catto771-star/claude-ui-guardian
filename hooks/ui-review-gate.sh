#!/usr/bin/env bash
# ~/.claude/hooks/ui-review-gate.sh
# Claude Code Stop Hook: Blocks Claude from finishing a turn after frontend edits
# until the UI Guardian visual + DOM layout review has verified the exact file contents.
#
# Usage:
#   - As Stop hook (automatic via settings.json): reads JSON from stdin
#   - Stamp current UI tree after passing audit:  ~/.claude/hooks/ui-review-gate.sh --stamp

set -euo pipefail

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  exit 0
fi

REPO_ROOT="$(git rev-parse --show-toplevel)"
cd "$REPO_ROOT"

AUDIT_DIR="$REPO_ROOT/.claude/ui-audit-latest"
HASH_FILE="$AUDIT_DIR/.verified_tree_hash"
RETRIES_FILE="$AUDIT_DIR/.stop_retries"

UI_EXT_REGEX='\.(tsx|jsx|vue|svelte|html|css|scss|sass|less|astro|blade\.php|ejs|hbs)$'

compute_ui_tree_hash() {
  local status_lines
  status_lines="$(git status --porcelain -uall -- . ':!.claude')"
  local files
  files="$(echo "$status_lines" | cut -c4- | sed 's/.* -> //' | grep -E "$UI_EXT_REGEX" | sort -u || true)"
  {
    echo "$status_lines" | grep -E "$UI_EXT_REGEX" || true
    while IFS= read -r f; do
      if [[ -n "$f" ]] && [[ -f "$f" ]]; then
        sha256sum "$f"
      fi
    done <<< "$files"
  } | sha256sum | awk '{print $1}'
}

if [[ "${1:-}" == "--stamp" ]]; then
  mkdir -p "$AUDIT_DIR"
  compute_ui_tree_hash > "$HASH_FILE"
  rm -f "$RETRIES_FILE"
  echo "UI tree verified and stamped: $(cat "$HASH_FILE")"
  exit 0
fi

INPUT="$(cat)"
STOP_ACTIVE="$(echo "$INPUT" | jq -r '.stop_hook_active // false' 2>/dev/null || echo "false")"

UI_CHANGES="$(git status --porcelain -uall -- . ':!.claude' | cut -c4- | sed 's/.* -> //' | grep -E "$UI_EXT_REGEX" | sort -u || true)"

if [[ -z "$UI_CHANGES" ]]; then
  # Pure backend / docs / config task — no UI review needed.
  exit 0
fi

mkdir -p "$AUDIT_DIR"
CURRENT_HASH="$(compute_ui_tree_hash)"

if [[ -f "$HASH_FILE" ]] && [[ "$(cat "$HASH_FILE")" == "$CURRENT_HASH" ]]; then
  rm -f "$RETRIES_FILE"
  exit 0
fi

# Safety valve against infinite loops (max 2 automated Stop retries on the same turn)
RETRIES=0
if [[ "$STOP_ACTIVE" == "true" ]] && [[ -f "$RETRIES_FILE" ]]; then
  RETRIES="$(cat "$RETRIES_FILE")"
fi

if (( RETRIES >= 2 )); then
  rm -f "$RETRIES_FILE"
  exit 0
fi

echo $((RETRIES + 1)) > "$RETRIES_FILE"

cat >&2 <<EOF
[UI-GUARDIAN GATE BLOCKED COMPLETION]
Você alterou arquivos de interface sem validar o estado atual da UI no navegador:
$(echo "$UI_CHANGES" | sed 's/^/  - /')

Antes de finalizar sua resposta ao usuário, execute obrigatoriamente o protocolo /ui-guardian:
1. Rode o scanner Playwright em Mobile (375x812) e Desktop (1280x800):
   node ~/.claude/skills/ui-guardian/scripts/dom-layout-audit.mjs <URL_DO_APP> --routes=<ROTAS_AFETADAS>
2. Use a ferramenta Read nos screenshots gerados em .claude/ui-audit-latest/*__mobile.png e *__desktop.png para verificar:
   - Colisões/sobreposições de badges e pills sobre linhas de data/autor/texto
   - Retângulos de background desalinhados atrás de textos dentro de cards
   - Inputs com borda dupla (wrapper com borda + <input> interno sem reset)
   - Alinhamento de filtros lado a lado e padding-bottom contra barras fixas (bottom nav)
3. Se houver qualquer falha, corrija a causa raiz no CSS/componente e re-execute.
4. Quando o scanner retornar exit 0 e os screenshots estiverem limpos, carimbe a aprovação:
   ~/.claude/hooks/ui-review-gate.sh --stamp
EOF

exit 2
