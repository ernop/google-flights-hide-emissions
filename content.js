(function() {
  'use strict';

  const HIDDEN_ATTR = 'data-hide-flight-emissions';
  const STYLE_ID = 'google-flights-hide-emissions-style';
  const MAX_CONTAINER_TEXT_LENGTH = 1200;
  const MAX_ASCENT = 10;

  const EMISSION_TEXT_RE = /\b(?:co2e?|co₂e?|carbon(?:\s+(?:dioxide|emissions?|footprint))?|emissions?|contrail\s+warming(?:\s+potential)?)\b/i;
  const EMISSION_CONTEXT_RE = /\b(?:co2e?|co₂e?|carbon|emissions?|contrails?|condensation\s+trails?|warming\s+potential|climate|greenhouse|learn\s+more|close\s+dialog|more\s+info(?:rmation)?)\b/i;
  const NUMERIC_FRAGMENT_RE = /^[+\-–—]?\d+(?:[.,]\d+)?\s*(?:%|kg|g|t|lb|lbs)?$/i;
  const PUNCT_ONLY_RE = /^[\s·•:,–—\-()ⓘ?]+$/;

  // Guardrail: never hide any container that holds real flight or pricing data.
  const FLIGHT_DATA_RE = /(?:^|[\s(])(?:\$|€|£|¥|USD|EUR|GBP)\s*\d|\b\d{1,2}:\d{2}\s*(?:AM|PM)\b|\b\d+\s*hr(?:\s+\d+\s*min)?\b|\b(?:nonstop|\d+\s+stops?|round\s+trip|one\s+way|select\s+flight|change\s+flight|departing\s+flight|returning?\s+flight|selected\s+flights|booking\s+options|top\s+departing\s+flights)\b/i;

  const NEVER_HIDE_SELECTOR = [
    'html', 'body', 'main', 'header', 'footer', 'nav', 'form',
    'ul', 'ol', 'table', 'tbody', 'thead', 'tfoot', 'tr',
    '[role="main"]', '[role="list"]', '[role="listbox"]',
    '[role="menu"]', '[role="menubar"]', '[role="tablist"]',
    '[role="grid"]', '[role="dialog"]'
  ].join(',');

  const ATOMIC_CONTAINER_TAGS = new Set(['LI', 'SECTION']);
  const ATOMIC_CONTAINER_ROLES = new Set([
    'listitem', 'menuitem', 'menuitemradio', 'menuitemcheckbox', 'option'
  ]);
  const IGNORED_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);

  let scanScheduled = false;
  let observer = null;

  function normalizeText(text) {
    return (text || '').replace(/\s+/g, ' ').trim();
  }

  function matchesEmissionText(text) {
    return EMISSION_TEXT_RE.test(normalizeText(text));
  }

  function isAllowedEmissionFragment(text) {
    const normalized = normalizeText(text);
    if (!normalized) {
      return true;
    }
    if (FLIGHT_DATA_RE.test(normalized)) {
      return false;
    }
    return (
      EMISSION_CONTEXT_RE.test(normalized) ||
      NUMERIC_FRAGMENT_RE.test(normalized) ||
      PUNCT_ONLY_RE.test(normalized)
    );
  }

  function getAriaText(element) {
    return normalizeText(
      element.getAttribute('aria-label') ||
      element.getAttribute('title') ||
      element.getAttribute('data-tooltip')
    );
  }

  function getCombinedText(element) {
    return normalizeText([element.textContent, getAriaText(element)].filter(Boolean).join(' '));
  }

  function isHidden(element) {
    return Boolean(element?.hasAttribute?.(HIDDEN_ATTR));
  }

  function isInsideHidden(element) {
    return Boolean(element?.closest?.(`[${HIDDEN_ATTR}]`));
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) {
      return;
    }
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `[${HIDDEN_ATTR}] { display: none !important; }`;
    (document.head || document.documentElement).appendChild(style);
  }

  function hideElement(element, reason) {
    if (!element || isHidden(element)) {
      return;
    }
    element.setAttribute(HIDDEN_ATTR, reason);
  }

  function isNeverHide(element) {
    return !(element instanceof Element) ||
      IGNORED_TAGS.has(element.tagName) ||
      element.matches(NEVER_HIDE_SELECTOR);
  }

  function isAtomicContainer(element) {
    const role = (element.getAttribute('role') || '').toLowerCase();
    return ATOMIC_CONTAINER_TAGS.has(element.tagName) || ATOMIC_CONTAINER_ROLES.has(role);
  }

  function hasVisualMedia(element) {
    if (element.matches('img, picture, video, canvas, iframe') ||
        element.querySelector('img, picture, video, canvas, iframe')) {
      return true;
    }
    // Google Flights renders airline logos via CSS background-image on empty divs.
    const candidates = [element, ...element.querySelectorAll('[role="presentation"], div, span')];
    for (let i = 0; i < candidates.length && i < 8; i += 1) {
      const bg = window.getComputedStyle(candidates[i]).backgroundImage;
      if (bg && bg !== 'none') {
        return true;
      }
    }
    return false;
  }

  function hasDisallowedAria(element) {
    const ownAria = getAriaText(element);
    if (ownAria && !isAllowedEmissionFragment(ownAria)) {
      return true;
    }
    for (const desc of element.querySelectorAll('[aria-label], [title], [data-tooltip]')) {
      const aria = getAriaText(desc);
      if (aria && !isAllowedEmissionFragment(aria)) {
        return true;
      }
    }
    return false;
  }

  function isAllowedSibling(sibling) {
    if (IGNORED_TAGS.has(sibling.tagName) || isHidden(sibling)) {
      return true;
    }
    if (hasDisallowedAria(sibling)) {
      return false;
    }
    const text = normalizeText(sibling.textContent);
    if (!text) {
      return !hasVisualMedia(sibling);
    }
    return isAllowedEmissionFragment(text);
  }

  function canAscendToParent(child, parent) {
    if (isNeverHide(parent)) {
      return false;
    }

    const parentAria = getAriaText(parent);
    if (parentAria && !isAllowedEmissionFragment(parentAria)) {
      return false;
    }

    const parentText = normalizeText(parent.textContent);
    if (parentText.length > MAX_CONTAINER_TEXT_LENGTH || FLIGHT_DATA_RE.test(parentText)) {
      return false;
    }
    if (!matchesEmissionText(parentText) && !matchesEmissionText(parentAria)) {
      return false;
    }

    for (const node of parent.childNodes) {
      if (node === child) {
        continue;
      }
      if (node.nodeType === Node.TEXT_NODE) {
        if (!isAllowedEmissionFragment(node.textContent)) {
          return false;
        }
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        if (!isAllowedSibling(node)) {
          return false;
        }
      }
    }

    return true;
  }

  function pickContainer(startElement) {
    let current = startElement instanceof Element ? startElement : startElement?.parentElement;
    if (!current || isNeverHide(current) || isInsideHidden(current)) {
      return null;
    }

    const startCombined = getCombinedText(current);
    if (!matchesEmissionText(startCombined) || FLIGHT_DATA_RE.test(startCombined)) {
      return null;
    }

    // Climb to the highest ancestor whose entire content belongs exclusively to emissions.
    for (let depth = 0; depth < MAX_ASCENT; depth += 1) {
      if (isAtomicContainer(current)) {
        break;
      }
      const parent = current.parentElement;
      if (!parent || !canAscendToParent(current, parent)) {
        break;
      }
      current = parent;
    }

    if (isNeverHide(current)) {
      return null;
    }

    const finalCombined = getCombinedText(current);
    if (finalCombined.length > MAX_CONTAINER_TEXT_LENGTH || FLIGHT_DATA_RE.test(finalCombined)) {
      return null;
    }

    return current;
  }

  function reconcileHidden() {
    for (const element of document.querySelectorAll(`[${HIDDEN_ATTR}]`)) {
      const combined = getCombinedText(element);
      if (FLIGHT_DATA_RE.test(combined) || (combined !== '' && !matchesEmissionText(combined))) {
        element.removeAttribute(HIDDEN_ATTR);
      }
    }
  }

  function collectCandidates() {
    const candidates = new Set();

    const directMatches = document.querySelectorAll([
      'button',
      '[role="button"]',
      '[aria-label*="emission" i]',
      '[aria-label*="co2" i]',
      '[aria-label*="carbon" i]',
      '[aria-label*="contrail" i]',
      '[title*="emission" i]',
      '[title*="co2" i]',
      '[title*="carbon" i]',
      '[data-tooltip*="emission" i]',
      '[data-tooltip*="co2" i]'
    ].join(','));

    for (const element of directMatches) {
      if (isInsideHidden(element) || isNeverHide(element)) {
        continue;
      }
      const combined = getCombinedText(element);
      if (matchesEmissionText(combined) && !FLIGHT_DATA_RE.test(combined)) {
        candidates.add(element);
      }
    }

    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          const parent = node.parentElement;
          if (!parent || IGNORED_TAGS.has(parent.tagName) || isInsideHidden(parent)) {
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

    ensureStyle();
    reconcileHidden();

    const candidates = collectCandidates();
    for (const candidate of candidates) {
      if (isInsideHidden(candidate)) {
        continue;
      }
      const container = pickContainer(candidate);
      if (container) {
        hideElement(container, 'matched');
      }
    }

    // Discard mutations caused by our own attribute/style updates.
    observer?.takeRecords();
  }

  function scheduleRun() {
    if (scanScheduled) {
      return;
    }
    scanScheduled = true;
    queueMicrotask(run);
  }

  function init() {
    run();

    observer = new MutationObserver(() => {
      scheduleRun();
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'aria-hidden', 'aria-expanded', 'aria-label', 'title']
    });

    window.addEventListener('popstate', scheduleRun);
    window.addEventListener('hashchange', scheduleRun);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
