#!/bin/bash
# Mantém duas cópias das memórias do projeto iguais:
#   - a interna do Claude Code (~/.claude/projects/.../memory)
#   - a do repositório (memoria/), que o Open Code lê
# Nas duas direções, o arquivo mais novo vence. Nunca apaga nada:
# para remover uma memória, apague nas duas pastas.
INTERNA="$HOME/.claude/projects/-Users-fernandobaptista-Desktop-Continuous-Audit-V2/memory/"
REPO="$(cd "$(dirname "$0")/.." && pwd)/memoria/"
mkdir -p "$INTERNA" "$REPO"
rsync -a --update --include='*.md' --exclude='*' "$INTERNA" "$REPO"
rsync -a --update --include='*.md' --exclude='*' "$REPO" "$INTERNA"
