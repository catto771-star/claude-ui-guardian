---
name: ui-guardian
description: Performs mandatory post-implementation UI visual & DOM geometry review across mobile (375px) and desktop (1280px) viewports. Use automatically after building, fixing, or editing any frontend/UI component, page, CSS, or layout, or when the user runs /ui-guardian.
allowed-tools: Bash, Read, Edit, Write, Glob, Grep
---

# UI Guardian — Revisão Visual e Geométrica Pós-Implementação

Execute este protocolo **sempre** que terminar de criar, alterar ou corrigir qualquer tela, componente ou estilo CSS/Tailwind/HTML/JSX/Vue, **antes** de declarar a tarefa concluída.

## 1. Identifique as Rotas/Telas Afetadas
Verifique os arquivos alterados no `git status --short` / `git diff --name-only` e liste todas as páginas, modais, estados (vazio, lista cheia, badges longos, filtros abertos) impactados.

## 2. Garanta que a Aplicação Está Rodando
- Verifique se o servidor local já está ativo (ex.: porta `3000`, `5173`, `8080` ou `4173`).
- Se não estiver rodando, suba o servidor de desenvolvimento em background e aguarde responder HTTP 200.

## 3. Execute o Scanner Geométrico de DOM (Mobile 375px + Desktop 1280px)
Rode o script empacotado nesta skill apontando para a URL e as rotas afetadas:

```bash
node ~/.claude/skills/ui-guardian/scripts/dom-layout-audit.mjs http://localhost:PORT --routes=/,/rota-afetada
```

*(Se a skill estiver instalada localmente no projeto, use `.claude/skills/ui-guardian/scripts/dom-layout-audit.mjs`.)*

Se a tela exigir login, passe `--storage-state=<arquivo>` com uma sessão do Playwright de uma conta de teste. Sem isso, o scanner só audita a tela de entrada. Nunca versione esse arquivo.

## 4. Inspeção Visual Multimodal Obrigatória (Leia os Screenshots!)
Mesmo se o scanner retornar 0 erros matemáticos, **você DEVE usar a ferramenta `Read` nos arquivos `.png` gerados** em `.claude/ui-audit-latest/` (especialmente `*__mobile.png`) e auditar visualmente cada item deste checklist:

1. **Zero Colisão / Sobreposição (`Overlap`):**
   - Badges, pills de código (ex.: `CNL2612...`), tags de status (`Warning code not confirmed`) e botões **nunca** podem sobrepor linhas de data, autor ou descrição quando o texto quebra em 2+ linhas no celular (`375px`).
   - **Regra CSS preventiva:** Nunca coloque pills/badges com `padding` vertical dentro de parágrafos de texto com `line-height` curto nem use `position: absolute` em cards fluidos. Separe metadados/badges em containers dedicados com `display: flex; flex-wrap: wrap; align-items: center; gap: 8px;`.
2. **Zero Caixas de Fundo Irregulares ("Background Bleed"):**
   - Títulos, textos e metadados dentro de cards escuros/claros não podem ter `background-color` residual formando retângulos desalinhados de larguras diferentes dentro do card.
3. **Zero Borda Dupla e Desalinhamento em Formulários:**
   - Se um campo de busca (`Search`) usa uma `div` wrapper com ícone e borda, o `<input>` interno **deve** ter `border: 0; outline: none; background: transparent; box-shadow: none`.
   - Inputs e selects lado a lado (ex.: `Search` + `Type`) devem alinhar pela base (`align-items: flex-end`) e compartilhar exatamente a mesma altura (`height: 40px` ou `44px`).
4. **Navegação Fixa (`Header` / `Bottom Nav`) e Hierarquia Mobile:**
   - Se houver barra fixa inferior (`position: fixed; bottom: 0`), o container rolável **deve** ter `padding-bottom: calc(altura_da_barra + env(safe-area-inset-bottom) + 16px)` para não cortar o último card/botão.
   - Evite controles duplicados na mesma dobra mobile (ex.: mesmo seletor de unidade repetido no header global e no título da página).
   - Contadores de notificação (`12`, `6`) não podem sobrepor o traço principal do ícone de forma ilegível.

## 5. Ciclo de Correção e Marcação de Aprovação
- Se encontrar **qualquer** problema no JSON do scanner ou nos screenshots:
  1. Corrija a **causa raiz** no CSS/componente (sem gambiarras ou hacks no teste).
  2. Rode novamente o `dom-layout-audit.mjs` e releia o novo screenshot mobile/desktop até ficar limpo.
- Somente quando o scanner retornar `exit code 0` **e** os screenshots estiverem visualmente limpos, registre o selo de aprovação para liberar o `Stop` hook:

```bash
~/.claude/hooks/ui-review-gate.sh --stamp
```
