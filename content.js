(function() {
  'use strict';

  const HIDDEN_ATTR = 'data-hide-flight-emissions';
  const TEXT_RE = /\b(?:co2|co₂|co2e|co₂e|carbon dioxide|emissions?)\b/i;
  const BADGE_RE = /\b\d+(?:[.,]\d+)?\s*%?\s*(?:less|lower|more)?\s*emissions?\b/i;
  const KG_RE = /\b\d+(?:[.,]\d+)?\s*kg\s*co(?:2|₂)e?\b/i;
  const FILTER_RE = /^\s*emissions?(?:\b|,)/i;
  const MAX_TEXT_LENGTH = 220;
  const MAX_ASCENT = 7;

  let scanScheduled = false;

  function normalizeText(text) {
    return (text || '').replace(/\s+/g, ' ').trim();
  }

  function matchesEmissionText(text) {
    const normalized = normalizeText(text);
    return TEXT_RE.test(normalized) || BADGE_RE.test(normalized) || KG_RE.test(normalized);
  }

  function isHidden(element) {
    return Boolean(element?.hasAttribute?.(HIDDEN_ATTR));
  }

  function hideElement(element, reason) {
    if (!element || isHidden(element)) {
      return;
    }

    element.setAttribute(HIDDEN_ATTR, reason);
    element.style.setProperty('display', 'none', 'important');
  }

  function isFilterChip(element) {
    if (!(element instanceof Element)) {
      return false;
    }

    const label = normalizeText(
      element.getAttribute('aria-label') ||
      element.getAttribute('aria-labelledby') ||
      element.textContent
    );

    if (!FILTER_RE.test(label)) {
      return false;
    }

    return element.matches('button, [role="button"]');
  }

  function getSafeRect(element) {
    try {
      return element.getBoundingClientRect();
    } catch {
      return { width: 0, height: 0 };
    }
  }

  function isReasonableContainer(element, text) {
    if (!(element instanceof Element)) {
      return false;
    }

    if (element === document.body || element === document.documentElement) {
      return false;
    }

    if (text.length === 0 || text.length > MAX_TEXT_LENGTH) {
      return false;
    }

    const rect = getSafeRect(element);
    if (rect.height <= 0 || rect.width <= 0) {
      return false;
    }

    const display = window.getComputedStyle(element).display;
    if (display === 'inline') {
      return false;
    }

    return true;
  }

  function pickContainer(startElement) {
    let current = startElement instanceof Element ? startElement : startElement?.parentElement;
    let best = null;

    for (let depth = 0; current && depth <= MAX_ASCENT; depth += 1) {
      const text = normalizeText(current.textContent);

      if (isFilterChip(current)) {
        return current;
      }

      if (isReasonableContainer(current, text) && matchesEmissionText(text)) {
        best = current;

        const rect = getSafeRect(current);
        if (rect.width >= 70 && rect.width <= 320) {
          return current;
        }
      }

      current = current.parentElement;
    }

    return best;
  }

  function collectCandidates() {
    const candidates = new Set();

    const directMatches = document.querySelectorAll([
      'button',
      '[role="button"]',
      '[aria-label*="emission" i]',
      '[aria-label*="co2" i]',
      '[title*="emission" i]',
      '[title*="co2" i]',
      '[data-tooltip*="emission" i]',
      '[data-tooltip*="co2" i]'
    ].join(','));

    for (const element of directMatches) {
      const text = normalizeText(
        element.getAttribute('aria-label') ||
        element.getAttribute('title') ||
        element.textContent
      );

      if (matchesEmissionText(text) || isFilterChip(element)) {
        candidates.add(element);
      }
    }

    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          if (!node.parentElement || isHidden(node.parentElement)) {
            return NodeFilter.FILTER_REJECT;
          }

          return matchesEmissionText(node.textContent)
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_REJECT;
        }
      }
    );

    let currentNode = walker.nextNode();
    while (currentNode) {
      candidates.add(currentNode.parentElement);
      currentNode = walker.nextNode();
    }

    return candidates;
  }

  function run() {
    scanScheduled = false;

    if (!document.body) {
      return;
    }

    const candidates = collectCandidates();
    for (const candidate of candidates) {
      const container = pickContainer(candidate);
      if (container) {
        hideElement(container, 'matched');
      }
    }
  }

  function scheduleRun() {
    if (scanScheduled) {
      return;
    }

    scanScheduled = true;
    window.requestAnimationFrame(run);
  }

  function init() {
    run();

    const observer = new MutationObserver(() => {
      scheduleRun();
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['aria-label', 'title']
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
