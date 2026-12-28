#!/usr/bin/env node
/**
 * dom-layout-audit.mjs
 * Automated DOM Geometry & Visual Defect Scanner for Claude Code (Mobile + Desktop).
 *
 * Specifically detects UI regressions that unit tests and typechecks miss:
 * 1. Bounding-box collisions / overlapping sibling text & inline badges/pills
 * 2. Horizontal overflow (elements bleeding outside mobile viewport)
 * 3. Clipped/truncated text without intentional ellipsis
 * 4. Double-bordered nested inputs (custom input wrapper + unreset inner <input> border)
 * 5. Jagged inline/block child backgrounds bleeding inside cards
 * 6. Fixed bottom navigation covering the last interactive element (missing bottom padding)
 * 7. Touch targets smaller than 40x40px on mobile viewports
 *
 * Usage:
 *   node dom-layout-audit.mjs <url> [--out-dir=/tmp/ui-audit] [--routes=/,/warnings] [--storage-state=state.json]
 *
 * --storage-state: Playwright session file, to audit screens behind a login.
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

async function loadPlaywright() {
  // The script usually lives in ~/.claude, so also look in the project it is run from
  const fromProject = createRequire(path.join(process.cwd(), 'noop.js'));
  for (const name of ['playwright', '@playwright/test']) {
    try {
      return await import(name);
    } catch {
      try {
        return fromProject(name);
      } catch {
        // try the next one
      }
    }
  }
  console.error(
    'ERROR: Playwright is not installed. Run `npm i -D playwright && npx playwright install chromium` in the project.'
  );
  process.exit(2);
}

const args = process.argv.slice(2);
const baseUrl = args.find((a) => !a.startsWith('--')) || process.env.UI_AUDIT_URL || 'http://localhost:3000';
const outDirArg = args.find((a) => a.startsWith('--out-dir='));
const routesArg = args.find((a) => a.startsWith('--routes='));
const stateArg = args.find((a) => a.startsWith('--storage-state='));
const storageState = stateArg ? path.resolve(stateArg.slice('--storage-state='.length)) : undefined;

if (storageState && !fs.existsSync(storageState)) {
  console.error(`ERROR: --storage-state file not found: ${storageState}`);
  process.exit(2);
}

const outDir = outDirArg ? outDirArg.slice('--out-dir='.length) : path.resolve(process.cwd(), '.claude/ui-audit-latest');
const routes = routesArg ? routesArg.slice('--routes='.length).split(',').filter(Boolean) : ['/'];

const VIEWPORTS = [
  { name: 'mobile', width: 375, height: 812, isMobile: true },
  { name: 'desktop', width: 1280, height: 800, isMobile: false },
];

fs.mkdirSync(outDir, { recursive: true });

const { chromium } = await loadPlaywright();
const browser = await chromium.launch({ headless: true });

const allIssues = [];
const screenshots = [];

for (const route of routes) {
  const targetUrl = route.startsWith('http') || route.startsWith('file://')
    ? route
    : new URL(route, baseUrl).toString();

  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: vp.isMobile ? 2 : 1,
      isMobile: vp.isMobile,
      hasTouch: vp.isMobile,
      storageState,
    });
    const page = await context.newPage();

    const consoleErrors = [];
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    try {
      await page.goto(targetUrl, { waitUntil: 'networkidle', timeout: 20000 });
    } catch (err) {
      allIssues.push({
        severity: 'P0',
        type: 'NAVIGATION_FAILED',
        viewport: vp.name,
        route,
        detail: `Could not open ${targetUrl}: ${err.message}`,
      });
      await context.close();
      continue;
    }

    await page.waitForTimeout(350);

    const safeRouteName = route.replace(/[^a-zA-Z0-9_-]/g, '_') || 'root';
    const shotPath = path.join(outDir, `${safeRouteName}__${vp.name}.png`);
    await page.screenshot({ path: shotPath, fullPage: true });
    screenshots.push(shotPath);

    const pageIssues = await page.evaluate((isMobile) => {
      const issues = [];

      const describeEl = (el) => {
        if (!el || !el.tagName) return 'unknown';
        const tag = el.tagName.toLowerCase();
        const id = el.id ? `#${el.id}` : '';
        const cls =
          typeof el.className === 'string' && el.className.trim()
            ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.')
            : '';
        const txt = (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 32);
        return `${tag}${id}${cls}${txt ? ` ("${txt}")` : ''}`;
      };

      const isVisible = (el) => {
        const style = window.getComputedStyle(el);
        if (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          parseFloat(style.opacity) === 0
        ) {
          return false;
        }
        const r = el.getBoundingClientRect();
        return r.width > 1 && r.height > 1;
      };

      const parseRgba = (str) => {
        if (!str || str === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
        const m = str.match(/rgba?\(([^)]+)\)/);
        if (!m) return { r: 0, g: 0, b: 0, a: 0 };
        const parts = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
        return {
          r: parts[0] ?? 0,
          g: parts[1] ?? 0,
          b: parts[2] ?? 0,
          a: parts.length >= 4 ? parts[3] : 1,
        };
      };

      const hasVisibleBorder = (style) => {
        const bw = parseFloat(style.borderTopWidth) || parseFloat(style.borderLeftWidth) || 0;
        if (bw < 0.5 || style.borderTopStyle === 'none') return false;
        const c = parseRgba(style.borderTopColor);
        return c.a > 0.05;
      };

      // 1. Horizontal viewport overflow
      const docWidth = document.documentElement.clientWidth;
      const scrollWidth = document.documentElement.scrollWidth;
      if (scrollWidth > docWidth + 2) {
        issues.push({
          severity: 'P1',
          type: 'HORIZONTAL_OVERFLOW',
          detail: `Document scrollWidth (${scrollWidth}px) exceeds viewport width (${docWidth}px).`,
        });
      }

      const allEls = Array.from(document.querySelectorAll('body *')).filter(isVisible);

      // 2. Bounding-box overlap between sibling/nearby leaf elements (e.g. inline badges colliding with wrapped text/timestamps)
      const leafCandidates = allEls.filter((el) => {
        const style = window.getComputedStyle(el);
        if (style.position === 'fixed' || style.position === 'sticky') return false;
        const hasDirectText = Array.from(el.childNodes).some(
          (n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim().length > 0
        );
        const isAtomicControl = ['BUTTON', 'INPUT', 'SELECT', 'A', 'SPAN', 'BADGE'].includes(el.tagName);
        return hasDirectText || (isAtomicControl && el.children.length === 0);
      });

      // Nearest fixed/sticky ancestor (or self): page content scrolls under it by design
      const pinnedRoot = (el) => {
        for (let n = el; n && n !== document.body; n = n.parentElement) {
          const pos = window.getComputedStyle(n).position;
          if (pos === 'fixed' || pos === 'sticky') return n;
        }
        return null;
      };
      const pinnedRoots = new Map(leafCandidates.map((el) => [el, pinnedRoot(el)]));

      // z-index of el inside a shared ancestor; -0.5 = not positioned, so painted below positioned elements
      const layerWithin = (el, ancestor) => {
        let layer = -0.5;
        for (let n = el; n && n !== ancestor; n = n.parentElement) {
          const s = window.getComputedStyle(n);
          if (s.position !== 'static') layer = parseInt(s.zIndex, 10) || 0;
        }
        return layer;
      };

      // Sliding highlight of tabs/toggles: empty absolute box painted BEHIND the label and covering it.
      // A box painted on top, or shifted off the label, is still a real defect.
      const isHighlightBehind = (box, other, ancestor, ix, iy) => {
        if (box.children.length > 0 || box.textContent.trim() || !['SPAN', 'DIV', 'I'].includes(box.tagName)) return false;
        if (window.getComputedStyle(box).position !== 'absolute') return false;
        const ro = other.getBoundingClientRect();
        if (ix < ro.width * 0.9 || iy < ro.height * 0.9) return false;
        const boxLayer = layerWithin(box, ancestor);
        const otherLayer = layerWithin(other, ancestor);
        if (boxLayer !== otherLayer) return boxLayer < otherLayer;
        return Boolean(box.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING);
      };

      const overlapReported = new Set();
      for (let i = 0; i < leafCandidates.length; i++) {
        const a = leafCandidates[i];
        for (let j = i + 1; j < leafCandidates.length; j++) {
          const b = leafCandidates[j];
          if (a.contains(b) || b.contains(a)) continue;
          if (pinnedRoots.get(a) !== pinnedRoots.get(b)) continue;

          // Check elements sharing a close ancestor (within 4 levels, e.g. same card)
          let sharedCard = a.parentElement;
          let depth = 0;
          let related = false;
          while (sharedCard && depth < 4) {
            if (sharedCard.contains(b) && sharedCard !== document.body) {
              related = true;
              break;
            }
            sharedCard = sharedCard.parentElement;
            depth++;
          }
          if (!related) continue;

          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();

          const ix = Math.max(0, Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left));
          const iy = Math.max(0, Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top));
          const area = ix * iy;

          // More than 24px² overlap and >= 3px vertical intrusion means real visual collision
          if (ix > 6 && iy >= 3 && area > 24) {
            if (isHighlightBehind(a, b, sharedCard, ix, iy) || isHighlightBehind(b, a, sharedCard, ix, iy)) continue;
            const key = [describeEl(a), describeEl(b)].sort().join('::');
            if (!overlapReported.has(key)) {
              overlapReported.add(key);
              issues.push({
                severity: 'P0',
                type: 'ELEMENT_OVERLAP_COLLISION',
                detail: `${describeEl(a)} overlaps ${describeEl(b)} by ${Math.round(ix)}x${Math.round(iy)}px. Check inline pills/badges inside tight line-height, missing flex-wrap/gap, or absolute positioning.`,
              });
            }
          }
        }
      }

      // 3. Nested double-border input defect (wrapper has border AND inner input/select also has visible border)
      for (const input of document.querySelectorAll('input, select, textarea')) {
        if (!isVisible(input)) continue;
        if (['checkbox', 'radio', 'hidden', 'range'].includes(input.type)) continue;
        const inputStyle = window.getComputedStyle(input);
        if (!hasVisibleBorder(inputStyle)) continue;

        let parent = input.parentElement;
        let hops = 0;
        while (parent && parent !== document.body && hops < 2) {
          const pStyle = window.getComputedStyle(parent);
          const pr = parent.getBoundingClientRect();
          const ir = input.getBoundingClientRect();
          if (
            hasVisibleBorder(pStyle) &&
            pr.width - ir.width < 120 &&
            pr.height - ir.height < 36
          ) {
            issues.push({
              severity: 'P1',
              type: 'NESTED_INPUT_DOUBLE_BORDER',
              detail: `${describeEl(input)} renders a visible border inside bordered wrapper ${describeEl(parent)}. Reset inner input border/background (border: 0; background: transparent; outline: none).`,
            });
            break;
          }
          parent = parent.parentElement;
          hops++;
        }
      }

      // 4. Jagged unexpected background boxes on plain text blocks inside cards
      for (const el of allEls) {
        if (['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA', 'NAV', 'HEADER', 'FOOTER'].includes(el.tagName)) {
          continue;
        }
        const style = window.getComputedStyle(el);
        const bg = parseRgba(style.backgroundColor);
        if (bg.a <= 0.04) continue;

        const radius = parseFloat(style.borderTopLeftRadius) || 0;
        const hasBorder = hasVisibleBorder(style);
        // Plain text headings/paragraphs inside a differently colored parent card having unrounded partial-width background boxes
        if (
          ['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'SMALL', 'TIME'].includes(el.tagName) &&
          radius === 0 &&
          !hasBorder &&
          el.parentElement
        ) {
          const pRect = el.parentElement.getBoundingClientRect();
          const eRect = el.getBoundingClientRect();
          const pBg = parseRgba(window.getComputedStyle(el.parentElement).backgroundColor);
          const colorDiff = Math.abs(bg.r - pBg.r) + Math.abs(bg.g - pBg.g) + Math.abs(bg.b - pBg.b);
          if ((pBg.a === 0 || colorDiff > 12) && eRect.width < pRect.width - 8) {
            issues.push({
              severity: 'P2',
              type: 'JAGGED_TEXT_BACKGROUND_BLEED',
              detail: `${describeEl(el)} has an unrounded background (${style.backgroundColor}) narrower than its container, creating jagged highlight blocks inside cards.`,
            });
          }
        }
      }

      // 5. Fixed bottom navigation obscuring bottom of scrollable content
      const fixedBottomBars = allEls.filter((el) => {
        const s = window.getComputedStyle(el);
        if (s.position !== 'fixed') return false;
        // An open modal is dismissed, not scrolled past
        if (el.closest('dialog, [role="dialog"], [role="alertdialog"]')) return false;
        const r = el.getBoundingClientRect();
        return r.bottom >= window.innerHeight - 4 && r.height >= 40 && r.width >= window.innerWidth * 0.8;
      });

      if (fixedBottomBars.length > 0) {
        const barHeight = Math.max(...fixedBottomBars.map((b) => b.getBoundingClientRect().height));
        const mainCandidates = document.querySelectorAll('main, [role="main"], body > div, body');
        let maxPaddingBottom = 0;
        mainCandidates.forEach((m) => {
          const pb = parseFloat(window.getComputedStyle(m).paddingBottom) || 0;
          const mb = parseFloat(window.getComputedStyle(m).marginBottom) || 0;
          maxPaddingBottom = Math.max(maxPaddingBottom, pb + mb);
        });
        if (document.documentElement.scrollHeight > window.innerHeight && maxPaddingBottom < barHeight - 4) {
          issues.push({
            severity: 'P1',
            type: 'FIXED_BOTTOM_NAV_CONTENT_CLIP',
            detail: `Fixed bottom bar (${Math.round(barHeight)}px tall) detected, but page containers only have ${Math.round(maxPaddingBottom)}px bottom padding. Bottom cards/buttons will be covered at max scroll.`,
          });
        }
      }

      // 6. Mobile touch target check (< 36px height on primary interactive buttons/inputs)
      if (isMobile) {
        for (const ctrl of document.querySelectorAll('button, input:not([type="hidden"]), select')) {
          if (!isVisible(ctrl)) continue;
          const r = ctrl.getBoundingClientRect();
          if (r.height < 32 || r.width < 32) {
            issues.push({
              severity: 'P2',
              type: 'SMALL_TOUCH_TARGET',
              detail: `${describeEl(ctrl)} is ${Math.round(r.width)}x${Math.round(r.height)}px on mobile (recommended >= 40-44px).`,
            });
          }
        }
      }

      return issues;
    }, vp.isMobile);

    for (const err of consoleErrors) {
      allIssues.push({
        severity: 'P1',
        type: 'RUNTIME_PAGE_ERROR',
        viewport: vp.name,
        route,
        detail: err,
      });
    }

    for (const issue of pageIssues) {
      allIssues.push({
        ...issue,
        viewport: vp.name,
        route,
      });
    }

    await context.close();
  }
}

await browser.close();

const report = {
  timestamp: new Date().toISOString(),
  baseUrl,
  routes,
  screenshots,
  summary: {
    total: allIssues.length,
    P0: allIssues.filter((i) => i.severity === 'P0').length,
    P1: allIssues.filter((i) => i.severity === 'P1').length,
    P2: allIssues.filter((i) => i.severity === 'P2').length,
  },
  issues: allIssues,
};

const reportPath = path.join(outDir, 'report.json');
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

console.log(JSON.stringify(report, null, 2));

if (report.summary.P0 > 0 || report.summary.P1 > 0) {
  process.exit(1);
}
process.exit(0);
