# Claude UI Guardian

Kit completo (**Skill `/ui-guardian`** + **Scanner Geométrico DOM via Playwright** + **`Stop` Hook determinístico** + **Subagent `ui-reviewer`**) para obrigar o **Claude Code** a revisar e corrigir problemas reais de interface (Mobile `375x812` + Desktop `1280x800`) **automaticamente** sempre que terminar qualquer implementação ou correção de frontend.

---

## O que ele evita e corrige automaticamente

Testes de terminal (`tsc`, `eslint`, `npm run build`, testes unitários) passam com `exit 0` mesmo quando o CSS quebra no celular. O **UI Guardian** bloqueia o encerramento do turno do Claude Code (`exit 2` no evento `Stop`) caso arquivos de UI (`.tsx`, `.jsx`, `.vue`, `.svelte`, `.html`, `.css`, `.scss`, etc.) tenham sido alterados sem passar pela auditoria visual e geométrica:

- **`ELEMENT_OVERLAP_COLLISION` (`P0`):** Colisão/sobreposição de badges, pills e códigos sobre linhas de data, autor ou textos quebrados em 2+ linhas no mobile (`getBoundingClientRect()`).
- **`NESTED_INPUT_DOUBLE_BORDER` (`P1`):** Inputs/selects com borda nativa não resetada dentro de wrappers customizados que já possuem borda (borda dupla).
- **`HORIZONTAL_OVERFLOW` (`P1`):** Elementos vazando horizontalmente fora da tela mobile (`scrollWidth > clientWidth`).
- **`FIXED_BOTTOM_NAV_CONTENT_CLIP` (`P1`):** Barras fixas inferiores (`bottom nav`) cobrindo os últimos cards/botões por falta de `padding-bottom`.
- **`RUNTIME_PAGE_ERROR` (`P1`):** Exceções JavaScript em tempo de execução ao abrir a rota.
- **`JAGGED_TEXT_BACKGROUND_BLEED` (`P2`):** Retângulos de `background-color` residuais desalinhados atrás de textos dentro de cards.
- **`SMALL_TOUCH_TARGET` (`P2`):** Botões/inputs com área de toque muito pequena no mobile.
- **Inspeção Multimodal Real:** Além do scanner matemático, a skill exige que o Claude leia os screenshots `.png` gerados (`*__mobile.png` e `*__desktop.png`) com a ferramenta `Read` antes de carimbar a aprovação (`--stamp`).

*(Tarefas puras de backend, banco de dados ou documentação passam direto com `exit 0`, sem custo extra.)*

---

## Instalação Rápida (1 minuto)

### 1. Pré-requisitos na sua máquina
Certifique-se de ter `jq` e `node` instalados, e conecte os MCPs/plugins recomendados no Claude Code:

```bash
# macOS: brew install jq | Ubuntu/Debian/WSL: sudo apt-get install -y jq

# Conecta o Playwright MCP oficial ao Claude Code
claude mcp add playwright npx @playwright/mcp@latest

# (Opcional) Conecta o Chrome DevTools MCP
claude mcp add chrome-devtools npx chrome-devtools-mcp@latest
```

*(Dentro do Claude Code, recomenda-se também instalar a skill oficial de design da Anthropic: `/plugin install frontend-design@claude-plugins-official`.)*

### 2. Instalar o UI Guardian globalmente (`~/.claude/`)

```bash
git clone https://github.com/catto771-star/claude-ui-guardian.git
cd claude-ui-guardian
chmod +x install.sh
./install.sh
```

O script `install.sh` instala automaticamente:
- `~/.claude/skills/ui-guardian/SKILL.md`
- `~/.claude/skills/ui-guardian/scripts/dom-layout-audit.mjs`
- `~/.claude/hooks/ui-review-gate.sh`
- `~/.claude/agents/ui-reviewer.md`
- Registra o hook `Stop` em `~/.claude/settings.json` preservando suas configurações existentes.

### 3. No seu projeto web
Garanta que o Playwright esteja instalado no projeto (ou globalmente) com o navegador Chromium:

```bash
npm i -D playwright && npx playwright install chromium
```

E adicione `.claude/ui-audit-latest/` ao `.gitignore` do seu projeto para não versionar os screenshots temporários:

```bash
echo ".claude/ui-audit-latest/" >> .gitignore
```

---

## Uso Manual e Automático

- **Automático (Zero comandos):** Basta pedir qualquer feature ou correção ao Claude Code normalmente. Ao tentar finalizar uma tarefa que tocou em arquivos de interface, o `Stop` hook acionará a revisão visual automaticamente antes de entregar.
- **Manual (Sob demanda):** Digite `/ui-guardian` no prompt do Claude Code a qualquer momento para auditar uma tela específica, ou rode o scanner diretamente no terminal:

```bash
node ~/.claude/skills/ui-guardian/scripts/dom-layout-audit.mjs http://localhost:3000 --routes=/,/warnings
```

Se as telas exigem login, salve a sessão do Playwright num arquivo e passe-o ao scanner. Ele procura o Playwright no projeto em que você o executa.

```bash
npx playwright codegen --save-storage=.claude/ui-audit-latest/state.json http://localhost:3000
```

```bash
node ~/.claude/skills/ui-guardian/scripts/dom-layout-audit.mjs http://localhost:3000 --routes=/ --storage-state=.claude/ui-audit-latest/state.json
```

O arquivo contém a sessão aberta: use uma conta de teste e não o envie ao Git.

---

## Estrutura do Repositório

```text
claude-ui-guardian/
├── install.sh                                     # Instalador automático global (~/.claude)
├── settings.snippet.json                          # Trecho do Stop hook para .claude/settings.json
├── hooks/
│   └── ui-review-gate.sh                          # Stop hook determinístico + comando --stamp
├── agents/
│   └── ui-reviewer.md                             # Subagent independente de Visual QA
└── skills/
    └── ui-guardian/
        ├── SKILL.md                               # Instruções da skill /ui-guardian
        └── scripts/
            └── dom-layout-audit.mjs               # Scanner Playwright de geometria DOM + screenshots
```
