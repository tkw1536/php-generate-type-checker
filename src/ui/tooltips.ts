import {
  placeTooltip,
  tipMaxWidth,
  TOOLTIP_MAX_WIDTH_PX,
  TOOLTIP_VIEWPORT_MARGIN,
} from './tooltipPlace.ts';

const TRIGGER_SELECTOR = '.option-help, .option-unsound-badge';

function isTooltipTrigger(el: Element): el is HTMLElement {
  return (
    el instanceof HTMLElement &&
    el.matches(TRIGGER_SELECTOR) &&
    typeof el.dataset.tooltip === 'string' &&
    el.dataset.tooltip !== ''
  );
}

function findTrigger(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) {
    return null;
  }
  const el = target.closest(TRIGGER_SELECTOR);
  if (el === null || !isTooltipTrigger(el)) {
    return null;
  }
  return el;
}

function createTooltipElement(): HTMLElement {
  const tip = document.createElement('div');
  tip.id = 'ui-tooltip';
  tip.className = 'ui-tooltip';
  tip.setAttribute('role', 'tooltip');
  tip.setAttribute('aria-hidden', 'true');
  tip.hidden = true;
  document.body.append(tip);
  return tip;
}

type TooltipController = {
  readonly show: (trigger: HTMLElement) => void;
  readonly togglePin: (trigger: HTMLElement) => void;
  readonly hide: () => void;
  readonly hideIfUnpinned: (trigger: HTMLElement) => void;
  readonly reposition: () => void;
  readonly isActive: (el: HTMLElement | null) => boolean;
  readonly isPinned: () => boolean;
  readonly containsTarget: (target: EventTarget | null) => boolean;
};

/** Returns false when the trigger has no tooltip text. */
function applyPlacement(tip: HTMLElement, active: HTMLElement): boolean {
  const text = active.dataset.tooltip;
  if (text === undefined || text === '') {
    tip.hidden = true;
    tip.textContent = '';
    return false;
  }

  tip.textContent = text;
  tip.hidden = false;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  tip.style.maxWidth = `${tipMaxWidth(vw, TOOLTIP_MAX_WIDTH_PX, TOOLTIP_VIEWPORT_MARGIN)}px`;
  tip.style.top = '0';
  tip.style.left = '0';

  const tipRect = tip.getBoundingClientRect();
  const placed = placeTooltip(
    active.getBoundingClientRect(),
    { width: tipRect.width, height: tipRect.height },
    { width: vw, height: vh },
  );

  tip.style.maxWidth = `${placed.maxWidth}px`;
  tip.style.top = `${placed.top}px`;
  tip.style.left = `${placed.left}px`;
  return true;
}

function createTooltipController(tip: HTMLElement): TooltipController {
  let active: HTMLElement | null = null;
  let pinned = false;

  const hide = (): void => {
    active = null;
    pinned = false;
    tip.hidden = true;
    tip.textContent = '';
  };

  const reposition = (): void => {
    if (active !== null && !applyPlacement(tip, active)) {
      active = null;
      pinned = false;
    }
  };

  return {
    show: (trigger) => {
      if (active !== trigger) {
        active = trigger;
        pinned = false;
        reposition();
      }
    },
    togglePin: (trigger) => {
      if (active === trigger && pinned) {
        hide();
        return;
      }
      active = trigger;
      pinned = true;
      reposition();
    },
    hide,
    hideIfUnpinned: (trigger) => {
      if (active === trigger && !pinned) {
        hide();
      }
    },
    reposition,
    isActive: (el) => active === el,
    isPinned: () => pinned,
    containsTarget: (target) =>
      target instanceof Node &&
      (tip.contains(target) || (active !== null && active.contains(target))),
  };
}

function isMousePointer(event: Event): event is PointerEvent {
  return event instanceof PointerEvent && event.pointerType === 'mouse';
}

function onPointerOut(ctrl: TooltipController, event: Event): void {
  if (!isMousePointer(event)) {
    return;
  }
  const leaving = findTrigger(event.target);
  if (leaving === null || !ctrl.isActive(leaving)) {
    return;
  }
  const related = event.relatedTarget;
  if (
    (related instanceof Node && leaving.contains(related)) ||
    findTrigger(related) === leaving
  ) {
    return;
  }
  ctrl.hideIfUnpinned(leaving);
}

function onFocusOut(ctrl: TooltipController, event: Event): void {
  if (!(event instanceof FocusEvent)) {
    return;
  }
  const leaving = findTrigger(event.target);
  if (
    leaving === null ||
    !ctrl.isActive(leaving) ||
    findTrigger(event.relatedTarget) === leaving
  ) {
    return;
  }
  ctrl.hideIfUnpinned(leaving);
}

function bindHoverAndFocus(ctrl: TooltipController): void {
  document.addEventListener(
    'pointerover',
    (event: Event) => {
      if (!isMousePointer(event) || ctrl.isPinned()) {
        return;
      }
      const trigger = findTrigger(event.target);
      if (trigger !== null) {
        ctrl.show(trigger);
      }
    },
    true,
  );
  document.addEventListener(
    'pointerout',
    (event: Event) => {
      onPointerOut(ctrl, event);
    },
    true,
  );
  document.addEventListener(
    'focusin',
    (event: Event) => {
      const trigger = findTrigger(event.target);
      if (trigger !== null && !ctrl.isActive(trigger)) {
        ctrl.show(trigger);
      }
    },
    true,
  );
  document.addEventListener(
    'focusout',
    (event: Event) => {
      onFocusOut(ctrl, event);
    },
    true,
  );
}

function bindClickAndDismiss(ctrl: TooltipController): void {
  document.addEventListener(
    'click',
    (event: Event) => {
      const trigger = findTrigger(event.target);
      if (trigger !== null) {
        event.preventDefault();
        ctrl.togglePin(trigger);
      }
    },
    true,
  );
  document.addEventListener(
    'pointerdown',
    (event: Event) => {
      if (!ctrl.containsTarget(event.target)) {
        ctrl.hide();
      }
    },
    true,
  );
  document.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      ctrl.hide();
    }
  });
}

/** Body-level floating tip for `data-tooltip` help controls (a11y stays on aria-describedby). */
export function setupFloatingTooltips(): void {
  const tip = createTooltipElement();
  const ctrl = createTooltipController(tip);
  bindHoverAndFocus(ctrl);
  bindClickAndDismiss(ctrl);

  window.addEventListener(
    'scroll',
    () => {
      ctrl.reposition();
    },
    true,
  );
  window.addEventListener('resize', () => {
    ctrl.reposition();
  });
}
