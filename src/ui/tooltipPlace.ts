/** Viewport margin so tips stay clear of the screen edge. */
export const TOOLTIP_VIEWPORT_MARGIN = 8;
/** Gap between trigger and tip. */
export const TOOLTIP_GAP = 6;
/** Soft max width before viewport clamping (22rem at 16px root). */
export const TOOLTIP_MAX_WIDTH_PX = 22 * 16;

export type RectLike = {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
};

export type TooltipPlacement = {
  readonly top: number;
  readonly left: number;
  readonly maxWidth: number;
  readonly placement: 'above' | 'below';
};

type ViewportSize = {
  readonly width: number;
  readonly height: number;
};

type TipSize = {
  readonly width: number;
  readonly height: number;
};

/** Cap tooltip width to the viewport minus horizontal margins. */
export function tipMaxWidth(
  viewportWidth: number,
  softMax: number,
  margin: number,
): number {
  return Math.min(softMax, Math.max(0, viewportWidth - 2 * margin));
}

function placeVertical(
  trigger: RectLike,
  tipHeight: number,
  viewport: ViewportSize,
  margin: number,
  gap: number,
): { readonly top: number; readonly placement: 'above' | 'below' } {
  const spaceAbove = trigger.top - margin;
  const spaceBelow = viewport.height - trigger.bottom - margin;
  const preferAbove = spaceAbove >= spaceBelow;
  const need = tipHeight + gap;

  if (preferAbove && need <= spaceAbove) {
    return { placement: 'above', top: trigger.top - gap - tipHeight };
  }
  if (need <= spaceBelow) {
    return { placement: 'below', top: trigger.bottom + gap };
  }
  if (preferAbove) {
    return {
      placement: 'above',
      top: Math.max(margin, trigger.top - gap - tipHeight),
    };
  }
  return {
    placement: 'below',
    top: Math.min(
      viewport.height - margin - tipHeight,
      trigger.bottom + gap,
    ),
  };
}

function placeHorizontal(
  trigger: RectLike,
  tipWidth: number,
  viewportWidth: number,
  margin: number,
): number {
  const centered = trigger.left + trigger.width / 2 - tipWidth / 2;
  const minLeft = margin;
  const maxLeft = viewportWidth - margin - tipWidth;
  if (maxLeft < minLeft) {
    return minLeft;
  }
  return Math.min(Math.max(centered, minLeft), maxLeft);
}

/** Prefer the vertical side with more free space; center horizontally when possible, else clamp. */
export function placeTooltip(
  trigger: RectLike,
  tipSize: TipSize,
  viewport: ViewportSize,
  options: {
    readonly margin?: number;
    readonly gap?: number;
    readonly maxWidth?: number;
  } = {},
): TooltipPlacement {
  const margin = options.margin ?? TOOLTIP_VIEWPORT_MARGIN;
  const gap = options.gap ?? TOOLTIP_GAP;
  const softMax = options.maxWidth ?? TOOLTIP_MAX_WIDTH_PX;
  const maxWidth = tipMaxWidth(viewport.width, softMax, margin);
  const tipWidth = Math.min(tipSize.width, maxWidth);
  const vertical = placeVertical(trigger, tipSize.height, viewport, margin, gap);
  const left = placeHorizontal(trigger, tipWidth, viewport.width, margin);
  return { top: vertical.top, left, maxWidth, placement: vertical.placement };
}
